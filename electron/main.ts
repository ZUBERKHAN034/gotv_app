import { PreparedPlayer } from './services/prepared-player';
import { app, BrowserWindow, components, dialog, ipcMain, Menu, screen, session, webFrameMain, WebContentsView, type MenuItemConstructorOptions, type MessageBoxOptions } from 'electron';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DesktopChannel, DesktopProgram, DesktopRuntime, JioPlayerAction, JioPlayerState, LaunchFrame, PictureInPictureAction, PictureInPictureResult, PictureInPictureSource, PlayerMediaDetails, PlayerMetrics } from '../shared/contracts';
import { JioTVGoService } from './services/jiotv-go';
import { FreeEpgService } from './services/free-epg';
import { createEntitlementChecker } from './services/premium-entitlement';
import { EMBEDDED_PLAYER_CSS } from './embedded-player-style';

const SERVICE_ORIGIN = 'http://127.0.0.1:5001';
const entitlementChecker = createEntitlementChecker(SERVICE_ORIGIN);
const JIO_CHANNEL_LOGO_ORIGIN = 'https://jiotv.catchup.cdn.jio.com/dare_images/images/';
const APP_ROOT = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..', '..');
const appDataDirectory = app.getPath('appData');
// Fresh-start packages get an isolated, persistent profile without erasing existing data.
const freshStartId: unknown = app.isPackaged
  ? JSON.parse(readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8')).goTvFreshStartId
  : undefined;
const profileName = typeof freshStartId === 'string' && /^[a-z0-9-]{1,80}$/.test(freshStartId)
  ? `dev.gotv.desktop.fresh-${freshStartId}` : 'dev.gotv.desktop';
const userDataDirectory = process.env.GO_TV_PROFILE_DIR
  ? path.resolve(process.env.GO_TV_PROFILE_DIR)
  : path.join(appDataDirectory, profileName);
app.setPath('userData', userDataDirectory);
const freeEpg = new FreeEpgService(path.join(app.getPath('userData'), 'free-guide'));
const hasSingleInstanceLock = app.requestSingleInstanceLock();
const isLicensePath = (url: string): boolean => {
  const pathname = new URL(url).pathname;
  return /\/live\/key\//.test(pathname) || pathname === '/drm';
};
let mainWindow: BrowserWindow | null = null;
// App-level fullscreen survives player aspect changes and player teardown.
let windowsImmersive = process.platform === 'win32';
let playerView: WebContentsView | null = null;
let startupComplete = false;
const playerAudioPreferences = new Map<string, string[]>();
const playerFrames = new Map<string, Electron.WebFrameMain>();
let pictureInPictureBusy = false;
let pictureInPictureOwner: { source: PictureInPictureSource; channelId?: string } | null = null;
let jioMiniWindow: BrowserWindow | null = null;
let jioMiniChannelId: string | null = null;
let freeMiniWindow: BrowserWindow | null = null;
let freeMiniStreamUrl: string | null = null;
let warmPiPTimer: NodeJS.Timeout | null = null;
let pipReturning = false;
let pipReturnRequestId = 0;
let activationReturnTimer: NodeJS.Timeout | null = null;
let pipBrowsingMain = false;
let quitConfirmationPending = false;
let quitConfirmed = false;

async function confirmQuit(): Promise<void> {
  const window = mainWindow;
  if (!window || window.isDestroyed()) { app.quit(); return; }
  if (quitConfirmationPending) return;
  quitConfirmationPending = true;
  try {
    const { response } = await dialog.showMessageBox(window, {
      type: 'question', buttons: ['Cancel', 'Quit'], defaultId: 0, cancelId: 0,
      title: 'Quit GO TV?', message: 'Quit GO TV?', detail: 'Any playing stream will stop.',
    });
    if (response === 1 && !window.isDestroyed()) {
      quitConfirmed = true;
      app.quit();
    }
  } finally {
    quitConfirmationPending = false;
  }
}

function scheduleActivatedPlayerReturn(): void {
  if (activationReturnTimer) clearTimeout(activationReturnTimer);
  if (!activePiPWindow()) return;
  activationReturnTimer = setTimeout(() => {
    activationReturnTimer = null;
    const main = mainWindow;
    const mini = activePiPWindow();
    if (!pipBrowsingMain && main && !main.isDestroyed() && main.isVisible() && !main.isMinimized() && mini && !mini.isDestroyed()) {
      void returnFromPiP(mini);
    }
  }, 900);
  activationReturnTimer.unref();
}

function clearWarmPiPTimer(): void {
  if (warmPiPTimer) clearTimeout(warmPiPTimer);
  warmPiPTimer = null;
}

function keepPiPVisibleAcrossSpaces(): void {
  if (process.platform !== 'darwin') return;
  setTimeout(() => {
    const mini = activePiPWindow();
    if (mini && !mini.isDestroyed() && !pipReturning) mini.showInactive();
  }, 150).unref();
}

function parkPiPWindow(mini: BrowserWindow, source: PictureInPictureSource, channelId?: string): void {
  if (mini.isDestroyed()) return;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.setAudioMuted(false);
  mini.webContents.setAudioMuted(true);
  mini.hide();
  pictureInPictureOwner = null;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('player:picture-in-picture-closed', { source, channelId });
  clearWarmPiPTimer();
  warmPiPTimer = setTimeout(() => {
    warmPiPTimer = null;
    if (!mini.isDestroyed() && !mini.isVisible()) mini.close();
  }, 120_000);
  warmPiPTimer.unref();
}

function createPiPWindow(): BrowserWindow {
  const displayId = screen.getDisplayMatching(mainWindow!.getBounds()).id;
  const mini = new BrowserWindow({
    title: 'GO TV', width: 480, height: 300, minWidth: 320, minHeight: 200,
    frame: false, fullscreenable: false, maximizable: false,
    ...(process.platform === 'darwin' ? { type: 'panel' as const, acceptFirstMouse: true } : {}),
    alwaysOnTop: true, skipTaskbar: process.platform === 'win32', autoHideMenuBar: true, show: false,
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'pip-preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false,
    },
  });
  mini.setAspectRatio(16 / 9);
  mini.on('enter-full-screen', () => {
    if (!mini.isDestroyed()) mini.setFullScreen(false);
  });
  mini.webContents.on('enter-html-full-screen', () => {
    if (!mini.isDestroyed()) void mini.webContents.executeJavaScript('document.exitFullscreen()').catch(() => {});
  });
  mini.setAlwaysOnTop(true, process.platform === 'darwin' ? 'floating' : 'normal');
  if (process.platform === 'darwin') mini.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  else if (process.platform === 'linux') mini.setVisibleOnAllWorkspaces(true);
  mini.setMovable(true);
  const placeAtBottomRight = (): void => {
    if (mini.isDestroyed()) return;
    const display = screen.getAllDisplays().find((item) => item.id === displayId) ?? screen.getPrimaryDisplay();
    const area = display.workArea;
    const [width, height] = mini.getSize();
    const x = area.x + Math.max(0, area.width - width - 20);
    const y = area.y + Math.max(0, area.height - height - 20);
    mini.setPosition(x, y);
  };
  const keepOnScreen = (): void => {
    if (mini.isDestroyed()) return;
    const bounds = mini.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    const x = Math.max(area.x, Math.min(bounds.x, area.x + Math.max(0, area.width - bounds.width)));
    const y = Math.max(area.y, Math.min(bounds.y, area.y + Math.max(0, area.height - bounds.height)));
    if (x !== bounds.x || y !== bounds.y) mini.setPosition(x, y);
  };
  let snapTimer: NodeJS.Timeout | null = null;
  let snapping = false;
  let recentMoves: Array<{ x: number; y: number; time: number }> = [];
  const snapToCorner = (): void => {
    snapTimer = null;
    if (mini.isDestroyed() || !mini.isVisible()) return;
    const bounds = mini.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    const first = recentMoves[0];
    const last = recentMoves[recentMoves.length - 1];
    const elapsed = first && last ? Math.max(1, last.time - first.time) : 1;
    // A short projection lets a quick flick reach the intended corner even
    // when the pointer is released before the window crosses the midpoint.
    const projectedX = bounds.x + bounds.width / 2 + (first && last ? (last.x - first.x) / elapsed * 180 : 0);
    const projectedY = bounds.y + bounds.height / 2 + (first && last ? (last.y - first.y) / elapsed * 180 : 0);
    const x = projectedX < area.x + area.width / 2 ? area.x + 20 : area.x + area.width - bounds.width - 20;
    const y = projectedY < area.y + area.height / 2 ? area.y + 20 : area.y + area.height - bounds.height - 20;
    recentMoves = [];
    if (Math.abs(x - bounds.x) < 2 && Math.abs(y - bounds.y) < 2) return;
    snapping = true;
    mini.setBounds({ x, y }, process.platform === 'darwin');
    setTimeout(() => { snapping = false; }, process.platform === 'darwin' ? 350 : 0).unref();
  };
  const onMove = (): void => {
    if (snapping || mini.isDestroyed() || !mini.isVisible()) return;
    const bounds = mini.getBounds();
    const now = Date.now();
    recentMoves.push({ x: bounds.x, y: bounds.y, time: now });
    recentMoves = recentMoves.filter((move) => now - move.time <= 160);
    if (snapTimer) clearTimeout(snapTimer);
    snapTimer = setTimeout(snapToCorner, 180);
    snapTimer.unref();
  };
  mini.on('move', onMove);
  mini.on('resize', keepOnScreen);
  mini.on('blur', keepPiPVisibleAcrossSpaces);
  let pointerInside = false;
  const hoverTimer = setInterval(() => {
    if (mini.isDestroyed()) return;
    const tracking = mini.isVisible() && activePiPWindow() === mini && playerView && !playerView.webContents.isDestroyed();
    const bounds = mini.getBounds();
    const cursor = screen.getCursorScreenPoint();
    const inside = !!tracking && cursor.x >= bounds.x && cursor.x < bounds.x + bounds.width
      && cursor.y >= bounds.y && cursor.y < bounds.y + bounds.height;
    if (inside !== pointerInside) {
      pointerInside = inside;
      if (playerView && !playerView.webContents.isDestroyed()) playerView.webContents.send('player:pip-hover', inside);
    }
  }, 75);
  hoverTimer.unref();
  screen.on('display-metrics-changed', keepOnScreen);
  screen.on('display-removed', keepOnScreen);
  mini.on('closed', () => {
    if (snapTimer) clearTimeout(snapTimer);
    clearInterval(hoverTimer);
    screen.removeListener('display-metrics-changed', keepOnScreen);
    screen.removeListener('display-removed', keepOnScreen);
  });
  mini.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mini.webContents.on('will-navigate', (event) => event.preventDefault());
  mini.webContents.on('page-title-updated', (event) => { event.preventDefault(); mini.setTitle('GO TV'); });
  placeAtBottomRight();
  return mini;
}

