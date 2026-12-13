const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// Exercise the engine's actual scheduling block without allocating a fake GPU.
const source = fs.readFileSync('src/renderer/components/liquid-glass/engine.ts', 'utf8');
const scheduling = source.slice(source.indexOf('  const drivers = new Set<'), source.indexOf('  // A box that scrolls within a rim'));
const code = ts.transpileModule(scheduling + `
exports.controls = { pauseSurfaces, wake, drive(step) {
  drivers.add(step); wake(); return () => drivers.delete(step);
} };
`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

function setup() {
  const exports = {}, frames = new Map();
  let next = 0, time = 0, steps = 0, draws = 0;
  const view = { visible: true, dirty: true, repaint: true, around: 'changed',
    step() { steps++; return false; } };
  const context = {
    exports, dead: false, reduced: { matches: false },
    pointer: { active: false, moved: false, mix: 0 },
    busy: false, ranLast: false, relit: false, meltsChanged: true,
    COHESION: { on: false }, views: new Set([view]), nears: new Map(),
    mirrored: new Map(), turning: new Set(), pictured: [], shownButtons: new Set(),
    stepPull: () => false, stepLight: () => false, stepFlash: () => false,
    draw: () => { draws++; },
    requestAnimationFrame: callback => { frames.set(++next, callback); return next; },
  };
  vm.runInNewContext(code, context);
  return { ...exports.controls, view, context,
    get steps() { return steps; }, get draws() { return draws; }, get pending() { return frames.size; },
    frame() { time += 16; const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(time)); },
  };
}

test('surface pause keeps wave drivers running while leaving surface work and dirty state untouched', () => {
  const s = setup(), resume = s.pauseSurfaces();
  let ticks = 0;
  s.drive(() => ++ticks < 3);
  s.frame(); s.frame(); s.frame();
  assert.equal(ticks, 3);
  assert.equal(s.steps, 0); assert.equal(s.draws, 0);
  assert.equal(s.view.dirty, true); assert.equal(s.view.repaint, true);
  assert.equal(s.view.around, 'changed'); assert.equal(s.context.meltsChanged, true);
  assert.equal(s.pending, 0, 'surfaces do not keep the RAF loop busy after the wave driver rests');
  resume(); assert.equal(s.pending, 1);
  s.frame();
  assert.equal(s.steps, 1); assert.equal(s.draws, 1);
  assert.equal(s.view.dirty, false); assert.equal(s.view.repaint, false);
});

test('nested holds resume only after their final release and releases are idempotent', () => {
  const s = setup(), first = s.pauseSurfaces(), second = s.pauseSurfaces();
  s.wake(); s.frame();
  assert.equal(s.steps, 0); assert.equal(s.pending, 0);
  first(); first();
  assert.equal(s.pending, 0);
  s.wake(); s.frame(); assert.equal(s.steps, 0);
  second(); assert.equal(s.pending, 1);
  s.frame(); assert.equal(s.steps, 1); assert.equal(s.draws, 1);
  second(); assert.equal(s.pending, 0);
});

test('pointer motion alone cannot create a busy loop while surfaces are paused', () => {
  const s = setup(), resume = s.pauseSurfaces();
  s.context.pointer.active = true; s.context.pointer.moved = true;
  s.wake(); s.frame();
  assert.equal(s.pending, 0); assert.equal(s.draws, 0);
  s.view.dirty = false;
  resume();
  assert.equal(s.view.dirty, true, 'resume refreshes the current surface after deferred pointer/theme changes');
});

test('driver cancellation remains effective while surfaces are held', () => {
  const s = setup(), resume = s.pauseSurfaces();
  let ticks = 0;
  const stop = s.drive(() => { ticks++; return true; });
  s.frame(); stop(); s.frame();
  assert.equal(ticks, 1); assert.equal(s.pending, 0); assert.equal(s.steps, 0);
  resume(); s.frame(); assert.equal(s.steps, 1);
});
