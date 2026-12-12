const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkPremiumEntitlement } = require('../dist/electron/services/premium-entitlement.js');

const reply = (status, body = '') => async () => new Response(body, { status });

test('premium preflight distinguishes an entitlement denial from stream and service errors', async () => {
  const origin = 'http://127.0.0.1:5001';
  assert.equal(await checkPremiumEntitlement('144', origin, reply(500, 'No eligible plans found')), 'not-entitled');
  assert.equal(await checkPremiumEntitlement('144', origin, reply(302)), 'entitled');
  assert.equal(await checkPremiumEntitlement('144', origin, reply(500, 'upstream timeout')), 'unknown');
  assert.equal(await checkPremiumEntitlement('144', origin, async () => { throw new Error('offline'); }), 'unknown');
  await assert.rejects(checkPremiumEntitlement('../bad', origin, reply(302)), /Invalid channel identifier/);
});

test('sidebar and player share probes, and account changes discard old results', async () => {
  const { createEntitlementChecker } = require('../dist/electron/services/premium-entitlement.js');
  let calls = 0, reply;
  const checker = createEntitlementChecker('http://127.0.0.1:5001', () => {
    calls++;
    return new Promise(resolve => { reply = resolve; });
  });
  const first = checker.check('123');
  const second = checker.check('123');
  assert.equal(calls, 1);
  reply(new Response('', { status: 302 }));
  assert.deepEqual(await Promise.all([first, second]), ['entitled', 'entitled']);
  assert.equal(await checker.check('123'), 'entitled');
  assert.equal(calls, 1);
  checker.clear();
  const oldAccount = checker.check('123');
  checker.clear();
  reply(new Response('', { status: 302 }));
  assert.equal(await oldAccount, 'unknown');
  const current = checker.check('123');
  reply(new Response('No eligible plans found', { status: 403 }));
  assert.equal(await current, 'not-entitled');
  assert.equal(calls, 3);
});
