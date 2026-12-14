const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/home.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

function setup() {
  let sweeping = false, version = 0, serial = 0, starts = 0;
  const rendered = [], timers = new Map(), elements = new Map();
  const free = { loading: false, error: '' };
  const element = () => ({ style: {}, children: [], addEventListener() {}, appendChild(child) { this.children.push(child); }, setAttribute() {} });
  const catalog = { onChange: null, scanning: false, playableChannels: () => [], freeChannels: () => [], start() { starts++; } };
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    window: { setTimeout(fn) { timers.set(++serial, fn); return serial; }, clearTimeout(id) { timers.delete(id); } },
    require: path => {
      if (path === '../free') return { Free: free };
      if (path === '../catalog') return { Catalog: catalog };
      if (path === '../dom') return { h: (tag, props) => { const el = element(); if (props?.class) elements.set(props.class, el); return el; }, icon: element, clear() {} };
      if (path === '../nav/focus') return { focusFirst() {} };
      if (path === '../store') return { Store: {} };
      if (path === './app') return { makeHeader: () => ({ el: element(), update() { rendered.push(version); } }) };
      if (path === './glass') return { glassHeroArrows: () => element(), glassAction: () => ({el: element(), setLabel() {}, setIcon() {}}) };
      if (path === './widgets') return { refreshPremiumBadges() {} };
      if (path === './hero-slideshow') return { createHeroSlideshow: () => ({ paused: false, toggle() {}, sync() {}, restart() {}, mount() {}, dispose() {} }) };
      if (path === './hero-artwork') return { createHeroArtwork: () => ({ mount() {}, unmount() {} }) };
      if (path.endsWith('glass-sweep')) return { sweepIsAnimating: () => sweeping };
      return {};
    },
  });
  const screen = exports.homeScreen();
  return {
    screen, rendered, timers, elements, free, get starts() { return starts; },
    motion(value) { sweeping = value; },
    update(value) { version = value; catalog.onChange?.(); },
    tick() { const batch = [...timers.values()]; timers.clear(); batch.forEach(fn => fn()); },
  };
}

test('Home prepares immediately and coalesces catalogue updates only while sweep moves', () => {
  const s = setup(); s.screen.mount();
  assert.equal(s.starts, 1, 'catalogue loading starts without waiting for animation');
  assert.deepEqual(s.rendered, [0], 'initial Home preparation renders under the welcome cover');
  s.update(1); assert.deepEqual(s.rendered, [0, 1]);
  s.motion(true);
  s.update(2); s.update(3); s.update(4);
  assert.equal(s.timers.size, 1);
  assert.deepEqual(s.rendered, [0, 1]);
  s.tick(); assert.equal(s.timers.size, 1);
  assert.deepEqual(s.rendered, [0, 1], 'polling does not rebuild cards during the bend');
  s.motion(false); s.tick();
  assert.deepEqual(s.rendered, [0, 1, 4], 'one render uses the newest catalogue state');
  assert.equal(s.timers.size, 0);
  s.screen.unmount();
});

test('leaving Home cancels a queued catalogue render', () => {
  const s = setup(); s.screen.mount(); s.motion(true); s.update(1);
  assert.equal(s.timers.size, 1);
  s.screen.unmount();
  assert.equal(s.timers.size, 0);
  s.motion(false); s.tick(); s.update(2);
  assert.deepEqual(s.rendered, [0]);
});


test('Home distinguishes loading, empty preferences and a connection failure', () => {
  const s = setup(); s.free.loading = true; s.screen.mount();
  const message = s.elements.get('home-channel-state');
  assert.equal(message.textContent, 'Loading your channels…');
  assert.equal(s.elements.get('home-feature').hidden, true);
  s.free.loading = false; s.update(1);
  assert.equal(message.textContent, 'No channels match your preferences.');
  s.free.error = 'Network error'; s.update(2);
  assert.equal(message.textContent, 'Couldn’t load channels. Check your connection and try again.');
  s.screen.unmount();
});
