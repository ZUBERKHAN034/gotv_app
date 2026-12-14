const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/hero-artwork.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
function setup(reduced = false) {
  let sweeping = true, observe, serial = 0, loads = 0;
  const timers = new Map(), animations = [], images = [];
  const element = (tag, props = {}, ...children) => ({
    style: props.style || {}, className: props.class || '', children, parent: null,
    classList: { add() {}, remove() {} }, requestVideoFrameCallback() {},
    append(...nodes) { nodes.forEach(node => this.insertBefore(node, null)); },
    insertBefore(node, ref) { node.parent = this; const at = this.children.indexOf(ref); this.children.splice(at < 0 ? this.children.length : at, 0, node); },
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); },
    animate(frames, options) { let done; const result = {frames,options,finished:new Promise(resolve => {done=resolve;}),cancel(){},finish(){done();}}; animations.push(result); return result; },
  });
  const exports = {};
  vm.runInNewContext(code, { exports, matchMedia: () => ({matches: reduced}), Image: class { constructor(){ images.push(this); } decode(){ return Promise.resolve(); } }, clearTimeout: id => timers.delete(id), window: { setTimeout: (fn, delay) => { timers.set(++serial, { fn, delay }); return serial; } },
    IntersectionObserver: class { constructor(callback) { observe = callback; } observe() {} disconnect() {} },
    require: path => path.endsWith('glass-sweep') ? { sweepInProgress: () => sweeping }
      : path === '../dom' ? { h: element, clear() {} }
      : path === '../playback' ? { resolve: async () => ({}), Engine: class { load() { loads++; } stop() {} } }
      : path === './preview-source' ? { publicPreviewSource: ch => ch }
      : path === './widgets' ? { artBg: () => '', channelAmbient: element, logoBox: element }
      : { trackPopupPreview() {} },
  });
  const backdrop = element();
  const art = exports.createHeroArtwork(backdrop, element(), element());
  const channel = { id: 'free', url: 'https://example.com/live.m3u8' };
  art.reset(channel); art.mount(); observe([{ isIntersecting: true }]); art.fallback(channel, true);
  return { art, timers, animations, images, backdrop, prepare: exports.prepareHeroPoster, get loads() { return loads; }, finishSweep() { sweeping = false; }, async tick() { const next = [...timers.values()]; timers.clear(); for (const {fn} of next) await fn(); } };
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


test('hero crossfade keeps outgoing artwork until the animation completes', async () => {
  const s=setup();s.finishSweep();
  s.art.show({id:'next'}, 'https://example.com/next.jpg', false);
  assert.equal(s.backdrop.children.filter(n=>n.className==='hero-art-surface').length,2);
  assert.equal(s.animations[0].options.duration,600);
  assert.equal(s.animations[0].frames[0].opacity,0);
  s.animations[0].finish();await Promise.resolve();
  assert.equal(s.backdrop.children.filter(n=>n.className==='hero-art-surface').length,1);
  s.art.unmount();
});
test('rapid slide changes keep at most two artwork surfaces and clean up on exit', async () => {
  const s=setup();s.finishSweep();
  s.art.show({id:'two'}, 'two.jpg', false);s.art.show({id:'three'}, 'three.jpg', false);
  s.animations[0].finish();await Promise.resolve();
  assert.equal(s.backdrop.children.filter(n=>n.className==='hero-art-surface').length,2);
  s.art.unmount();assert.equal(s.backdrop.children.filter(n=>n.className==='hero-art-surface').length,1);
});
test('reduced motion switches artwork without an animation', () => {
  const s=setup(true);s.finishSweep();s.art.show({id:'two'}, 'two.jpg', false);
  assert.equal(s.animations.length,0);
  assert.equal(s.backdrop.children.filter(n=>n.className==='hero-art-surface').length,1);s.art.unmount();
});
test('poster preparation waits for decode, and abort cancels stale artwork', async () => {
  const s=setup();const first=new AbortController();
  let decoded;const pending=s.prepare('one.jpg',first.signal);
  s.images[0].decode=()=>new Promise(resolve=>{decoded=resolve;});
  s.images[0].onload();first.abort();assert.equal(await pending,null);
  decoded();await Promise.resolve();
  const next=s.prepare('two.jpg',new AbortController().signal);s.images[1].onload();
  assert.equal(await next,'two.jpg');
  const failed=s.prepare('bad.jpg',new AbortController().signal);s.images[2].onerror();
  assert.equal(await failed,null);s.art.unmount();
});
