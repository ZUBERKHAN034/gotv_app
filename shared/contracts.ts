export interface DesktopChannel {
  id: string;
  name: string;
  order: number;
  languageId: number;
  genreId: number;
  hd: boolean;
  logo: string;
  premium: boolean;
}

export interface DesktopRuntime {
  electron: string;
  chromium: string;
  platform: string;
  architecture: string;
  serviceOrigin: string;
  service: { running: boolean; ownership: 'app' | 'external' | 'stopped'; error: string | null };
  cdm: { ready: boolean; status: unknown; error: string | null };
}

export interface PlayerMetrics {
  channelId: string;
  state: 'loading' | 'playing' | 'paused' | 'ended' | 'error';
  readyState: number;
  width: number;
  height: number;
  decodedFrames: number | null;
  decodedAudioBytes: number | null;
  muted: boolean;
  volume: number;
  mediaError: number | null;
}

export interface VistaarDesktopAPI {
  getRuntime(): Promise<DesktopRuntime>;
  getChannels(): Promise<DesktopChannel[]>;
  getPlayerUrl(channelId: string): Promise<string>;
  sendLoginOtp(phoneNumber: string): Promise<boolean>;
  verifyLoginOtp(phoneNumber: string, otp: string): Promise<{ ok: boolean; message: string }>;
  logoutJio(): Promise<void>;
  toggleFullscreen(): Promise<boolean>;
  onServiceState(callback: (state: DesktopRuntime['service']) => void): () => void;
  onLicenseResult(callback: (result: { result: string; statusCode?: number; error?: string }) => void): () => void;
  onPlayerMetrics(callback: (metrics: PlayerMetrics) => void): () => void;
}

declare global {
  interface Window { vistaarDesktop: VistaarDesktopAPI }
}
