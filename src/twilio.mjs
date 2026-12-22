// Twilio: everything that talks to Twilio. To add or swap a messaging service,
// start here and read docs/MESSAGING-OPTIONS.md.
//
// Twilio's error text often quotes the phone number, so only error CODES leave this
// file. Contacts are identified by position (1, 2, 3...).

import crypto from 'node:crypto';
import twilio from 'twilio';
import {
  env, whole, isPlaceholder, publicBaseUrl, toE164, tidySender,
  TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET, TWILIO_AUTH_TOKEN,
  TWILIO_SMS_FROM, TWILIO_CALL_FROM, TWILIO_MESSAGING_SERVICE_SID, HEARTBEAT_TO,
} from './settings.mjs';
import { buildCallTwiml, buildSmsText } from './messages.mjs';

// The client is built on first use, then reused.
let twilioClient;
function getTwilio() {
  if (!twilioClient) {
    const opts = {
      autoRetry: true,   // the library retries "too many requests" (429) by itself
      maxRetries: 3,
      timeout: 8000,     // per attempt; three attempts still fit in the shutdown limit
      keepAlive: true,   // reuse connections
    };
    // Send with the API key only. The Auth Token controls the whole account, so its one
    // job is checking delivery reports, in validateTwilioSignature below.
    if (!TWILIO_API_KEY_SID || !TWILIO_API_KEY_SECRET) {
      throw new Error('Set TWILIO_API_KEY_SID and TWILIO_API_KEY_SECRET');
    }
    // API key signature is twilio(keySid, keySecret, { accountSid }).
    twilioClient = twilio(TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET, {
      ...opts,
      accountSid: TWILIO_ACCOUNT_SID,
    });
  }
  return twilioClient;
}

// For tests only: use a fake Twilio, so nothing is ever sent.
export function setTwilioForTest(fake) { twilioClient = fake; }

// A Messaging Service picks the sending number for texts. Calls always use a number.
const smsSender = TWILIO_MESSAGING_SERVICE_SID
  ? { messagingServiceSid: TWILIO_MESSAGING_SERVICE_SID }
  : { from: tidySender(TWILIO_SMS_FROM) };
const callFrom = tidySender(TWILIO_CALL_FROM || TWILIO_SMS_FROM);

// Only the error CODE, never the message: Twilio's text often quotes the number.
export function safeCode(e) {
  return String(e?.code ?? e?.status ?? 'error').replace(/[^\w-]/g, '').slice(0, 40) || 'error';
}

// The Twilio SDK retries "too many requests" (429) by itself, but not a dropped
// connection or a Twilio server error, so retry those here. A retry after a
// timeout can cause a duplicate text or call; that beats a missed one.
const RETRY_DELAYS_MS = [500, 1500];
async function send(create) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await create();
    } catch (e) {
      const status = Number(e?.status);
      const network = !status && /^(E[A-Z_]+|ERR_[A-Z_]+)$/.test(String(e?.code ?? ''));
      if (!(status >= 500 || network) || attempt >= RETRY_DELAYS_MS.length) throw e;
      await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
    }
  }
}

// Submit every SMS, then every call, without waiting for the texts: a slow SMS
// must never delay a ring. One contact failing never affects another.
export async function notifyAll(contacts, alarmName) {
  const t = getTwilio();
  const base = publicBaseUrl();
  const statusCallback = base ? { statusCallback: `${base}/twilio-status` } : {};
  const submit = (kind, i, phone, create) => {
    const who = { kind, contact: i + 1 };
    if (!phone) return Promise.resolve({ ok: false, ...who, code: 'invalid_phone' });
    return send(create).then(
      () => ({ ok: true, ...who }),
      (e) => ({ ok: false, ...who, code: safeCode(e) })
    );
  };

  const body = buildSmsText(alarmName);
  const validity = whole('SMS_VALIDITY_SECONDS', 0, 36000);    // drop the text if it's this late
  const smsJobs = contacts.map((c, i) => c.sms && submit('sms', i, c.phone, () =>
    t.messages.create({
      to: c.phone, body, ...smsSender, ...statusCallback,
      ...(validity > 0 && { validityPeriod: validity }),
    })));

  // bridge mode: everyone in THIS alert shares one room; no other alert uses it.
  const room = 'alarm-' + crypto.randomBytes(8).toString('hex');
  const twiml = buildCallTwiml(room, alarmName);
  const timeLimit = whole('CALL_TIME_LIMIT_SECONDS', 0, 14400); // cap on a connected call
  const callJobs = contacts.map((c, i) => c.call && submit('call', i, c.phone, () =>
    t.calls.create({
      to: c.phone, from: callFrom, twiml,
      timeout: 20,                                       // stop ringing after ~20s
      ...statusCallback,
      ...(timeLimit > 0 && { timeLimit }),
    })));

  return Promise.all([...smsJobs, ...callJobs].filter(Boolean));
}

