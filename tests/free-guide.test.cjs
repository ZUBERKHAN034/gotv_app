const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, writeFile, rm, utimes } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const { parseXmltv, xmltvTime } = require('../dist/electron/services/free-epg-parser.js');
const { FreeEpgService } = require('../dist/electron/services/free-epg.js');

function stamp(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}${p(date.getHours())}${p(date.getMinutes())}00 +0000`;
}

function programme(id, title, start, end, extra = '') {
  return `<programme channel="${id}" start="${stamp(start)}" stop="${stamp(end)}"><title>${title}</title>${extra}</programme>`;
}

test('XMLTV parser keeps matched programmes, dates and HTTPS artwork from gzip', async () => {
  assert.equal(xmltvTime('20261208150000 +0530'), Date.UTC(2026, 11, 8, 9, 30));
  assert.equal(xmltvTime('20260230090000 +0530'), null);
  const start = new Date(Date.UTC(2026, 11, 8, 10));
  const end = new Date(Date.UTC(2026, 11, 8, 11));
  const xml = `<tv><channel id="TravelxpHD.in"/>${programme('TravelxpHD.in', 'Journeys', start, end,
    '<desc>A journey</desc><date>2026</date><icon src="https://example.org/show.jpg"/>')}
    ${programme('Other.in', 'Unrelated', start, end)}</tv>`;
  const result = await parseXmltv(gzipSync(Buffer.from(xml)), ['TravelxpHD.in']);
  assert.deepEqual(result.channelIds, ['TravelxpHD.in']);
  assert.equal(result.programmes['TravelxpHD.in']?.[0].title, 'Journeys');
  assert.equal(result.programmes['TravelxpHD.in']?.[0].year, 2026);
  assert.equal(result.programmes['TravelxpHD.in']?.[0].poster, 'https://example.org/show.jpg');
  assert.equal(result.programmes['Other.in'], undefined);
  await assert.rejects(parseXmltv(Buffer.from('<!DOCTYPE tv><tv/>'), []), /DTD is not allowed/);
});

test('Free guide uses exact IDs, a unique base fallback, source priority, and file refresh', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'go-tv-free-guide-'));
  try {
    const service = new FreeEpgService(directory);
    const now = new Date();
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    const end = new Date(start); end.setDate(end.getDate() + 1);
    const first = path.join(directory, 'first.xml');
    const second = path.join(directory, 'second.xml');
    await writeFile(first, `<tv><channel id="News.in"/>${programme('News.in', 'First source', start, end)}</tv>`);
    await writeFile(second, `<tv><channel id="News.in"/><channel id="Music.in@SD"/>
      ${programme('News.in', 'Second source', start, end)}${programme('Music.in@SD', 'Exact music', start, end)}</tv>`);
    await service.addFile(first);
    await service.addFile(second);
    const ids = ['News.in@HD', 'Music.in@SD'];
    assert.equal((await service.programmes(ids[0], ids))[0].title, 'First source');
    assert.equal((await service.programmes(ids[1], ids))[0].title, 'Exact music');
    assert.equal((await service.status()).matchedChannels, 2);
    assert.deepEqual(await service.programmes(ids[0], ['News.in@HD', 'News.in@SD']), []);
    await writeFile(first, `<tv><channel id="News.in"/>${programme('News.in', 'Updated first source', start, end)}</tv>`);
    const later = new Date(Date.now() + 3000); await utimes(first, later, later);
    assert.equal((await service.programmes(ids[0], ids))[0].title, 'Updated first source');
    const oldStart = new Date(start); oldStart.setDate(oldStart.getDate() - 2);
    const oldEnd = new Date(end); oldEnd.setDate(oldEnd.getDate() - 2);
    await writeFile(first, `<tv><channel id="News.in"/>${programme('News.in', 'Expired source', oldStart, oldEnd)}</tv>`);
    const newest = new Date(Date.now() + 6000); await utimes(first, newest, newest);
    assert.equal((await service.programmes(ids[0], ids))[0].title, 'Second source');
    const sources = (await service.status()).sources;
    await service.remove(sources[0].id);
    assert.equal((await service.programmes(ids[0], ids))[0].title, 'Second source');
    assert.equal((await service.status()).sources.length, 1);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('manual guide refresh fetches again within the cache and retry windows', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'go-tv-guide-refresh-'));
  const originalFetch = global.fetch;
  let calls = 0;
  try {
    const service = new FreeEpgService(directory);
    await service.addUrl('https://example.org/guide.xml');
    global.fetch = async () => {
      calls++;
      if (calls === 2) throw new Error('Offline');
      return new Response('<tv><channel id="News.in"/></tv>', { status: 200 });
    };
    const first = await service.refresh(['News.in']);
    assert.equal(first.matchedChannels, 1);
    await service.refresh(['News.in']);
    assert.equal(calls, 2);
    const third = await service.refresh(['News.in']);
    assert.equal(calls, 3);
    assert.equal(third.matchedChannels, 1);
    assert.equal(third.sources[0].error, null);
  } finally {
    global.fetch = originalFetch;
    await rm(directory, { recursive: true, force: true });
  }
});
