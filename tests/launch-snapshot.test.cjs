const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/launch-snapshot.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function setup({ reduced = false, capture, decode } = {}) {
  const exports = {}, classes = new Set(), frames = [], timers = new Map();
  let serial = 0, captures = 0, decodes = 0, closes = 0, terminated = 0;
  const workers = [], transfers = [];
  const bitmap = { close() { closes++; } };
  const raw = { width: 2, height: 1, pixels: Uint8Array.from([0, 0, 255, 255, 255, 0, 0, 255]), format: 'bgra8' };
  const launch = { isConnected: true, classList: { add: name => classes.add(name), remove: name => classes.delete(name) } };
  const context = {
    exports, URL, Uint8Array, ArrayBuffer, document: { hidden: false, baseURI: 'file:///app/renderer/index.html' }, innerWidth: 1440, innerHeight: 900,
    matchMedia: () => ({ matches: reduced }),
    requestAnimationFrame: callback => { frames.push(callback); return frames.length; },
    Worker: class {
      constructor(url) { this.url = String(url); workers.push(this); }
      postMessage(frame, transfer) {
        decodes++; transfers.push(transfer);
        Promise.resolve().then(() => decode ? decode(frame) : bitmap).then(
          bitmap => this.onmessage({ data: { bitmap } }),
          () => this.onerror({ preventDefault() {} }),
        );
      }
      terminate() { terminated++; }
    },
    window: {
      goTvDesktop: { captureLaunchFrame: async () => { captures++; return capture ? capture() : raw; } },
      setTimeout: (callback, delay) => { timers.set(++serial, { callback, delay }); return serial; },
      clearTimeout: id => timers.delete(id),
    },
  };
  vm.runInNewContext(code, context);
  const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  return {
    launch, bitmap, raw, context, timers, workers, transfers,
    get captures() { return captures; }, get decodes() { return decodes; }, get closes() { return closes; },
    get paused() { return classes.has('is-capturing-sweep'); }, get queuedFrames() { return frames.length; },
    get terminated() { return terminated; },
    start: () => exports.captureLaunchSnapshot(launch), flush,
    async paint() { for (let i = 0; i < 2; i++) { const callbacks = frames.splice(0); callbacks.forEach(callback => callback()); await flush(); } },
    async expire() { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(({ callback }) => callback()); await flush(); },
  };
}

test('native launch snapshot pauses its scene, waits for paint and transfers the decoded bitmap', async () => {
  const s = setup(), pending = s.start();
  assert.equal(s.paused, true);
  assert.equal(s.captures, 0, 'the compositor must see the paused frame first');
  await s.paint();
  assert.equal(await pending, s.bitmap);
  assert.equal(s.captures, 1); assert.equal(s.decodes, 1);
  assert.equal(s.closes, 0, 'the successful bitmap is owned by the sweep caller');
  assert.equal(s.workers[0].url, 'file:///app/renderer/launch-snapshot-worker.js');
  assert.equal(s.transfers[0][0], s.raw.pixels.buffer, 'raw pixel ownership transfers without a renderer copy');
  assert.equal(s.terminated, 1, 'the one-shot worker is disposed after delivery');
  assert.equal(s.paused, true, 'captured and underlying pixels stay aligned until the cover leaves');
  assert.equal(s.timers.size, 0);
});

test('failed or empty captures resume the welcome and keep the DOM fallback available', async () => {
  for (const capture of [() => null, () => { throw Error('capture unavailable'); }]) {
    const s = setup({ capture }), pending = s.start();
    await s.paint();
    assert.equal(await pending, null);
    assert.equal(s.paused, false); assert.equal(s.decodes, 0); assert.equal(s.timers.size, 0);
    assert.equal(s.terminated, 1);
  }
});

test('capture timeout closes a bitmap decoded after the deadline', async () => {
  const decoding = deferred();
  const s = setup({ decode: () => decoding.promise }), pending = s.start();
  await s.paint();
  assert.equal(s.decodes, 1);
  assert.ok([...s.timers.values()].some(timer => timer.delay === 900));
  await s.expire();
  assert.equal(await pending, null); assert.equal(s.paused, false);
  assert.equal(s.terminated, 1);
  decoding.resolve(s.bitmap); await s.flush();
  assert.equal(s.closes, 1); assert.equal(s.timers.size, 0);
});

test('the deadline includes suspended animation frames and prevents a late capture', async () => {
  const s = setup(), pending = s.start();
  await s.expire();
  assert.equal(await pending, null); assert.equal(s.paused, false);
  await s.paint();
  assert.equal(s.captures, 0); assert.equal(s.decodes, 0); assert.equal(s.timers.size, 0);
});

test('a welcome hidden before paint skips capture and resumes its animations', async () => {
  const s = setup(), pending = s.start();
  s.context.document.hidden = true;
  await s.paint();
  assert.equal(await pending, null); assert.equal(s.paused, false);
  assert.equal(s.captures, 0); assert.equal(s.timers.size, 0);
});