// The self-test text, to HEARTBEAT_TO only.
export function sendSelfTest() {
  return send(() => getTwilio().messages.create({
    to: toE164(HEARTBEAT_TO),
    body: `Alarm-alert self-test OK (${new Date().toISOString().slice(0, 10)}). No action needed.`,
    ...smsSender,
  }));
}

// Verify that a /twilio-status callback really came from Twilio. Twilio signs each
// one (X-Twilio-Signature) with the account AUTH TOKEN, whichever key you send with.
//   'valid'   - genuine
//   'invalid' - wrong or missing signature; the server answers 403
//   'skipped' - can't check: TWILIO_AUTH_TOKEN or PUBLIC_BASE_URL isn't set
export function validateTwilioSignature(signature, params) {
  const base = publicBaseUrl();
  if (!TWILIO_AUTH_TOKEN || isPlaceholder(TWILIO_AUTH_TOKEN) || !base) return 'skipped';
  const url = `${base}/twilio-status`;
  try {
    return twilio.validateRequest(TWILIO_AUTH_TOKEN, signature || '', url, params || {})
      ? 'valid'
      : 'invalid';
  } catch {
    return 'invalid';
  }
}

// One plain sentence for the Twilio error codes you are most likely to meet. The full
// list: https://www.twilio.com/docs/api/errors
const TWILIO_ERROR_HINTS = {
  '30032': 'toll-free number not yet verified — SMS is blocked until Toll-Free Verification is approved.',
  '30034': '10DLC long code is not registered for A2P — register a campaign, or use a verified toll-free number.',
  '30035': 'the sending number is still being registered with carriers. Try again later.',
  '30038': 'the message was filtered because it looks like a one-time passcode. Reword ALERT_MESSAGE.',
  '30007': 'carrier filtered the message (often unregistered sender or spammy content).',
  // Delivery-failure codes that arrive on the /twilio-status callback:
  '21610': 'this recipient replied STOP and is opted out — they will NOT receive alerts. They must text START (or UNSTOP) to your number to resume.',
  '30003': 'recipient handset unreachable (powered off, no signal, or cannot receive SMS).',
  '30004': 'message blocked (carrier or recipient block).',
  '30005': 'unknown destination handset (number may be wrong, disconnected, or off).',
  '30006': 'landline or unreachable carrier — this number cannot receive SMS. Use a mobile number.',
  '30008': 'carrier reported an unknown delivery error — retry; if it persists, collect SIDs for Twilio support.',
  '21608': 'this account may only contact VERIFIED numbers. Upgrade from trial, and get your Primary Compliance Profile approved in Trust Hub.',
  '21614': 'this number cannot receive SMS. Use a mobile number.',
  '21215': 'Voice Geo Permissions block this destination — enable the region in the Console.',
  '21408': 'Messaging Geo Permissions block this destination — enable the region in the Console.',
  '13227': 'Voice Geo Permissions block this destination — enable the region in the Console.',
  '21211': 'invalid "To" number — check the format (+ country code and number) in CONTACTS_JSON.',
  '21212': 'invalid "From" number — your TWILIO_SMS_FROM / TWILIO_CALL_FROM is not a usable Twilio number.',
  '21606': 'the "From" number is not SMS-capable or not owned by this account.',
  '21659': 'the "From" number is not a valid, SMS-capable Twilio number on this account.',
  '20003': 'authentication failed — check TWILIO_ACCOUNT_SID and the API key SID/secret, and that the account is active with an approved compliance profile.',
  invalid_phone: 'the phone number in CONTACTS_JSON is missing or not usable. Write it as + country code and number.',
};
export function explainTwilioError(code) {
  return TWILIO_ERROR_HINTS[String(code ?? '').trim()] || '';
}
