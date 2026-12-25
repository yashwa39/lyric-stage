Lyric Stage 2.0 — macOS Folder Installer
========================================

This folder contains the full Lyric Stage 2.0 app bundle (no .dmg required)
and an installer script that prevents macOS from showing the
"is damaged and can't be opened" warning on unsigned builds.

How to install:
1. Keep all files in this folder together.
2. Double-click "Install Lyric Stage.command".
   - If macOS says it cannot open the script, Right-click (or Control-click)
     "Install Lyric Stage.command" -> click "Open" -> click "Open".
3. Lyric Stage will be copied into /Applications, cleared of the browser
   quarantine flag, signed locally, and opened automatically.
4. On launch, choose:
   - Open as Application   (full window with Spotify & Scan Image)
   - Run as Screen Saver   (menu bar ♪, launches automatically when idle)
   - Open Image Scanner Directly

If you prefer to drag "Lyric Stage.app" into Applications manually, run this
once in Terminal afterwards:

  xattr -cr "/Applications/Lyric Stage.app" && codesign --force --deep --sign - "/Applications/Lyric Stage.app" && open "/Applications/Lyric Stage.app"
