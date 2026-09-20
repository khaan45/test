const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const admin = require('firebase-admin');
const { handleCharge } = require('./waafi');
const { handleSms } = require('./sms');

admin.initializeApp();

const WAAFI_MERCHANT_UID = defineSecret('WAAFI_MERCHANT_UID');
const WAAFI_API_USER_ID = defineSecret('WAAFI_API_USER_ID');
const WAAFI_API_KEY = defineSecret('WAAFI_API_KEY');
const APP_KEY = defineSecret('APP_KEY');

// Defaults to the SANDBOX so nothing real is charged until you deliberately switch.
const WAAFI_BASE_URL = defineString('WAAFI_BASE_URL', { default: 'https://sandbox.waafipay.net/asm' });
const WAAFI_CURRENCY = defineString('WAAFI_CURRENCY', { default: 'SLSH' });
const MAX_CHARGE = defineString('MAX_CHARGE', { default: '1000000' });
// Comma-separated sender names/numbers whose SMS may be stored, e.g. "ZAAD" or "ZAAD,Telesom".
// Empty = every SMS is rejected (fail closed).
const SMS_SENDERS = defineString('SMS_SENDERS', { default: '' });

exports.zaadCharge = onRequest(
  {
    cors: ['https://khaan45.github.io'],
    secrets: [WAAFI_MERCHANT_UID, WAAFI_API_USER_ID, WAAFI_API_KEY, APP_KEY],
    timeoutSeconds: 90,
    maxInstances: 5,
  },
  async (req, res) => {
    const { status, body } = await handleCharge(
      { method: req.method, headers: req.headers, body: req.body },
      {
        appKey: APP_KEY.value(),
        baseUrl: WAAFI_BASE_URL.value(),
        currency: WAAFI_CURRENCY.value(),
        maxCharge: Number(MAX_CHARGE.value()),
        timeoutMs: 85000,
        creds: {
          merchantUid: WAAFI_MERCHANT_UID.value(),
          apiUserId: WAAFI_API_USER_ID.value(),
          apiKey: WAAFI_API_KEY.value(),
        },
      }
    );
    res.status(status).json(body);
  }
);

// Appends to the same Firestore document the POS watches ('ubcafe_data/zaad_inbox').
async function addToInbox(item) {
  const db = admin.firestore();
  const ref = db.collection('ubcafe_data').doc('zaad_inbox');
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    let arr = [];
    try { arr = snap.exists ? JSON.parse(snap.data().value || '[]') : []; } catch (e) { arr = []; }
    if (arr.some((x) => x.id === item.id)) return false;
    arr.unshift(item);
    tx.set(ref, { value: JSON.stringify(arr.slice(0, 200)) });
    return true;
  });
}

exports.zaadSmsIn = onRequest(
  { secrets: [APP_KEY], timeoutSeconds: 30, maxInstances: 3 },
  async (req, res) => {
    const senders = SMS_SENDERS.value().split(',').map((s) => s.trim()).filter(Boolean);
    const { status, body } = await handleSms(
      { method: req.method, headers: req.headers, query: req.query, body: req.body },
      { appKey: APP_KEY.value(), senders },
      { add: addToInbox }
    );
    res.status(status).json(body);
  }
);
