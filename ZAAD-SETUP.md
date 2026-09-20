# Zaad in the UB Cafe POS

## Works today (manual mode) — nothing to set up
1. In POS, choose **Zaad** as the Revenue Type. The deposit account switches to **Zaad**.
2. The customer pays the Zaad number; the cashier enters the **reference from the Zaad SMS** (and optionally the customer's number).
3. The sale posts to the ledger (Dr Zaad / Cr Zaad Revenue) with the reference stored on the entry and printed on the receipt.
4. A reference already used on another sale is rejected.
5. **Zaad reconciliation** (under Today's Sales): pick a date, enter the total from the Zaad statement, and it tells you whether the ledger matches. Sales with no reference are flagged. Export CSV for the accountant.

## Live payment requests (gateway mode) — needs WaafiPay
The POS never holds API keys. It calls a small Firebase Cloud Function (`functions/`) that talks to WaafiPay.

**Before you start:** open a WaafiPay merchant account and get `merchantUid`, `apiUserId`, `apiKey`. Ask them to confirm (a) Zaad (Telesom) collections are enabled for you, and (b) whether your account accepts **SLSH** or only **USD**.

1. Firebase Cloud Functions needs the project on the **Blaze** (pay-as-you-go) plan.
2. From the repo folder:
   ```bash
   npm i -g firebase-tools && firebase login
   firebase use ubcafe-685a1
   cd functions && npm install && cd ..
   firebase functions:secrets:set WAAFI_MERCHANT_UID
   firebase functions:secrets:set WAAFI_API_USER_ID
   firebase functions:secrets:set WAAFI_API_KEY
   firebase functions:secrets:set APP_KEY        # any long random string
   firebase deploy --only functions
   ```
3. It deploys pointing at the **WaafiPay sandbox**. Test there first. To go live, set `WAAFI_BASE_URL` to the production `/asm` URL from WaafiPay's docs (and `WAAFI_CURRENCY=USD` if they require it), then redeploy.
4. In `index.html`, fill in `ZAAD_CONFIG`:
   ```js
   gatewayUrl: "https://<region>-ubcafe-685a1.cloudfunctions.net/zaadCharge",
   gatewayKey: "<the same APP_KEY>",
   ```
   The POS then offers "Send a payment request to the customer's phone". The sale is posted only after the customer approves.

**Limits to know:** `gatewayKey` is visible in the page source, so it only deters casual misuse — the function also caps the amount (`MAX_CHARGE`) and only accepts Zaad numbers. Real protection needs Firebase Auth for staff logins. If the connection drops mid-request, the POS won't retry blindly; it tells the cashier to check the Zaad statement and, if the customer was charged, record the sale with "Customer already paid".

Run `cd functions && npm test` for the function's unit tests.

## Forward Zaad SMS to the POS (payments appear in the POS automatically)

The phone that holds the Zaad SIM sends each **Zaad** SMS to a Cloud Function (`zaadSmsIn`). The function reads the amount and reference and saves them; the POS shows them live under **Incoming Zaad payments**. On a Zaad sale the cashier taps the payment instead of typing the reference. A payment already used on a sale disappears from the list, and payments that arrived but were never used on a sale show up in the reconciliation.

**Needs:** an Android phone (iPhones can't forward SMS automatically), the Firebase **Blaze** plan, and the `APP_KEY` secret from above.

1. Look at the Zaad confirmation SMS on the phone and note **exactly what the sender shows** (a name like `ZAAD`, or a number).
2. Create `functions/.env` containing that sender (comma-separate several if needed):
   ```
   SMS_SENDERS=ZAAD
   ```
   With no senders set, the function rejects everything (so it can never store personal messages by accident).
3. Deploy just this function (you don't need WaafiPay for it):
   ```bash
   firebase functions:secrets:set APP_KEY
   firebase deploy --only functions:zaadSmsIn
   ```
   Copy the function URL it prints.
4. On the phone install **MacroDroid** and create one macro:
   - Trigger: **SMS Received** → choose only the Zaad sender (not "any number").
   - Action: **HTTP Request** — POST to the function URL, header `x-ubcafe-key: <APP_KEY>`, content type `application/x-www-form-urlencoded`, body:
     `sender=[sms_number]&message=[sms_message]`
   - In Android settings, exempt MacroDroid from battery optimisation, and keep the phone powered and online.
5. **Check it with one real payment.** I did not have a real Telesom SMS to build against, so the reader is tolerant but unproven. If the amount or reference shows wrong, the payment still appears with the original text, so the cashier can use it — and `functions/smsParser.js` is the one file to adjust (send me the message and I'll tune it).

**What is stored:** only the sender, time, amount, currency, reference and payer number. The original text is kept only when the message couldn't be fully read. Messages from any other sender, and outgoing-payment messages, are dropped. The 200 most recent items are kept.

**Known limits:** if MacroDroid doesn't URL-encode `&` or `=` inside a message, the text can be cut short — the payment then shows with the raw text. Firestore currently has no staff login, so the inbox is as open as the rest of your data; adding Firebase Auth is the real fix.
