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

/** Share sidebar/player probes without carrying results across account changes. */
export function createEntitlementChecker(origin: string, request: typeof fetch = fetch) {
  const cache = new Map<string, { value: PremiumEntitlement; expires: number }>();
  const pending = new Map<string, Promise<PremiumEntitlement>>();
  let generation = 0;
  return {
    clear() { generation++; cache.clear(); pending.clear(); },
    check(id: string): Promise<PremiumEntitlement> {
      const hit = cache.get(id);
      if (hit && hit.expires > Date.now()) return Promise.resolve(hit.value);
      const existing = pending.get(id);
      if (existing) return existing;
      const started = generation;
      const task = checkPremiumEntitlement(id, origin, request).then(value => {
        if (started !== generation) return 'unknown' as const;
        if (value !== 'unknown') {
          if (cache.size >= 512) cache.delete(cache.keys().next().value!);
          cache.set(id, { value, expires: Date.now() + 60_000 });
        }
        return value;
      }).finally(() => { if (pending.get(id) === task) pending.delete(id); });
      pending.set(id, task);
      return task;
    },
  };
}
