const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  screen,
  powerMonitor,
  ipcMain,
  globalShortcut,
  session,
  nativeImage,
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const IS_MAC = process.platform === 'darwin';
const DEFAULT_ORIGIN = (
  process.env.LYRIC_STAGE_URL || 'https://lyric-stage.ai.studio'
).replace(/\/stage\/?$/, '').replace(/\/+$/, '');

const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');
const DEFAULT_CONFIG = {
  stageUrl: `${DEFAULT_ORIGIN}/stage`,
  authUrl: `${DEFAULT_ORIGIN}/api/auth/login`,
  idleDurationSec: 300,
  exitOnMouseMove: true,
  mouseThresholdPx: 28,
  exitOnKeypress: true,
  exitOnClick: true,
  gracePeriodMs: 2000,
  onlyWhenPlaying: true,
  multiDisplay: true,
  launchAtLogin: true,
  preferredTheme: 'maroon-pink',
};

// Embedded 32x32 maroon/dusty-pink fallback tray icon (required on Windows)
const FALLBACK_TRAY_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAoElEQVR4nO3XQQ6AIAwEQA7+ww979hF+UhKPKNDdRVsTSDjSHSFYTakYa1rON2eZdxsT8DlAKXZs+zUlEBPYm8MB1gAG0gUwT4asaQLYbUXWVgFKOFKjC2DDrXUeAaPCLfUoAHr9KAAabkH8A8BuP3sM8QDuRxAG4H4NXV9EIxFyL3BrRipCbscKAlkT/5OsFYBeRxlQAyk1/H9MJsAbkAHwh2P8yVGx3AAAAABJRU5ErkJggg==';

// Prevent duplicate background tray instances (especially on Windows)
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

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
  if (IS_MAC) {
    return nativeImage.createEmpty();
  }
  const diskIcon = path.join(__dirname, 'tray.png');
  if (fs.existsSync(diskIcon)) {
    const img = nativeImage.createFromPath(diskIcon);
    if (!img.isEmpty()) return img;
  }
  return nativeImage.createFromDataURL(FALLBACK_TRAY_DATA_URL);
}

function renderErrorPage(title, detail) {
  const esc = (s) =>
    String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html>
  <head><meta charset="utf-8" /></head>
  <body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#1F0004;color:#AA8C96;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;padding:32px;text-align:center;">
    <main style="max-width:420px;">
      <h1 style="font-size:24px;margin:0 0 12px;">${esc(title)}</h1>
      <p style="font-size:14px;line-height:1.5;opacity:.9;margin:0;">${esc(detail)}</p>
    </main>
  </body>
</html>`)}`;
}

// Auto-resolve canonical APP_URL origin (prevents vanity-domain cookie mismatch)
async function resolveCanonicalOrigin() {
  try {
    const currentOrigin = new URL(config.stageUrl).origin;
    const resp = await fetch(`${currentOrigin}/api/auth/me`);
    if (resp.ok) {
      const data = await resp.json();
      const canonical =
        data.appOrigin || (data.callbackUrl ? new URL(data.callbackUrl).origin : null);
      if (canonical && canonical !== currentOrigin) {
        saveConfig({
          stageUrl: `${canonical}/stage`,
          authUrl: `${canonical}/api/auth/login`,
        });
        return canonical;
      }
    }
    return currentOrigin;
  } catch {
    return new URL(config.stageUrl).origin;
  }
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
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  loginWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    if (code === -3) return;
    console.error('[LyricStage] Login load failed:', code, desc, url);
    loginWindow?.loadURL(
      renderErrorPage(
        'Could not reach Lyric Stage',
        `Error ${code}: ${desc}. Make sure your URL (${url}) is accessible.`,
      ),
    );
  });

  loginWindow.webContents.on('did-navigate', (_e, url) => {
    if (url.includes('/stage')) {
      setTimeout(() => {
        if (loginWindow && !loginWindow.isDestroyed()) loginWindow.close();
      }, 900);
    }
  });

  loginWindow.loadURL(renderErrorPage('Opening Spotify…', 'Resolving Lyric Stage origin…'));
  const origin = await resolveCanonicalOrigin();
  if (loginWindow && !loginWindow.isDestroyed()) {
    loginWindow.loadURL(`${origin}/api/auth/login`);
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
    if (IS_MAC) {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
    win.once('ready-to-show', () => win.show());
    win.loadURL(
      `${config.stageUrl}?saver=1&theme=${encodeURIComponent(config.preferredTheme)}&primary=${
        idx === 0 ? 1 : 0
      }`,
    );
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
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    if (!cookieHeader) return true;
    const resp = await fetch(`${origin}/api/playback`, { headers: { Cookie: cookieHeader } });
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
      label: `Idle Timeout (${
        config.idleDurationSec > 0 ? Math.round(config.idleDurationSec / 60) + 'm' : 'Off'
      })`,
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

app.on('second-instance', () => {
  showScreenSaver();
});

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  loadConfig();
  await resolveCanonicalOrigin();

  // Allow webcam access inside Scan Image for the configured Lyric Stage origin
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'media' || permission === 'fullscreen') {
      try {
        const reqOrigin = new URL(webContents.getURL()).origin;
        const allowedOrigin = new URL(config.stageUrl).origin;
        callback(reqOrigin === allowedOrigin);
        return;
      } catch {
        callback(false);
        return;
      }
    }
    callback(false);
  });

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
