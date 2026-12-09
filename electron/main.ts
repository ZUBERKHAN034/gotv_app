import { app, BrowserWindow, components, dialog, ipcMain, Menu, session, webFrameMain, type MessageBoxOptions } from 'electron';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DesktopChannel, DesktopProgram, DesktopRuntime, JioPlayerAction, JioPlayerState, PlayerMetrics } from '../shared/contracts';
import { JioTVGoService } from './services/jiotv-go';
import { FreeEpgService } from './services/free-epg';
import { checkPremiumEntitlement } from './services/premium-entitlement';
import { EMBEDDED_PLAYER_CSS } from './embedded-player-style';

const SERVICE_ORIGIN = 'http://127.0.0.1:5001';
const JIO_CHANNEL_LOGO_ORIGIN = 'https://jiotv.catchup.cdn.jio.com/dare_images/images/';
const APP_ROOT = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..', '..');
const appDataDirectory = app.getPath('appData');
const userDataDirectory = process.env.GO_TV_PROFILE_DIR
  ? path.resolve(process.env.GO_TV_PROFILE_DIR)
  : path.join(appDataDirectory, 'dev.gotv.desktop');
app.setPath('userData', userDataDirectory);
const freeEpg = new FreeEpgService(path.join(app.getPath('userData'), 'free-guide'));
const hasSingleInstanceLock = app.requestSingleInstanceLock();
const isLicensePath = (url: string): boolean => {
  const pathname = new URL(url).pathname;
  return /\/live\/key\//.test(pathname) || pathname === '/drm';
};
let mainWindow: BrowserWindow | null = null;
let startupComplete = false;
const playerAudioPreferences = new Map<string, string[]>();
const playerFrames = new Map<string, Electron.WebFrameMain>();

function activePlayerFrame(channelId: string): Electron.WebFrameMain {
  const frame = playerFrames.get(channelId);
  if (!frame || frame.isDestroyed()) throw new Error('Player is still opening.');
  const url = new URL(frame.url);
  if (url.origin !== SERVICE_ORIGIN || !['mpd', 'play', 'player'].some((route) => url.pathname === `/${route}/${channelId}`)) throw new Error('Player is no longer active.');
  return frame;
}

function playerControlScript(action?: JioPlayerAction, value?: number | boolean | string): string {
  return `(() => {
    const action = ${JSON.stringify(action ?? '')};
    const value = ${JSON.stringify(value ?? null)};
    const video = document.querySelector('video');
    const flow = window.player;
    const shaka = video && video.ui && video.ui.getControls && video.ui.getControls().getPlayer();
    const hls = flow && flow.hls;
    if (video) {
      if (action === 'volume') { video.volume = value; if (value > 0) video.muted = false; }
      if (action === 'mute') video.muted = value;
      if (action === 'play') {
        const result = flow && flow.play ? flow.play() : video.play();
        if (result && result.catch) result.catch(() => {});
      }
      if (action === 'pause') { if (flow && flow.pause) flow.pause(); else video.pause(); }
      if (action === 'aspect') {
        document.documentElement.style.setProperty('--go-tv-object-fit', value);
        video.style.setProperty('object-fit', value, 'important');
      }
    }
    if (action === 'quality') {
      if (hls) hls.nextLevel = value;
      else if (shaka) {
        if (value === -1) shaka.configure({ abr: { enabled: true } });
        else {
          const tracks = shaka.getVariantTracks();
          const active = tracks.find((track) => track.active);
          const match = tracks.find((track) => track.height === value && track.language === (active && active.language)) || tracks.find((track) => track.height === value);
          if (match) { shaka.configure({ abr: { enabled: false } }); shaka.selectVariantTrack(match, true); }
        }
      }
    }
    if (action === 'audio') {
      window.__goTvManualAudio = true;
      if (hls) { if (flow.asel && flow.asel.set) flow.asel.set(value); else hls.audioTrack = value; }
      else if (shaka) {
        const tracks = shaka.getAudioTracks ? shaka.getAudioTracks() : shaka.getVariantTracks();
        const track = tracks[value];
        if (track) {
          if (shaka.getAudioTracks && shaka.selectAudioTrack) shaka.selectAudioTrack(track);
          else shaka.selectAudioLanguage(track.audioLanguage || track.language);
        }
      }
    }
    const qualities = hls ? hls.levels.map((level, index) => ({
      index, label: level.height ? level.height + 'p' : ((level.bitrate || 0) / 1e6).toFixed(1) + ' Mbps',
      bitrate: level.bitrate || 0, selected: !hls.autoLevelEnabled && hls.currentLevel === index
    })) : shaka ? Array.from(shaka.getVariantTracks().reduce((map, track) => {
      if (track.height && (!map.has(track.height) || track.active)) map.set(track.height, {
        index: track.height, label: track.height + 'p', bitrate: track.bandwidth || 0,
        selected: !shaka.getConfiguration().abr.enabled && !!track.active
      });
      return map;
    }, new Map()).values()) : [];
    const audios = hls ? hls.audioTracks.map((track, index) => ({
      index, label: track.name || track.lang || 'Track ' + (index + 1), language: track.lang || '', selected: hls.audioTrack === index
    })) : shaka ? Array.from((shaka.getAudioTracks ? shaka.getAudioTracks() : shaka.getVariantTracks()).reduce((map, track, index) => {
      const language = track.audioLanguage || track.language || '';
      const label = track.audioLabel || track.label || language || 'Track ' + (index + 1);
      const key = language + ':' + label;
      if (!map.has(key) || track.active) map.set(key, { index, label, language, selected: !!track.active });
      return map;
    }, new Map()).values()) : [];
    return { ready: !!video, paused: video ? video.paused : true, muted: video ? video.muted : false,
      volume: video ? video.volume : 1, autoQuality: hls ? hls.autoLevelEnabled : shaka ? shaka.getConfiguration().abr.enabled : true,
      qualities, audios };
  })()`;
}

