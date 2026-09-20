// Reads a Zaad confirmation SMS. Telesom's exact wording was NOT available when this was
// written, so this is deliberately tolerant (English + a few common Somali words) and
// never guesses: anything it can't read is kept as raw text so the cashier can still see it.
// If real messages come out wrong, this is the only file to adjust.

const RECEIVED = /(received|recieved|credited|deposit(?:ed)?|waxaad\s+heshay|ka\s+heshay|helay|lagu\s+shubay)/i;
const SENT = /(\bsent\b|transferred|debited|withdraw(?:n|al)?|paid\s+to|purchase|bought|dirtay|bixisay)/i;
const BALANCE_CONTEXT = /(balance|haraaga|hadhay|\bbal\b)[^0-9]{0,15}$/i;

const AMOUNT_PATTERNS = [
  /(?:SLSH|SLS|SL\.?\s?SH\.?|USD|\$)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi,   // "SLSH 5,000" / "$5"
  /([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:SLSH|SLS|SL\.?\s?SH\.?|USD|\$)/gi,   // "5,000 SLSH"
];

function findAmount(text) {
  const hits = [];
  for (const re of AMOUNT_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      // Skip figures that are the account balance, not the payment.
      const before = text.slice(Math.max(0, m.index - 25), m.index);
      if (BALANCE_CONTEXT.test(before)) continue;
      const value = Number(m[1].replace(/,/g, ''));
      if (!Number.isFinite(value) || value <= 0) continue;
      const currency = /USD|\$/i.test(m[0]) ? 'USD' : 'SLSH';
      hits.push({ index: m.index, value, currency });
    }
  }
  hits.sort((a, b) => a.index - b.index);
  return hits[0] || null;
}

function findReference(text) {
  const re = /(?:txn|trx|transaction|trans|reference|ref|receipt|tid|id)\.?\s*(?:id|no|number|#)?\s*[:#=\-]?\s*((?=[A-Za-z0-9]*\d)[A-Za-z0-9]{5,20})/i;
  const m = re.exec(text);
  return m ? m[1].toUpperCase() : null;
}

function findCounterpartyPhone(text) {
  const m = /(?:\+?252|\b0)?(6[0-9][0-9]{7})\b/.exec(text);
  return m ? '252' + m[1] : null;
}

function parseZaadSms(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const received = RECEIVED.test(t);
  const sent = SENT.test(t);
  const type = received ? 'received' : sent ? 'sent' : 'unknown';
  const amt = findAmount(t);
  return {
    type,
    amount: amt ? amt.value : null,
    currency: amt ? amt.currency : null,
    ref: findReference(t),
    from: findCounterpartyPhone(t),
  };
}

module.exports = { parseZaadSms };
