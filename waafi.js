// WaafiPay helpers — kept free of Firebase imports so they can be unit-tested.
const crypto = require('crypto');

function formatAmount(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return null;
  // SLSH has no minor unit in practice; USD needs two decimals.
  return currency === 'USD' ? n.toFixed(2) : String(Math.round(n));
}

// Accepts 25263xxxxxxx (the app normalises before sending, this re-checks server-side).
function validZaadAccount(phone) {
  return /^25263\d{7}$/.test(String(phone || ''));
}

function buildPurchaseRequest({ creds, phone, amount, currency, reference, description }) {
  return {
    schemaVersion: '1.0',
    requestId: crypto.randomUUID(),
    timestamp: new Date().toISOString().replace('T', ' ').slice(0, 23),
    channelName: 'WEB',
    serviceName: 'API_PURCHASE',
    serviceParams: {
      merchantUid: creds.merchantUid,
      apiUserId: creds.apiUserId,
      apiKey: creds.apiKey,
      paymentMethod: 'MWALLET_ACCOUNT',
      payerInfo: { accountNo: phone },
      transactionInfo: {
        referenceId: reference,
        invoiceId: reference,
        amount: formatAmount(amount, currency),
        currency,
        description: description || 'UB Cafe POS',
      },
    },
  };
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * Validates the request, calls WaafiPay, and returns { status, body } for the HTTP layer.
 * `fetchImpl` is injectable for tests.
 */
async function handleCharge({ method, headers, body }, config, fetchImpl = fetch) {
  if (method !== 'POST') return { status: 405, body: { ok: false, error: 'POST only' } };
  if (!safeEqual(headers['x-ubcafe-key'], config.appKey)) {
    return { status: 401, body: { ok: false, error: 'Not authorised' } };
  }

  const { phone, amount, reference, description } = body || {};
  if (!validZaadAccount(phone)) return { status: 400, body: { ok: false, error: 'Invalid Zaad number' } };
  const formatted = formatAmount(amount, config.currency);
  if (!formatted) return { status: 400, body: { ok: false, error: 'Invalid amount' } };
  if (Number(amount) > config.maxCharge) {
    return { status: 400, body: { ok: false, error: 'Amount is above the allowed limit' } };
  }
  if (!reference || !/^[\w-]{3,60}$/.test(reference)) {
    return { status: 400, body: { ok: false, error: 'Invalid reference' } };
  }

  const payload = buildPurchaseRequest({
    creds: config.creds, phone, amount, currency: config.currency, reference, description,
  });

  let resp;
  try {
    resp = await fetchImpl(config.baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (err) {
    // The customer may or may not have been charged — say so instead of guessing.
    return { status: 504, body: { ok: false, error: 'No answer from WaafiPay. Check the Zaad statement before retrying.' } };
  }

  let data;
  try { data = await resp.json(); } catch (e) {
    return { status: 502, body: { ok: false, error: 'Unreadable response from WaafiPay.' } };
  }

  if (data && data.responseCode === '2001') {
    const p = data.params || {};
    return { status: 200, body: { ok: true, transactionId: p.transactionId || null, referenceId: p.referenceId || reference } };
  }
  // Never echo credentials; responseMsg is the gateway's own explanation (e.g. declined / insufficient funds).
  return { status: 402, body: { ok: false, code: data && data.responseCode, error: (data && data.responseMsg) || 'Payment was not completed' } };
}

module.exports = { handleCharge, buildPurchaseRequest, formatAmount, validZaadAccount };
