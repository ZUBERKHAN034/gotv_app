const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const code = ts.transpileModule(fs.readFileSync('src/renderer/playback.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText

test('live playback resolves without waiting for unavailable programme guides', async () => {
  let guideRequests = 0
  const exports = {}
  vm.runInNewContext(code, { exports, Date, require: name => {
    if (name === './catalog') return { Epg: {
      cached: () => null,
      load: () => { guideRequests++; return new Promise(() => {}) },
      now: () => null, next: () => null,
    } }
    if (name === './api') return { streamUrl: async () => ({ url: 'jiotv-go-player:123', dash: false, license: '' }) }
    if (name === './stream-format') return { formatFromUrl: () => 'hls' }
    return {}
  } })
  const result = await exports.resolve({ id: '123', url: '' })
  assert.equal(result.embedded, true)
  assert.equal(result.play.url, 'jiotv-go-player:123')
  assert.equal(guideRequests, 0)
  const free = await exports.resolve({ id: 'free', url: 'https://example.com/live.m3u8' })
  assert.equal(free.play.url, 'https://example.com/live.m3u8')
})
