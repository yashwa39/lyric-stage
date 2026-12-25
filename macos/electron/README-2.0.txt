Lyric Stage 2.0 — Complete Asset & Installer Folder
====================================================

What's new in 2.0:
- Opens like a normal desktop application on both macOS and Windows.
- Startup Mode Chooser: pick "Open as Application" or "Run as Screen Saver"
  (with a "Remember my choice" option, switchable anytime from the Mode menu,
  macOS menu bar ♪, or Windows system tray).
- Built-in Scan Image access: launch directly from the chooser ("Open Image
  Scanner Directly"), the menu bar/tray, Cmd/Ctrl+D, or the Scan button in the
  app header and lyric stage.
- Proper macOS ad-hoc signing & folder installer script to prevent the
  "is damaged and can't be opened" Gatekeeper error.

Folder contents:
- macOS/
    Lyric-Stage-2.0.0-macOS-Folder-arm64.zip  (Apple Silicon M1/M2/M3/M4 Macs)
    Lyric-Stage-2.0.0-macOS-Folder-x64.zip    (Intel Macs)
    README-MAC.txt
- Windows/
    Lyric-Stage-2.0.0-Windows-Folder-x64.zip  (Setup + Portable .exe)
    README-WINDOWS.txt
- Assets/
    icon.png
    tray.png

Note on Scan Image:
Be sure your published web app (https://lyric-stage.ai.studio) is published
with the latest version so the desktop app displays the newest Scan feature.
