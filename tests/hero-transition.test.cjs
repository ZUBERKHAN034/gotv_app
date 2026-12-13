const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/hero-artwork.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
function setup() {
  let sweeping = true, observe, serial = 0, loads = 0;
  const timers = new Map();
  const element = () => ({ style: {}, classList: { add() {}, remove() {} }, append() {}, requestVideoFrameCallback() {} });
  const exports = {};
  vm.runInNewContext(code, { exports, clearTimeout: id => timers.delete(id), window: { setTimeout: (fn, delay) => { timers.set(++serial, { fn, delay }); return serial; } },
    IntersectionObserver: class { constructor(callback) { observe = callback; } observe() {} disconnect() {} },
    require: path => path.endsWith('glass-sweep') ? { sweepInProgress: () => sweeping }
      : path === '../dom' ? { h: element, clear() {} }
      : path === '../playback' ? { resolve: async () => ({}), Engine: class { load() { loads++; } stop() {} } }
      : path === './preview-source' ? { publicPreviewSource: ch => ch }
      : path === './widgets' ? { artBg: () => '', channelAmbient: element, logoBox: element }
      : { trackPopupPreview() {} },
  });
  const art = exports.createHeroArtwork(element(), element(), element());
  const channel = { id: 'free', url: 'https://example.com/live.m3u8' };
  art.reset(channel); art.mount(); observe([{ isIntersecting: true }]); art.fallback(channel, true);
  return { art, timers, get loads() { return loads; }, finishSweep() { sweeping = false; }, async tick() { const next = [...timers.values()]; timers.clear(); for (const {fn} of next) await fn(); } };
}
test('hero preview decoding waits until the reveal has released its frame budget', async () => {
  const s = setup();
  await s.tick(); assert.equal(s.loads, 0);
  s.finishSweep(); await s.tick(); assert.equal(s.loads, 0);
  await s.tick(); assert.equal(s.loads, 1);
  s.art.unmount();
});
test('leaving Home during a sweep cancels the deferred preview', async () => {
  const s = setup(); s.art.unmount(); s.finishSweep();
  await s.tick(); assert.equal(s.loads, 0); assert.equal(s.timers.size, 0);
});
