import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Monitor, SlidersHorizontal, Timer, X } from 'lucide-react';
import { formatCountdown, formatDurationCompact } from '../lib/idleDetector';
import { buildElectronFiles, buildSwiftSaverFiles } from '../lib/macWrapperTemplates';
import { STATIC_THEMES } from '../lib/themes';
import {
  MOUSE_THRESHOLDS,
  type MouseSensitivity,
  type ScreenSaverSettings,
  type ThemeId,
} from '../lib/types';

interface SettingsModalProps {
  open: boolean;
  initialTab?: 'screensaver' | 'macos';
  settings: ScreenSaverSettings;
  secondsRemaining: number;
  testCountdown: number | null;
  callbackUrl: string;
  onUpdateSettings: (next: ScreenSaverSettings) => void;
  onStartTestCountdown: () => void;
  onCancelTestCountdown: () => void;
  onClose: () => void;
}

const IDLE_PRESETS = [
  { label: '1 min', sec: 60 },
  { label: '5 min', sec: 300 },
  { label: '15 min', sec: 900 },
  { label: '30 min', sec: 1800 },
  { label: 'Off', sec: 0 },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'screensaver',
  settings,
  secondsRemaining,
  testCountdown,
  callbackUrl,
  onUpdateSettings,
  onStartTestCountdown,
  onCancelTestCountdown,
  onClose,
}) => {
  const [tab, setTab] = useState<'screensaver' | 'macos'>(initialTab);
  const [macFlavor, setMacFlavor] = useState<'electron' | 'swift'>('electron');
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const appOrigin = useMemo(() => {
    try {
      if (callbackUrl) return new URL(callbackUrl).origin;
    } catch {
      // Fallback below
    }
    return typeof window !== 'undefined'
      ? window.location.origin
      : 'https://your-lyric-stage-url.run.app';
  }, [callbackUrl]);

  const macFiles = useMemo(() => {
    return macFlavor === 'electron'
      ? buildElectronFiles(settings, appOrigin)
      : buildSwiftSaverFiles(settings, appOrigin);
  }, [macFlavor, settings, appOrigin]);

  const activeFile = macFiles[Math.min(activeFileIdx, macFiles.length - 1)] || macFiles[0];

  const exactMinutes = Math.floor(settings.idleDurationSec / 60);
  const exactSeconds = settings.idleDurationSec % 60;

  if (!open) return null;

  const setExactDuration = (mins: number, secs: number) => {
    const m = Math.max(0, Math.min(1440, Math.floor(Number.isFinite(mins) ? mins : 0)));
    const s = Math.max(0, Math.min(59, Math.floor(Number.isFinite(secs) ? secs : 0)));
    const total = m * 60 + s;
    onUpdateSettings({
      ...settings,
      idleDurationSec: total === 0 ? 0 : Math.max(10, total),
    });
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard API fallback ignored silently
    }
  };

  const handleDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const theme =
    settings.preferredTheme === 'album'
      ? STATIC_THEMES['maroon-pink']
      : STATIC_THEMES[settings.preferredTheme];

  return (
    <div
      data-stage-control="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 md:p-8"
      style={{ backgroundColor: `${theme.bg}F0`, color: theme.fg }}
      role="dialog"
      aria-modal="true"
      aria-label="Screen Saver Settings"
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col border"
        style={{ backgroundColor: theme.bg, borderColor: `${theme.fg}45` }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-6 py-5 border-b"
          style={{ borderColor: `${theme.fg}30` }}
        >
          <div className="flex items-center gap-6">
            <h2 className="font-display text-2xl md:text-3xl tracking-tight font-semibold">
              Screen Saver
            </h2>
            <div className="flex items-center gap-1" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'screensaver'}
                onClick={() => setTab('screensaver')}
                className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border"
                style={{
                  backgroundColor: tab === 'screensaver' ? theme.fg : 'transparent',
                  color: tab === 'screensaver' ? theme.bg : theme.fg,
                  borderColor: tab === 'screensaver' ? theme.fg : `${theme.fg}35`,
                }}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Idle &amp; Exit Rules
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'macos'}
                onClick={() => {
                  setTab('macos');
                  setActiveFileIdx(0);
                }}
                className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border"
                style={{
                  backgroundColor: tab === 'macos' ? theme.fg : 'transparent',
                  color: tab === 'macos' ? theme.bg : theme.fg,
                  borderColor: tab === 'macos' ? theme.fg : `${theme.fg}35`,
                }}
              >
                <Monitor className="w-3.5 h-3.5" />
                Desktop App (Mac / Win)
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 hover:opacity-75 transition-opacity cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto flat-scroll px-6 py-6">
          {tab === 'screensaver' ? (
            <div className="space-y-8">
              {/* Idle duration */}
              <section className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold tracking-tight">
                      Idle time before full-screen lyrics
                    </h3>
                    <p className="text-sm opacity-75 mt-1">
                      Set an exact duration or pick a preset. Applies to both the web timer and your exported macOS wrapper.
                    </p>
                  </div>
                  <div className="text-sm tabular-nums opacity-85">
                    {testCountdown !== null
                      ? `Launching in ${testCountdown}s`
                      : settings.idleDurationSec > 0
                        ? `Current timer: ${formatDurationCompact(settings.idleDurationSec)}`
                        : 'Timer disabled'}
                  </div>
                </div>

                {/* Preset buttons */}
                <div className="flex flex-wrap gap-2">
                  {IDLE_PRESETS.map((preset) => {
                    const active = settings.idleDurationSec === preset.sec;
                    return (
                      <button
                        key={preset.sec}
                        type="button"
                        onClick={() => onUpdateSettings({ ...settings, idleDurationSec: preset.sec })}
                        className="px-4 py-2 text-sm font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
                        style={{
                          backgroundColor: active ? theme.fg : 'transparent',
                          color: active ? theme.bg : theme.fg,
                          borderColor: active ? theme.fg : `${theme.fg}40`,
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                {/* Exact duration inputs */}
                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <label className="flex items-center gap-2 text-sm">
                    <span className="opacity-75">Exact minutes</span>
                    <input
                      type="number"
                      min={0}
                      max={1440}
                      value={exactMinutes}
                      onChange={(e) => setExactDuration(Number(e.target.value), exactSeconds)}
                      className="no-spinner w-20 px-3 py-1.5 text-sm tabular-nums bg-transparent border text-center"
                      style={{ borderColor: `${theme.fg}50` }}
                    />
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <span className="opacity-75">Seconds</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={exactSeconds}
                      onChange={(e) => setExactDuration(exactMinutes, Number(e.target.value))}
                      className="no-spinner w-20 px-3 py-1.5 text-sm tabular-nums bg-transparent border text-center"
                      style={{ borderColor: `${theme.fg}50` }}
                    />
                  </label>

                  <div className="ml-auto flex items-center gap-3">
                    {testCountdown !== null ? (
                      <button
                        type="button"
                        onClick={onCancelTestCountdown}
                        className="flex items-center gap-2 px-4 py-2 text-sm font-medium border cursor-pointer whitespace-nowrap shrink-0"
                        style={{ borderColor: theme.fg }}
                      >
                        Cancel ({testCountdown}s)
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onStartTestCountdown();
                          onClose();
                        }}
                        className="flex items-center gap-2 px-4 py-2 text-sm font-medium cursor-pointer whitespace-nowrap shrink-0"
                        style={{ backgroundColor: theme.fg, color: theme.bg }}
                      >
                        <Timer className="w-4 h-4" />
                        Test 5s countdown
                      </button>
                    )}
                  </div>
                </div>

                {settings.idleDurationSec > 0 && (
                  <p className="text-xs opacity-70 tabular-nums">
                    Active countdown pauses while this drawer is open. Next automatic launch in{' '}
                    {formatCountdown(secondsRemaining)}.
                  </p>
                )}
              </section>

              <hr style={{ borderColor: `${theme.fg}25` }} />

              {/* Exit behavior */}
              <section className="space-y-4">
                <div>
                  <h3 className="text-base font-semibold tracking-tight">Exit triggers</h3>
                  <p className="text-sm opacity-75 mt-1">
                    Choose how the full-screen lyrics view dismisses when you return to your laptop. Escape always exits.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <ToggleRow
                    label="Exit immediately on mouse movement"
                    description="Dismisses once cursor travels past sensitivity threshold"
                    checked={settings.exitOnMouseMove}
                    onChange={(v) => onUpdateSettings({ ...settings, exitOnMouseMove: v })}
                    theme={theme}
                  />
                  <ToggleRow
                    label="Exit immediately on keystroke"
                    description="Any non-control key returns you to the previous screen"
                    checked={settings.exitOnKeypress}
                    onChange={(v) => onUpdateSettings({ ...settings, exitOnKeypress: v })}
                    theme={theme}
                  />
                  <ToggleRow
                    label="Exit on click or trackpad tap"
                    description="Clicking outside stage controls dismisses the visualizer"
                    checked={settings.exitOnClick}
                    onChange={(v) => onUpdateSettings({ ...settings, exitOnClick: v })}
                    theme={theme}
                  />
                  <ToggleRow
                    label="Only launch while music is playing"
                    description="Prevents launching an empty screen when Spotify is paused"
                    checked={settings.onlyWhenPlaying}
                    onChange={(v) => onUpdateSettings({ ...settings, onlyWhenPlaying: v })}
                    theme={theme}
                  />
                  <ToggleRow
                    label="Enter browser full screen automatically"
                    description="Requests full screen when the idle timer fires"
                    checked={settings.autoFullscreen}
                    onChange={(v) => onUpdateSettings({ ...settings, autoFullscreen: v })}
                    theme={theme}
                  />
                  <ToggleRow
                    label="Start Mac daemon at login"
                    description="Pre-sets LaunchAgent auto-start in the macOS wrapper config"
                    checked={settings.launchAtLogin}
                    onChange={(v) => onUpdateSettings({ ...settings, launchAtLogin: v })}
                    theme={theme}
                  />
                </div>

                {/* Mouse sensitivity & grace period */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                  <div className="space-y-2">
                    <div className="text-sm font-medium">Mouse exit sensitivity</div>
                    <div className="flex gap-2">
                      {(['immediate', 'low', 'medium'] as MouseSensitivity[]).map((mode) => {
                        const active = settings.mouseSensitivity === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            disabled={!settings.exitOnMouseMove}
                            onClick={() => onUpdateSettings({ ...settings, mouseSensitivity: mode })}
                            className="flex-1 px-3 py-2 text-xs font-medium border transition-opacity cursor-pointer disabled:opacity-35"
                            style={{
                              backgroundColor: active ? theme.fg : 'transparent',
                              color: active ? theme.bg : theme.fg,
                              borderColor: active ? theme.fg : `${theme.fg}40`,
                            }}
                          >
                            {MOUSE_THRESHOLDS[mode].label} ({MOUSE_THRESHOLDS[mode].px}px)
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-xs opacity-70">{MOUSE_THRESHOLDS[settings.mouseSensitivity].desc}.</p>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium">Launch grace period</span>
                      <span className="tabular-nums opacity-80">
                        {(settings.gracePeriodMs / 1000).toFixed(1)}s
                      </span>
                    </div>
                    <div className="flex gap-2">
                      {[0, 1000, 2000, 3000].map((ms) => {
                        const active = settings.gracePeriodMs === ms;
                        return (
                          <button
                            key={ms}
                            type="button"
                            onClick={() => onUpdateSettings({ ...settings, gracePeriodMs: ms })}
                            className="flex-1 px-3 py-2 text-xs font-medium border cursor-pointer tabular-nums"
                            style={{
                              backgroundColor: active ? theme.fg : 'transparent',
                              color: active ? theme.bg : theme.fg,
                              borderColor: active ? theme.fg : `${theme.fg}40`,
                            }}
                          >
                            {ms === 0 ? 'None' : `${ms / 1000}s`}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-xs opacity-70">
                      Ignores trailing cursor motion immediately after the screen saver opens.
                    </p>
                  </div>
                </div>
              </section>

              <hr style={{ borderColor: `${theme.fg}25` }} />

              {/* Theme preference */}
              <section className="space-y-3">
                <h3 className="text-base font-semibold tracking-tight">Default stage palette</h3>
                <div className="flex flex-wrap gap-3">
                  {(
                    [
                      { id: 'maroon-pink', label: 'Maroon / Pink', bg: '#1F0004', fg: '#AA8C96' },
                      { id: 'ink-cream', label: 'Ink / Cream', bg: '#0E0E10', fg: '#F2ECE1' },
                      { id: 'navy-sky', label: 'Navy / Sky', bg: '#0A1628', fg: '#96C0E6' },
                      { id: 'album', label: 'Album Cover (4.5:1+)', bg: '#1A1118', fg: '#D9C8CE' },
                    ] as Array<{ id: ThemeId; label: string; bg: string; fg: string }>
                  ).map((item) => {
                    const active = settings.preferredTheme === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onUpdateSettings({ ...settings, preferredTheme: item.id })}
                        className="flex items-center gap-3 px-4 py-2 text-sm border cursor-pointer"
                        style={{
                          borderColor: active ? theme.fg : `${theme.fg}35`,
                          backgroundColor: active ? `${theme.fg}18` : 'transparent',
                        }}
                      >
                        <span
                          className="w-4 h-4 inline-block border"
                          style={{ backgroundColor: item.bg, borderColor: item.fg }}
                        />
                        <span className="whitespace-nowrap">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="space-y-2">
                <h3 className="text-base font-semibold tracking-tight">
                  Run Lyric Stage as a macOS or Windows screen saver
                </h3>
                <p className="text-sm opacity-80 leading-relaxed">
                  Every file below is pre-filled with your current settings (
                  {formatDurationCompact(settings.idleDurationSec)} idle ·{' '}
                  {settings.exitOnMouseMove ? `mouse exit ${MOUSE_THRESHOLDS[settings.mouseSensitivity].px}px` : 'mouse exit off'} ·{' '}
                  {settings.exitOnKeypress ? 'keystroke exit on' : 'keystroke exit off'}).
                  Download the ready-to-install macOS (<code className="font-mono text-xs">.dmg</code>) and Windows (<code className="font-mono text-xs">.exe</code>) apps below, or inspect/customize the source files.
                </p>
              </div>

              {/* Direct installer downloads for macOS & Windows */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <a
                  href="https://yashwa39.itch.io/lyric-stage"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-3 px-4 py-3.5 font-semibold text-sm transition-opacity hover:opacity-90"
                  style={{ backgroundColor: theme.fg, color: theme.bg }}
                >
                  <span className="flex flex-col">
                    <span>Download for macOS</span>
                    <span className="text-xs font-normal opacity-80">itch.io · Apple Silicon &amp; Intel folder .zip</span>
                  </span>
                  <Download className="w-4 h-4 shrink-0" />
                </a>
                <a
                  href="https://yashwa39.itch.io/lyric-stage"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-3 px-4 py-3.5 font-semibold text-sm border transition-opacity hover:opacity-85"
                  style={{ borderColor: theme.fg, color: theme.fg }}
                >
                  <span className="flex flex-col">
                    <span>Download for Windows</span>
                    <span className="text-xs font-normal opacity-75">itch.io · Windows 10 / 11 setup &amp; portable</span>
                  </span>
                  <Download className="w-4 h-4 shrink-0" />
                </a>
              </div>

              <div className="text-xs opacity-75 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>Builds are generated automatically via GitHub Actions and published to itch.io.</span>
                <a
                  href="https://github.com/yashwa39/lyric-stage/releases/latest"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 hover:opacity-100"
                >
                  GitHub Releases
                </a>
                <span>·</span>
                <a
                  href="https://github.com/yashwa39/lyric-stage/actions/workflows/build-desktop.yml"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 hover:opacity-100"
                >
                  View build status
                </a>
              </div>

              {/* Wrapper flavor switch */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMacFlavor('electron');
                    setActiveFileIdx(0);
                  }}
                  className="px-4 py-2 text-sm font-medium border cursor-pointer"
                  style={{
                    backgroundColor: macFlavor === 'electron' ? theme.fg : 'transparent',
                    color: macFlavor === 'electron' ? theme.bg : theme.fg,
                    borderColor: macFlavor === 'electron' ? theme.fg : `${theme.fg}40`,
                  }}
                >
                  Electron Desktop — Mac &amp; Windows (Recommended)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMacFlavor('swift');
                    setActiveFileIdx(0);
                  }}
                  className="px-4 py-2 text-sm font-medium border cursor-pointer"
                  style={{
                    backgroundColor: macFlavor === 'swift' ? theme.fg : 'transparent',
                    color: macFlavor === 'swift' ? theme.bg : theme.fg,
                    borderColor: macFlavor === 'swift' ? theme.fg : `${theme.fg}40`,
                  }}
                >
                  Native Swift .saver Bundle
                </button>
              </div>

              {/* Spotify redirect URI reminder */}
              <div
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border text-xs"
                style={{ borderColor: `${theme.fg}30` }}
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="opacity-70">Spotify OAuth Redirect URI</div>
                  <div className="font-mono break-all select-all">{callbackUrl}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy('callback', callbackUrl)}
                  className="flex items-center gap-1.5 px-3 py-1.5 border cursor-pointer whitespace-nowrap shrink-0"
                  style={{ borderColor: `${theme.fg}45` }}
                >
                  {copiedKey === 'callback' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'callback' ? 'Copied' : 'Copy URI'}
                </button>
              </div>

              {/* File tabs + viewer */}
              <div className="border" style={{ borderColor: `${theme.fg}35` }}>
                <div
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b"
                  style={{ borderColor: `${theme.fg}30` }}
                >
                  <div className="flex flex-wrap items-center gap-1">
                    {macFiles.map((file, idx) => (
                      <button
                        key={file.filename}
                        type="button"
                        onClick={() => setActiveFileIdx(idx)}
                        className="px-3 py-1 text-xs font-mono cursor-pointer border"
                        style={{
                          backgroundColor: activeFileIdx === idx ? theme.fg : 'transparent',
                          color: activeFileIdx === idx ? theme.bg : theme.fg,
                          borderColor: activeFileIdx === idx ? theme.fg : 'transparent',
                        }}
                      >
                        {file.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(activeFile.filename, activeFile.content)}
                      className="flex items-center gap-1.5 px-2.5 py-1 text-xs border cursor-pointer"
                      style={{ borderColor: `${theme.fg}40` }}
                    >
                      {copiedKey === activeFile.filename ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedKey === activeFile.filename ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownload(activeFile.filename, activeFile.content)}
                      className="flex items-center gap-1.5 px-2.5 py-1 text-xs cursor-pointer"
                      style={{ backgroundColor: theme.fg, color: theme.bg }}
                    >
                      <Download className="w-3 h-3" />
                      Download
                    </button>
                  </div>
                </div>
                <pre className="p-4 text-xs font-mono leading-relaxed overflow-auto max-h-64 flat-scroll">
                  <code>{activeFile.content}</code>
                </pre>
              </div>

              {/* Build steps */}
              <div className="space-y-2 text-sm opacity-85">
                <h4 className="font-semibold">
                  {macFlavor === 'electron' ? 'Quick installation (macOS .dmg & Windows .exe)' : 'Quick Mac installation (Xcode .saver)'}
                </h4>
                {macFlavor === 'electron' ? (
                  <ol className="list-decimal list-inside space-y-1 text-xs leading-relaxed opacity-85">
                    <li>Push to GitHub — the included <code className="font-mono">.github/workflows/build-desktop.yml</code> automatically builds and attaches real <strong>macOS .dmg</strong> and <strong>Windows .exe</strong> installers to GitHub Releases.</li>
                    <li>Or build locally inside <code className="font-mono">macos/electron</code>: run <code className="font-mono">npm install</code>, then <code className="font-mono">npm run dist:mac</code> (on Mac) or <code className="font-mono">npm run dist:win</code> (on Windows).</li>
                    <li>On macOS, download the <strong>Lyric-Stage-macOS-Folder</strong> <code className="font-mono">.zip</code>, unzip it, and run <strong>Install Lyric Stage.command</strong> (right-click &rarr; Open if prompted) so macOS won&apos;t flag it as damaged. On Windows, run <strong>Lyric Stage Setup.exe</strong> or the portable <strong>.exe</strong>.</li>
                    <li>Click the menu-bar <code className="font-mono">♪</code> (Mac) or system tray icon (Windows) &rarr; <strong>Connect Spotify</strong> and enable <strong>Start at Login</strong>.</li>
                  </ol>
                ) : (
                  <ol className="list-decimal list-inside space-y-1 text-xs leading-relaxed opacity-85">
                    <li>Open Xcode on your Mac and create a new macOS <strong>Screen Saver</strong> target named <strong>LyricStage</strong>.</li>
                    <li>Add <code className="font-mono">LyricStageView.swift</code>, <code className="font-mono">LyricStageConfigureSheet.swift</code>, and <code className="font-mono">Info.plist</code> from <code className="font-mono">macos/saver</code>.</li>
                    <li>Build (<code className="font-mono">Cmd+B</code>) and double-click the resulting <code className="font-mono">LyricStage.saver</code> bundle to install.</li>
                    <li>Enable it under <strong>System Settings &gt; Screen Saver</strong> and click <strong>Options</strong> to tweak idle rules.</li>
                  </ol>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  theme: { bg: string; fg: string };
}

const ToggleRow: React.FC<ToggleRowProps> = ({ label, description, checked, onChange, theme }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="flex items-start justify-between gap-4 p-4 border text-left cursor-pointer transition-colors"
    style={{
      borderColor: checked ? theme.fg : `${theme.fg}30`,
      backgroundColor: checked ? `${theme.fg}10` : 'transparent',
    }}
  >
    <div className="space-y-1">
      <div className="text-sm font-medium leading-tight">{label}</div>
      <div className="text-xs opacity-70 leading-snug">{description}</div>
    </div>
    <span
      className="mt-0.5 w-10 h-5 shrink-0 border flex items-center transition-all"
      style={{
        borderColor: theme.fg,
        backgroundColor: checked ? theme.fg : 'transparent',
        justifyContent: checked ? 'flex-end' : 'flex-start',
        padding: '2px',
      }}
    >
      <span
        className="w-3.5 h-3.5 block"
        style={{ backgroundColor: checked ? theme.bg : theme.fg }}
      />
    </span>
  </button>
);