function sizePlayerView(): void {
  if (!playerView || !mainWindow || mainWindow.isDestroyed() || pictureInPictureOwner) return;
  const [width, height] = mainWindow.getContentSize();
  playerView.setBounds({ x: 0, y: 0, width, height });
}

let playbackStatus: { channelId: string; playing: boolean } | null = null;
function closePlayerView(): void {
  playbackStatus = null;
  const view = playerView;
  if (!view) return;
  playerView = null;
  pipBrowsingMain = false;
  const mini = activePiPWindow();
  pictureInPictureOwner = null;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.contentView.removeChildView(view);
  if (mini && !mini.isDestroyed()) {
    mini.contentView.removeChildView(view);
    mini.close();
  }
  if (!view.webContents.isDestroyed()) view.webContents.close();
  playerFrames.clear();
  freeMiniWindow = null;
  jioMiniWindow = null;
  scheduleWindowsPlayer();
}

function createPlayerRenderer(): { view: WebContentsView; ready: Promise<void> } {
  const view = new WebContentsView({ webPreferences: {
    preload: path.join(__dirname, 'preload.js'), contextIsolation: true,
    nodeIntegration: false, sandbox: true, backgroundThrottling: false,
  } });
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  installWindowsFullscreenKey(view.webContents);
  view.webContents.on('did-frame-finish-load', inspectPlayerFrame);
  view.webContents.on('will-navigate', (event, target) => {
    try { if (fileURLToPath(target) !== path.join(APP_ROOT, 'renderer', 'index.html')) event.preventDefault(); }
    catch { event.preventDefault(); }
  });
  const ready = view.webContents.loadFile(path.join(APP_ROOT, 'renderer', 'index.html'), { query: { playerView: '1' } });
  return { view, ready };
}

const windowsPlayer = new PreparedPlayer(createPlayerRenderer, view => {
  if (!view.webContents.isDestroyed()) view.webContents.close();
});
let preparePlayerTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleWindowsPlayer(): void {
  if (process.platform !== 'win32') return;
  if (preparePlayerTimer) clearTimeout(preparePlayerTimer);
  preparePlayerTimer = setTimeout(() => {
    preparePlayerTimer = null;
    if (!isQuitting && mainWindow && !mainWindow.isDestroyed() && !playerView) {
      try { windowsPlayer.prepare(); } catch { /* A click can retry without a prepared renderer. */ }
    }
  }, 2500);
  preparePlayerTimer.unref();
}