test('a late native capture is ignored without decoding after timeout', async () => {
  const capturing = deferred();
  const s = setup({ capture: () => capturing.promise }), pending = s.start();
  await s.paint(); await s.expire();
  assert.equal(await pending, null);
  capturing.resolve(Uint8Array.from([137, 80, 78, 71])); await s.flush();
  assert.equal(s.decodes, 0); assert.equal(s.paused, false);
});

test('viewport changes or a detached welcome invalidate and close a decoded snapshot', async () => {
  for (const invalidate of [s => { s.context.innerWidth = 1200; }, s => { s.launch.isConnected = false; }]) {
    const decoding = deferred();
    const s = setup({ decode: () => decoding.promise }), pending = s.start();
    await s.paint(); invalidate(s);
    decoding.resolve(s.bitmap); await s.flush();
    assert.equal(await pending, null);
    assert.equal(s.closes, 1); assert.equal(s.paused, false); assert.equal(s.timers.size, 0);
  }
});

test('reduced motion skips native capture and does not pause the welcome', async () => {
  const s = setup({ reduced: true });
  assert.equal(await s.start(), null);
  assert.equal(s.captures, 0); assert.equal(s.decodes, 0);
  assert.equal(s.queuedFrames, 0); assert.equal(s.paused, false); assert.equal(s.timers.size, 0);
});

test('worker decoding failures terminate the worker and retain the DOM bend fallback', async () => {
  const s = setup({ decode: () => { throw Error('worker decoding failed'); } }), pending = s.start();
  await s.paint();
  assert.equal(await pending, null); assert.equal(s.paused, false);
  assert.equal(s.terminated, 1); assert.equal(s.timers.size, 0);
});

test('worker launch or message transfer failure resumes the welcome without leaking a worker', async () => {
  const noWorker = setup();
  noWorker.context.Worker = class { constructor() { throw Error('worker unavailable'); } };
  const first = noWorker.start(); await noWorker.paint();
  assert.equal(await first, null); assert.equal(noWorker.captures, 0); assert.equal(noWorker.paused, false);
  const badTransfer = setup();
  badTransfer.context.Worker.prototype.postMessage = () => { throw Error('transfer failed'); };
  const second = badTransfer.start(); await badTransfer.paint();
  assert.equal(await second, null); assert.equal(badTransfer.terminated, 1); assert.equal(badTransfer.paused, false);
});

const workerCode = ts.transpileModule(fs.readFileSync('src/renderer/ui/launch-snapshot-worker.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function workerSetup() {
  let image, options, closed = 0;
  const bitmap = { close() { closed++; } }, sent = [];
  const scope = {
    exports: {}, Uint8Array, Uint8ClampedArray, ArrayBuffer,
    ImageData: class { constructor(data, width, height) { image = { data, width, height }; } },
    createImageBitmap: async (_image, opts) => { options = opts; return bitmap; },
    postMessage: (message, transfer) => sent.push({ message, transfer }),
  };
  vm.runInNewContext(workerCode, scope);
  return { scope, bitmap, sent, run: frame => scope.onmessage({ data: frame }),
    get image() { return image; }, get options() { return options; }, get closed() { return closed; } };
}

test('worker converts BGRA to RGBA in place and transfers an unchanged-resolution bitmap', async () => {
  const s = workerSetup();
  const bytes = Uint8Array.from([99, 99, 99, 99, 10, 20, 30, 255, 10, 20, 30, 128, 30, 20, 10, 0, 99, 99, 99, 99]);
  const pixels = bytes.subarray(4, 16);
  await s.run({ width: 3, height: 1, pixels, format: 'bgra8' });
  assert.equal(s.image.width, 3); assert.equal(s.image.height, 1);
  assert.equal(s.image.data.buffer, bytes.buffer);
  assert.deepEqual([...s.image.data], [30, 20, 10, 255, 60, 40, 20, 128, 0, 0, 0, 0]);
  assert.deepEqual([...bytes.subarray(0, 4)], [99, 99, 99, 99]);
  assert.deepEqual([...bytes.subarray(16)], [99, 99, 99, 99]);
  assert.equal(s.options.resizeWidth, undefined); assert.equal(s.options.resizeHeight, undefined);
  assert.equal(s.sent[0].message.bitmap, s.bitmap); assert.equal(s.sent[0].transfer[0], s.bitmap);
  assert.equal(s.closed, 0);
});

test('worker rejects invalid raw frames before ImageData allocation', async () => {
  for (const frame of [
    { width: 1, height: 1, pixels: new Uint8Array(4), format: 'rgba8' },
    { width: 4097, height: 1, pixels: new Uint8Array(4), format: 'bgra8' },
    { width: 2, height: 2, pixels: new Uint8Array(4), format: 'bgra8' },
  ]) {
    const s = workerSetup(); await s.run(frame);
    assert.equal(s.image, undefined); assert.equal(s.sent[0].message.bitmap, null);
  }
});

test('worker closes a bitmap if transferring it fails', async () => {
  const s = workerSetup();
  s.scope.postMessage = message => { if (message.bitmap) throw Error('transfer failed'); };
  await s.run({ width: 1, height: 1, pixels: new Uint8Array(4), format: 'bgra8' });
  assert.equal(s.closed, 1);
});
