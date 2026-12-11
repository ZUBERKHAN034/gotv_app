import { contextBridge, ipcRenderer } from 'electron';

if (process.isMainFrame && location.protocol === 'file:' && location.pathname.endsWith('/free-pip.html')) {
  contextBridge.exposeInMainWorld('goTvPiPBridge', {
    action: (action: 'toggle' | 'channel' | 'stop') => {
      if (['toggle', 'channel', 'stop'].includes(action)) ipcRenderer.send('pip:action', action);
    },
    onPlayback: (callback: (paused: boolean) => void) => {
      ipcRenderer.on('pip:playback', (_event, paused: boolean) => callback(paused));
    },
  });
}