type CdmState = {
  ready: boolean;
  status: unknown;
  error: string | null;
};

let cdmState: CdmState = { ready: false, status: null, error: null };
let isQuitting = false;
let recoveryPromise: Promise<void> | null = null;
let unhealthyChecks = 0;
const recoveryTimes: number[] = [];
const jioTVService = new JioTVGoService((message) => {
  mainWindow?.webContents.send('service-state', jioTVService.getStatus());
  recoverService(message, false);
});

function recoverService(message: string, stopManaged: boolean): void {
  if (isQuitting || recoveryPromise) return;
  const now = Date.now();
  while (recoveryTimes.length && now - recoveryTimes[0] > 120_000) recoveryTimes.shift();
  if (recoveryTimes.length >= 3) {
    dialog.showErrorBox('Jio TV Go unavailable', `The local service stopped repeatedly. ${message}`);
    app.quit();
    return;
  }
  recoveryTimes.push(now);
  recoveryPromise = (async () => {
    if (stopManaged) await jioTVService.stop();
    await new Promise<void>((resolve) => setTimeout(resolve, 750));
    if (isQuitting) return;
    await jioTVService.start();
    unhealthyChecks = 0;
    mainWindow?.webContents.send('service-state', jioTVService.getStatus());
  })().catch((error: unknown) => {
    if (isQuitting) return;
    const detail = error instanceof Error ? error.message : message;
    dialog.showErrorBox('Jio TV Go could not recover', detail);
    app.quit();
  }).finally(() => { recoveryPromise = null; });
}

