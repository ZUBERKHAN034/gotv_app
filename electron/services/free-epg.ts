import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { DesktopProgram, FreeGuideSource, FreeGuideStatus } from '../../shared/contracts';
import type { ParsedGuide } from './free-epg-parser';

const MAX_DOWNLOAD = 80 * 1024 * 1024;
const REFRESH_MS = 24 * 3600_000;
const RETRY_MS = 60 * 60_000;
const MAX_REDIRECTS = 3;
const ID_PATTERN = /^[\w.:-]+(?:@[\w.:-]+)?$/;

interface SavedSource {
  id: string;
  kind: 'url' | 'file';
  value: string;
  fetchedAt: number;
  attemptedAt: number;
}

interface IndexedGuide { signature: string; fetchedAt: number; guide: ParsedGuide }

function safeUrl(value: string): string {
  if (value.length > 2048) throw new Error('Guide URL is too long');
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error('Enter a valid HTTPS XMLTV URL'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('Use an HTTPS URL without credentials or a fragment');
  return url.href;
}

async function download(urlText: string): Promise<Buffer> {
  let url = safeUrl(urlText);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000), headers: { Accept: 'application/xml, text/xml, application/gzip, */*' } });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location || redirects === MAX_REDIRECTS) throw new Error('Guide redirected too many times');
      url = safeUrl(new URL(location, url).href);
      continue;
    }
    if (!response.ok || !response.body) throw new Error(`Guide download failed (HTTP ${response.status})`);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      const part = Buffer.from(chunk);
      size += part.length;
      if (size > MAX_DOWNLOAD) throw new Error('Guide download exceeds size limit');
      chunks.push(part);
    }
    return Buffer.concat(chunks, size);
  }
  throw new Error('Guide redirected too many times');
}

function parseInWorker(bytes: Buffer, wantedIds: string[]): Promise<ParsedGuide> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'free-epg-parser.js'), {
      workerData: { bytes, wantedIds }, resourceLimits: { maxOldGenerationSizeMb: 384 },
    });
    const timer = setTimeout(() => { void worker.terminate(); reject(new Error('Guide parsing timed out')); }, 60_000);
    let settled = false;
    worker.once('message', (message: { ok: boolean; result?: ParsedGuide; error?: string }) => {
      settled = true; clearTimeout(timer);
      void worker.terminate();
      if (message.ok && message.result) resolve(message.result);
      else reject(new Error(message.error || 'Could not parse XMLTV'));
    });
    worker.once('error', (error) => { if (!settled) { settled = true; clearTimeout(timer); reject(error); } });
    worker.once('exit', (code) => { if (!settled) { settled = true; clearTimeout(timer); reject(new Error(`Guide parser exited (${code})`)); } });
  });
}

function validCatalog(ids: unknown): string[] {
  if (!Array.isArray(ids) || ids.length > 3000) throw new Error('Invalid channel list');
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && ID_PATTERN.test(id) && id.length <= 120))];
}

function candidates(ids: string[]): string[] {
  const baseCount = new Map<string, number>();
  for (const id of ids) { const base = id.split('@')[0]; baseCount.set(base, (baseCount.get(base) || 0) + 1); }
  return [...new Set(ids.concat(ids.filter((id) => baseCount.get(id.split('@')[0]) === 1).map((id) => id.split('@')[0])))];
}

function providerId(id: string, guide: ParsedGuide, baseCount: Map<string, number>, guideIds: Set<string>): string | null {
  if (guideIds.has(id) || guide.programmes[id]) return id;
  const base = id.split('@')[0];
  if (base !== id && baseCount.get(base) === 1 && (guideIds.has(base) || guide.programmes[base])) return base;
  return null;
}

export class FreeEpgService {
  private sources: SavedSource[] | null = null;
  private indexed = new Map<string, IndexedGuide>();
  private pending = new Map<string, Promise<ParsedGuide>>();
  private errors = new Map<string, string>();
  private matched = 0;
  private total = 0;

  constructor(private readonly directory: string) {}

