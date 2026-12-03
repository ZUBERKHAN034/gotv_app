import { app, BrowserWindow, components, dialog, ipcMain, Menu, session, type MessageBoxOptions } from 'electron';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DesktopChannel, DesktopRuntime, PlayerMetrics } from '../shared/contracts';
import { JioTVGoService } from './services/jiotv-go';

const SERVICE_ORIGIN = 'http://127.0.0.1:5001';
const JIO_CHANNEL_LOGO_ORIGIN = 'https://jiotv.catchup.cdn.jio.com/dare_images/images/';
app.setPath('userData', path.join(app.getPath('appData'), 'dev.jiotv.desktop.drm-poc'));
const hasSingleInstanceLock = app.requestSingleInstanceLock();
const isLicensePath = (url: string): boolean => {
  const pathname = new URL(url).pathname;
  return /\/live\/key\//.test(pathname) || pathname === '/drm';
};
let mainWindow: BrowserWindow | null = null;
let startupComplete = false;

type CdmState = {
  ready: boolean;
  status: unknown;
  error: string | null;
};

let cdmState: CdmState = { ready: false, status: null, error: null };
let isQuitting = false;
let serviceRecoveryAttempted = false;
const jioTVService = new JioTVGoService((message) => {
  mainWindow?.webContents.send('service-state', jioTVService.getStatus());
  if (serviceRecoveryAttempted) {
    dialog.showErrorBox('JioTV Go stopped', message);
    app.quit();
    return;
  }
  serviceRecoveryAttempted = true;
  setTimeout(() => {
    void jioTVService.start().then(() => {
      mainWindow?.webContents.send('service-state', jioTVService.getStatus());
    }).catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : message;
      dialog.showErrorBox('JioTV Go could not restart', detail);
      app.quit();
    });
  }, 750);
});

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

function createWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  const window = new BrowserWindow({
    title: 'Vistaar TV',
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
  mainWindow = window;
  window.once('ready-to-show', () => {
    if (mainWindow === window && !window.isDestroyed()) window.show();
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, target) => {
    try {
      if (fileURLToPath(target) !== path.join(app.getAppPath(), 'renderer', 'index.html')) event.preventDefault();
    } catch { event.preventDefault(); }
  });
  void window.loadFile(path.join(app.getAppPath(), 'renderer', 'index.html'));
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
    title: 'Uninstall Vistaar TV',
    message: 'Remove Vistaar TV and its local data?',
    detail: 'This deletes the app bundle, JioTV Go saved credentials, settings, cookies, and the local Widevine component cache. It cannot be undone.',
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
      label: process.platform === 'darwin' ? app.name : 'Vistaar TV',
      submenu: [
        { role: 'about' },
        ...(process.platform === 'darwin' ? [
          { type: 'separator' as const },
          { label: 'Uninstall Vistaar TV…', enabled: app.isPackaged, click: () => { void uninstallPackagedApp(); } },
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

ipcMain.handle('desktop:runtime', runtimeInfo);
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
  if (!response.ok) throw new Error(`JioTV Go channel request failed (HTTP ${response.status})`);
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
ipcMain.handle('provider:player-url', (_event, channelId: unknown) => {
  if (typeof channelId !== 'string' || !/^\d{1,8}$/.test(channelId)) throw new Error('Invalid channel identifier');
  // The standalone player route avoids embedding JioTV Go's full web interface.
  return `${SERVICE_ORIGIN}/mpd/${channelId}`;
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
      void jioTVService.checkHealth().then(() => {
        mainWindow?.webContents.send('service-state', jioTVService.getStatus());
      });
    }, 5_000);
    healthPoll.unref();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const dialog = await import('electron').then(({ dialog }) => dialog);
    dialog.showErrorBox('JioTV Go unavailable', message);
    app.quit();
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
  if (isQuitting || jioTVService.getStatus().ownership !== 'app') return;
  event.preventDefault();
  isQuitting = true;
  void jioTVService.stop().finally(() => app.quit());
});
