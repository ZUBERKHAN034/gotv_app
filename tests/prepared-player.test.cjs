const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PreparedPlayer } = require('../dist/electron/services/prepared-player.js');

test('opening a channel consumes the prepared renderer without another load', async () => {
  let loads = 0;
  const pool = new PreparedPlayer(() => ({ view: ++loads, ready: Promise.resolve() }), () => {});
  pool.prepare(); pool.prepare();
  const first = pool.take();
  await first.ready;
  assert.equal(first.view, 1);
  assert.equal(loads, 1);
  pool.prepare();
  assert.equal(pool.take().view, 2);
});

test('early clicks load immediately and closing the window disposes only idle renderers', () => {
  let loads = 0;
  const destroyed = [];
  const pool = new PreparedPlayer(() => ({ view: ++loads, ready: Promise.resolve() }), v => destroyed.push(v));
  assert.equal(pool.take().view, 1);
  pool.prepare(); pool.clear(); pool.clear();
  assert.deepEqual(destroyed, [2]);
  assert.equal(pool.take().view, 3);
});

test('a failed idle load is disposed and the next channel can retry', async () => {
  const destroyed = [];
  let loads = 0;
  const pool = new PreparedPlayer(() => ({ view: ++loads, ready: loads === 1 ? Promise.reject(new Error('load failed')) : Promise.resolve() }), v => destroyed.push(v));
  pool.prepare();
  await Promise.resolve();
  assert.deepEqual(destroyed, [1]);
  const retry = pool.take();
  await retry.ready;
  assert.equal(retry.view, 2);
});
