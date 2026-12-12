const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync('src/renderer/components/liquid-glass/windows-sweep.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
function setup(reduced = false) {
  const timers = new Map(), overlays = [], animations = [];
  let sequence = 0;
  const element = () => ({ dataset: {}, style: {}, setAttribute() {}, appendChild() {},
    remove() { const i = overlays.indexOf(this); if (i >= 0) overlays.splice(i, 1); },
    animate() { let done; const animation = { finished: new Promise(resolve => { done = resolve; }), cancel() {}, end: () => done() }; animations.push(animation); return animation; },
  });
  const root = element(), exports = {};
  vm.runInNewContext(code, { exports, document: { hidden: false, querySelector: () => overlays[0], createElement: element, getElementById: () => root, body: { appendChild: e => overlays.push(e) } },
    matchMedia: () => ({ matches: reduced }), setTimeout: fn => { timers.set(++sequence, fn); return sequence; }, clearTimeout: id => timers.delete(id),
  });
  return { sweep: exports.windowsSweep, overlays, animations, async tick() { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(fn => fn()); for (let i=0;i<8;i++) await Promise.resolve(); } };
}
test('Windows sweep uses compositor animation, changes once and releases the overlay', async () => {
  const s = setup(); let changes = 0;
  assert.equal(s.sweep({ work: Promise.resolve(), change: () => changes++, gather: 200, run: 1400 }), true);
  assert.equal(s.overlays.length, 1);
  await s.tick();
  assert.equal(s.animations.length, 2);
  s.animations[1].end();
  await s.tick();
  assert.equal(changes, 1);
  assert.equal(s.overlays.length, 0);
});
test('failed work releases the screen without advancing', async () => {
  const s = setup(); let changes = 0;
  s.sweep({ work: Promise.reject(new Error('failed')), change: () => changes++, gather: 200, run: 1400 });
  await s.tick();
  assert.equal(changes, 0);
  assert.equal(s.overlays.length, 0);
});
test('reduced motion does not start a sweep or block navigation', () => {
  const s = setup(true);
  assert.equal(s.sweep({ work: Promise.resolve(), change() {}, gather: 200, run: 1400 }), false);
  assert.equal(s.overlays.length, 0);
});