function safeStatus(): unknown {
  try {
    const status = components.status();
    const widevineId = components.WIDEVINE_CDM_ID;
    const widevine = (status as Record<string, unknown>)[widevineId] as Record<string, unknown> | undefined;
    if (!widevine) return null;
    return {
      status: widevine.status,
      version: widevine.version,
      installedVersion: widevine.installedVersion,
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function installNetworkDiagnostics(): void {
  const ses = session.defaultSession;
  ses.webRequest.onCompleted({ urls: [`${SERVICE_ORIGIN}/*`] }, (details) => {
    if (details.method === 'POST' && isLicensePath(details.url)) {
      mainWindow?.webContents.send('license-result', {
        result: details.statusCode >= 200 && details.statusCode < 300 ? 'HTTP success' : `HTTP ${details.statusCode}`,
        statusCode: details.statusCode,
      });
    }
  });
  ses.webRequest.onErrorOccurred({ urls: [`${SERVICE_ORIGIN}/*`] }, (details) => {
    if (details.method === 'POST' && isLicensePath(details.url)) {
      mainWindow?.webContents.send('license-result', { result: 'Request failed', error: details.error });
    }
  });
}

function installSubframePolicy(): void {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    if (details.resourceType !== 'subFrame') return callback({});
    try { callback({ cancel: new URL(details.url).origin !== SERVICE_ORIGIN }); }
    catch { callback({ cancel: true }); }
  });
}

function audioSelectionScript(preferences: string[], travelxpHdSourceMapping: boolean): string {
  return `(() => new Promise((resolve) => {
    const preferred = ${JSON.stringify(preferences)};
    const travelxpHdSourceMapping = ${JSON.stringify(travelxpHdSourceMapping)};
    const aliases = { hi: ['hi', 'hin', 'hindi'], en: ['en', 'eng', 'english'], mr: ['mr', 'mar', 'marathi'], pa: ['pa', 'pan', 'pun', 'punjabi'], ur: ['ur', 'urd', 'urdu'], bn: ['bn', 'ben', 'bengali'], ml: ['ml', 'mal', 'malayalam'], ta: ['ta', 'tam', 'tamil'], te: ['te', 'tel', 'telugu'], gu: ['gu', 'guj', 'gujarati'], or: ['or', 'ori', 'odia', 'oriya'], bho: ['bho', 'bhojpuri'], kn: ['kn', 'kan', 'kannada'], as: ['as', 'asm', 'assamese'], ne: ['ne', 'nep', 'nepali'], fr: ['fr', 'fra', 'fre', 'french'] };
    const normalize = (value) => String(value || '').toLowerCase().split(/[-_]/)[0].replace(/[^a-z]/g, '');
    let attempts = 0;
    let playerRef = null;
    let lastRequest = '';
    let lastRequestAt = 0;
    let userSelectedAudio = false;
    let timer = 0;
    const finish = (result) => {
      if (timer) clearInterval(timer);
      if (playerRef && typeof playerRef.removeEventListener === 'function') {
        playerRef.removeEventListener('trackschanged', apply);
        playerRef.removeEventListener('audiotrackschanged', apply);
      }
      resolve(result);
    };
    const matches = (value, language) => {
      const normalized = normalize(value);
      return (aliases[language] || [language]).some((key) => normalized === key || normalized.startsWith(key));
    };
    // Keep the Jio player labels as supplied. Any menu click is user
    // intent, so stop the preferred-track watcher and let Shaka handle it.
    if (!window.__goTvAudioClickFix) {
      window.__goTvAudioClickFix = true;
      document.addEventListener('click', (event) => {
        const button = event.target && event.target.closest && event.target.closest('.shaka-audio-languages button');
        if (!button) return;
        userSelectedAudio = true;
        finish({ applied: true, manual: true, language: 'player-menu' });
      }, true);
    }
    const apply = () => {
      if (userSelectedAudio || window.__goTvManualAudio) return;
      const flow = window.player;
      const hls = flow && flow.hls;
      if (hls && hls.audioTracks && hls.audioTracks.length) {
        for (const language of preferred) {
          const tracks = hls.audioTracks;
          const byLanguage = tracks.findIndex((track) => matches(track.lang || track.language, language));
          const byName = tracks.findIndex((track) => matches(track.name, language));
          const selected = byLanguage >= 0 ? byLanguage : byName;
          if (selected < 0) continue;
          if (hls.audioTrack === selected) { finish({ applied: true, language, selected }); return; }
          if (lastRequest === language && Date.now() - lastRequestAt < 1_000) return;
          try {
            if (flow.asel && typeof flow.asel.set === 'function') flow.asel.set(selected);
            else hls.audioTrack = selected;
            lastRequest = language;
            lastRequestAt = Date.now();
            return;
          } catch { /* wait for Flowplayer's audio tracks to finish loading */ }
        }
        return;
      }
      const video = document.getElementById('jiotv_go_player');
      const player = video && video.ui && video.ui.getControls && video.ui.getControls().getPlayer();
      if (!player) return;
      if (player !== playerRef) {
        playerRef = player;
        if (typeof player.addEventListener === 'function') {
          player.addEventListener('trackschanged', apply);
          player.addEventListener('audiotrackschanged', apply);
        }
        if (preferred[0] && typeof player.configure === 'function') {
          try {
            const accepted = player.configure({ preferredAudioLanguage: preferred[0] });
            if (accepted === false) player.configure({ preferredAudio: [{ language: preferred[0], role: '', label: '', channelCount: 0, spatialAudio: false }] });
          } catch {
            try { player.configure({ preferredAudio: [{ language: preferred[0], role: '', label: '', channelCount: 0, spatialAudio: false }] }); } catch { /* track selection below remains authoritative */ }
          }
        }
      }
      const audioTracks = player.getAudioTracks ? player.getAudioTracks() : [];
      const variants = player.getVariantTracks ? player.getVariantTracks() : [];
      for (const language of preferred) {
        const audioTrack = audioTracks.find((candidate) => matches(candidate.language, language) || (!travelxpHdSourceMapping && matches(candidate.label, language)));
        const variant = variants.find((candidate) => matches(candidate.audioLanguage || candidate.language, language) || (!travelxpHdSourceMapping && matches(candidate.audioLabel, language)));
        const active = audioTrack ? audioTrack.active : variant && variant.active;
        if (active) { finish({ applied: true, language, selected: audioTrack && audioTrack.language || variant && (variant.audioLanguage || variant.language) || '' }); return; }
        if (!audioTrack && !variant) continue;
        if (lastRequest === language && Date.now() - lastRequestAt < 1_000) return;
        try {
          if (travelxpHdSourceMapping && typeof player.selectAudioLanguage === 'function') player.selectAudioLanguage(language);
          else if (audioTrack && typeof player.selectAudioTrack === 'function') player.selectAudioTrack(audioTrack);
          else if (typeof player.selectAudioLanguage === 'function') player.selectAudioLanguage((audioTrack && audioTrack.language) || variant.audioLanguage || variant.language);
          else if (variant && typeof player.selectVariantTrack === 'function') player.selectVariantTrack(variant, true, 0);
          lastRequest = language;
          lastRequestAt = Date.now();
          return;
        } catch { /* leave Shaka's own selected track intact */ }
      }
    };
    timer = setInterval(() => {
      apply();
      if (++attempts >= 240) finish({ applied: false });
    }, 250);
    apply();
  }))()`;
}

function playbackMonitorScript(channelId: string): string {
  return `(() => new Promise((resolve) => {
    let attempts = 0;
    let video = null;
    let observedVideo = null;
    let settled = false;
    const snapshot = (state) => {
      const quality = video && video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality() : null;
      const audioBytes = video && typeof video.webkitAudioDecodedByteCount === 'number' ? video.webkitAudioDecodedByteCount : null;
      return {
        channelId: ${JSON.stringify(channelId)}, state,
        readyState: video ? video.readyState : 0,
        width: video ? video.videoWidth : 0,
        height: video ? video.videoHeight : 0,
        decodedFrames: quality ? quality.totalVideoFrames : null,
        decodedAudioBytes: audioBytes,
        muted: !!(video && video.muted), volume: video ? video.volume : 0,
        mediaError: video && video.error ? video.error.code : null
      };
    };
    const finish = (state) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      resolve(snapshot(state));
    };
    const attach = () => {
      video = document.getElementById('jiotv_go_player');
      if (video) {
        if (video !== observedVideo) {
          observedVideo = video;
          video.addEventListener('playing', () => finish('playing'), { once: true });
          video.addEventListener('error', () => finish('error'), { once: true });
        }
        if (video.error) { finish('error'); return; }
        if (!video.paused && video.readyState >= 3) { finish('playing'); return; }
      }
      if (++attempts >= 240) finish('loading');
    };
    const timer = setInterval(attach, 250);
    attach();
  }))()`;
}

function createWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  const window = new BrowserWindow({
    title: 'GO TV',
    titleBarStyle: process.platform === 'darwin' ? 'hidden' : 'default',
    autoHideMenuBar: true,
    width: 1600,
    height: 1000,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#090b0f',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (process.platform !== 'darwin') window.setMenu(null);
  window.setMenuBarVisibility(false);
  mainWindow = window;
  window.once('ready-to-show', () => {
    if (mainWindow === window && !window.isDestroyed()) window.show();
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('did-frame-finish-load', (_event, isMainFrame, frameProcessId, frameRoutingId) => {
    if (isMainFrame) return;
    const frame = webFrameMain.fromId(frameProcessId, frameRoutingId);
    if (!frame || frame.isDestroyed()) return;
    try {
      const frameUrl = new URL(frame.url);
      const match = frameUrl.origin === SERVICE_ORIGIN && frameUrl.pathname.match(/^\/(?:mpd|play|player)\/(\d{1,8})\/?$/);
      if (!match) return;
      const channelId = match[1];
      playerFrames.set(channelId, frame);
      // Reapply after load so the native player stays hidden even if subframe
      // preload injection was skipped.
      void frame.executeJavaScript(`(() => {
        let style = document.getElementById('go-tv-embedded-style');
        if (!style) { style = document.createElement('style'); style.id = 'go-tv-embedded-style'; (document.head || document.documentElement).appendChild(style); }
        style.textContent = ${JSON.stringify(EMBEDDED_PLAYER_CSS)};
      })()`).catch(() => undefined);
      const preferences = playerAudioPreferences.get(channelId) ?? [];
      if (preferences.length) {
        void frame.executeJavaScript(audioSelectionScript(preferences, channelId === '164' || channelId === '562')).then((result) => {
          console.info('[player-audio]', channelId, result);
        }).catch((error: unknown) => {
          console.error('[player-audio] injection failed', channelId, error instanceof Error ? error.message : 'unknown error');
        });
      }
      void frame.executeJavaScript(playbackMonitorScript(channelId)).then((metrics) => {
        if (mainWindow && !mainWindow.isDestroyed() && metrics && typeof metrics === 'object') {
          mainWindow.webContents.send('player:metrics', metrics);
        }
      }).catch(() => undefined);
    } catch { /* the player frame may navigate again while it is being inspected */ }
  });
  window.webContents.on('will-navigate', (event, target) => {
    try {
      if (fileURLToPath(target) !== path.join(APP_ROOT, 'renderer', 'index.html')) event.preventDefault();
    } catch { event.preventDefault(); }
  });
  void window.loadFile(path.join(APP_ROOT, 'renderer', 'index.html'));
  window.on('closed', () => { if (mainWindow === window) mainWindow = null; });
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function appleScriptQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

async function uninstallPackagedApp(): Promise<void> {
  if (!app.isPackaged || process.platform !== 'darwin') return;
  const appBundle = path.resolve(process.execPath, '..', '..', '..');
  if (!appBundle.endsWith('.app') || appBundle === '/') return;
  const dataDirectory = app.getPath('userData');
  const options: MessageBoxOptions = {
    type: 'warning',
    buttons: ['Cancel', 'Uninstall'],
    defaultId: 0,
    cancelId: 0,
    title: 'Uninstall GO TV',
    message: 'Remove GO TV and its local data?',
    detail: 'This deletes the app bundle, Jio TV Go saved credentials, settings, cookies, and the local Widevine component cache. It cannot be undone.',
  };
  const choice = mainWindow
    ? await dialog.showMessageBox(mainWindow, options)
    : await dialog.showMessageBox(options);
  if (choice.response !== 1) return;

  await jioTVService.stop();
  const helperDirectory = await mkdtemp(path.join(os.tmpdir(), 'jiotv-desktop-uninstall-'));
  const helperPath = path.join(helperDirectory, 'uninstall.sh');
  const privilegedCommand = `/bin/rm -rf -- ${shellQuote(appBundle)} ${shellQuote(dataDirectory)}`;
  const appleScript = `do shell script ${appleScriptQuote(privilegedCommand)} with administrator privileges`;
  const script = [
    '#!/bin/sh',
    `trap ${shellQuote(`/bin/rm -rf -- ${helperDirectory}`)} EXIT`,
    `while kill -0 ${process.pid} 2>/dev/null; do sleep 1; done`,
    `if [ -w ${shellQuote(path.dirname(appBundle))} ] && [ -w ${shellQuote(path.dirname(dataDirectory))} ]; then`,
    `  ${privilegedCommand}`,
    'else',
    `  /usr/bin/osascript -e ${shellQuote(appleScript)}`,
    'fi',
    '',
  ].join('\n');
  await writeFile(helperPath, script, { mode: 0o700 });
  const helper = spawn('/bin/sh', [helperPath], { detached: true, stdio: 'ignore' });
  helper.unref();
  app.quit();
}

function installApplicationMenu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: process.platform === 'darwin' ? app.name : 'GO TV',
      submenu: [
        { role: 'about' },
        ...(process.platform === 'darwin' ? [
          { type: 'separator' as const },
          { label: 'Uninstall GO TV…', enabled: app.isPackaged, click: () => { void uninstallPackagedApp(); } },
          { type: 'separator' as const },
        ] : []),
        { role: 'quit' as const },
      ],
    },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [
      { role: 'reload' },
      { type: 'separator' },
      { label: 'Toggle Full Screen', accelerator: process.platform === 'darwin' ? 'Control+Command+F' : 'F11', role: 'togglefullscreen' },
    ] },
  ]));
}

