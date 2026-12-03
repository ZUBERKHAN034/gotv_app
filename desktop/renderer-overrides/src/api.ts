import { Store } from './store';
import type { Channel, Play, Program } from './types';
import { JioTVGoProvider } from './providers/jiotv-go';

/** Thin provider facade. Jio auth and playback credentials stay inside JioTV Go. */
export const DEVICE_LIMIT = 'device_limit';
export class ApiError extends Error {}
type Headers = Record<string, string>;

export async function text(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new ApiError('HTTP ' + response.status);
  return response.text();
}

export async function sendOtp(_phone: string): Promise<string | null> {
  return 'Use the sign-in form in Vistaar Desktop.';
}
export async function verifyOtp(_phone: string, _otp: string): Promise<string | null> { return 'Use the sign-in form in Vistaar Desktop.'; }
export async function expireAllUsers(): Promise<string | null> { return 'This account action is unavailable in the desktop app.'; }
export async function logoutRemote(): Promise<void> { await window.vistaarDesktop.logoutJio(); }
export function authHeaders(_channelId = '0', _srno = 0): Headers { return {}; }
export async function beginSession(): Promise<void> { /* Session registration is owned by JioTV Go. */ }

export async function channels(): Promise<Channel[]> {
  return JioTVGoProvider.getChannels();
}

/** Programme data is intentionally empty until a JioTV Go EPG endpoint is verified for the bundled release. */
export async function epg(channelId: string, offset = 0): Promise<Program[]> { return JioTVGoProvider.getEPG(channelId, offset); }
export async function nowPlaying(_channelId: string): Promise<Program | null> { return null; }

/** Catalogue probing needs a stable result; this marker is never sent to a media element. */
export async function streamUrl(channel: Channel, _program: Program | null): Promise<Play> {
  if (channel.url) return { url: channel.url, dash: channel.url.split('?')[0].endsWith('.mpd'), license: '' };
  if (!Store.loggedIn) throw new ApiError('Connect your account before browsing live channels.');
  return JioTVGoProvider.getPlaybackSource(channel);
}
