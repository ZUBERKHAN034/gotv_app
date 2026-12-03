import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopRuntime, PlayerMetrics, VistaarDesktopAPI } from '../shared/contracts';

const SERVICE_ORIGIN = 'http://127.0.0.1:5001';

const api: VistaarDesktopAPI = {
  getRuntime: () => ipcRenderer.invoke('desktop:runtime') as Promise<DesktopRuntime>,
  getChannels: () => ipcRenderer.invoke('provider:channels'),
  getPlayerUrl: (channelId) => ipcRenderer.invoke('provider:player-url', channelId),
  sendLoginOtp: (phoneNumber) => ipcRenderer.invoke('desktop:jio-send-otp', phoneNumber),
  verifyLoginOtp: (phoneNumber, otp) => ipcRenderer.invoke('desktop:jio-verify-otp', phoneNumber, otp),
  logoutJio: () => ipcRenderer.invoke('desktop:jio-logout'),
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
  onPlayerMetrics(callback) {
    const listener = (_event: Electron.IpcRendererEvent, metrics: PlayerMetrics) => callback(metrics);
    ipcRenderer.on('player:metrics', listener);
    return () => ipcRenderer.removeListener('player:metrics', listener);
  },
};

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('vistaarDesktop', api);
} else if (location.origin === SERVICE_ORIGIN) {
  const match = location.pathname.match(/^\/(?:play|mpd|player)\/(\d{1,8})\/?$/);
  if (match) observePlayer(match[1]);
}

function observePlayer(channelId: string): void {
  const observed = new WeakSet<HTMLVideoElement>();
  const scan = (): void => {
    document.querySelectorAll('video').forEach((video) => {
      if (observed.has(video)) return;
      observed.add(video);
      const report = (): void => {
        const quality = video.getVideoPlaybackQuality?.();
        const audio = (video as HTMLVideoElement & { webkitAudioDecodedByteCount?: number }).webkitAudioDecodedByteCount;
        const state: PlayerMetrics['state'] = video.error ? 'error' : video.ended ? 'ended' : video.paused ? 'paused' : video.readyState < 3 ? 'loading' : 'playing';
        const metrics: PlayerMetrics = {
          channelId,
          state,
          readyState: video.readyState,
          width: video.videoWidth,
          height: video.videoHeight,
          decodedFrames: quality ? quality.totalVideoFrames : null,
          decodedAudioBytes: typeof audio === 'number' ? audio : null,
          muted: video.muted,
          volume: video.volume,
          mediaError: video.error?.code ?? null,
        };
        ipcRenderer.send('player:metrics', metrics);
      };
      for (const event of ['playing', 'pause', 'waiting', 'canplay', 'timeupdate', 'volumechange', 'error', 'encrypted']) video.addEventListener(event, report);
      report();
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan, { once: true });
  else scan();
  if (document.documentElement) new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
}
