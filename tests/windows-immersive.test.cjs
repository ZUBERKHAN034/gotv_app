const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { EventEmitter } = require('node:events');

// Exercise the real main-process IPC handlers without starting a desktop session.
const source = fs.readFileSync('electron/main.ts', 'utf8');
const code = ts.transpileModule(source.slice(source.indexOf('function windowChromeState('), source.indexOf('app.whenReady().then(')), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
function setup(platform = 'win32') {
  const handlers = new Map(), calls = [], messages = [];
  const contents = () => Object.assign(new EventEmitter(), { isDestroyed: () => false, send: (name, state) => messages.push({ name, state }) });
  const main = contents(), player = contents();
  let full = platform === 'win32';
  const window = Object.assign(new EventEmitter(), {
    webContents: main, isDestroyed: () => false, isFullScreen: () => full,
    setFullScreen(value) { full = value; calls.push(['fullscreen', value]); this.emit(value ? 'enter-full-screen' : 'leave-full-screen'); },
    minimize() { calls.push(['minimize']); },
  });
  const context = vm.createContext({ process: { platform }, mainWindow: window, playerView: { webContents: player },
    pictureInPictureOwner: null, windowsImmersive: platform === 'win32', setTimeout, clearTimeout,
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    trustedMainFrame: event => event.trusted !== false && [main, player].includes(event.sender),
    confirmQuit: async () => { calls.push(['quit']); },
  });
  vm.runInContext(code, context);
  return { calls, messages, main, player, context, window,
    invoke: (name, value, sender = main, trusted = true) => handlers.get(`desktop:${name}`)({ sender, trusted }, value),
    full: () => full,
  };
}

test('Windows launches fullscreen while macOS keeps its existing launch mode', () => {
  assert.match(source, /fullscreen: process\.platform === 'win32'/);
  assert.match(source, /fullscreen: process\.platform === 'win32',\s+fullscreenable: true/);
  assert.match(source, /titleBarStyle: process\.platform === 'darwin' \? 'hidden' : 'default'/);
});

test('macOS reports a rejected native fullscreen transition instead of claiming success', async () => {
  const s = setup('darwin');
  s.window.setFullScreen = () => s.window.emit('enter-full-screen');
  await assert.rejects(s.invoke('set-fullscreen', true), /could not change fullscreen/);
  assert.equal(s.full(), false);
});

test('fullscreen survives player aspect reset and is explicitly restored to windowed mode', async () => {
  const s = setup();
  assert.equal(await s.invoke('set-fullscreen', false, s.player), true);
  assert.deepEqual(s.calls, []);
  await s.invoke('window-action', 'minimize');
  assert.equal(s.full(), true);
  await s.invoke('window-action', 'restore');
  assert.equal(s.full(), false);
  await s.invoke('set-fullscreen', true, s.player);
  await s.invoke('set-fullscreen', false, s.player);
  assert.equal(s.full(), false, 'player fullscreen can still be exited after opting into windowed mode');
  assert.deepEqual(s.calls, [['minimize'], ['fullscreen', false], ['fullscreen', true], ['fullscreen', false]]);
});

test('F11 works in the main library and player, with repeat and PiP guarded', () => {
  const s = setup(); s.context.installWindowsFullscreenKey(s.main); s.context.installWindowsFullscreenKey(s.player);
  const key = { type: 'keyDown', key: 'F11', isAutoRepeat: false };
  let prevented = 0; const event = { preventDefault() { prevented++; } };
  s.main.emit('before-input-event', event, key); assert.equal(s.full(), false);
  s.player.emit('before-input-event', event, key); assert.equal(s.full(), true);
  s.player.emit('before-input-event', event, { ...key, isAutoRepeat: true }); assert.equal(s.full(), true);
  s.context.pictureInPictureOwner = { source: 'free' };
  s.player.emit('before-input-event', event, key); assert.equal(s.full(), true);
  assert.equal(prevented, 2);
});

test('controls disappear in detached PiP, remain in the main window, and return on reattachment', () => {
  const s = setup(); s.context.pictureInPictureOwner = { source: 'free' }; s.context.publishWindowChrome();
  assert.equal(s.messages[0].state.available, true);
  assert.equal(s.messages[1].state.available, false);
  s.context.pictureInPictureOwner = null; s.context.publishWindowChrome();
  assert.equal(s.messages[3].state.available, true);
});

test('caption actions reject subframes, unrelated senders, detached PiP, and invalid actions', async () => {
  const s = setup();
  await assert.rejects(s.invoke('window-action', 'close', s.main, false));
  await assert.rejects(s.invoke('window-action', 'close', {}));
  await assert.rejects(s.invoke('window-action', 'invalid'));
  s.context.pictureInPictureOwner = { source: 'jio' };
  await assert.rejects(s.invoke('window-action', 'close', s.player));
  assert.equal(s.calls.length, 0);
  await s.invoke('window-action', 'close'); assert.deepEqual(s.calls, [['quit']]);
});

test('macOS has no Windows controls, key override, or fullscreen preference', async () => {
  const s = setup('darwin');
  assert.equal(s.invoke('window-chrome').available, false);
  s.context.installWindowsFullscreenKey(s.main);
  assert.equal(s.main.listenerCount('before-input-event'), 0);
  await assert.rejects(s.invoke('window-action', 'close'));
  await s.invoke('set-fullscreen', true); await s.invoke('set-fullscreen', false);
  assert.equal(s.full(), false);
  assert.deepEqual(s.calls, [['fullscreen', true], ['fullscreen', false]]);
});