async function openPlayerView(params: unknown): Promise<void> {
  if (!mainWindow || mainWindow.isDestroyed() || !params || typeof params !== 'object') throw new Error('Player window unavailable.');
  closePlayerView();
  pipBrowsingMain = false;
  const { view, ready } = process.platform === 'win32' ? windowsPlayer.take() : createPlayerRenderer();
  playerView = view;
  mainWindow.contentView.addChildView(view);
  sizePlayerView();
  try {
    await ready;
    if (playerView === view) {
      view.webContents.send('player:view-init', params);
      publishWindowChrome();
      view.webContents.focus();
    }
  } catch (error) {
    // A newer channel selection owns the window; do not fall back to an older one.
    if (playerView !== view) return;
    closePlayerView();
    throw error;
  }
}

function movePlayerViewToPiP(source: PictureInPictureSource, channelId?: string): PictureInPictureResult {
  if (!playerView || !mainWindow || mainWindow.isDestroyed()) return { active: false, error: 'Player view unavailable.' };
  if (pictureInPictureOwner) return { active: true };
  const mini = createPiPWindow();
  const view = playerView;
  mainWindow.contentView.removeChildView(view);
  mini.contentView.addChildView(view);
  const [width, height] = mini.getContentSize();
  view.setBounds({ x: 0, y: 0, width, height });
  mini.on('resize', () => {
    if (mini.isDestroyed() || playerView !== view) return;
    const [w, h] = mini.getContentSize();
    view.setBounds({ x: 0, y: 0, width: w, height: h });
  });
  mini.on('closed', () => { if (pictureInPictureOwner && playerView === view) closePlayerView(); });
  pictureInPictureOwner = { source, channelId };
  publishWindowChrome();
  if (source === 'free') freeMiniWindow = mini;
  else jioMiniWindow = mini;
  mini.showInactive();
  return { active: true };
}

function returnPlayerViewFromPiP(mini: BrowserWindow): void {
  if (!playerView || !mainWindow || mainWindow.isDestroyed()) return;
  const owner = pictureInPictureOwner;
  pictureInPictureOwner = null;
  pipBrowsingMain = false;
  mini.contentView.removeChildView(playerView);
  mainWindow.contentView.addChildView(playerView);
  sizePlayerView();
  if (owner) playerView.webContents.send('player:picture-in-picture-closed', owner);
  publishWindowChrome();
  mini.close();
  freeMiniWindow = null;
  jioMiniWindow = null;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  playerView.webContents.focus();
}

async function runFreeMiniPlayer(action: PictureInPictureAction, streamUrl?: string): Promise<PictureInPictureResult> {
  if (action === 'state') return { active: pictureInPictureOwner?.source === 'free' && !!freeMiniWindow && !freeMiniWindow.isDestroyed() };
  if (action === 'exit') {
    if (!freeMiniWindow || freeMiniWindow.isDestroyed()) return { active: false };
    parkPiPWindow(freeMiniWindow, 'free');
    return { active: false };
  }
  if (!streamUrl) return { active: false, error: 'GO TV stream is still opening.' };
  if (jioMiniWindow && !jioMiniWindow.isDestroyed() && !jioMiniWindow.isVisible()) { clearWarmPiPTimer(); jioMiniWindow.close(); }
  const mainFrame = mainWindow!.webContents.mainFrame;
  const originalState = await mainFrame.executeJavaScript(`(() => {
    const video = document.querySelector('video[data-go-tv-player-video]');
    return video && video.readyState >= 2
      ? { volume: video.volume, muted: video.muted, paused: video.paused }
      : null;
  })()`) as { volume: number; muted: boolean; paused: boolean } | null;
  if (!originalState) return { active: false, error: 'Wait for the GO TV video to start.' };
  if (freeMiniWindow && !freeMiniWindow.isDestroyed()) {
    if (freeMiniStreamUrl !== streamUrl) { clearWarmPiPTimer(); freeMiniWindow.close(); }
    else {
      const mini = freeMiniWindow;
      clearWarmPiPTimer();
      await mini.webContents.executeJavaScript(`(async () => {
        const video = document.querySelector('video');
        video.volume = ${JSON.stringify(originalState.volume)};
        video.muted = ${JSON.stringify(originalState.muted)};
        if (${JSON.stringify(originalState.paused)}) video.pause();
        else await video.play();
      })()`, true);
      mini.webContents.setAudioMuted(false);
      mainWindow!.webContents.setAudioMuted(true);
      mini.showInactive();
      mini.webContents.send('pip:playback', originalState.paused);
      return { active: true };
    }
  }
  const mini = createPiPWindow();
  mini.webContents.setAudioMuted(true);
  freeMiniWindow = mini;
  freeMiniStreamUrl = streamUrl;
  mini.on('closed', () => {
    if (freeMiniWindow === mini) { freeMiniWindow = null; freeMiniStreamUrl = null; }
    if (pictureInPictureOwner?.source === 'free') {
      pictureInPictureOwner = null;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.setAudioMuted(false);
        mainWindow.webContents.send('player:picture-in-picture-closed', { source: 'free' });
      }
    }
  });
  try {
    await mini.loadFile(path.join(APP_ROOT, 'renderer', 'free-pip.html'));
    await mini.webContents.executeJavaScript(`window.goTvStartFreePiP(${JSON.stringify(streamUrl)}, ${JSON.stringify(originalState.volume)}, ${JSON.stringify(originalState.muted)})`, true);
    let ready = false;
    for (let attempt = 0; attempt < 80 && !mini.isDestroyed(); attempt++) {
      ready = await mini.webContents.executeJavaScript('(() => { const video = document.querySelector("video"); return !!video && !video.paused && video.readyState >= 2 && video.videoWidth > 0; })()') as boolean;
      if (ready) break;
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
    }
    if (!ready || mini.isDestroyed()) throw new Error('GO TV stream did not start in the mini player.');
    if (originalState.paused) await mini.webContents.executeJavaScript('document.querySelector("video")?.pause()');
    mini.webContents.setAudioMuted(false);
    mainWindow!.webContents.setAudioMuted(true);
    mini.showInactive();
    mini.webContents.send('pip:playback', originalState.paused);
    return { active: true };
  } catch (error) {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.setAudioMuted(false);
    if (!mini.isDestroyed()) mini.close();
    return { active: false, error: error instanceof Error ? error.message : 'Could not open the GO TV mini player.' };
  }
}

function notifyJioMiniClosed(channelId: string): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('player:picture-in-picture-closed', { source: 'jio', channelId });
}

function jioMiniFrame(mini: BrowserWindow, channelId: string): Electron.WebFrameMain | null {
  return mini.webContents.mainFrame.frames.find((frame) => {
    if (frame.isDestroyed()) return false;
    try {
      const url = new URL(frame.url);
      return url.origin === SERVICE_ORIGIN && ['mpd', 'play', 'player'].some((route) => url.pathname === `/${route}/${channelId}`);
    } catch { return false; }
  }) ?? null;
}

