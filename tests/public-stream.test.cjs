const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
function load(file, globals = {}) {
  const exports = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(`src/renderer/${file}.ts`, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, URL, AbortController, AbortSignal, DOMException, TextDecoder, ...globals })
  return exports
}
const formats = load('stream-format')
test('format detection uses the path, MIME or manifest instead of misleading URL parameters', () => {
  assert.equal(formats.formatFromUrl('https://example.com/live.MPD?token=abc#v'), 'dash')
  assert.equal(formats.formatFromUrl('https://example.com/live?name=file.mpd'), null)
  assert.equal(formats.formatFromResponse('application/x-mpegURL; charset=utf-8', ''), 'hls')
  assert.equal(formats.formatFromResponse('', '\ufeff#EXTM3U\n'), 'hls')
  assert.equal(formats.formatFromResponse('text/plain', '<?xml version="1.0"?><MPD xmlns="x">'), 'dash')
})
test('extensionless HLS is detected and its response is cancelled without fetching media', async () => {
  let cancelled = false, reads = 0
  const f = load('stream-format', { fetch: async () => ({ ok: true, headers: { get: () => 'application/x-mpegURL' },
    body: { getReader: () => ({ read: async () => { reads++; return { done: true } }, cancel: async () => { cancelled = true } }) } }) })
  assert.equal(await f.detectStreamFormat('https://example.com/live', new AbortController().signal), 'hls')
  assert.equal(reads, 0); assert.equal(cancelled, true)
})
test('known formats skip probing; ambiguous binary responses have bounded reads', async () => {
  let fetches = 0, reads = 0, cancelled = false
  const f = load('stream-format', { fetch: async () => { fetches++; return { ok: true, headers: { get: () => '' }, body: { getReader: () => ({
    read: async () => { reads++; return { done: false, value: new Uint8Array(32768) } }, cancel: async () => { cancelled = true },
  }) } } } })
  assert.equal(await f.detectStreamFormat('https://example.com/live.m3u8', new AbortController().signal), 'hls')
  assert.equal(fetches, 0)
  assert.equal(await f.detectStreamFormat('https://example.com/video', new AbortController().signal), 'native')
  assert.equal(reads, 1); assert.equal(cancelled, true)
})
function deferred() { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }
function harness(detect = async () => 'dash', destroy = async () => {}) {
  const listeners = {}, video = { src: '', error: null, pause() {}, load() {}, play: async () => {}, removeAttribute() { this.src = '' }, addEventListener(k, cb) { listeners[k] = cb } }
  const variants = [{ id: 1, height: 720, bandwidth: 1000, language: 'en', active: true }, { id: 2, height: 1080, bandwidth: 2000, language: 'en' }]
  let attached = 0, scripts = 0
  class Player {
    configure() {} addEventListener() {} async attach() { attached++ } async load() {} destroy() { return destroy() }
    getVariantTracks() { return variants } getAudioTracks() { return [{ id: 3, language: 'en', active: true }] }
    selectVariantTrack(track) { variants.forEach(t => { t.active = t.id === track.id }) }
    selectAudioTrack() {}
  }
  const exports = load('public-stream', { window: { shaka: { Player, polyfill: { installAll() {} } } },
    document: { baseURI: 'file:///app/index.html', createElement: () => ({ remove() {} }), head: { append(script) { scripts++; script.onload() } } },
    require: name => name === './stream-format' ? { detectStreamFormat: detect } : name === './dash-manifest' ? load('dash-manifest') : { default: { isSupported: () => false } },
  })
  return { stream: new exports.PublicStream(video), video, listeners, attached: () => attached, scripts: () => scripts }
}
test('a late format probe cannot replace the channel selected afterwards', async () => {
  const pending = deferred()
  const h = harness(url => url.endsWith('/old') ? pending.promise : Promise.resolve('native'))
  const old = h.stream.load('https://example.com/old')
  await h.stream.load('https://example.com/new')
  pending.resolve('dash'); await old
  assert.equal(h.video.src, 'https://example.com/new')
  assert.equal(h.attached(), 0); assert.equal(h.scripts(), 0)
})
test('the next channel waits for the previous DASH player to detach', async () => {
  const retiring = deferred()
  const h = harness(async url => url.endsWith('.mpd') ? 'dash' : 'native', () => retiring.promise)
  await h.stream.load('https://example.com/one.mpd')
  const next = h.stream.load('https://example.com/two.mp4')
  await Promise.resolve(); await Promise.resolve()
  assert.equal(h.video.src, '')
  retiring.resolve(); await next
  assert.equal(h.video.src, 'https://example.com/two.mp4')
})
test('DASH quality and audio controls work without an HLS instance', async () => {
  const h = harness(); await h.stream.load('https://example.com/live.mpd')
  assert.equal(h.stream.levels().length, 2)
  h.stream.setLevel(1080)
  assert.equal(h.stream.autoLevel, false); assert.equal(h.stream.fixedLevel, 1080); assert.equal(h.stream.levelHeight, 1080)
  h.stream.setAudio(0); assert.equal(h.stream.audios()[0].key, 'en')
  h.stream.setLevel(-1); assert.equal(h.stream.autoLevel, true)
})
test('stopping playback suppresses late media errors', async () => {
  const h = harness(async () => 'native'); let errors = 0
  h.stream.onError = () => errors++
  await h.stream.load('https://example.com/movie.mp4'); h.stream.stop()
  h.video.error = { code: 4 }; h.listeners.error()
  assert.equal(errors, 0)
})

const { filterMisalignedDashVariants } = load('dash-manifest')
const xml = (tagName, attributes = {}, children = []) => ({ tagName, attributes, children })
function manifest(starts, { type = 'dynamic', aligned = 'true', repeat = '3' } = {}) {
  const set = xml('AdaptationSet', { segmentAlignment: aligned }, starts.map((start, i) => xml('Representation', { id: String(i) }, [
    xml('SegmentTemplate', { timescale: '1000', presentationTimeOffset: '5000' }, [xml('SegmentTimeline', {}, [xml('S', { t: String(start), d: '6000', r: repeat })])]),
  ])))
  return { root: xml('MPD', { type }, [xml('Period', {}, [set])]), set }
}
test('live DASH excludes an isolated timeline without changing valid timestamps or unrelated elements', () => {
  const { root, set } = manifest([100000, 200000000, 100000, 100000])
  const protection = xml('ContentProtection', { schemeIdUri: 'unchanged' })
  set.children.push(protection)
  const original = JSON.stringify(set.children[0])
  filterMisalignedDashVariants(root)
  assert.equal(set.children.length, 4)
  assert.equal(set.children.some(r => r.attributes.id === '1'), false)
  assert.equal(JSON.stringify(set.children[0]), original)
  assert.equal(set.children.includes(protection), true)
})
test('DASH leaves aligned, tied, static, unaligned and open-ended timelines untouched', () => {
  for (const [starts, options] of [
    [[100000, 101000, 99000, 100000], {}],
    [[100000, 100000, 200000000, 200000000], {}],
    [[100000, 200000000], {}],
    [[100000, 100000, 200000000], { type: 'static' }],
    [[100000, 100000, 200000000], { aligned: 'false' }],
    [[100000, 100000, 200000000], { repeat: '-1' }],
  ]) {
    const { root } = manifest(starts, options), before = JSON.stringify(root)
    filterMisalignedDashVariants(root)
    assert.equal(JSON.stringify(root), before)
  }
})