function runtimeInfo(): DesktopRuntime {
  return {
  electron: process.versions.electron,
  chromium: process.versions.chrome,
  platform: process.platform,
  architecture: process.arch,
  serviceOrigin: SERVICE_ORIGIN,
  service: jioTVService.getStatus(),
  cdm: cdmState,
  };
}

function channelRows(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  for (const key of ['channels', 'result', 'data']) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
    if (record[key] && typeof record[key] === 'object') {
      const nested = channelRows(record[key]);
      if (nested.length) return nested;
    }
  }
  return [];
}

function firstValue(record: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key];
  return undefined;
}

function safeLogo(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return '';
  const logo = value.trim();
  // JioTV Go returns the official Jio asset filename, not a URL. Keep the
  // filename constrained to a single path segment before using Jio's CDN.
  if (/^[A-Za-z0-9_.-]+$/.test(logo)) return new URL(encodeURIComponent(logo), JIO_CHANNEL_LOGO_ORIGIN).href;
  try {
    const url = new URL(logo);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

function safeProgrammePoster(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  // JioTV Go's poster proxy accepts exactly a date and a filename.
  const match = value.match(/^([A-Za-z0-9_-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!match || match[2] === '.' || match[2] === '..') return undefined;
  return `${SERVICE_ORIGIN}/jtvposter/${match[1]}/${match[2]}`;
}

function epochMilliseconds(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return number < 1e11 ? number * 1000 : number;
}

ipcMain.handle('desktop:runtime', runtimeInfo);
function trustedMainFrame(event: Electron.IpcMainInvokeEvent): boolean {
  return !!mainWindow && event.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame;
}
ipcMain.handle('country:detect', async (event): Promise<string | null> => {
  if (!trustedMainFrame(event)) throw new Error('Untrusted country request');
  let token = process.env.GO_TV_IPINFO_TOKEN || '';
  if (!token) {
    try { token = (await readFile(path.join(userDataDirectory, 'ipinfo-token'), 'utf8')).trim(); }
    catch { /* use the build token when no local override is configured */ }
  }
  if (!token && app.isPackaged) {
    try { token = (await readFile(path.join(process.resourcesPath, 'ipinfo-token'), 'utf8')).trim(); }
    catch { return null; }
  }
  if (!/^[a-z0-9]{8,128}$/i.test(token)) return null;
  try {
    const response = await fetch('https://api.ipinfo.io/lite/me', {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    const code = (data as { country_code?: unknown })?.country_code;
    return typeof code === 'string' && /^[A-Z]{2}$/.test(code) ? code.toLowerCase() : null;
  } catch { return null; }
});
ipcMain.handle('free-guide:status', (event) => {
  if (!trustedMainFrame(event)) throw new Error('Untrusted guide request');
  return freeEpg.status();
});
ipcMain.handle('free-guide:refresh', (event, catalogIds: unknown) => {
  if (!trustedMainFrame(event)) throw new Error('Untrusted guide request');
  return freeEpg.refresh(catalogIds);
});
ipcMain.handle('free-guide:add-url', (event, url: unknown) => {
  if (!trustedMainFrame(event) || typeof url !== 'string') throw new Error('Invalid guide request');
  return freeEpg.addUrl(url);
});
ipcMain.handle('free-guide:choose-file', async (event) => {
  if (!trustedMainFrame(event) || !mainWindow) throw new Error('Untrusted guide request');
  const result = await dialog.showOpenDialog(mainWindow, { title: 'Choose XMLTV guide', properties: ['openFile'], filters: [{ name: 'XMLTV', extensions: ['xml', 'gz'] }] });
  if (result.canceled || !result.filePaths[0]) return null;
  return freeEpg.addFile(result.filePaths[0]);
});
ipcMain.handle('free-guide:remove', (event, id: unknown) => {
  if (!trustedMainFrame(event) || typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) throw new Error('Invalid guide request');
  return freeEpg.remove(id);
});
ipcMain.handle('free-guide:programmes', (event, tvgId: unknown, catalogIds: unknown, offset: unknown): Promise<DesktopProgram[]> => {
  if (!trustedMainFrame(event) || typeof tvgId !== 'string') throw new Error('Invalid guide request');
  return freeEpg.programmes(tvgId, catalogIds, offset === undefined ? 0 : Number(offset));
});
ipcMain.on('player:metrics', (event, value: unknown) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  if (!event.senderFrame) return;
  try {
    if (new URL(event.senderFrame.url).origin !== SERVICE_ORIGIN) return;
  } catch { return; }
  if (!value || typeof value !== 'object') return;
  const raw = value as Record<string, unknown>;
  if (typeof raw.channelId !== 'string' || !/^\d{1,8}$/.test(raw.channelId)) return;
  const states: PlayerMetrics['state'][] = ['loading', 'playing', 'paused', 'ended', 'error'];
  if (!states.includes(raw.state as PlayerMetrics['state'])) return;
  const safe: PlayerMetrics = {
    channelId: raw.channelId,
    state: raw.state as PlayerMetrics['state'],
    readyState: Number.isInteger(raw.readyState) ? Math.max(0, Math.min(4, Number(raw.readyState))) : 0,
    width: Number.isInteger(raw.width) ? Math.max(0, Math.min(16384, Number(raw.width))) : 0,
    height: Number.isInteger(raw.height) ? Math.max(0, Math.min(16384, Number(raw.height))) : 0,
    decodedFrames: Number.isFinite(raw.decodedFrames) ? Math.max(0, Number(raw.decodedFrames)) : null,
    decodedAudioBytes: Number.isFinite(raw.decodedAudioBytes) ? Math.max(0, Number(raw.decodedAudioBytes)) : null,
    muted: raw.muted === true,
    volume: Number.isFinite(raw.volume) ? Math.max(0, Math.min(1, Number(raw.volume))) : 0,
    mediaError: Number.isInteger(raw.mediaError) && raw.mediaError !== 0 ? Number(raw.mediaError) : null,
  };
  mainWindow.webContents.send('player:metrics', safe);
});
ipcMain.handle('provider:channels', async (): Promise<DesktopChannel[]> => {
  const response = await fetch(`${SERVICE_ORIGIN}/channels`, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`Jio TV Go channel request failed (HTTP ${response.status})`);
  const rows = channelRows(await response.json());
  return rows.flatMap((value, index) => {
    if (!value || typeof value !== 'object') return [];
    const raw = value as Record<string, unknown>;
    const id = firstValue(raw, ['channel_id', 'channelId', 'id']);
    const name = firstValue(raw, ['channel_name', 'channelName', 'name']);
    if (id === undefined || name === undefined || raw.isHidden === true || raw.hidden === true) return [];
    const numericId = Number(id);
    if (!Number.isSafeInteger(numericId) || numericId < 0) return [];
    return [{
      id: String(numericId),
      name: String(name).slice(0, 120),
      order: Number(firstValue(raw, ['channel_order', 'order'])) || index,
      languageId: Number(firstValue(raw, ['channelLanguageId', 'language_id', 'lang_id'])) || 0,
      genreId: Number(firstValue(raw, ['channelCategoryId', 'category_id', 'genre_id'])) || 0,
      hd: Boolean(firstValue(raw, ['isHD', 'is_hd', 'hd'])),
      logo: safeLogo(firstValue(raw, ['logoUrl', 'logo_url', 'logo'])),
      premium: Boolean(firstValue(raw, ['is_premium', 'requiresSubscription', 'premium'])),
    }];
  });
});
ipcMain.handle('provider:epg', async (event, channelId: unknown, offset: unknown): Promise<DesktopProgram[]> => {
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== event.sender.mainFrame) {
    throw new Error('Guide requests are only available to the GO TV window.');
  }
  if (typeof channelId !== 'string' || !/^\d{1,8}$/.test(channelId)) throw new Error('Invalid channel identifier');
  if (!Number.isInteger(offset) || Number(offset) < -1 || Number(offset) > 6) throw new Error('Invalid guide day');
  const response = await fetch(`${SERVICE_ORIGIN}/epg/${channelId}/${offset}`, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`Jio TV Go guide request failed (HTTP ${response.status})`);
  const body: unknown = await response.json();
  const rows = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>).epg : undefined;
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 300).flatMap((value, index): DesktopProgram[] => {
    if (!value || typeof value !== 'object') return [];
    const raw = value as Record<string, unknown>;
    const start = epochMilliseconds(raw.startEpoch);
    const end = epochMilliseconds(raw.endEpoch);
    if (!start || end <= start) return [];
    const poster = safeProgrammePoster(raw.episodePoster) ?? safeProgrammePoster(raw.episodeThumbnail);
    return [{
      srno: Number.isSafeInteger(Number(raw.srno)) ? Number(raw.srno) : index,
      title: typeof raw.showname === 'string' ? raw.showname.slice(0, 200) : '',
      showtime: typeof raw.showtime === 'string' ? raw.showtime.slice(0, 40) : '',
      start,
      end,
      desc: typeof raw.description === 'string' ? raw.description.slice(0, 3000) : '',
      ...(poster ? { poster } : {}),
    }];
  }).sort((a, b) => a.start - b.start);
});
ipcMain.handle('provider:premium-entitlement', (event, channelId: unknown) => {
  if (!trustedMainFrame(event) || typeof channelId !== 'string') throw new Error('Invalid entitlement request');
  return checkPremiumEntitlement(channelId, SERVICE_ORIGIN);
});
ipcMain.handle('provider:player-url', (event, channelId: unknown, preferredAudioLanguages: unknown) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== event.sender.mainFrame) {
    throw new Error('Player URL requests are only available to the GO TV window.');
  }
  if (typeof channelId !== 'string' || !/^\d{1,8}$/.test(channelId)) throw new Error('Invalid channel identifier');
  const languages = Array.isArray(preferredAudioLanguages)
    ? preferredAudioLanguages.filter((value): value is string => typeof value === 'string' && /^[a-z]{2,3}$/i.test(value)).map((value) => value.toLowerCase()).slice(0, 16)
    : [];
  playerAudioPreferences.set(channelId, Array.from(new Set(languages)));
  // The standalone player route avoids embedding JioTV Go's full web interface.
  return `${SERVICE_ORIGIN}/mpd/${channelId}`;
});
ipcMain.handle('provider:player-state', async (event, channelId: unknown): Promise<JioPlayerState> => {
  if (!trustedMainFrame(event) || typeof channelId !== 'string' || !/^\d{1,8}$/.test(channelId)) throw new Error('Invalid player request');
  return activePlayerFrame(channelId).executeJavaScript(playerControlScript()) as Promise<JioPlayerState>;
});
ipcMain.handle('provider:player-control', async (event, channelId: unknown, action: unknown, value: unknown): Promise<JioPlayerState> => {
  if (!trustedMainFrame(event) || typeof channelId !== 'string' || !/^\d{1,8}$/.test(channelId)) throw new Error('Invalid player request');
  if (!['play', 'pause', 'volume', 'mute', 'quality', 'audio', 'aspect'].includes(String(action))) throw new Error('Invalid player action');
  if (action === 'volume' && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)) throw new Error('Invalid volume');
  if (action === 'mute' && typeof value !== 'boolean') throw new Error('Invalid mute state');
  if ((action === 'quality' || action === 'audio') && (typeof value !== 'number' || !Number.isSafeInteger(value) || value < -1 || value > 4320)) throw new Error('Invalid track');
  if (action === 'aspect' && !['contain', 'cover'].includes(String(value))) throw new Error('Invalid aspect');
  return activePlayerFrame(channelId).executeJavaScript(playerControlScript(action as JioPlayerAction, value as number | boolean | string)) as Promise<JioPlayerState>;
});
ipcMain.handle('desktop:jio-send-otp', async (_event, phoneNumber: unknown) => {
  if (typeof phoneNumber !== 'string' || !/^\d{10}$/.test(phoneNumber)) throw new Error('Enter a valid 10-digit Jio mobile number.');
  const response = await fetch(`${SERVICE_ORIGIN}/login/sendOTP`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ number: `+91${phoneNumber}` }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error('Could not send the sign-in code. Check the number and try again.');
  const result: unknown = await response.json().catch(() => null);
  return !!result && typeof result === 'object' && (result as Record<string, unknown>).status === true;
});
ipcMain.handle('desktop:jio-verify-otp', async (_event, phoneNumber: unknown, otp: unknown) => {
  if (typeof phoneNumber !== 'string' || !/^\d{10}$/.test(phoneNumber)) throw new Error('Enter a valid 10-digit Jio mobile number.');
  if (typeof otp !== 'string' || !/^\d{4,8}$/.test(otp)) throw new Error('Enter the code from your SMS.');
  const response = await fetch(`${SERVICE_ORIGIN}/login/verifyOTP`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ number: `+91${phoneNumber}`, otp }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) return { ok: false, message: 'Could not verify the code. Try again.' };
  const result: unknown = await response.json().catch(() => null);
  const ok = !!result && typeof result === 'object' && (result as Record<string, unknown>).status === 'success';
  return { ok, message: ok ? '' : 'That code is invalid or expired. Try again.' };
});
ipcMain.handle('desktop:jio-logout', async () => {
  const response = await fetch(`${SERVICE_ORIGIN}/logout`, { redirect: 'manual', signal: AbortSignal.timeout(12_000) });
  if (!response.ok && (response.status < 300 || response.status >= 400)) throw new Error('Could not disconnect the account. Try again.');
});

