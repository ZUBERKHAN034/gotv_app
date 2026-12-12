const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/card-preview.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
function setup() {
  class Element {
    events = new Map(); classes = new Set(); isConnected = true; hovered = true
    classList = { add: name => this.classes.add(name), remove: name => this.classes.delete(name), contains: name => name === 'desktop-ui' || this.classes.has(name) }
    addEventListener(type, fn) { this.events.set(type, fn) }
    emit(type, event = {}) { this.events.get(type)?.(event) }
    matches() { return this.hovered }
    prepend(child) { child.isConnected = true }
    remove() { this.isConnected = false }
  }
  const video = new Element(), document = new Element(), window = new Element()
  document.hidden = false; document.documentElement = new Element(); document.createElement = () => video
  document.getElementById = () => document; document.body = document
  let pending, loads = 0, popup = false, engine
  window.setTimeout = fn => { pending = fn; return 1 }
  class Engine {
    constructor() { engine = this }
    stop() {}
    load() { loads++ }
  }
  const exports = {}
  vm.runInNewContext(code, { exports, document, window, clearTimeout: () => { pending = null },
    MutationObserver: class { observe() {} disconnect() {} },
    require: name => name.includes('preview-popup') ? { trackPopupPreview() {}, previewPopupOpen: () => popup }
      : name.includes('preview-source') ? { publicPreviewSource: ch => ch } : { Engine, resolve: async () => ({}) },
  })
  const card = new Element(); exports.enableCardPreview(card, { id: 'test', url: 'test.m3u8' })
  return { card, video, window, document, get loads() { return loads }, get engine() { return engine },
    popup(value) { popup = value }, async tick() { const fn = pending; pending = null; await fn?.() } }
}
test('hover shows a decoded preview and restores it after switching back to the app', async () => {
  const s = setup(); s.card.emit('pointerenter', { pointerType: 'mouse' }); await s.tick()
  assert.equal(s.loads, 1); assert.equal(s.card.classes.has('preview-playing'), false)
  s.engine.onFirstFrame(); assert.equal(s.card.classes.has('preview-playing'), true)
  s.window.emit('blur'); assert.equal(s.card.classes.has('preview-playing'), false)
  s.window.emit('focus'); await s.tick(); assert.equal(s.loads, 2)
  s.engine.onFirstFrame(); assert.equal(s.card.classes.has('preview-playing'), true)
})
test('leaving the card cancels pending playback and prevents focus from restarting it', async () => {
  const s = setup(); s.card.emit('pointerenter', { pointerType: 'mouse' }); s.card.emit('pointerleave')
  await s.tick(); s.window.emit('focus'); await s.tick(); assert.equal(s.loads, 0)
})
test('touch input and open popups do not start hover playback', async () => {
  const s = setup(); s.card.emit('pointerenter', { pointerType: 'touch' }); await s.tick(); assert.equal(s.loads, 0)
  s.popup(true); s.card.emit('pointerenter', { pointerType: 'mouse' }); await s.tick(); assert.equal(s.loads, 0)
  s.window.emit('focus'); await s.tick(); assert.equal(s.loads, 0)
})