  private get configPath(): string { return path.join(this.directory, 'sources.json'); }
  private cachePath(id: string): string { return path.join(this.directory, `${id}.xmltv`); }
  private async saved(): Promise<SavedSource[]> {
    if (this.sources) return this.sources;
    try {
      const parsed: unknown = JSON.parse(await readFile(this.configPath, 'utf8'));
      this.sources = Array.isArray(parsed) ? parsed.filter((source): source is SavedSource =>
        source && typeof source === 'object' && typeof source.id === 'string' &&
        (source.kind === 'url' || source.kind === 'file') && typeof source.value === 'string') : [];
    } catch { this.sources = []; }
    return this.sources;
  }
  private async persist(): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    await writeFile(this.configPath, JSON.stringify(await this.saved()), { mode: 0o600 });
  }
  private publicSource(source: SavedSource): FreeGuideSource {
    let label = 'Local XMLTV file';
    if (source.kind === 'url') { try { label = new URL(source.value).hostname; } catch { /* saved configuration may be old */ } }
    else label = path.basename(source.value);
    return { id: source.id, kind: source.kind, label, fetchedAt: source.fetchedAt, attemptedAt: source.attemptedAt, error: this.errors.get(source.id) || null };
  }
  async status(): Promise<FreeGuideStatus> {
    return { sources: (await this.saved()).map((source) => this.publicSource(source)), matchedChannels: this.matched, catalogChannels: this.total,
      availableThrough: Math.max(0, ...[...this.indexed.values()].map((entry) => entry.guide.latestEnd)) };
  }
  async addUrl(value: string): Promise<FreeGuideStatus> {
    const url = safeUrl(value);
    const sources = await this.saved();
    if (!sources.some((source) => source.kind === 'url' && source.value === url)) {
      sources.push({ id: createHash('sha256').update(url).digest('hex').slice(0, 24), kind: 'url', value: url, fetchedAt: 0, attemptedAt: 0 });
      await this.persist();
    }
    return this.status();
  }
  async addFile(filePath: string): Promise<FreeGuideStatus> {
    const sources = await this.saved();
    if (!sources.some((source) => source.kind === 'file' && source.value === filePath)) {
      sources.push({ id: createHash('sha256').update(filePath).digest('hex').slice(0, 24), kind: 'file', value: filePath, fetchedAt: 0, attemptedAt: 0 });
      await this.persist();
    }
    return this.status();
  }
  async remove(id: string): Promise<FreeGuideStatus> {
    const sources = await this.saved();
    const index = sources.findIndex((source) => source.id === id);
    if (index >= 0) { sources.splice(index, 1); this.indexed.delete(id); this.errors.delete(id); await rm(this.cachePath(id), { force: true }); await this.persist(); }
    return this.status();
  }

  private async load(source: SavedSource, ids: string[], force = false): Promise<ParsedGuide> {
    const signature = createHash('sha256').update(ids.join('\0')).digest('hex');
    const indexed = this.indexed.get(source.id);
    if (source.kind === 'file') source.fetchedAt = (await stat(source.value)).mtimeMs;
    if (!force && indexed?.signature === signature && indexed.fetchedAt === source.fetchedAt &&
        (source.kind === 'file' || Date.now() - source.fetchedAt < REFRESH_MS || Date.now() - source.attemptedAt < RETRY_MS)) return indexed.guide;
    const pendingKey = source.id + ':' + signature + (force ? ':refresh' : '');
    const current = this.pending.get(pendingKey);
    if (current) return current;
    const task = (async () => {
      let bytes: Buffer | null = null;
      if (source.kind === 'file') {
        bytes = await readFile(source.value);
        if (bytes.length > MAX_DOWNLOAD) throw new Error('Guide file exceeds size limit');
      } else {
        const cached = existsSync(this.cachePath(source.id));
        const now = Date.now();
        if (force || ((!cached || now - source.fetchedAt >= REFRESH_MS) && now - source.attemptedAt >= RETRY_MS)) {
          source.attemptedAt = now;
          await this.persist();
          try {
            const fetched = await download(source.value);
            const parsed = await parseInWorker(fetched, candidates(ids));
            await writeFile(this.cachePath(source.id), fetched, { mode: 0o600 });
            source.fetchedAt = Date.now();
            await this.persist();
            this.indexed.set(source.id, { signature, fetchedAt: source.fetchedAt, guide: parsed });
            this.errors.delete(source.id);
            return parsed;
          } catch (error) {
            this.errors.set(source.id, error instanceof Error ? error.message : 'Could not update guide');
            if (!cached) throw error;
          }
        }
        bytes = await readFile(this.cachePath(source.id));
      }
      const parsed = await parseInWorker(bytes, candidates(ids));
      this.indexed.set(source.id, { signature, fetchedAt: source.fetchedAt, guide: parsed });
      return parsed;
    })();
    this.pending.set(pendingKey, task);
    try { return await task; } finally { this.pending.delete(pendingKey); }
  }

  /** Explicit user refresh bypasses the normal cache and retry windows. */
  async refresh(rawCatalog: unknown): Promise<FreeGuideStatus> {
    const ids = validCatalog(rawCatalog);
    this.total = ids.length;
    const baseCount = new Map<string, number>();
    for (const id of ids) {
      const base = id.split('@')[0];
      baseCount.set(base, (baseCount.get(base) || 0) + 1);
    }
    const matched = new Set<string>();
    for (const source of await this.saved()) {
      try {
        const guide = await this.load(source, ids, true);
        const guideIds = new Set(guide.channelIds);
        for (const id of ids) if (providerId(id, guide, baseCount, guideIds)) matched.add(id);
      } catch (error) { this.errors.set(source.id, error instanceof Error ? error.message : 'Could not load guide'); }
    }
    this.matched = matched.size;
    return this.status();
  }

  async programmes(id: string, rawCatalog: unknown, offset = 0): Promise<DesktopProgram[]> {
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || !Number.isInteger(offset) || offset < 0 || offset > 6) return [];
    const ids = validCatalog(rawCatalog);
    if (!ids.includes(id)) return [];
    this.total = ids.length;
    const sources = await this.saved();
    if (!sources.length) return [];
    const matched = new Set<string>();
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const start = new Date(today); start.setDate(start.getDate() + offset);
    const end = new Date(start); end.setDate(end.getDate() + 1);
    const baseCount = new Map<string, number>();
    for (const channelId of ids) {
      const base = channelId.split('@')[0];
      baseCount.set(base, (baseCount.get(base) || 0) + 1);
    }
    let selected: DesktopProgram[] = [];
    let resolved = false;
    for (const source of sources) {
      try {
        const guide = await this.load(source, ids);
        const guideIds = new Set(guide.channelIds);
        for (const channelId of ids) if (providerId(channelId, guide, baseCount, guideIds)) matched.add(channelId);
        if (!resolved) {
          const match = providerId(id, guide, baseCount, guideIds);
          if (match) {
            const day = (guide.programmes[match] || []).filter((program) => program.start < end.getTime() && program.end > start.getTime());
            if (day.length) { selected = day; resolved = true; }
          }
        }
      } catch (error) { this.errors.set(source.id, error instanceof Error ? error.message : 'Could not load guide'); }
    }
    this.matched = matched.size;
    return selected;
  }
}
