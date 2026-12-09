/** A stream preflight checks this account without returning a stream or credentials to the renderer. */
export type PremiumEntitlement = 'entitled' | 'not-entitled' | 'unknown';

export async function checkPremiumEntitlement(
  channelId: string,
  serviceOrigin: string,
  request: typeof fetch = fetch,
): Promise<PremiumEntitlement> {
  if (!/^\d{1,8}$/.test(channelId)) throw new Error('Invalid channel identifier');
  try {
    // JioTV Go v3.22.0 calls the playback API here. Its successful MPD result
    // redirects; an account without the pack returns "No eligible plans found".
    // Other failures do not prove the account lacks a subscription.
    const response = await request(`${serviceOrigin}/live/mpd/${channelId}`, {
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    });
    if (response.status === 302) return 'entitled';
    if (response.status >= 400) {
      const body = (await response.text()).slice(0, 4096);
      if (/No eligible plans found/i.test(body)) return 'not-entitled';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}
