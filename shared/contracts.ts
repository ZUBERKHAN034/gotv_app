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

export interface DesktopProgram {
  srno: number;
  title: string;
  showtime: string;
  start: number;
  end: number;
  desc: string;
  poster?: string;
  year?: number;
}

export interface FreeGuideSource {
  id: string;
  kind: 'url' | 'file';
  label: string;
  fetchedAt: number;
  attemptedAt: number;
  error: string | null;
}

export interface FreeGuideStatus {
  sources: FreeGuideSource[];
  matchedChannels: number;
  catalogChannels: number;
  availableThrough: number;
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

export interface JioPlayerState {
  ready: boolean;
  paused: boolean;
  muted: boolean;
  volume: number;
  autoQuality: boolean;
  qualities: Array<{ index: number; label: string; bitrate: number; selected: boolean }>;
  audios: Array<{ index: number; label: string; language: string; selected: boolean }>;
}

export type JioPlayerAction = 'play' | 'pause' | 'volume' | 'mute' | 'quality' | 'audio' | 'aspect';

export interface GoTvDesktopAPI {
  detectCountry(): Promise<string | null>;
  getRuntime(): Promise<DesktopRuntime>;
  getChannels(): Promise<DesktopChannel[]>;
  getEPG(channelId: string, offset?: number): Promise<DesktopProgram[]>;
  getFreeEPG(tvgId: string, catalogTvgIds: string[], offset?: number): Promise<DesktopProgram[]>;
  getFreeGuideStatus(): Promise<FreeGuideStatus>;
  refreshFreeGuides(catalogTvgIds: string[]): Promise<FreeGuideStatus>;
  addFreeGuideUrl(url: string): Promise<FreeGuideStatus>;
  chooseFreeGuideFile(): Promise<FreeGuideStatus | null>;
  removeFreeGuideSource(id: string): Promise<FreeGuideStatus>;
  getPlayerUrl(channelId: string, preferredAudioLanguages?: string[]): Promise<string>;
  getJioPlayerState(channelId: string): Promise<JioPlayerState>;
  controlJioPlayer(channelId: string, action: JioPlayerAction, value?: number | boolean | string): Promise<JioPlayerState>;
  checkPremiumEntitlement(channelId: string): Promise<'entitled' | 'not-entitled' | 'unknown'>;
  sendLoginOtp(phoneNumber: string): Promise<boolean>;
  verifyLoginOtp(phoneNumber: string, otp: string): Promise<{ ok: boolean; message: string }>;
  logoutJio(): Promise<void>;
  toggleFullscreen(): Promise<boolean>;
  setFullscreen(enabled: boolean): Promise<boolean>;
  onServiceState(callback: (state: DesktopRuntime['service']) => void): () => void;
  onLicenseResult(callback: (result: { result: string; statusCode?: number; error?: string }) => void): () => void;
  onPlayerMetrics(callback: (metrics: PlayerMetrics) => void): () => void;
}

declare global {
  interface Window { goTvDesktop: GoTvDesktopAPI }
}
