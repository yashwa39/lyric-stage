# Lyric Stage

Full-screen kinetic typography lyric visualizer for Spotify with configurable idle screen saver detection and a native macOS wrapper kit.

## Features

- **Five deterministic kinetic layouts**: giant uppercase focal word, centered balanced line, asymmetric top-left/center/bottom-right lockup, stacked top-left build, and centered line with an inverted bottom strip (never repeating twice in a row).
- **Word timing & sync engine**: LRC parser with character-weighted word durations (animated span capped at 6 s), >5 s silence three-dot countdown, RAF + `performance.now()` local clock with RTT/2 correction, smooth drift easing (<300 ms), and automatic snap on seeks/skips.
- **Flat two-tone themes**: Maroon/Pink (`#1F0004` / `#AA8C96`), Ink/Cream, Navy/Sky, and dynamic Album cover palettes adjusted to at least 4.5:1 contrast.
- **Idle Screen Saver Module**: Exact configurable idle duration (presets + custom minutes/seconds), mouse movement exit with sensitivity threshold, keystroke/click exit toggles, launch grace period, only-when-playing option, and a 5-second test countdown.
- **Native macOS Wrappers**: Ready-to-build Electron menu-bar daemon (`macos/electron`) using `powerMonitor.getSystemIdleTime()` and a native Swift `ScreenSaverView` `.saver` bundle (`macos/saver`) using `WKWebView` + `CGEventSource`.

## Environment Variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `SPOTIFY_CLIENT_ID` | For live Spotify | Spotify Developer App Client ID |
| `SPOTIFY_CLIENT_SECRET` | For live Spotify | Spotify Developer App Client Secret (server-side only) |
| `APP_URL` | Auto-injected | Public HTTPS origin used to build the OAuth `redirect_uri` |
| `TOKEN_ENCRYPTION_KEY` | Optional | 32-byte hex key for AES-256-GCM token encryption |
| `LRCLIB_USER_AGENT` | Optional | Custom descriptive `User-Agent` header sent to LRCLIB |

## Spotify Developer Setup

1. Create an app at https://developer.spotify.com/dashboard.
2. Add your hosted `<APP_URL>/auth/callback` to **Redirect URIs**.
3. Set `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` in your environment / Secrets panel.
4. Scopes requested: `user-read-currently-playing user-read-playback-state`.

## Keyboard Shortcuts

- `F` — Toggle full screen
- `[` / `]` — Shift lyric timing offset ∓100 ms (persisted per user/track)
- `T` — Cycle color themes
- `S` — Open Screen Saver Settings & macOS Kit
- `H` — Toggle shortcut guide
- `Esc` — Exit stage

## Running on macOS as a Native Screen Saver

### Option A: Electron Menu-Bar Daemon (Recommended)
Monitors true macOS system-wide idle time across all apps, launches frameless full-screen lyrics on one or all displays when idle hits your configured duration, and exits immediately on mouse movement or keystrokes.

```bash
cd macos/electron
npm install
npm start       # test menu-bar idle daemon
npm run dist    # builds Lyric Stage.dmg
```

To launch automatically at login, copy `macos/electron/com.lyricstage.screensaver.plist` to `~/Library/LaunchAgents/`.

### Option B: Native Swift `.saver` Bundle
Integrates directly with **System Settings > Screen Saver** and includes a native Options sheet (`LyricStageConfigureSheet.swift`).

1. Open Xcode and create a macOS **Screen Saver** target named `LyricStage`.
2. Add `macos/saver/LyricStageView.swift`, `macos/saver/LyricStageConfigureSheet.swift`, and `macos/saver/Info.plist`.
3. Build (`Cmd+B`), double-click `LyricStage.saver` to install, and enable it in System Settings.
