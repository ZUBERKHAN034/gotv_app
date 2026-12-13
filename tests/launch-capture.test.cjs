const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const built = fs.readFileSync(require('node:path').join(__dirname, '../dist/electron/main.js'), 'utf8')
  .replaceAll('electron_1.ipcMain', 'ipcMain').replaceAll('node_os_1.default', 'os');
const source = built.slice(built.indexOf('const launchFrameCaptures ='), built.indexOf("ipcMain.handle('desktop:window-shown'"));

function setup() {
  const handlers = {};
  let captures = 0, visible = true, destroyed = false, minimized = false, result;
  const sizes = [], bitmapReads = [];
  let pixels;
  const image = {
    isEmpty: () => false,
    getScaleFactors: () => [1, 2],
    getSize(scale) { sizes.push(scale); return scale === 2 ? { width: 2940, height: 1712 } : { width: 1470, height: 856 }; },
    resize() { throw Error('must preserve native pixels'); },
    toPNG() { throw Error('must not encode PNG'); },
    toBitmap(options) { bitmapReads.push(options); return pixels ||= new Uint8Array(2940 * 1712 * 4); },
  };
  const sender = { id: 9, mainFrame: {}, isDestroyed: () => destroyed,
    capturePage: async () => { captures++; return result === undefined ? image : await result; } };
  const mainWindow = { webContents: sender, isDestroyed: () => destroyed,
    isVisible: () => visible, isMinimized: () => minimized };
  vm.runInNewContext(source, { ipcMain: { handle: (name, fn) => { handlers[name] = fn; } }, mainWindow,
    os: { endianness: () => 'LE' } });
  const invoke = handlers['desktop:capture-launch-frame'];
  const event = { sender, senderFrame: sender.mainFrame };
  return { image, sizes, bitmapReads, sender, event, invoke,
    get pixels() { return pixels; },
    get captures() { return captures; },
    set visible(value) { visible = value; }, set destroyed(value) { destroyed = value; },
    set minimized(value) { minimized = value; }, set result(value) { result = value; },
  };
}

test('launch capture accepts only the visible main window main frame', async () => {
  const s = setup();
  assert.equal(await s.invoke({ ...s.event, senderFrame: {} }), null);
  assert.equal(await s.invoke({ ...s.event, sender: { id: 10, mainFrame: {}, isDestroyed: () => false } }), null);
  s.visible = false; assert.equal(await s.invoke(s.event), null);
  s.visible = true; s.minimized = true; assert.equal(await s.invoke(s.event), null);
  s.minimized = false; s.destroyed = true; assert.equal(await s.invoke(s.event), null);
  assert.equal(s.captures, 0);
});

test('concurrent captures share work and preserve native Retina pixels without PNG encoding', async () => {
  const s = setup();
  let resolve;
  s.result = new Promise(done => { resolve = done; });
  const first = s.invoke(s.event), second = s.invoke(s.event);
  assert.equal(first, second);
  assert.equal(s.captures, 1);
  resolve(s.image);
  const frame = await first;
  assert.equal(frame.width, 2940); assert.equal(frame.height, 1712);
  assert.equal(frame.format, 'bgra8'); assert.equal(frame.pixels, s.pixels);
  assert.equal(frame.pixels.byteLength, 2940 * 1712 * 4);
  assert.deepEqual(s.sizes, [2]);
  assert.equal(s.bitmapReads[0].scaleFactor, 2);
  await s.invoke(s.event);
  assert.equal(s.captures, 2, 'completed captures are not cached');
});

test('capture errors, empty images and windows hidden during capture return null', async () => {
  const s = setup();
  s.result = Promise.reject(Error('Capture unavailable'));
  assert.equal(await s.invoke(s.event), null);
  s.result = { isEmpty: () => true };
  assert.equal(await s.invoke(s.event), null);
  let resolve;
  s.result = new Promise(done => { resolve = done; });
  const pending = s.invoke(s.event);
  s.visible = false; resolve(s.image);
  assert.equal(await pending, null);
  assert.equal(s.sizes.length, 0);
});

test('oversized or invalid dimensions are rejected before allocating the bitmap', async () => {
  const invalid = [
    { width: 4097, height: 1000 }, { width: 1000, height: 4097 },
    { width: 4096, height: 4096 }, { width: 0, height: 100 },
    { width: 1.5, height: 100 }, { width: NaN, height: 100 },
  ];
  for (const size of invalid) {
    const s = setup(); s.image.getSize = () => size;
    assert.equal(await s.invoke(s.event), null);
    assert.equal(s.bitmapReads.length, 0);
  }
});

test('empty scale representations or an inconsistent raw byte count fail safely', async () => {
  const s = setup();
  s.image.getScaleFactors = () => [];
  assert.equal(await s.invoke(s.event), null);
  assert.equal(s.bitmapReads.length, 0);
  s.image.getScaleFactors = () => [1];
  s.image.getSize = () => ({ width: 4, height: 2 });
  s.image.toBitmap = () => new Uint8Array(4);
  assert.equal(await s.invoke(s.event), null);
});
