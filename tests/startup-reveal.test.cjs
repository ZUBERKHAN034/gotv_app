const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function setup() {
  let now = 0, driver, captures = 0, nativeTransitions = 0, changes = 0, gathers = 0, waveFrames = 0, gatherSnapshot, completions = 0;
  const renders = [], events = {};
  const uploaded = [];
  const timers = [];
  class Element {
    constructor() { this.style = {}; this.isConnected = true; this.attributes = new Set(); }
    setAttribute(name) { this.attributes.add(name); }
    removeAttribute(name) { this.attributes.delete(name); }
    hasAttribute(name) { return this.attributes.has(name); }
    remove() { this.isConnected = false; }
    appendChild(child) { child.isConnected = true; }
    addEventListener() {}
    getContext() { return { setTransform() {}, fillRect() {}, drawImage(image) { uploaded.push(image); } }; }
  }
  const body = new Element(), root = new Element(), cover = new Element();
  const leanCanvas = new Element(); leanCanvas.style.left = '0'; leanCanvas.style.top = '0';
  const document = { body, documentElement: new Element(), head: new Element(), hidden: false,
    querySelector: () => null, createElement: () => new Element(),
    startViewTransition() { nativeTransitions++; throw Error('Prepared startup should not capture a native transition'); } };
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync('src/renderer/components/liquid-glass/glass-sweep.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, document, window: { clearTimeout() {} }, navigator: { userAgent: 'Macintosh' },
    HTMLElement: Element, Element, performance: { now: () => now }, innerWidth: 1440, innerHeight: 900, devicePixelRatio: 2,
    matchMedia: () => ({ matches: false }), setTimeout: callback => { timers.push(callback); return timers.length; },
    addEventListener(name, callback) { events[name] = callback; }, removeEventListener(name) { delete events[name]; },
    require: name => {
      if (name === './engine') return { clamp: (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), surfaceColorOf: () => '#111', getGlassEngine: () => ({ drive: fn => { driver = fn; } }) };
      if (name === './dom-snapshot') return { drawDom: () => captures++ };
      if (name === './glass-gather') return { GATHER: {}, leanPage: (_point, options) => { gathers++; gatherSnapshot = options.snapshot; return { canvas: leanCanvas, lean() {}, still() {}, end() {} }; } };
      if (name === './glass-wave-renderer') return { WaveRenderer: class { ok = true; clear() {} setScreen() {} setSize() {} setBlur() {} prime() {} render(front, style, lumps, dots, options) { waveFrames++; renders.push({front,options}); } } };
      if (name === './glass-wave-model') return { defaultStyle: () => ({ blur: 1, hairlineWidth: 1, particleSize: 1, swell: 1 }), duration: () => 1,
        makeParticles: () => [], newFront: () => ({}), waveFront: (p, a, b, c, d, e, front) => Object.assign(front, { radius: 50, tilt: 0, spine: 0, squash: 1, ox: 0, oy: 0, hasCleared: p > .8 }), rimLumps() {} };
      return { reportGraphics() {} };
    },
  });
  const tune = { gather: 0, snap: 0, snapshotPixels: 2_000_000 };
  return { root, cover, leanCanvas, uploaded, renders, events,
    start(work = Promise.resolve(), snapshot) { exports.prepareSweepReveal(root, 'bottom', tune); return exports.sweepPage({ at: { x: 720, y: 450 }, from: 'bottom', cover, snapshot, tune, work, change: () => changes++, complete: () => completions++ }); },
    async flush() { for (const callback of timers.splice(0)) callback(); for (let i = 0; i < 8; i++) await Promise.resolve(); },
    async frame(time) { now = time; driver(); await this.flush(); },
    get completions() { return completions; }, get captures() { return captures; }, get changes() { return changes; }, get nativeTransitions() { return nativeTransitions; },
    get gathers() { return gathers; }, get waveFrames() { return waveFrames; },
    get gatherSnapshot() { return gatherSnapshot; },
  };
}

test('prepared startup reveals Home without native viewport capture or repeated destination snapshots', async () => {
  const s = setup(); assert.equal(s.start(), true); await s.flush();
  await s.frame(1); await s.frame(200);
  assert.equal(s.nativeTransitions, 0);
  assert.equal(s.captures, 2); // prepared destination, then the old welcome layer
  assert.equal(s.changes, 1);
  assert.match(s.cover.style.clipPath, /^polygon/);
  await s.frame(1200);
  assert.equal(s.cover.isConnected, false);
  assert.equal(s.leanCanvas.style.clipPath, '');
  assert.equal(s.changes, 1);
});

test('welcome bends the native pixels and reuses them for the glow without recapture', async () => {
  const s = setup(), snapshot = {}; s.start(Promise.resolve(), snapshot); await s.flush();
  assert.equal(s.gathers, 0, 'native startup needs only the shared wave context');
  assert.ok(s.renders.some(r => r.front === null && r.options.gather), 'shared renderer owns bending before the wave');
  assert.equal(s.cover.style.visibility, 'hidden');
  assert.equal(s.uploaded[0], snapshot, 'wave shares the same decoded capture');
  assert.equal(s.captures, 1, 'only the hidden destination uses DOM capture');
  await s.frame(1); await s.frame(200);
  assert.equal(s.captures, 1, 'no blocking snapshot between pull-in and glow');
  assert.ok(s.waveFrames > 0, 'the glow wave remains enabled');
  assert.equal(s.cover.isConnected, true);
  assert.equal(s.completions, 0, 'live glass stays suppressed during wave');
  assert.equal(s.cover.style.clipPath, undefined, 'shader owns the boundary, without a second DOM cut');
  await s.frame(1200);
  assert.equal(s.cover.isConnected, false);
  assert.equal(s.completions, 1);
});

test('failed preparation work keeps the welcome layer and does not navigate', async () => {
  const s = setup(); s.start(Promise.reject(Error('Failed work'))); await s.flush();
  assert.equal(s.changes, 0); assert.equal(s.cover.isConnected, true);
  assert.equal(s.nativeTransitions, 0);
});

 test('native startup restores live surfaces once if the user skips the wave', async () => {
  const s = setup(); s.start(Promise.resolve(), {}); await s.flush();
  await s.frame(1); await s.frame(200);
  s.events.keydown({});
  assert.equal(s.cover.isConnected, false);
  assert.equal(s.completions, 1);
  await s.frame(1200);
  assert.equal(s.completions, 1);
 });
