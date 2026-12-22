import { MOUSE_THRESHOLDS, type ScreenSaverSettings } from './types';

export interface GeneratedMacFile {
  filename: string;
  label: string;
  language: string;
  content: string;
}

export function buildElectronFiles(
  settings: ScreenSaverSettings,
  appUrl: string,
): GeneratedMacFile[] {
  const safeUrl = (appUrl || 'https://your-lyric-stage-url.run.app').replace(/\/+$/, '');
  const thresholdPx = MOUSE_THRESHOLDS[settings.mouseSensitivity].px;

  const configJson = JSON.stringify(
    {
      stageUrl: `${safeUrl}/stage`,
      authUrl: `${safeUrl}/api/auth/login`,
      idleDurationSec: settings.idleDurationSec > 0 ? settings.idleDurationSec : 300,
      exitOnMouseMove: settings.exitOnMouseMove,
      mouseThresholdPx: thresholdPx,
      exitOnKeypress: settings.exitOnKeypress,
      exitOnClick: settings.exitOnClick,
      gracePeriodMs: settings.gracePeriodMs,
      onlyWhenPlaying: settings.onlyWhenPlaying,
      multiDisplay: settings.multiDisplay,
      launchAtLogin: settings.launchAtLogin,
      preferredTheme: settings.preferredTheme,
    },
    null,
    2,
  );

  const preloadJs = `const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lyricStageMac', {
  exit: () => ipcRenderer.send('lyricstage:exit'),
  getConfig: () => ipcRenderer.invoke('lyricstage:get-config'),
  saveConfig: (next) => ipcRenderer.invoke('lyricstage:save-config', next),
});
`;

  const mainJs = `const { app, BrowserWindow, Tray, Menu, screen, powerMonitor, ipcMain, globalShortcut, session, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const IS_MAC = process.platform === 'darwin';
const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');
const DEFAULT_CONFIG = ${configJson};
const FALLBACK_TRAY_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAoElEQVR4nO3XQQ6AIAwEQA7+ww979hF+UhKPKNDdRVsTSDjSHSFYTakYa1rON2eZdxsT8DlAKXZs+zUlEBPYm8MB1gAG0gUwT4asaQLYbUXWVgFKOFKjC2DDrXUeAaPCLfUoAHr9KAAabkH8A8BuP3sM8QDuRxAG4H4NXV9EIxFyL3BrRipCbscKAlkT/5OsFYBeRxlQAyk1/H9MJsAbkAHwh2P8yVGx3AAAAABJRU5ErkJggg==';

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let config = { ...DEFAULT_CONFIG };
let tray = null;
let stageWindows = [];
let loginWindow = null;
let isSaverVisible = false;
let lastPointer = null;
let enteredAt = 0;

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      config = { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) };
    }
  } catch (err) {
    console.error('Failed to read config.json, using defaults:', err);
  }
}

function saveConfig(next) {
  config = { ...config, ...next };
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
  app.setLoginItemSettings({ openAtLogin: Boolean(config.launchAtLogin) });
  buildTrayMenu();
}

function loadTrayIcon() {
  if (IS_MAC) return nativeImage.createEmpty();
  const diskIcon = path.join(__dirname, 'tray.png');
  if (fs.existsSync(diskIcon)) {
    const img = nativeImage.createFromPath(diskIcon);
    if (!img.isEmpty()) return img;
  }
  return nativeImage.createFromDataURL(FALLBACK_TRAY_DATA_URL);
}

// Auto-resolve canonical APP_URL origin (prevents vanity-domain cookie mismatch)
async function resolveCanonicalOrigin() {
  try {
    const currentOrigin = new URL(config.stageUrl).origin;
    const resp = await fetch(\`\${currentOrigin}/api/auth/me\`);
    if (resp.ok) {
      const data = await resp.json();
      const canonical = data.appOrigin || (data.callbackUrl ? new URL(data.callbackUrl).origin : null);
      if (canonical && canonical !== currentOrigin) {
        saveConfig({
          stageUrl: \`\${canonical}/stage\`,
          authUrl: \`\${canonical}/api/auth/login\`,
        });
        return canonical;
      }
    }
    return currentOrigin;
  } catch {
    return new URL(config.stageUrl).origin;
  }
}

function renderStatusHtml(title, detail) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return \`data:text/html;charset=utf-8,\${encodeURIComponent(\`<!doctype html><html><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#1F0004;color:#AA8C96;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;padding:32px;text-align:center;"><main style="max-width:420px;"><h1 style="font-size:24px;margin:0 0 12px;">\${esc(title)}</h1><p style="font-size:14px;line-height:1.5;opacity:.9;margin:0;">\${esc(detail)}</p></main></body></html>\`)}\`;
}

async function openSpotifyLogin() {
  if (loginWindow && !loginWindow.isDestroyed()) {
    loginWindow.focus();
    return;
  }
  loginWindow = new BrowserWindow({
    width: 520,
    height: 740,
    title: 'Connect Spotify — Lyric Stage',
    backgroundColor: '#1F0004',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  loginWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    if (code === -3) return;
    loginWindow?.loadURL(renderStatusHtml('Could not reach Lyric Stage', \`Error \${code}: \${desc} (\${url})\`));
  });

  loginWindow.webContents.on('did-navigate', (_e, url) => {
    if (url.includes('/stage')) {
      setTimeout(() => {
        if (loginWindow && !loginWindow.isDestroyed()) loginWindow.close();
      }, 900);
    }
  });

  loginWindow.loadURL(renderStatusHtml('Connecting to Spotify…', 'Resolving Lyric Stage origin…'));
  const origin = await resolveCanonicalOrigin();
  if (loginWindow && !loginWindow.isDestroyed()) {
    loginWindow.loadURL(\`\${origin}/api/auth/login\`);
  }

  loginWindow.on('closed', () => {
    loginWindow = null;
  });
}

function dismissScreenSaver() {
  if (!isSaverVisible) return;
  isSaverVisible = false;
  lastPointer = null;
  for (const win of stageWindows) {
    if (!win.isDestroyed()) win.close();
  }
  stageWindows = [];
  if (IS_MAC) app.dock?.hide();
}

function showScreenSaver() {
  if (isSaverVisible) return;
  isSaverVisible = true;
  enteredAt = Date.now();
  lastPointer = screen.getCursorScreenPoint();

  const displays = config.multiDisplay ? screen.getAllDisplays() : [screen.getPrimaryDisplay()];
  stageWindows = displays.map((display, idx) => {
    const win = new BrowserWindow({
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height,
      frame: false,
      fullscreen: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      autoHideMenuBar: true,
      backgroundColor: '#1F0004',
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    win.setAlwaysOnTop(true, 'screen-saver');
    if (IS_MAC) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.once('ready-to-show', () => win.show());
    win.loadURL(\`\${config.stageUrl}?saver=1&theme=\${encodeURIComponent(config.preferredTheme)}&primary=\${idx === 0 ? 1 : 0}\`);
    win.on('closed', () => {
      stageWindows = stageWindows.filter((w) => w !== win);
    });
    return win;
  });
}

async function isSpotifyCurrentlyPlaying() {
  if (!config.onlyWhenPlaying) return true;
  try {
    const origin = new URL(config.stageUrl).origin;
    const cookies = await session.defaultSession.cookies.get({ url: origin });
    const cookieHeader = cookies.map((c) => \`\${c.name}=\${c.value}\`).join('; ');
    if (!cookieHeader) return true;
    const resp = await fetch(\`\${origin}/api/playback\`, { headers: { Cookie: cookieHeader } });
    if (!resp.ok) return true;
    const data = await resp.json();
    return Boolean(data.isPlaying);
  } catch {
    return true;
  }
}

function startIdleLoop() {
  setInterval(async () => {
    const idleSec = powerMonitor.getSystemIdleTime();
    if (!isSaverVisible) {
      if (config.idleDurationSec > 0 && idleSec >= config.idleDurationSec) {
        const shouldLaunch = await isSpotifyCurrentlyPlaying();
        if (shouldLaunch) showScreenSaver();
      }
      return;
    }

    if (Date.now() - enteredAt < config.gracePeriodMs) {
      lastPointer = screen.getCursorScreenPoint();
      return;
    }

    if (config.exitOnMouseMove) {
      const pt = screen.getCursorScreenPoint();
      if (lastPointer) {
        const dist = Math.hypot(pt.x - lastPointer.x, pt.y - lastPointer.y);
        if (dist >= config.mouseThresholdPx) {
          dismissScreenSaver();
          return;
        }
      }
      lastPointer = pt;
    }

    if (config.exitOnKeypress && idleSec < 1) {
      dismissScreenSaver();
    }
  }, 400);
}

function buildTrayMenu() {
  if (!tray) return;
  const presets = [
    { label: '1 minute', sec: 60 },
    { label: '5 minutes', sec: 300 },
    { label: '15 minutes', sec: 900 },
    { label: '30 minutes', sec: 1800 },
    { label: 'Off', sec: 0 },
  ];

  const menu = Menu.buildFromTemplate([
    { label: 'Launch Lyric Stage Now', click: () => showScreenSaver() },
    { label: 'Connect Spotify', click: () => openSpotifyLogin() },
    { type: 'separator' },
    {
      label: \`Idle Timeout (\${config.idleDurationSec > 0 ? Math.round(config.idleDurationSec / 60) + 'm' : 'Off'})\`,
      submenu: presets.map((p) => ({
        label: p.label,
        type: 'radio',
        checked: config.idleDurationSec === p.sec,
        click: () => saveConfig({ idleDurationSec: p.sec }),
      })),
    },
    {
      label: 'Exit on Mouse Movement',
      type: 'checkbox',
      checked: config.exitOnMouseMove,
      click: (item) => saveConfig({ exitOnMouseMove: item.checked }),
    },
    {
      label: 'Exit on Keystrokes',
      type: 'checkbox',
      checked: config.exitOnKeypress,
      click: (item) => saveConfig({ exitOnKeypress: item.checked }),
    },
    {
      label: 'Only Launch While Playing',
      type: 'checkbox',
      checked: config.onlyWhenPlaying,
      click: (item) => saveConfig({ onlyWhenPlaying: item.checked }),
    },
    {
      label: 'Start at Login',
      type: 'checkbox',
      checked: config.launchAtLogin,
      click: (item) => saveConfig({ launchAtLogin: item.checked }),
    },
    { type: 'separator' },
    { label: 'Quit Lyric Stage', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
}

ipcMain.on('lyricstage:exit', () => dismissScreenSaver());
ipcMain.handle('lyricstage:get-config', () => config);
ipcMain.handle('lyricstage:save-config', (_e, next) => {
  saveConfig(next);
  return config;
});

app.on('second-instance', () => showScreenSaver());

app.whenReady().then(async () => {
  if (!gotLock) return;
  loadConfig();
  await resolveCanonicalOrigin();
  if (IS_MAC) app.dock?.hide();
  app.setLoginItemSettings({ openAtLogin: Boolean(config.launchAtLogin) });
  tray = new Tray(loadTrayIcon());
  if (IS_MAC) {
    tray.setTitle('♪');
  } else {
    tray.on('double-click', () => showScreenSaver());
  }
  tray.setToolTip('Lyric Stage Screen Saver');
  buildTrayMenu();
  globalShortcut.register('Escape', () => {
    if (isSaverVisible) dismissScreenSaver();
  });
  startIdleLoop();
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', (e) => e.preventDefault());
`;

  const launchAgent = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>Label</key>
    <string>com.lyricstage.screensaver</string>
    <key>ProgramArguments</key>
    <array>
      <string>/Applications/Lyric Stage.app/Contents/MacOS/Lyric Stage</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <false/>
  </dict>
</plist>
`;

  const packageJson = JSON.stringify(
    {
      name: 'lyric-stage-desktop',
      version: '1.0.0',
      description: 'Cross-platform macOS and Windows idle-triggered kinetic typography screen saver for Lyric Stage',
      main: 'main.js',
      scripts: {
        start: 'electron .',
        dist: 'electron-builder',
        'dist:mac': 'electron-builder --mac dmg zip',
        'dist:win': 'electron-builder --win nsis portable',
        'dist:all': 'electron-builder -mw',
      },
      devDependencies: {
        electron: '^33.0.0',
        'electron-builder': '^25.1.8',
      },
      build: {
        appId: 'com.lyricstage.screensaver',
        productName: 'Lyric Stage',
        mac: {
          category: 'public.app-category.music',
          target: ['dmg', 'zip'],
          hardenedRuntime: false,
          darkModeSupport: true,
        },
        win: {
          target: ['nsis', 'portable'],
        },
        nsis: {
          oneClick: false,
          allowToChangeInstallationDirectory: true,
          createDesktopShortcut: true,
          createStartMenuShortcut: true,
        },
      },
    },
    null,
    2,
  );

  return [
    { filename: 'config.json', label: 'config.json', language: 'json', content: configJson },
    { filename: 'main.js', label: 'main.js', language: 'javascript', content: mainJs },
    { filename: 'preload.js', label: 'preload.js', language: 'javascript', content: preloadJs },
    { filename: 'package.json', label: 'package.json', language: 'json', content: packageJson },
    {
      filename: 'com.lyricstage.screensaver.plist',
      label: 'LaunchAgent.plist',
      language: 'xml',
      content: launchAgent,
    },
  ];
}

export function buildSwiftSaverFiles(
  settings: ScreenSaverSettings,
  appUrl: string,
): GeneratedMacFile[] {
  const safeUrl = (appUrl || 'https://your-lyric-stage-url.run.app').replace(/\/+$/, '');
  const thresholdPx = MOUSE_THRESHOLDS[settings.mouseSensitivity].px;

  const swiftView = `import ScreenSaver
import WebKit
import CoreGraphics
import AppKit

/// Native macOS ScreenSaverView embedding Lyric Stage kinetic typography.
/// Monitors system-wide idle time via CGEventSource and exposes a native Configure Sheet.
@objc(LyricStageView)
final class LyricStageView: ScreenSaverView {
    private var webView: WKWebView?
    private let defaults = ScreenSaverDefaults(forModuleWithName: "com.lyricstage.saver")!
    private var configSheet: LyricStageConfigureSheet?

    private var stageUrl: String {
        get { defaults.string(forKey: "stageUrl") ?? "${safeUrl}/stage?saver=1" }
        set { defaults.set(newValue, forKey: "stageUrl"); defaults.synchronize() }
    }

    private var idleDurationSec: Int {
        get {
            let v = defaults.integer(forKey: "idleDurationSec")
            return v > 0 ? v : ${settings.idleDurationSec > 0 ? settings.idleDurationSec : 300}
        }
        set { defaults.set(newValue, forKey: "idleDurationSec"); defaults.synchronize() }
    }

    private var exitOnMouseMove: Bool {
        get {
            defaults.object(forKey: "exitOnMouseMove") as? Bool ?? ${settings.exitOnMouseMove ? 'true' : 'false'}
        }
        set { defaults.set(newValue, forKey: "exitOnMouseMove"); defaults.synchronize() }
    }

    private var exitOnKeypress: Bool {
        get {
            defaults.object(forKey: "exitOnKeypress") as? Bool ?? ${settings.exitOnKeypress ? 'true' : 'false'}
        }
        set { defaults.set(newValue, forKey: "exitOnKeypress"); defaults.synchronize() }
    }

    private var mouseThresholdPx: Int {
        get {
            let v = defaults.integer(forKey: "mouseThresholdPx")
            return v > 0 ? v : ${thresholdPx}
        }
        set { defaults.set(newValue, forKey: "mouseThresholdPx"); defaults.synchronize() }
    }

    override init?(frame: NSRect, isPreview: Bool) {
        super.init(frame: frame, isPreview: isPreview)
        self.animationTimeInterval = 1.0 / 30.0
        setupWebView()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        self.animationTimeInterval = 1.0 / 30.0
        setupWebView()
    }

    private func setupWebView() {
        let cfg = WKWebViewConfiguration()
        cfg.mediaTypesRequiringUserActionForPlayback = []
        let wv = WKWebView(frame: bounds, configuration: cfg)
        wv.autoresizingMask = [.width, .height]
        wv.setValue(false, forKey: "drawsBackground")
        addSubview(wv)
        self.webView = wv
        loadStage()
    }

    private func loadStage() {
        let separator = stageUrl.contains("?") ? "&" : "?"
        let full = "\\(stageUrl)\\(separator)theme=${settings.preferredTheme}&exitMouse=\\(exitOnMouseMove)&exitKey=\\(exitOnKeypress)&mouseThreshold=\\(mouseThresholdPx)&idleSec=\\(idleDurationSec)"
        if let url = URL(string: full) {
            webView?.load(URLRequest(url: url))
        }
    }

    /// Reads real macOS system HID idle time in seconds.
    static func systemIdleSeconds() -> TimeInterval {
        let types: [CGEventType] = [.mouseMoved, .keyDown, .leftMouseDown, .scrollWheel]
        let times = types.map { CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: $0) }
        return times.min() ?? 0
    }

    override func startAnimation() {
        super.startAnimation()
        loadStage()
    }

    override func stopAnimation() {
        super.stopAnimation()
    }

    override func draw(_ rect: NSRect) {
        NSColor(calibratedRed: 31/255, green: 0, blue: 4/255, alpha: 1).setFill()
        rect.fill()
    }

    override var hasConfigureSheet: Bool { true }

    override var configureSheet: NSWindow? {
        if configSheet == nil {
            configSheet = LyricStageConfigureSheet(defaults: defaults) { [weak self] in
                self?.loadStage()
            }
        }
        return configSheet?.window
    }
}
`;

  const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>en</string>
    <key>CFBundleExecutable</key>
    <string>LyricStage</string>
    <key>CFBundleIdentifier</key>
    <string>com.lyricstage.saver</string>
    <key>CFBundleName</key>
    <string>Lyric Stage</string>
    <key>CFBundlePackageType</key>
    <string>BNDL</string>
    <key>CFBundleShortVersionString</key>
    <string>1.0</string>
    <key>NSPrincipalClass</key>
    <string>LyricStageView</string>
    <key>NSAppTransportSecurity</key>
    <dict>
      <key>NSAllowsArbitraryLoads</key>
      <false/>
    </dict>
  </dict>
</plist>
`;

  return [
    { filename: 'LyricStageView.swift', label: 'LyricStageView.swift', language: 'swift', content: swiftView },
    { filename: 'Info.plist', label: 'Info.plist', language: 'xml', content: infoPlist },
  ];
}
