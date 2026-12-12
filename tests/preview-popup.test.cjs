const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/preview-popup.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
function setup() {
  let observer, playListener
  const videos = [], popups = [], guides = new Map()
  class Video {
    dataset = {}; paused = false; isConnected = true; readyState = 4; pauses = 0; plays = 0
    pause() { this.paused = true; this.pauses++ }
    play() { this.paused = false; this.plays++; playListener?.({ target: this }); return Promise.resolve() }
  }
  const exports = {}
  vm.runInNewContext(code, { exports, require: () => ({ Epg: { cached: id => guides.get(id), now: list => list[0] || null } }),
    HTMLVideoElement: Video, MutationObserver: class { constructor(fn) { observer = fn } observe() {} },
    getComputedStyle: () => ({ visibility: 'visible' }),
    document: { body: {}, visibilityState: 'visible', querySelectorAll: selector => selector.startsWith('video') ? videos.filter(v => v.dataset.previewChannel && v.isConnected) : popups,
      addEventListener: (type, fn) => { playListener = fn } },
  })
  const video = (id) => { const v = new Video(); videos.push(v); if (id) exports.trackPopupPreview(v, id); return v }
  const open = () => { popups.push({ hidden: false, getClientRects: () => [1] }); observer() }
  const close = () => { popups.pop(); observer() }
  return { video, open, close, guides, track: exports.trackPopupPreview }
}
test('holds only previews without programme data, leaving main playback and manual pauses alone', () => {
  const s = setup(); s.guides.set('scheduled', [{ title: 'News' }])
  const missing = s.video('missing'), scheduled = s.video('scheduled'), main = s.video(), paused = s.video('paused')
  paused.paused = true
  s.open()
  assert.equal(missing.pauses, 1); assert.equal(scheduled.pauses, 0); assert.equal(main.pauses, 0)
  s.close()
  assert.equal(missing.plays, 1); assert.equal(paused.plays, 0)
})
test('nested popups and delayed autoplay stay paused until the final popup closes', () => {
  const s = setup(), v = s.video('missing')
  s.open(); s.open(); s.close(); assert.equal(v.plays, 0)
  v.play(); assert.equal(v.paused, true)
  s.close(); assert.equal(v.paused, false)
})
test('removed or replaced previews are not restarted', () => {
  const s = setup(), removed = s.video('missing'), replaced = s.video('old')
  s.open(); removed.isConnected = false; s.track(replaced, 'new'); s.close()
  assert.equal(removed.plays, 0); assert.equal(replaced.plays, 0)
})
