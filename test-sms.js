const assert = require('assert');
const { parseZaadSms } = require('./smsParser');
const { handleSms, senderAllowed } = require('./sms');

// NOTE: these sample messages are SYNTHETIC. They exercise the parser's tolerance; they are
// not copies of real Telesom text. Replace/add real messages here once you have them.
let p = parseZaadSms('You have received SLSH 5,000 from 252634448899. Txn ID: AB12CD34. Balance SLSH 120,000');
assert.deepStrictEqual([p.type, p.amount, p.currency, p.ref, p.from], ['received', 5000, 'SLSH', 'AB12CD34', '252634448899']);

p = parseZaadSms('Waxaad heshay 12,500 SLSH ka 0634448899. Ref: 99887766');
assert.strictEqual(p.type, 'received'); assert.strictEqual(p.amount, 12500); assert.strictEqual(p.ref, '99887766'); assert.strictEqual(p.from, '252634448899');

p = parseZaadSms('Received $2.50 from 634448899 ID 55TT77. New balance $40.00');
assert.strictEqual(p.amount, 2.5); assert.strictEqual(p.currency, 'USD');

p = parseZaadSms('You sent SLSH 3,000 to 252634448899. Txn ID: ZZ9911'); assert.strictEqual(p.type, 'sent');

p = parseZaadSms('Your balance is SLSH 50,000'); assert.strictEqual(p.amount, null, 'balance is not a payment');
p = parseZaadSms('Payment ok, thanks'); assert.deepStrictEqual([p.type, p.amount, p.ref], ['unknown', null, null]);
p = parseZaadSms('Received SLSH 1,000. Reference is: from'); assert.strictEqual(p.ref, null, 'words without digits are not references');

// sender allowlist
assert.ok(senderAllowed('ZAAD', ['zaad']));
assert.ok(!senderAllowed('NOTZAAD', ['zaad']));
assert.ok(!senderAllowed('ZAAD-PROMO', ['zaad']));
assert.ok(senderAllowed('+252634448899', ['0634448899']));
assert.ok(!senderAllowed('252639999999', ['0634448899']));

const config = { appKey: 'k', senders: ['ZAAD'] };
const mkStore = () => { const items = []; return { items, add: async (i) => { if (items.some((x) => x.id === i.id)) return false; items.push(i); return true; } }; };
const req = (o = {}) => ({ method: 'POST', headers: { 'x-ubcafe-key': 'k' }, query: {}, body: { sender: 'ZAAD', message: 'You have received SLSH 5,000. Txn ID: AB12CD34' }, ...o });

(async () => {
  let st = mkStore(), r = await handleSms(req(), config, st);
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.stored, true);
  assert.strictEqual(st.items[0].amount, 5000); assert.strictEqual(st.items[0].ref, 'AB12CD34'); assert.ok(!('raw' in st.items[0]), 'no raw text when fully parsed');

  r = await handleSms(req(), config, st); assert.strictEqual(r.body.duplicate, true); assert.strictEqual(st.items.length, 1);

  r = await handleSms(req({ headers: {} }), config, st); assert.strictEqual(r.status, 401);
  r = await handleSms(req({ headers: {}, body: { key: 'k', from: 'ZAAD', text: 'Received SLSH 700. Ref 77AA88' } }), config, st); assert.strictEqual(r.body.stored, true, 'key + alt field names accepted');
  r = await handleSms(req({ body: { sender: 'MOM', message: 'Received SLSH 5,000. Txn ID: QQ11WW' } }), config, st);
  assert.strictEqual(r.body.stored, false); assert.strictEqual(st.items.length, 2, 'non-Zaad sender is NOT stored');
  r = await handleSms(req({ body: { sender: 'ZAAD', message: 'You sent SLSH 3,000. Txn ID: ZZ9911' } }), config, st); assert.strictEqual(r.body.stored, false);
  r = await handleSms(req(), { ...config, senders: [] }, st); assert.strictEqual(r.status, 503, 'fails closed without allowlist');
  r = await handleSms(req({ body: { sender: 'ZAAD' } }), config, st); assert.strictEqual(r.status, 400);

  r = await handleSms(req({ body: { sender: 'ZAAD', message: 'Something odd happened' } }), config, st);
  assert.strictEqual(r.body.stored, true); assert.strictEqual(st.items[st.items.length - 1].raw, 'Something odd happened', 'unreadable messages keep raw text');
  st = mkStore();
  r = await handleSms(req({ body: 'sender=ZAAD&message=Received+SLSH+800.+Ref+PP11QQ22' }), config, st);
  assert.strictEqual(r.body.stored, true); assert.strictEqual(st.items[0].amount, 800);
  r = await handleSms(req({ body: JSON.stringify({ sender: 'ZAAD', message: 'Received SLSH 900. Ref RR11SS22' }) }), config, st);
  assert.strictEqual(r.body.stored, true);
  console.log('sms tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
