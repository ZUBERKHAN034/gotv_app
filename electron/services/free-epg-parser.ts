import { createGunzip } from 'node:zlib';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { Readable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { SaxesParser } from 'saxes';
import type { DesktopProgram } from '../../shared/contracts';

const MAX_XML_BYTES = 300 * 1024 * 1024;
const MAX_PROGRAMMES = 150_000;

/** XMLTV timestamps must carry a timezone; guessing local time can put a show on the wrong day. */
export function xmltvTime(value: string): number | null {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s+([+-])(\d{2})(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi, s = '00', sign, zh, zm] = match;
  const year = Number(y), month = Number(mo), day = Number(d), hour = Number(h), minute = Number(mi), second = Number(s);
  const zoneHour = Number(zh), zoneMinute = Number(zm);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59 || zoneHour > 14 || zoneMinute > 59) return null;
  const local = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(local);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return local - (sign === '+' ? 1 : -1) * (zoneHour * 60 + zoneMinute) * 60_000;
}

export interface ParsedGuide {
  programmes: Record<string, DesktopProgram[]>;
  channelIds: string[];
  latestEnd: number;
}

export async function parseXmltv(bytes: Uint8Array, wantedIds: string[]): Promise<ParsedGuide> {
  const wanted = new Set(wantedIds.filter(Boolean));
  const programmes: Record<string, DesktopProgram[]> = Object.create(null);
  const channelIds = new Set<string>();
  let latestEnd = 0;
  let current: { id: string; start: number; end: number; title: string; desc: string; year?: number; poster?: string } | null = null;
  let field: 'title' | 'desc' | 'date' | null = null;
  let count = 0;
  const parser = new SaxesParser({ xmlns: false });
  parser.on('doctype', () => { throw new Error('XMLTV DTD is not allowed'); });
  parser.on('opentag', (tag) => {
    if (tag.name === 'channel') {
      const id = String(tag.attributes.id || '');
      if (wanted.has(id)) channelIds.add(id);
    } else if (tag.name === 'programme') {
      const id = String(tag.attributes.channel || '');
      const start = xmltvTime(String(tag.attributes.start || ''));
      const end = xmltvTime(String(tag.attributes.stop || ''));
      current = wanted.has(id) && start !== null && end !== null && end > start
        ? { id, start, end, title: '', desc: '' } : null;
    } else if (current && tag.name === 'icon') {
      const url = String(tag.attributes.src || '');
      if (url.length <= 2048) {
        try { const image = new URL(url); if (image.protocol === 'https:') current.poster = image.href; } catch { /* invalid feed image */ }
      }
    } else if (current && (tag.name === 'title' || tag.name === 'desc' || tag.name === 'date')) field = tag.name;
  });
  const addText = (value: string) => {
    if (!current || !field) return;
    if (field === 'date') {
      const year = Number(value.slice(0, 4));
      if (Number.isInteger(year) && year >= 1900 && year <= 2100) current.year = year;
    } else if (field === 'title') current.title = (current.title + value).slice(0, 250);
    else current.desc = (current.desc + value).slice(0, 4000);
  };
  parser.on('text', addText);
  parser.on('cdata', addText);
  parser.on('closetag', (tag) => {
    if (tag.name === 'title' || tag.name === 'desc' || tag.name === 'date') field = null;
    if (tag.name !== 'programme' || !current) return;
    const { id, start, end, title, desc, year, poster } = current;
    current = null;
    if (!title.trim()) return;
    if (++count > MAX_PROGRAMMES) throw new Error('XMLTV has too many matching programmes');
    (programmes[id] ||= []).push({ srno: 0, showtime: '', start, end, title: title.trim(), desc: desc.trim(), year, poster });
    latestEnd = Math.max(latestEnd, end);
  });

  const buffer = Buffer.from(bytes);
  const gzip = buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
  const stream = gzip ? Readable.from([buffer]).pipe(createGunzip()) : Readable.from([buffer]);
  const decoder = new StringDecoder('utf8');
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > MAX_XML_BYTES) throw new Error('XMLTV decompressed size exceeds limit');
    parser.write(decoder.write(Buffer.from(chunk)));
  }
  parser.write(decoder.end());
  parser.close();
  for (const list of Object.values(programmes)) list.sort((a, b) => a.start - b.start);
  return { programmes, channelIds: [...channelIds], latestEnd };
}

if (!isMainThread && parentPort) {
  const port = parentPort;
  const { bytes, wantedIds } = workerData as { bytes: Uint8Array; wantedIds: string[] };
  void parseXmltv(bytes, wantedIds).then((result) => port.postMessage({ ok: true, result }),
    (error: unknown) => port.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) }));
}
