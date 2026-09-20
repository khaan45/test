const assert = require('assert');
const { handleCharge, formatAmount } = require('./waafi');
const config = { appKey: 'secret', baseUrl: 'https://sandbox.example/asm', currency: 'SLSH', maxCharge: 100000, timeoutMs: 1000,
  creds: { merchantUid: 'M1', apiUserId: 'U1', apiKey: 'K1' } };
const good = { method: 'POST', headers: { 'x-ubcafe-key': 'secret' }, body: { phone: '252634449111', amount: 5000, reference: 'UB-123' } };
let sentBody = null;
const okFetch = async (u, o) => { sentBody = JSON.parse(o.body); return { json: async () => ({ responseCode: '2001', params: { transactionId: 'T1', referenceId: 'UB-123' } }) }; };

(async () => {
  assert.strictEqual(formatAmount(5000.4, 'SLSH'), '5000');
  assert.strictEqual(formatAmount(5, 'USD'), '5.00');
  assert.strictEqual(formatAmount(-1, 'SLSH'), null);

  let r = await handleCharge(good, config, okFetch);
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.transactionId, 'T1');
  assert.strictEqual(sentBody.serviceName, 'API_PURCHASE');
  assert.strictEqual(sentBody.serviceParams.paymentMethod, 'MWALLET_ACCOUNT');
  assert.strictEqual(sentBody.serviceParams.payerInfo.accountNo, '252634449111');
  assert.strictEqual(sentBody.serviceParams.transactionInfo.amount, '5000');
  assert.strictEqual(sentBody.serviceParams.transactionInfo.currency, 'SLSH');

  r = await handleCharge({ ...good, method: 'GET' }, config, okFetch); assert.strictEqual(r.status, 405);
  r = await handleCharge({ ...good, headers: {} }, config, okFetch); assert.strictEqual(r.status, 401);
  r = await handleCharge({ ...good, headers: { 'x-ubcafe-key': 'wrong' } }, config, okFetch); assert.strictEqual(r.status, 401);
  r = await handleCharge({ ...good, body: { ...good.body, phone: '252654449111' } }, config, okFetch); assert.strictEqual(r.status, 400);
  r = await handleCharge({ ...good, body: { ...good.body, amount: 999999999 } }, config, okFetch); assert.strictEqual(r.status, 400);
  r = await handleCharge({ ...good, body: { ...good.body, amount: 0 } }, config, okFetch); assert.strictEqual(r.status, 400);
  r = await handleCharge({ ...good, body: { ...good.body, reference: 'bad ref!' } }, config, okFetch); assert.strictEqual(r.status, 400);

  const declined = async () => ({ json: async () => ({ responseCode: '5306', responseMsg: 'RCS_USER_REJECTED' }) });
  r = await handleCharge(good, config, declined);
  assert.strictEqual(r.status, 402); assert.strictEqual(r.body.ok, false); assert.ok(!JSON.stringify(r.body).includes('K1'));

  const boom = async () => { throw new Error('timeout'); };
  r = await handleCharge(good, config, boom); assert.strictEqual(r.status, 504); assert.ok(/before retrying/.test(r.body.error));
  const junk = async () => ({ json: async () => { throw new Error('bad json'); } });
  r = await handleCharge(good, config, junk); assert.strictEqual(r.status, 502);
  console.log('function tests passed');
})().catch(e => { console.error(e); process.exit(1); });
