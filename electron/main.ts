import { app, BrowserWindow, components, dialog, ipcMain, Menu, session, type MessageBoxOptions } from 'electron';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { JioTVGoService } from './services/jiotv-go';

const SERVICE_ORIGIN = 'http://127.0.0.1:5001';
app.setPath('userData', path.join(app.getPath('appData'), 'dev.jiotv.desktop.drm-poc'));
const isLicensePath = (url: string): boolean => {
  const pathname = new URL(url).pathname;
  return /\/live\/key\//.test(pathname) || pathname === '/drm';
};
let mainWindow: BrowserWindow | null = null;

type CdmState = {
  ready: boolean;
  status: unknown;
  error: string | null;
};

let cdmState: CdmState = { ready: false, status: null, error: null };
let isQuitting = false;
const jioTVService = new JioTVGoService((message) => {
  mainWindow?.webContents.send('service-state', jioTVService.getStatus());
  void import('electron').then(({ dialog }) => {
    dialog.showErrorBox('JioTV Go stopped', message);
    app.quit();
  });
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

function createWindow(): void {
  mainWindow = new BrowserWindow({
    title: 'JioTV DRM Feasibility POC',
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, target) => {
    const url = new URL(target);
    if (url.origin !== SERVICE_ORIGIN) event.preventDefault();
  });
  void mainWindow.loadURL(SERVICE_ORIGIN);
  mainWindow.on('closed', () => { mainWindow = null; });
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
    title: 'Uninstall JioTV Desktop',
    message: 'Remove JioTV Desktop and its local data?',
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
  if (process.platform !== 'darwin') return;
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Uninstall JioTV Desktop…', enabled: app.isPackaged, click: () => { void uninstallPackagedApp(); } },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }] },
  ]));
}

ipcMain.handle('poc:runtime', () => ({
  electron: process.versions.electron,
  chromium: process.versions.chrome,
  os: process.platform,
  arch: process.arch,
  serviceOrigin: SERVICE_ORIGIN,
  service: jioTVService.getStatus(),
  cdm: cdmState,
}));

ipcMain.handle('poc:toggle-fullscreen', () => {
  if (!mainWindow) return false;
  const next = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(next);
  return next;
});

app.whenReady().then(async () => {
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
    createWindow();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const dialog = await import('electron').then(({ dialog }) => dialog);
    dialog.showErrorBox('JioTV Go unavailable', message);
    app.quit();
  }
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.on('before-quit', (event) => {
  mainWindow = null;
  if (isQuitting || jioTVService.getStatus().ownership !== 'app') return;
  event.preventDefault();
  isQuitting = true;
  void jioTVService.stop().finally(() => app.quit());
});
