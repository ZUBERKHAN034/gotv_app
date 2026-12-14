const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync('src/renderer/ui/player.ts', 'utf8');
const start = source.indexOf("  el.addEventListener('pointerdown'");
const code = ts.transpileModule(source.slice(start, source.indexOf('  updateSoundControls()', start)), {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;
function setup() {
  const handlers = new Map();
  class Element {
    constructor(selector = '') { this.selector = selector; }
    closest(selectors) { return selectors.split(', ').includes(this.selector) ? this : null; }
  }
  const state = { panelOpen: false, errorShown: false, suppressPointerRevealUntil: 0, hideTimer: 0,
    Element, Date, clearTimeout, el: { addEventListener: (name, fn) => handlers.set(name, fn) },
    visible: true, full: false, toggles: 0, prevented: 0 };
  Object.assign(state, { hudOn: () => state.visible, hideHud: () => { state.visible = false; },
    reveal: () => { state.visible = true; }, toggleAspect: () => { state.full = !state.full; state.toggles++; } });
  vm.runInNewContext(code, state);
  return { state, send(name, selector) { handlers.get(name)({ target: new Element(selector), preventDefault() { state.prevented++; } }); } };
}
test('video double-click toggles fullscreen in both directions while single clicks toggle the HUD', () => {
  const { state, send } = setup();
  for (const expected of [true, false]) {
    send('pointerdown'); assert.equal(state.visible, false);
    send('pointerdown'); assert.equal(state.visible, true);
    send('dblclick'); assert.equal(state.full, expected);
  }
  assert.equal(state.toggles, 2);
});
test('toolbar, menus, notices and buttons do not trigger video gestures', () => {
  const { state, send } = setup();
  for (const selector of ['button', 'input', '.btn', '.panel', '.player-toolbar-slot', '.player-error', '.player-subscription', '.pip-active-screen']) {
    send('pointerdown', selector); send('dblclick', selector);
    assert.equal(state.visible, true); assert.equal(state.toggles, 0);
  }
  for (const guard of ['panelOpen', 'errorShown']) {
    state[guard] = true; send('dblclick'); assert.equal(state.toggles, 0); state[guard] = false;
  }
});
test('HUD visibility never changes the video hit target; only visible controls accept clicks', () => {
  const css = fs.readFileSync('src/renderer-assets/desktop.css', 'utf8');
  assert.ok(css.includes('.screen.player .hud{pointer-events:none}'));
  assert.ok(css.includes('.screen.player .hud:not(.hide) :is(.player-toolbar-slot,.player-back,.player-error,.player-subscription){pointer-events:auto}'));
});