async function runJioMiniPlayer(action: PictureInPictureAction, channelId: string): Promise<PictureInPictureResult> {
  if (action === 'state') return { active: pictureInPictureOwner?.source === 'jio' && !!jioMiniWindow && !jioMiniWindow.isDestroyed() && jioMiniChannelId === channelId };
  if (action === 'exit') {
    if (!jioMiniWindow || jioMiniWindow.isDestroyed() || jioMiniChannelId !== channelId) return { active: false };
    parkPiPWindow(jioMiniWindow, 'jio', channelId);
    return { active: false };
  }
  const originalFrame = activePlayerFrame(channelId);
  const originalState = await originalFrame.executeJavaScript(playerControlScript()) as JioPlayerState;
  if (freeMiniWindow && !freeMiniWindow.isDestroyed() && !freeMiniWindow.isVisible()) { clearWarmPiPTimer(); freeMiniWindow.close(); }
  if (jioMiniWindow && !jioMiniWindow.isDestroyed()) {
    if (jioMiniChannelId !== channelId) { clearWarmPiPTimer(); jioMiniWindow.close(); }
    else {
      const mini = jioMiniWindow;
      const frame = jioMiniFrame(mini, channelId);
      if (frame) {
        clearWarmPiPTimer();
        await frame.executeJavaScript(playerControlScript('volume', originalState.volume));
        await frame.executeJavaScript(playerControlScript('mute', originalState.muted));
        await frame.executeJavaScript(playerControlScript(originalState.paused ? 'pause' : 'play'), true);
        mini.webContents.setAudioMuted(false);
        mainWindow!.webContents.setAudioMuted(true);
        mini.showInactive();
        mini.webContents.send('pip:playback', originalState.paused);
        return { active: true };
      }
      mini.close();
    }
  }
  const mini = createPiPWindow();
  mini.webContents.setAudioMuted(true);
  jioMiniWindow = mini;
  jioMiniChannelId = channelId;
  mini.on('closed', () => {
    if (jioMiniWindow === mini) { jioMiniWindow = null; jioMiniChannelId = null; }
    if (pictureInPictureOwner?.source === 'jio' && pictureInPictureOwner.channelId === channelId) {
      pictureInPictureOwner = null;
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.setAudioMuted(false);
      notifyJioMiniClosed(channelId);
    }
  });
  try {
    await mini.loadFile(path.join(APP_ROOT, 'renderer', 'free-pip.html'));
    await mini.webContents.executeJavaScript(`window.goTvStartJioPiP(${JSON.stringify(`${SERVICE_ORIGIN}/mpd/${channelId}`)})`);
    let frame: Electron.WebFrameMain | null = null;
    for (let attempt = 0; attempt < 80 && !mini.isDestroyed(); attempt++) {
      const candidate = jioMiniFrame(mini, channelId);
      if (candidate) {
        const documentReady = await candidate.executeJavaScript('!!document.head').catch(() => false) as boolean;
        if (documentReady) { frame = candidate; break; }
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
    }
    if (!frame) throw new Error('Jio mini player did not open.');
    await frame.executeJavaScript(`(() => {
      const style = document.createElement('style');
      style.textContent = ${JSON.stringify(EMBEDDED_PLAYER_CSS)};
      document.head.appendChild(style);
    })()`);
    const preferences = playerAudioPreferences.get(channelId) ?? [];
    if (preferences.length) void frame.executeJavaScript(audioSelectionScript(preferences, channelId === '164' || channelId === '562')).catch(() => {});
    let ready = false;
    for (let attempt = 0; attempt < 80 && !mini.isDestroyed(); attempt++) {
      const state = await frame.executeJavaScript(playerControlScript('play'), true) as JioPlayerState;
      if (state.ready && !state.paused) {
        const drawable = await frame.executeJavaScript('(() => { const v = document.querySelector("video"); return !!v && v.readyState >= 2 && v.videoWidth > 0; })()') as boolean;
        if (drawable) { ready = true; break; }
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
    }
    if (!ready || mini.isDestroyed()) throw new Error('Jio stream did not start in the mini player.');
    await frame.executeJavaScript(playerControlScript('volume', originalState.volume));
    await frame.executeJavaScript(playerControlScript('mute', originalState.muted));
    if (originalState.paused) await frame.executeJavaScript(playerControlScript('pause'));
    mini.webContents.setAudioMuted(false);
    mainWindow!.webContents.setAudioMuted(true);
    mini.showInactive();
    mini.webContents.send('pip:playback', originalState.paused);
    return { active: true };
  } catch (error) {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.setAudioMuted(false);
    if (!mini.isDestroyed()) mini.close();
    return { active: false, error: error instanceof Error ? error.message : 'Could not open the Jio mini player.' };
  }
}

async function runPictureInPicture(source: PictureInPictureSource, action: PictureInPictureAction, channelId?: string, streamUrl?: string): Promise<PictureInPictureResult> {
  if (!mainWindow || mainWindow.isDestroyed()) return { active: false, error: 'Player window closed.' };
  if (source === 'free') {
    const result = await runFreeMiniPlayer(action, streamUrl);
    if (action === 'enter' && result.active) pictureInPictureOwner = { source };
    if (action === 'exit' || (action === 'state' && !result.active && pictureInPictureOwner?.source === source)) pictureInPictureOwner = null;
    return result;
  }
  const result = await runJioMiniPlayer(action, channelId!);
  if (action === 'enter' && result.active) pictureInPictureOwner = { source, channelId };
  if (action === 'exit' || (action === 'state' && !result.active && pictureInPictureOwner?.source === source)) pictureInPictureOwner = null;
  return result;
}

function activePlayerFrame(channelId: string): Electron.WebFrameMain {
  const frame = playerFrames.get(channelId);
  if (!frame || frame.isDestroyed()) throw new Error('Player is still opening.');
  const url = new URL(frame.url);
  if (url.origin !== SERVICE_ORIGIN || !['mpd', 'play', 'player'].some((route) => url.pathname === `/${route}/${channelId}`)) throw new Error('Player is no longer active.');
  return frame;
}

function playerMediaDetailsScript(details: PlayerMediaDetails): string {
  return `(() => {
    if (!('mediaSession' in navigator) || !('MediaMetadata' in window)) return;
    const details = ${JSON.stringify(details)};
    navigator.mediaSession.metadata = new MediaMetadata({
      title: details.title, artist: details.channel, album: 'GO TV · Live TV',
      artwork: details.artwork ? [{ src: details.artwork }] : []
    });
  })()`;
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
    const qualities = hls ? Array.from(hls.levels.reduce((map, level, index) => {
      const key = level.height || ('bitrate:' + (level.bitrate || 0));
      const option = { index, label: level.height ? level.height + 'p' : ((level.bitrate || 0) / 1e6).toFixed(1) + ' Mbps',
        bitrate: level.bitrate || 0, selected: !hls.autoLevelEnabled && hls.currentLevel === index };
      const previous = map.get(key);
      if (!previous || option.selected || (!previous.selected && option.bitrate > previous.bitrate)) map.set(key, option);
      return map;
    }, new Map()).values()) : shaka ? Array.from(shaka.getVariantTracks().reduce((map, track) => {
      if (track.height && (!map.has(track.height) || track.active)) map.set(track.height, {
        index: track.height, label: track.height + 'p', bitrate: track.bandwidth || 0,
        selected: !shaka.getConfiguration().abr.enabled && !!track.active
      });
      return map;
    }, new Map()).values()) : [];
    const audios = hls ? Array.from(hls.audioTracks.reduce((map, track, index) => {
      const option = { index, label: track.name || track.lang || 'Track ' + (index + 1), language: track.lang || '', selected: hls.audioTrack === index };
      const key = [option.language, option.label, track.channels || '', track.characteristics || ''].join(':');
      if (!map.has(key) || option.selected) map.set(key, option);
      return map;
    }, new Map()).values()) : shaka ? Array.from((shaka.getAudioTracks ? shaka.getAudioTracks() : shaka.getVariantTracks()).reduce((map, track, index) => {
      const language = track.audioLanguage || track.language || '';
      const label = track.audioLabel || track.label || language || 'Track ' + (index + 1);
      const key = language + ':' + label;
      if (!map.has(key) || track.active) map.set(key, { index, label, language, selected: !!track.active });
      return map;
    }, new Map()).values()) : [];
    return { currentTime: video ? video.currentTime : 0, ended: !!(video && video.ended), mediaError: video && video.error ? video.error.code : null, ready: !!video, playing: !!video && !video.paused && !video.ended && !video.error && video.readyState >= 2, paused: video ? video.paused : true, muted: video ? video.muted : false,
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
let cdmInitialization: Promise<void> = Promise.resolve();

async function waitForCdm(): Promise<void> {
  if (cdmState.ready) return;
  let timeout: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      cdmInitialization,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('DRM is still starting. Try this channel again shortly.')), 90_000);
      }),
    ]);
    if (!cdmState.ready) throw new Error('DRM could not start. Try this channel again shortly.');
  } finally { if (timeout) clearTimeout(timeout); }
}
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
      const video = document.querySelector('video');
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
      video = document.querySelector('video');
      if (video) {
        if (video !== observedVideo) {
          observedVideo = video;
          video.addEventListener('playing', () => finish('playing'), { once: true });
          video.addEventListener('error', () => finish('error'), { once: true });
        }
        if (video.error) { finish('error'); return; }
        if (!video.paused && !video.ended && video.readyState >= 2) { finish('playing'); return; }
      }
      if (++attempts >= 240) finish('loading');
    };
    const timer = setInterval(attach, 250);
    attach();
  }))()`;
}

function inspectPlayerFrame(_event: Electron.Event, isMainFrame: boolean, frameProcessId: number, frameRoutingId: number): void {
  if (isMainFrame) return;
  const frame = webFrameMain.fromId(frameProcessId, frameRoutingId);
  if (!frame || frame.isDestroyed()) return;
  try {
    const frameUrl = new URL(frame.url);
    const match = frameUrl.origin === SERVICE_ORIGIN && frameUrl.pathname.match(/^\/(?:mpd|play|player)\/(\d{1,8})\/?$/);
    if (!match) return;
    const channelId = match[1];
    playerFrames.set(channelId, frame);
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
      if (frame.isDestroyed() || playerFrames.get(channelId) !== frame) return;
      const target = playerView?.webContents ?? mainWindow?.webContents;
      if (target && !target.isDestroyed() && metrics && typeof metrics === 'object') target.send('player:metrics', metrics);
    }).catch(() => undefined);
  } catch { /* the player frame may navigate again while it is being inspected */ }
}

function createWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  const rendererPage = !app.isPackaged && process.argv.includes('--v2-probe') ? 'v2-probe.html' : 'index.html';
  // AppKit constrains oversized windows when show() orders them front. Choose
  // final bounds now, so the first compositor frame uses the same center.
  const workArea = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const launchWidth = Math.min(1600, workArea.width);
  const launchHeight = Math.min(1000, workArea.height);
  const window = new BrowserWindow({
    title: 'GO TV',
    titleBarStyle: process.platform === 'darwin' ? 'hidden' : 'default',
    autoHideMenuBar: true,
    fullscreen: process.platform === 'win32',
    fullscreenable: true,
    x: workArea.x + Math.round((workArea.width - launchWidth) / 2),
    y: workArea.y + Math.round((workArea.height - launchHeight) / 2),
    width: launchWidth,
    height: launchHeight,
    minWidth: Math.min(1100, workArea.width),
    minHeight: Math.min(700, workArea.height),
    backgroundColor: '#090b0f',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  if (process.platform !== 'darwin') window.setMenu(null);
  window.setMenuBarVisibility(false);
  mainWindow = window;
  windowsImmersive = process.platform === 'win32';
  installWindowsFullscreenKey(window.webContents);
  if (process.platform === 'win32') {
    window.on('enter-full-screen', publishWindowChrome);
    window.on('leave-full-screen', () => { windowsImmersive = false; publishWindowChrome(); });
    window.on('restore', publishWindowChrome);
  }
  const showWindow = () => {
    if (mainWindow === window && !window.isDestroyed()) window.show();
  };
  // Slow GPU initialization must not leave the process invisible on Windows.
  const showDeadline = setTimeout(showWindow, 800);
  window.once('ready-to-show', () => { clearTimeout(showDeadline); showWindow(); });
  window.once('closed', () => clearTimeout(showDeadline));
  window.on('blur', () => {
    if (!window.isDestroyed()) window.webContents.send('desktop:window-blur');
    if (playerView && !playerView.webContents.isDestroyed()) playerView.webContents.send('desktop:window-blur');
    keepPiPVisibleAcrossSpaces();
  });
  window.on('focus', scheduleActivatedPlayerReturn);
  window.on('resize', sizePlayerView);
  if (process.platform === 'darwin') {
    window.on('enter-full-screen', () => window.setTitle(''));
    window.on('leave-full-screen', () => window.setTitle('GO TV'));
    window.webContents.on('page-title-updated', (event) => event.preventDefault());
  }
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('did-frame-finish-load', inspectPlayerFrame);
  window.webContents.on('will-navigate', (event, target) => {
    try {
      if (fileURLToPath(target) !== path.join(APP_ROOT, 'renderer', rendererPage)) event.preventDefault();
    } catch { event.preventDefault(); }
  });
  window.webContents.once('did-finish-load', scheduleWindowsPlayer);
  void window.loadFile(path.join(APP_ROOT, 'renderer', rendererPage));
  window.on('close', (event) => {
    if (quitConfirmed || isQuitting) return;
    event.preventDefault();
    if (playerView && !pictureInPictureOwner) {
      closePlayerView();
      if (window.isFullScreen() && !windowsImmersive) window.setFullScreen(false);
      window.webContents.focus();
      return;
    }
    void confirmQuit();
  });
  window.on('closed', () => {
    if (preparePlayerTimer) clearTimeout(preparePlayerTimer);
    windowsPlayer.clear();
    if (mainWindow === window) mainWindow = null;
    closePlayerView();
    clearWarmPiPTimer();
    if (freeMiniWindow && !freeMiniWindow.isDestroyed()) freeMiniWindow.close();
    if (jioMiniWindow && !jioMiniWindow.isDestroyed()) jioMiniWindow.close();
  });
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
        { label: 'Quit', accelerator: 'CommandOrControl+Q', click: () => { void confirmQuit(); } },
      ],
    },
    ...(process.platform === 'darwin' ? [] : [
      { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
      { label: 'View', submenu: [
        { role: 'reload' },
        { type: 'separator' },
        { label: 'Toggle Full Screen', accelerator: 'F11', role: 'togglefullscreen' },
      ] },
    ] as MenuItemConstructorOptions[]),
  ]));
  if (process.platform === 'darwin' && app.dock) {
    app.dock.setMenu(Menu.buildFromTemplate([
      { label: 'Return to Player', click: () => {
        const mini = activePiPWindow();
        if (mini && !mini.isDestroyed()) void returnFromPiP(mini);
        else if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus(); }
      } },
    ]));
  }
}

function runtimeInfo(): DesktopRuntime {
  return {
  electron: process.versions.electron,
  chromium: process.versions.chrome,
  platform: process.platform,
  architecture: process.arch,
  serviceOrigin: SERVICE_ORIGIN,
  graphics: { ...app.getGPUFeatureStatus() },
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
const launchFrameCaptures = new Map<number, Promise<LaunchFrame | null>>();
ipcMain.handle('desktop:capture-launch-frame', (event): Promise<LaunchFrame | null> => {
  const window = mainWindow;
  const sender = event.sender;
  const frame = event.senderFrame;
  const available = () => !!window && mainWindow === window && !window.isDestroyed()
    && window.isVisible() && !window.isMinimized() && !sender.isDestroyed()
    && sender === window.webContents && frame === sender.mainFrame;
  if (!available()) return Promise.resolve(null);
  const pending = launchFrameCaptures.get(sender.id);
  if (pending) return pending;
  const capture = (async (): Promise<LaunchFrame | null> => {
    try {
      // Chromium captures the compositor output asynchronously, including glass,
      // filters and text. Avoid PNG compression and preserve the native Retina
      // representation; the renderer worker handles channel conversion.
      const image = await sender.capturePage();
      if (!available() || image.isEmpty() || os.endianness() !== 'LE') return null;
      const scales = image.getScaleFactors().filter(value => Number.isFinite(value) && value > 0);
      if (!scales.length) return null;
      const scaleFactor = Math.max(...scales);
      const { width, height } = image.getSize(scaleFactor);
      // Bound the IPC allocation to 64MB without blurring normal Retina frames.
      if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0
        || width > 4096 || height > 4096 || width * height > 16_000_000) return null;
      // Electron ToBitmap reads tightly packed N32Premul. Chromium desktop's
      // little-endian Skia configuration stores these bytes as B, G, R, A.
      const pixels = image.toBitmap({ scaleFactor });
      if (pixels.byteLength !== width * height * 4) return null;
      return { width, height, pixels, format: 'bgra8' };
    } catch { return null; }
  })();
  launchFrameCaptures.set(sender.id, capture);
  void capture.finally(() => {
    if (launchFrameCaptures.get(sender.id) === capture) launchFrameCaptures.delete(sender.id);
  });
  return capture;
});
ipcMain.handle('desktop:window-shown', (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window || window.isVisible()) return;
  return new Promise<void>(resolve => {
    const done = () => { window.removeListener('show', done); window.removeListener('closed', done); resolve(); };
    window.once('show', done);
    window.once('closed', done);
  });
});
function trustedMainFrame(event: Electron.IpcMainInvokeEvent): boolean {
  return !!mainWindow && (
    (event.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame)
    || (!!playerView && event.sender === playerView.webContents && event.senderFrame === playerView.webContents.mainFrame)
  );
}
ipcMain.handle('player:view-open', async (event, params: unknown) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error('Invalid player view request');
  await openPlayerView(params);
});
ipcMain.handle('player:playback-status', (event, channelId: unknown, playing: unknown) => {
  if (!playerView || event.sender !== playerView.webContents || event.senderFrame !== playerView.webContents.mainFrame) return;
  if (typeof channelId !== 'string' || !channelId || channelId.length > 128 || typeof playing !== 'boolean') return;
  playbackStatus = { channelId, playing };
});
ipcMain.handle('player:get-playback-status', event => {
  if (!trustedMainFrame(event)) throw new Error('Invalid playback status request');
  return playerView && !playerView.webContents.isDestroyed() ? playbackStatus : null;
});
ipcMain.handle('player:view-close', (event) => {
  // The sidebar can stop an active PiP stream when changing account mode.
  if (!trustedMainFrame(event)) throw new Error('Invalid player view request');
  setImmediate(closePlayerView);
});
ipcMain.on('player:view-navigation-start', (event) => {
  if (playerView && event.sender === playerView.webContents && event.senderFrame === playerView.webContents.mainFrame) pipBrowsingMain = true;
});
ipcMain.handle('player:view-navigate', (event, name: unknown, params: unknown) => {
  if (!playerView || event.sender !== playerView.webContents || event.senderFrame !== playerView.webContents.mainFrame || typeof name !== 'string') throw new Error('Invalid player navigation');
  if (pictureInPictureOwner) pipBrowsingMain = true;
  setImmediate(() => {
    if (!pictureInPictureOwner) closePlayerView();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('player:view-navigate', name, params);
  });
});
ipcMain.on('desktop:main-screen', (event, name: unknown) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame || typeof name !== 'string') return;
  if (pictureInPictureOwner && name !== 'player') pipBrowsingMain = true;
});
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
  if (!mainWindow || (event.sender !== mainWindow.webContents && event.sender !== playerView?.webContents)) return;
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
  event.sender.send('player:metrics', safe);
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
  if (!trustedMainFrame(event)) {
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
  return entitlementChecker.check(channelId);
});
ipcMain.handle('provider:player-url', async (event, channelId: unknown, preferredAudioLanguages: unknown, mode: unknown = 'dash') => {
  if (!trustedMainFrame(event)) {
    throw new Error('Player URL requests are only available to the GO TV window.');
  }
  if (typeof channelId !== 'string' || !/^\d{1,8}$/.test(channelId)) throw new Error('Invalid channel identifier');
  const languages = Array.isArray(preferredAudioLanguages)
    ? preferredAudioLanguages.filter((value): value is string => typeof value === 'string' && /^[a-z]{2,3}$/i.test(value)).map((value) => value.toLowerCase()).slice(0, 16)
    : [];
  playerAudioPreferences.set(channelId, Array.from(new Set(languages)));
  if (mode !== 'dash' && mode !== 'hls') throw new Error('Invalid player mode');
  // The window opens before Widevine finishes initializing. Do not start a
  // protected stream (or its failure timer) until the component is usable.
  if (mode === 'dash') await waitForCdm();
  // Both routes use the signed-in Jio service; HLS is tried before public alternatives.
  return mode === 'hls' ? `${SERVICE_ORIGIN}/player/${channelId}?q=auto&af=1` : `${SERVICE_ORIGIN}/mpd/${channelId}`;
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
ipcMain.handle('provider:player-media-details', async (event, channelId: unknown, value: unknown): Promise<void> => {
  if (!trustedMainFrame(event) || typeof channelId !== 'string' || !/^\d{1,8}$/.test(channelId)) throw new Error('Invalid player request');
  if (!value || typeof value !== 'object') throw new Error('Invalid media details');
  const input = value as Partial<PlayerMediaDetails>;
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 240
    || typeof input.channel !== 'string' || !input.channel.trim() || input.channel.length > 160
    || (input.artwork !== undefined && (typeof input.artwork !== 'string' || input.artwork.length > 2048))) throw new Error('Invalid media details');
  const artwork = input.artwork && /^https?:\/\//i.test(input.artwork) ? input.artwork : undefined;
  await activePlayerFrame(channelId).executeJavaScript(playerMediaDetailsScript({
    title: input.title, channel: input.channel, ...(artwork ? { artwork } : {})
  }));
});
ipcMain.handle('player:picture-in-picture', async (event, source: unknown, action: unknown, channelId: unknown, streamUrl: unknown): Promise<PictureInPictureResult> => {
  if (!trustedMainFrame(event) || !['free', 'jio'].includes(String(source)) || !['enter', 'exit', 'state'].includes(String(action)))
    throw new Error('Invalid Picture in Picture request');
  if (source === 'jio' && (typeof channelId !== 'string' || !/^\d{1,8}$/.test(channelId))) throw new Error('Invalid Jio channel');
  if (source === 'free' && channelId !== undefined) throw new Error('Invalid GO TV request');
  if (source === 'free' && action === 'enter') {
    if (typeof streamUrl !== 'string' || streamUrl.length > 4096) throw new Error('Invalid GO TV stream');
    try { if (!['http:', 'https:'].includes(new URL(streamUrl).protocol)) throw new Error(); }
    catch { throw new Error('Invalid GO TV stream'); }
  } else if (streamUrl !== undefined) throw new Error('Unexpected stream URL');
  if (playerView && event.sender === playerView.webContents) {
    if (action === 'state') return { active: pictureInPictureOwner?.source === source };
    if (action === 'exit') {
      const mini = activePiPWindow();
      if (mini) returnPlayerViewFromPiP(mini);
      return { active: false };
    }
    return movePlayerViewToPiP(source as PictureInPictureSource, channelId as string | undefined);
  }
  if (pictureInPictureBusy && action !== 'state') return { active: false, error: 'Picture in Picture is changing.' };
  if (action === 'enter' && pictureInPictureOwner) return { active: true, error: 'Picture in Picture is already open.' };
  if (action !== 'state') pictureInPictureBusy = true;
  try { return await runPictureInPicture(source as PictureInPictureSource, action as PictureInPictureAction, channelId as string | undefined, streamUrl as string | undefined); }
  finally { if (action !== 'state') pictureInPictureBusy = false; }
});
function activePiPWindow(): BrowserWindow | null {
  const source = pictureInPictureOwner?.source;
  return source === 'jio' ? jioMiniWindow : source === 'free' ? freeMiniWindow : null;
}

async function returnFromPiP(mini: BrowserWindow): Promise<void> {
  if (pipReturning || mini.isDestroyed()) return;
  if (playerView && pictureInPictureOwner) {
    returnPlayerViewFromPiP(mini);
    return;
  }
  pipReturning = true;
  try {
    const main = mainWindow;
    if (main && !main.isDestroyed()) {
      const requestId = ++pipReturnRequestId;
      await new Promise<void>((resolve) => {
        const finish = (): void => {
          clearTimeout(timer);
          ipcMain.removeListener('player:picture-in-picture-return-ready', onReady);
          resolve();
        };
        const onReady = (reply: Electron.IpcMainEvent, receivedId: unknown): void => {
          if (reply.sender === main.webContents && reply.senderFrame === main.webContents.mainFrame && receivedId === requestId) finish();
        };
        const timer = setTimeout(finish, 2000);
        ipcMain.on('player:picture-in-picture-return-ready', onReady);
        main.webContents.send('player:picture-in-picture-return', requestId);
      });
    }
    if (!mini.isDestroyed()) {
      const owner = pictureInPictureOwner;
      if (owner) parkPiPWindow(mini, owner.source, owner.channelId);
      else mini.close();
    }
    if (main && !main.isDestroyed()) {
      if (main.isMinimized()) main.restore();
      main.show();
      main.focus();
      app.focus();
    }
  } finally { pipReturning = false; }
}

ipcMain.on('pip:action', (event, action: unknown) => {
  const source = pictureInPictureOwner?.source;
  const mini = activePiPWindow();
  if (!mini || mini.isDestroyed() || event.sender !== mini.webContents || event.senderFrame !== mini.webContents.mainFrame
    || !['toggle', 'channel', 'stop'].includes(String(action))) return;
  if (action === 'stop') {
    const owner = pictureInPictureOwner;
    pictureInPictureOwner = null;
    clearWarmPiPTimer();
    mini.webContents.setAudioMuted(true);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.setAudioMuted(true);
      if (owner) mainWindow.webContents.send('player:picture-in-picture-closed', { ...owner, stopped: true });
    }
    mini.close();
    return;
  }
  if (action === 'channel') {
    void returnFromPiP(mini);
    return;
  }
  void (async () => {
    let paused: boolean;
    if (source === 'jio') {
      const frame = jioMiniFrame(mini, jioMiniChannelId!);
      if (!frame) return;
      const state = await frame.executeJavaScript(playerControlScript()) as JioPlayerState;
      const next = await frame.executeJavaScript(playerControlScript(state.paused ? 'play' : 'pause'), true) as JioPlayerState;
      paused = state.paused ? false : next.paused;
      if (jioMiniChannelId) await activePlayerFrame(jioMiniChannelId).executeJavaScript(playerControlScript(paused ? 'pause' : 'play'), true).catch(() => {});
    } else {
      paused = await mini.webContents.executeJavaScript(`(async () => {
        const video = document.querySelector('video');
        if (!video) return true;
        if (video.paused) { await video.play(); return false; }
        video.pause(); return true;
      })()`, true) as boolean;
      await mainWindow?.webContents.mainFrame.executeJavaScript(`(() => {
        const video = document.querySelector('video[data-go-tv-player-video]');
        if (video) { if (${paused}) video.pause(); else void video.play().catch(() => {}); }
      })()`, true).catch(() => {});
    }
    if (!mini.isDestroyed()) mini.webContents.send('pip:playback', paused);
  })().catch(() => {});
});
ipcMain.on('player:picture-in-picture-stopped-ready', (event) => {
  if (trustedMainFrame(event) && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.setAudioMuted(false);
});
ipcMain.handle('player:restore-window', (event): void => {
  if (!trustedMainFrame(event) || !mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
  app.focus();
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
  if (ok) entitlementChecker.clear();
  // The service's OTP response includes credentials; expose only display details.
  const data = result && typeof result === 'object' ? result as Record<string, unknown> : {};
  const profile = data.profile && typeof data.profile === 'object' ? data.profile as Record<string, unknown> : {};
  const name = typeof profile.name === 'string' ? profile.name.trim().slice(0, 100) : undefined;
  const photo = typeof profile.photo === 'string' && /^https:\/\//i.test(profile.photo) ? profile.photo : undefined;
  return { ok, message: ok ? '' : 'That code is invalid or expired. Try again.', ...(ok ? { profile: { phone: phoneNumber, name, photo } } : {}) };
});
ipcMain.handle('desktop:jio-logout', async () => {
  entitlementChecker.clear();
  const response = await fetch(`${SERVICE_ORIGIN}/logout`, { redirect: 'manual', signal: AbortSignal.timeout(12_000) });
  if (!response.ok && (response.status < 300 || response.status >= 400)) throw new Error('Could not disconnect the account. Try again.');
});

function windowChromeState(sender: Electron.WebContents): { available: boolean; fullscreen: boolean } {
  return {
    available: process.platform === 'win32' && !!mainWindow && !mainWindow.isDestroyed()
      && (sender === mainWindow.webContents || (sender === playerView?.webContents && !pictureInPictureOwner)),
    fullscreen: !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen(),
  };
}

function publishWindowChrome(): void {
  if (process.platform !== 'win32') return;
  for (const contents of [mainWindow?.webContents, playerView?.webContents]) {
    if (contents && !contents.isDestroyed()) contents.send('desktop:window-chrome', windowChromeState(contents));
  }
}

function installWindowsFullscreenKey(contents: Electron.WebContents): void {
  if (process.platform !== 'win32') return;
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F11' || input.isAutoRepeat || !windowChromeState(contents).available) return;
    event.preventDefault();
    windowsImmersive = !mainWindow!.isFullScreen();
    void setMainFullScreen(windowsImmersive);
  });
}

ipcMain.handle('desktop:window-chrome', (event) => {
  // A prepared player can query before it is attached; it gets no controls yet.
  if (!trustedMainFrame(event)) return { available: false, fullscreen: false };
  return windowChromeState(event.sender);
});
ipcMain.handle('desktop:window-action', async (event, action: unknown) => {
  if (!trustedMainFrame(event) || !windowChromeState(event.sender).available
    || !['minimize', 'restore', 'close'].includes(String(action))) throw new Error('Invalid window action');
  if (action === 'minimize') mainWindow!.minimize();
  else if (action === 'restore') { windowsImmersive = false; await setMainFullScreen(false); }
  else await confirmQuit();
});

async function setMainFullScreen(enabled: boolean): Promise<boolean> {
  const window = mainWindow;
  if (!window || window.isDestroyed()) return false;
  if (window.isFullScreen() === enabled) return enabled;
  if (process.platform !== 'darwin') {
    window.setFullScreen(enabled);
    return enabled;
  }
  await new Promise<void>((resolve) => {
    const finish = (): void => {
      clearTimeout(timeout);
      window.removeListener('enter-full-screen', finish);
      window.removeListener('leave-full-screen', finish);
      window.removeListener('closed', finish);
      resolve();
    };
    const timeout = setTimeout(finish, 3000);
    if (enabled) window.once('enter-full-screen', finish);
    else window.once('leave-full-screen', finish);
    window.once('closed', finish);
    window.setFullScreen(enabled);
  });
  if (window.isDestroyed()) return false;
  if (window.isFullScreen() !== enabled) throw new Error('The window could not change fullscreen mode.');
  return window.isFullScreen();
}
ipcMain.handle('desktop:toggle-fullscreen', (event) => {
  if (!trustedMainFrame(event)) throw new Error('Invalid full-screen request');
  if (!mainWindow) return false;
  if (process.platform === 'win32') windowsImmersive = !mainWindow.isFullScreen();
  return setMainFullScreen(!mainWindow.isFullScreen());
});
ipcMain.handle('desktop:set-fullscreen', (event, enabled: unknown) => {
  if (!trustedMainFrame(event) || typeof enabled !== 'boolean') throw new Error('Invalid full-screen request');
  return setMainFullScreen(enabled || windowsImmersive);
});

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) { app.quit(); return; }
  try {
    installApplicationMenu();
    installNetworkDiagnostics();
    installSubframePolicy();
    startupComplete = true;
    createWindow();

    // Bring up the window and its splash while the local service and CDM initialize.
    cdmState = { ready: false, status: safeStatus(), error: 'CDM component installation is still in progress' };
    const cdmTimeout = setTimeout(() => {
      cdmState = { ready: false, status: safeStatus(), error: 'Timed out waiting for the CDM component updater' };
      mainWindow?.webContents.send('cdm-state', cdmState);
    }, 90_000);
    cdmTimeout.unref();
    cdmInitialization = components.whenReady().then(() => {
      clearTimeout(cdmTimeout);
      cdmState = { ready: true, status: safeStatus(), error: null };
      mainWindow?.webContents.send('cdm-state', cdmState);
    }).catch((error: unknown) => {
      clearTimeout(cdmTimeout);
      cdmState = {
        ready: false,
        status: safeStatus(),
        error: error instanceof Error ? error.message : String(error),
      };
      mainWindow?.webContents.send('cdm-state', cdmState);
    });

    void jioTVService.start().then(() => {
      mainWindow?.webContents.send('service-state', jioTVService.getStatus());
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
    }).catch((error: unknown) => {
      console.error('Jio TV Go service could not start:', error);
      mainWindow?.webContents.send('service-state', jioTVService.getStatus());
    });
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
  scheduleActivatedPlayerReturn();
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  scheduleActivatedPlayerReturn();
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
