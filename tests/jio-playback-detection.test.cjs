const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const built = fs.readFileSync('dist/electron/main.js', 'utf8')
function extract(name, next) {
  return vm.runInNewContext(`(${built.slice(built.indexOf(`function ${name}(`), built.indexOf(next, built.indexOf(`function ${name}(`)))})`)
}
const monitor = extract('playbackMonitorScript', '\nfunction inspectPlayerFrame(')
const control = extract('playerControlScript', '\nlet cdmState')
function video(extra = {}) {
  return { paused: false, ended: false, error: null, readyState: 2, volume: 1, muted: false,
    videoWidth: 1280, videoHeight: 720, addEventListener() {}, ...extra }
}
test('startup recognizes an already playing video without a provider-specific ID or future buffer', async () => {
  const v = video()
  const metrics = await vm.runInNewContext(monitor('123'), {
    document: { querySelector: selector => selector === 'video' ? v : null },
    setInterval: () => 1, clearInterval() {},
  })
  assert.equal(metrics.state, 'playing')
  assert.equal(metrics.readyState, 2)
})
test('independent media state distinguishes playing from buffering, paused and failed video', () => {
  for (const [extra, playing] of [[{}, true], [{ readyState: 1 }, false], [{ paused: true }, false], [{ error: { code: 3 } }, false], [{ ended: true }, false]]) {
    const state = vm.runInNewContext(control(), { document: { querySelector: () => video(extra) }, window: {} })
    assert.equal(state.playing, playing)
  }
})
test('public fallback matching works in the isolated player without session or language initialization', () => {
  const exports = {}
  const free = { channels: [{ id: 'f-insync', name: 'In Sync HD', url: 'https://example.com/live.m3u8' }], shown: [] }
  const code = ts.transpileModule(fs.readFileSync('src/renderer/catalog.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  vm.runInNewContext(code, { exports, require: name => name === './free' ? { Free: free }
    : name === './store' ? { Store: { loggedIn: false, jioAvailable: true } } : {} })
  exports.Catalog.all = [{ id: '123', name: 'INSYNC' }, { id: '124', name: 'Unrelated' }]
  assert.equal(exports.Catalog.freeTwinOf('123'), free.channels[0])
  assert.equal(exports.Catalog.freeTwinOf('124'), null)
})

test('a Jio failure tries the signed-in HLS player once before a public fallback', async () => {
  const source = fs.readFileSync('src/renderer/ui/player.ts', 'utf8')
  const retry = source.slice(source.indexOf('  function retryJioHls('), source.indexOf('  function fallbackToFree('))
  const fallback = source.slice(source.indexOf('  async function tryAvailableFallback('), source.indexOf('  async function tryFreeBackup('))
  const code = ts.transpileModule(retry + fallback + '\nexports.attempt = tryAvailableFallback;', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const calls = [], exports = {}, ch = { id: '1286', url: '' }
  vm.runInNewContext(code, { exports, attemptedJioHls: new Set(), disposed: false,
    clearTimeout() {}, jioFailureTimer: 1, gen: 2, index: 0, channels: [ch],
    tune: () => calls.push('jio-hls'), fallbackToFree: () => { calls.push('go-tv'); return true },
  })
  assert.equal(await exports.attempt(ch, 1), false)
  assert.deepEqual(calls, [])
  assert.equal(await exports.attempt(ch, 2), true)
  assert.deepEqual(calls, ['jio-hls'])
  assert.equal(await exports.attempt(ch, 2), true)
  assert.deepEqual(calls, ['jio-hls', 'go-tv'])
})

const healthExports = {}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/renderer/jio-playback-health.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: healthExports })
const healthy = { ready: true, playing: true, paused: false, ended: false, mediaError: null, currentTime: 100 }
test('a lost frame or frozen clock after successful playback triggers recovery after the grace period', () => {
  for (const state of [null, { ...healthy, playing: false }, healthy]) {
    const health = new healthExports.JioPlaybackHealth()
    assert.equal(health.stalled(healthy, 1000), false)
    assert.equal(health.stalled(state, 30_999), false)
    assert.equal(health.stalled(state, 31_000), true)
  }
})
test('intentional pause, advancing video and temporary buffering do not trigger recovery', () => {
  const health = new healthExports.JioPlaybackHealth()
  health.stalled(healthy, 1000)
  assert.equal(health.stalled({ ...healthy, playing: false, paused: true }, 61_000), false)
  assert.equal(health.stalled({ ...healthy, currentTime: 101 }, 62_000), false)
  assert.equal(health.stalled(null, 70_000), false)
  assert.equal(health.stalled({ ...healthy, currentTime: 102 }, 80_000), false)
  health.reset()
  assert.equal(health.stalled(null, 180_000), false)
})
