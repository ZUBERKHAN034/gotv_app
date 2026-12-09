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
