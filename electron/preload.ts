import { ipcRenderer } from 'electron';

function row(label: string, value = 'Checking…'): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'poc-row';
  const key = document.createElement('span');
  key.textContent = label;
  const val = document.createElement('strong');
  val.dataset.key = label;
  val.textContent = value;
  el.append(key, val);
  return el;
}

function mountPanel(): void {
  if (!document.body || document.getElementById('jiotv-drm-poc')) return;
  const style = document.createElement('style');
  style.textContent = `
    #jiotv-drm-poc{position:fixed;z-index:2147483647;right:14px;top:14px;width:330px;max-height:75vh;overflow:auto;padding:14px 16px;background:#10151df2;color:#f4f6fa;border:1px solid #3b4658;border-radius:12px;font:12px/1.45 -apple-system,BlinkMacSystemFont,sans-serif;box-shadow:0 10px 35px #0008}
    #jiotv-drm-poc h2{margin:0 0 8px;font-size:15px}#jiotv-drm-poc p{margin:6px 0;color:#b9c2d0}
    #jiotv-drm-poc .poc-row{display:flex;justify-content:space-between;gap:10px;border-top:1px solid #ffffff18;padding:5px 0}
    #jiotv-drm-poc strong{max-width:65%;text-align:right;overflow-wrap:anywhere;color:#c9f1d2;font-weight:600}
    #jiotv-drm-poc .error{color:#ffb5ad}#jiotv-drm-poc button{margin-top:8px;padding:5px 9px;color:white;background:#283449;border:1px solid #53617a;border-radius:6px}
  `;
  const panel = document.createElement('aside');
  panel.id = 'jiotv-drm-poc';
  const title = document.createElement('h2');
  title.textContent = 'JioTV • DRM diagnostics';
  const note = document.createElement('p');
  note.textContent = 'EME and CDM initialization are diagnostics, not proof of playback.';
  panel.append(title, note);
  for (const label of ['Electron', 'Chromium', 'OS / architecture', 'JioTV Go', 'Service lifecycle', 'Selected channel', 'EME API', 'Widevine key system', 'CDM initialization', 'CDM component', 'License request', 'Media state']) panel.append(row(label));
  const reload = document.createElement('button');
  reload.textContent = 'Reload player';
  reload.addEventListener('click', () => location.reload());
  const fullscreen = document.createElement('button');
  fullscreen.id = 'poc-fullscreen';
  fullscreen.textContent = 'Fullscreen';
  fullscreen.addEventListener('click', async () => {
    const active = await ipcRenderer.invoke('poc:toggle-fullscreen');
    fullscreen.textContent = active ? 'Exit fullscreen' : 'Fullscreen';
  });
  panel.append(reload, fullscreen);
  document.head.append(style);
  document.body.append(panel);

  const set = (label: string, value: string, error = false): void => {
    const node = panel.querySelector<HTMLElement>(`[data-key="${label}"]`);
    if (node) {
      node.textContent = value;
      node.classList.toggle('error', error);
    }
  };

  const updateChannel = (): void => {
    const match = location.pathname.match(/^\/(?:play|player|clappr)\/([^/]+)/);
    set('Selected channel', match ? `id ${decodeURIComponent(match[1])}` : 'none (browse JioTV Go)');
  };
  updateChannel();
  window.setInterval(updateChannel, 750);

  void ipcRenderer.invoke('poc:runtime').then(async (info: {
    electron: string; chromium: string; os: string; arch: string; serviceOrigin: string;
    service: { running: boolean; ownership: 'app' | 'external' | 'stopped'; error: string | null };
    cdm: { ready: boolean; status: unknown; error: string | null };
  }) => {
    set('Electron', info.electron);
    set('Chromium', info.chromium);
    set('OS / architecture', `${info.os} / ${info.arch}`);
    set('JioTV Go', info.service.running ? `reachable (${info.serviceOrigin})` : 'not running', !info.service.running);
    set('Service lifecycle', info.service.ownership === 'app' ? 'started by this app; stops on quit' : info.service.ownership === 'external' ? 'already running; left untouched on quit' : 'stopped');
    set('CDM component', JSON.stringify(info.cdm.status));
    if (info.cdm.error) set('CDM initialization', info.cdm.error, true);
    else set('CDM initialization', info.cdm.ready ? 'component ready; EME check pending' : 'not ready', !info.cdm.ready);

    const eme = typeof navigator.requestMediaKeySystemAccess === 'function';
    set('EME API', eme ? 'available' : 'unavailable', !eme);
    if (!eme) {
      set('Widevine key system', 'not tested (no EME API)', true);
      return;
    }
    try {
      const access = await navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{
        initDataTypes: ['cenc'],
        distinctiveIdentifier: 'optional',
        persistentState: 'optional',
        sessionTypes: ['temporary'],
        videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.640028"', robustness: '' }],
        audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"', robustness: '' }],
      }]);
      set('Widevine key system', 'exposed');
      try {
        await access.createMediaKeys();
        set('CDM initialization', 'MediaKeys created');
      } catch (error) {
        set('CDM initialization', error instanceof Error ? error.message : String(error), true);
      }
    } catch (error) {
      set('Widevine key system', error instanceof Error ? error.message : String(error), true);
      set('CDM initialization', 'not reached', true);
    }
  }).catch((error) => {
    set('JioTV Go', 'runtime diagnostics failed', true);
    set('CDM initialization', error instanceof Error ? error.message : String(error), true);
  });

  ipcRenderer.on('service-state', (_event, state: { running: boolean; ownership: 'app' | 'external' | 'stopped'; error: string | null }) => {
    set('JioTV Go', state.running ? `reachable (${location.origin})` : 'not running', !state.running);
    set('Service lifecycle', state.ownership === 'app' ? 'started by this app; stops on quit' : state.ownership === 'external' ? 'already running; left untouched on quit' : state.error ?? 'stopped', !state.running);
  });

  ipcRenderer.on('license-result', (_event, result: { result: string; statusCode?: number; error?: string }) => {
    set('License request', result.error ? `failed: ${result.error}` : result.result, Boolean(result.error) || result.result !== 'HTTP success');
  });
  ipcRenderer.on('cdm-state', (_event, state: { ready: boolean; status: unknown; error: string | null }) => {
    set('CDM component', JSON.stringify(state.status));
    set('CDM initialization', state.ready ? 'component ready; EME check pending' : state.error ?? 'not ready', !state.ready);
  });

  const observedDocuments = new WeakSet<Document>();
  const observedFrames = new WeakSet<HTMLIFrameElement>();
  const attachVideos = (doc: Document): void => {
    if (observedDocuments.has(doc)) return;
    observedDocuments.add(doc);
    const scan = (): void => {
      doc.querySelectorAll('video').forEach((video) => {
        if (video.dataset.pocObserved) return;
        video.dataset.pocObserved = 'true';
        const update = (): void => {
          const audio = video.muted || video.volume === 0 ? 'muted' : 'enabled';
          const decodedAudioBytes = (video as HTMLVideoElement & { webkitAudioDecodedByteCount?: number }).webkitAudioDecodedByteCount;
          const decodedAudio = typeof decodedAudioBytes === 'number' ? `; decoded audio bytes=${decodedAudioBytes}` : '';
          const frames = video.getVideoPlaybackQuality?.().totalVideoFrames;
          const dimensions = video.videoWidth && video.videoHeight ? `; ${video.videoWidth}×${video.videoHeight}` : '';
          const decodedFrames = typeof frames === 'number' ? `; decoded frames=${frames}` : '';
          set('Media state', `${video.paused ? 'paused' : 'playing'}; readyState=${video.readyState}${dimensions}${decodedFrames}; audio ${audio}${decodedAudio}${video.error ? `; media error ${video.error.code}` : ''}`, Boolean(video.error));
        };
        for (const event of ['playing', 'pause', 'waiting', 'canplay', 'timeupdate', 'volumechange', 'error', 'encrypted']) video.addEventListener(event, update);
        update();
      });
      doc.querySelectorAll('iframe').forEach((frame) => {
        if (!observedFrames.has(frame)) {
          observedFrames.add(frame);
          frame.addEventListener('load', () => {
            try { if (frame.contentDocument) attachVideos(frame.contentDocument); } catch { /* Cross-origin frames are intentionally ignored. */ }
          });
        }
        try { if (frame.contentDocument) attachVideos(frame.contentDocument); } catch { /* Cross-origin frames are intentionally ignored. */ }
      });
    };
    scan();
    if (doc.documentElement) new MutationObserver(scan).observe(doc.documentElement, { childList: true, subtree: true });
  };
  attachVideos(document);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountPanel, { once: true });
else mountPanel();
