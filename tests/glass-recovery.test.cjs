const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(file, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(`src/renderer/components/liquid-glass/${file}.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, console, ...globals });
  return exports;
}
test('Windows retries transient context failures with a shared cooldown and limit', () => {
  let now = 0, attempts = 0;
  const engine = load('engine', { window: {}, navigator: { userAgent: 'Windows' }, Date: { now: () => now }, require: () => ({ reportGraphics() {} }), document: { createElement: () => ({ getContext: () => { attempts++; return null; } }) } });
  for (let i = 0; i < 20; i++) engine.getGlassEngine();
  assert.equal(attempts, 1);
  now = 2100; engine.getGlassEngine(); assert.equal(attempts, 2);
  now = 4200; engine.getGlassEngine(); assert.equal(attempts, 3);
  now = 20000; engine.getGlassEngine(); assert.equal(attempts, 3);
});
test('macOS keeps the existing single initialisation attempt', () => {
  let attempts = 0;
  const engine = load('engine', { window: {}, navigator: { userAgent: 'Macintosh' }, require: () => ({ reportGraphics() {} }), document: { createElement: () => ({ getContext: () => { attempts++; return null; } }) } });
  engine.getGlassEngine(); engine.getGlassEngine(); assert.equal(attempts, 1);
});
test('Windows sweep probes the library before choosing compositor fallback', () => {
  let probes = 0, fallbacks = 0;
  const sweep = load('glass-sweep', { navigator: { userAgent: 'Windows' }, document: { hidden: false, startViewTransition() {}, querySelector: () => null }, matchMedia: () => ({ matches: false }), require: name => {
    if (name === './engine') return { getGlassEngine: () => { probes++; return null; } };
    if (name === './windows-sweep') return { windowsSweep: () => { fallbacks++; return true; } };
    return { reportGraphics() {}, GATHER: {} };
  } });
  assert.equal(sweep.sweepPage({ work: Promise.resolve(), change() {} }), true);
  assert.equal(probes, 1); assert.equal(fallbacks, 1);
});
test('reduced motion prevents library and compositor sweeps', () => {
  const sweep = load('glass-sweep', { navigator: { userAgent: 'Windows' }, document: { hidden: false }, matchMedia: () => ({ matches: true }), require: name => ({ reportGraphics() {}, GATHER: {}, getGlassEngine() { throw Error('must not probe'); }, windowsSweep() { throw Error('must not animate'); } }) });
  assert.equal(sweep.sweepPage({ work: Promise.resolve(), change() {} }), false);
});
test('fallback tab lens moves, handles rapid selection and cleans up', async () => {
  let x = 0, removed = false;
  const animations = [];
  const lens = { style: {}, dataset: {}, setAttribute() {}, remove() { removed = true; }, animate(frames) { let end; const a = { frames, finished: new Promise(r => end = r), cancel() { end(); }, end: () => end() }; animations.push(a); return a; } };
  const root = { dataset: {}, appendChild() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }), querySelector: () => ({ parentElement: { getBoundingClientRect: () => ({ left: x, top: 0, width: 90, height: 40 }) } }) };
  const observer = class { observe() {} disconnect() {} };
  const { fallbackLens } = load('fallback-lens', { document: { createElement: () => lens }, ResizeObserver: observer, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  const control = fallbackLens(root);
  x = 100; control.sync(true); assert.equal(animations[0].frames[1].transform, 'translate(100px,0px)');
  x = 200; control.sync(true); await Promise.resolve(); await Promise.resolve();
  assert.equal(lens.style.visibility, 'visible');
  animations[1].end(); for (let i=0;i<4;i++) await Promise.resolve();
  assert.equal(lens.style.visibility, 'hidden'); assert.equal(root.dataset.glassMoving, undefined);
  control.dispose(); assert.equal(removed, true);
});
