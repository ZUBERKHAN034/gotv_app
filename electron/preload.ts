import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopRuntime, VistaarDesktopAPI } from '../shared/contracts';

const api: VistaarDesktopAPI = {
  getRuntime: () => ipcRenderer.invoke('desktop:runtime') as Promise<DesktopRuntime>,
  getChannels: () => ipcRenderer.invoke('provider:channels'),
  getPlayerUrl: (channelId) => ipcRenderer.invoke('provider:player-url', channelId),
  getLoginUrl: () => ipcRenderer.invoke('desktop:jio-login-url'),
  toggleFullscreen: () => ipcRenderer.invoke('desktop:toggle-fullscreen'),
  onServiceState(callback) {
    const listener = (_event: Electron.IpcRendererEvent, state: DesktopRuntime['service']) => callback(state);
    ipcRenderer.on('service-state', listener);
    return () => ipcRenderer.removeListener('service-state', listener);
  },
  onLicenseResult(callback) {
    const listener = (_event: Electron.IpcRendererEvent, result: { result: string; statusCode?: number; error?: string }) => callback(result);
    ipcRenderer.on('license-result', listener);
    return () => ipcRenderer.removeListener('license-result', listener);
  },
};

if (process.isMainFrame) contextBridge.exposeInMainWorld('vistaarDesktop', api);
