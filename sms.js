// Receives SMS forwarded from the shop phone and turns Zaad payment messages into inbox items.
// Firebase-free so it can be unit-tested; index.js supplies the real store.
const crypto = require('crypto');
const { parseZaadSms } = require('./smsParser');

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function pick(...vals) {
  for (const v of vals) if (typeof v === 'string' && v.trim()) return v.trim();
  return '';
}

function senderAllowed(sender, allowed) {
  const s = sender.toLowerCase().replace(/\s+/g, '');
  const sDigits = s.replace(/\D/g, '');
  return allowed.some((a) => {
    const x = a.toLowerCase().replace(/\s+/g, '');
    if (!x) return false;
    const xDigits = x.replace(/\D/g, '');
    if (xDigits.length >= 5 && xDigits.length === x.replace(/^\+/, '').length) {
      // Numeric allowlist entry: match on the last 7 digits so +252…, 252… and 0… forms all match.
      return sDigits.length >= 5 && sDigits.slice(-7) === xDigits.slice(-7);
    }
    // Alphanumeric entry such as "ZAAD": exact match only, so "NOTZAAD" can't slip through.
    return s === x;
  });
}

async function handleSms({ method, headers, query, body }, config, store) {
  if (method !== 'POST' && method !== 'GET') return { status: 405, body: { ok: false, error: 'POST only' } };
  query = query || {};
  // Some forwarding apps send text/plain; accept JSON or key=value text in that case.
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = Object.fromEntries(new URLSearchParams(body)); }
  }
  body = body || {};

  const key = pick(headers['x-ubcafe-key'], body.key, query.key);
  if (!safeEqual(key, config.appKey)) return { status: 401, body: { ok: false, error: 'Not authorised' } };

  // Fail closed: without a sender allowlist we would store every SMS on the phone.
  if (!config.senders.length) {
    return { status: 503, body: { ok: false, error: 'SMS_SENDERS is not configured on the server' } };
  }

  const sender = pick(body.sender, body.from, body.number, query.sender, query.from, query.number);
  const text = pick(body.message, body.text, body.body, body.content, body.sms, query.message, query.text, query.sms).slice(0, 1000);
  if (!sender || !text) return { status: 400, body: { ok: false, error: 'sender and message are required' } };

  if (!senderAllowed(sender, config.senders)) {
    // 200 so the forwarding app doesn't keep retrying a message we intentionally ignore.
    return { status: 200, body: { ok: true, stored: false, reason: 'sender not allowed' } };
  }

  const parsed = parseZaadSms(text);
  if (parsed.type === 'sent') return { status: 200, body: { ok: true, stored: false, reason: 'outgoing payment' } };

  const at = new Date().toISOString();
  const id = crypto.createHash('sha1')
    .update(parsed.ref ? 'ref:' + parsed.ref : 'txt:' + sender + '|' + text)
    .digest('hex').slice(0, 16);

  const item = { id, at, sender, type: parsed.type, amount: parsed.amount, currency: parsed.currency, ref: parsed.ref, from: parsed.from };
  // Keep the raw text only when we couldn't fully read it, so the cashier can still use the payment.
  if (parsed.type === 'unknown' || parsed.amount == null) item.raw = text.slice(0, 240);

  const added = await store.add(item);
  return { status: 200, body: { ok: true, stored: added, duplicate: !added } };
}

module.exports = { handleSms, senderAllowed };
