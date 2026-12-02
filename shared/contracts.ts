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

export interface VistaarDesktopAPI {
  getRuntime(): Promise<DesktopRuntime>;
  getChannels(): Promise<DesktopChannel[]>;
  getPlayerUrl(channelId: string): Promise<string>;
  getLoginUrl(): Promise<string>;
  toggleFullscreen(): Promise<boolean>;
  onServiceState(callback: (state: DesktopRuntime['service']) => void): () => void;
  onLicenseResult(callback: (result: { result: string; statusCode?: number; error?: string }) => void): () => void;
}

declare global {
  interface Window { vistaarDesktop: VistaarDesktopAPI }
}