ipcMain.handle('desktop:toggle-fullscreen', () => {
  if (!mainWindow) return false;
  const next = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(next);
  return next;
});
ipcMain.handle('desktop:set-fullscreen', (event, enabled: unknown) => {
  if (!trustedMainFrame(event) || typeof enabled !== 'boolean') throw new Error('Invalid full-screen request');
  if (!mainWindow) return false;
  mainWindow.setFullScreen(enabled);
  return enabled;
});

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) { app.quit(); return; }
  try {
    installApplicationMenu();
    await jioTVService.start();
    let finishCdm!: () => void;
    let cdmFinished = false;
    const cdmSettled = new Promise<void>((resolve) => { finishCdm = resolve; });
    void components.whenReady().then(() => {
      cdmFinished = true;
      cdmState = { ready: true, status: safeStatus(), error: null };
      mainWindow?.webContents.send('cdm-state', cdmState);
      finishCdm();
    }).catch((error: unknown) => {
      cdmFinished = true;
      cdmState = {
        ready: false,
        status: safeStatus(),
        error: error instanceof Error ? error.message : String(error),
      };
      mainWindow?.webContents.send('cdm-state', cdmState);
      finishCdm();
    });
    cdmState = { ready: false, status: safeStatus(), error: 'CDM component installation is still in progress' };
    await Promise.race([cdmSettled, new Promise<void>((resolve) => setTimeout(resolve, 90_000))]);
    if (!cdmFinished) {
      cdmState = { ready: false, status: safeStatus(), error: 'Timed out waiting for the CDM component updater' };
    }
    installNetworkDiagnostics();
    installSubframePolicy();
    startupComplete = true;
    createWindow();
    const healthPoll = setInterval(() => {
      if (isQuitting || recoveryPromise) return;
      void jioTVService.checkHealth().then((healthy) => {
        mainWindow?.webContents.send('service-state', jioTVService.getStatus());
        if (healthy) { unhealthyChecks = 0; return; }
        if (++unhealthyChecks < 3) return;
        unhealthyChecks = 0;
        recoverService('The local service stopped responding.', jioTVService.getStatus().ownership === 'app');
      });
    }, 5_000);
    healthPoll.unref();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!isQuitting) {
      dialog.showErrorBox('Jio TV Go unavailable', message);
      app.quit();
    }
  }
});

app.on('second-instance', () => {
  const window = mainWindow;
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (startupComplete && BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.on('before-quit', (event) => {
  mainWindow = null;
  if (isQuitting) return;
  isQuitting = true;
  if (!jioTVService.hasManagedProcess() && !recoveryPromise) return;
  event.preventDefault();
  void jioTVService.shutdown().finally(() => app.quit());
});
