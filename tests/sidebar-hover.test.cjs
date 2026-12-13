const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/sidebar.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

function setup(saved = '1') {
  const timers = new Map(), writes = [];
  let serial = 0, popup = null, control;
  class Element {
    constructor() {
      this.listeners = new Map(); this.children = []; this.attributes = {}; this.classes = new Set();
      this.classList = { toggle: (name, on) => on ? this.classes.add(name) : this.classes.delete(name) };
    }
    addEventListener(name, fn) { if (!this.listeners.has(name)) this.listeners.set(name, new Set()); this.listeners.get(name).add(fn); }
    removeEventListener(name, fn) { this.listeners.get(name)?.delete(fn); }
    emit(name, props = {}) { for (const fn of this.listeners.get(name) || []) fn({ target: this, pointerType: 'mouse', ...props }); }
    append(...nodes) { this.children.push(...nodes); }
    contains(node) { return node === this || this.children.some(child => child.contains(node)); }
    closest() { return this === popup ? popup : null; }
    setAttribute(name, value) { this.attributes[name] = value; }
    focus() { document.activeElement = this; }
  }
  const document = new Element(); document.querySelector = () => popup;
  const window = new Element();
  window.setTimeout = fn => { timers.set(++serial, fn); return serial; };
  window.clearTimeout = id => timers.delete(id);
  const screen = new Element(), sidebar = new Element(); screen.append(sidebar);
  const exports = {};
  vm.runInNewContext(code, { exports, window, document, Element, require(path) {
    if (path === '../dom') return { h: () => new Element() };
    if (path === '../nav/focus') return { setFocus() {} };
    if (path === '../store') return { Store: { str: () => saved, put: (...args) => writes.push(args) } };
    if (path === './glass') return { glassAction(label, click) {
      const button = new Element();
      control = { el: button, button, click, setLabel(value) { this.label = value; } };
      return control;
    } };
    throw new Error(path);
  } });
  const dispose = exports.installSidebarToggle(screen, sidebar), edge = screen.children[1];
  return { screen, sidebar, edge, control, writes, document, window, timers, dispose,
    tick() { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(fn => fn()); },
    popup(value) { popup = value ? new Element() : null; return popup; },
    peek() { edge.emit('pointerenter'); this.tick(); },
  };
}

test('hover reveals an accessible overlay without changing the collapsed layout preference', () => {
  const s = setup(); assert.equal(s.sidebar.inert, true);
  s.edge.emit('pointerenter'); assert.equal(s.screen.classes.has('sidebar-peek'), false);
  s.tick();
  assert.equal(s.screen.classes.has('sidebar-peek'), true);
  assert.equal(s.screen.classes.has('sidebar-hidden'), true);
  assert.equal(s.sidebar.inert, false);
  assert.equal(s.control.button.attributes['aria-expanded'], 'true');
  assert.equal(s.writes.length, 0);
  s.sidebar.emit('pointerleave'); s.tick();
  assert.equal(s.screen.classes.has('sidebar-peek'), false);
  assert.equal(s.sidebar.inert, true);
  assert.equal(s.writes.length, 0);
});

test('quick edge passes, touch and pinned sidebars do not trigger a reveal', () => {
  const s = setup(); s.edge.emit('pointerenter'); s.edge.emit('pointerleave'); s.tick();
  assert.equal(s.screen.classes.has('sidebar-peek'), false);
  s.edge.emit('pointerenter', { pointerType: 'touch' }); s.tick();
  assert.equal(s.screen.classes.has('sidebar-peek'), false);
  const pinned = setup('0'); pinned.peek();
  assert.equal(pinned.screen.classes.has('sidebar-peek'), false);
});

test('entering the sidebar cancels closing and portalled account menus stay usable', () => {
  const s = setup(); s.peek(); s.edge.emit('pointerleave'); s.sidebar.emit('pointerenter'); s.tick();
  assert.equal(s.screen.classes.has('sidebar-peek'), true);
  s.popup(true); s.sidebar.emit('pointerleave'); s.tick();
  assert.equal(s.screen.classes.has('sidebar-peek'), true);
  s.popup(false); s.document.emit('pointerover'); s.tick();
  assert.equal(s.screen.classes.has('sidebar-peek'), false);
});

test('the toggle pins a hover reveal and still supports manually hiding the sidebar', () => {
  const s = setup(); s.peek(); s.control.click();
  assert.equal(s.screen.classes.has('sidebar-hidden'), false);
  assert.equal(s.screen.classes.has('sidebar-peek'), false);
  assert.deepEqual(s.writes, [['sidebarHidden', '0']]);
  s.control.click();
  assert.equal(s.screen.classes.has('sidebar-hidden'), true);
  assert.equal(s.sidebar.inert, true);
});

test('Escape closes the preview and restores focus before making the sidebar inert', () => {
  const s = setup(); s.peek(); s.document.activeElement = s.sidebar;
  let prevented = false;
  s.document.emit('keydown', { key: 'Escape', preventDefault() { prevented = true; }, stopPropagation() {} });
  assert.equal(prevented, true);
  assert.equal(s.screen.classes.has('sidebar-peek'), false);
  assert.equal(s.document.activeElement, s.control.button);
});

test('navigation disposes pending timers and global listeners', () => {
  const s = setup(); s.edge.emit('pointerenter'); s.dispose(); s.tick();
  assert.equal(s.screen.classes.has('sidebar-peek'), false);
  assert.equal(s.timers.size, 0);
  for (const host of [s.document, s.window, s.sidebar, s.edge, s.screen]) {
    assert.equal([...host.listeners.values()].reduce((sum, entries) => sum + entries.size, 0), 0);
  }
});
