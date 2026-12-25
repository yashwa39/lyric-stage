#!/bin/bash
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
APP_SRC="$DIR/Lyric Stage.app"

if [ ! -d "$APP_SRC" ]; then
  echo "Error: Could not find 'Lyric Stage.app' next to this installer script."
  echo "Keep all files in the downloaded folder together and try again."
  exit 1
fi

if [ -w "/Applications" ]; then
  TARGET_DIR="/Applications"
else
  TARGET_DIR="$HOME/Applications"
  mkdir -p "$TARGET_DIR"
fi

APP_DST="$TARGET_DIR/Lyric Stage.app"

echo "Installing Lyric Stage to $TARGET_DIR..."

# Quit any running instance before replacing
osascript -e 'tell application "Lyric Stage" to quit' >/dev/null 2>&1 || true
sleep 1

# Remove any older copy cleanly
rm -rf "$APP_DST"

# Copy bundle preserving symlinks, frameworks, and permissions
ditto "$APP_SRC" "$APP_DST"

# Remove macOS download quarantine attribute so Gatekeeper won't report it as damaged
xattr -cr "$APP_DST"

# Ensure a valid ad-hoc signature (required on Apple Silicon Macs)
if ! codesign --verify --deep --strict "$APP_DST" >/dev/null 2>&1; then
  echo "Applying local macOS signature..."
  codesign --force --deep --sign - "$APP_DST"
fi

echo "Installed successfully! Opening Lyric Stage..."
open "$APP_DST"
