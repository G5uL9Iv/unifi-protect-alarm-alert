// Settings: reads every environment variable and turns it into something usable.
//
// Two kinds:
//   * Secrets, credentials and senders are read once, when this file is loaded.
//   * Everything else is read when it is needed, so tests can try every value.
//
// docs/CONFIGURATION.md explains each setting.

// Values are trimmed, because a pasted secret often brings a stray newline along.
export const env = (name) => String(process.env[name] ?? '').trim();

export const WEBHOOK_SECRET = env('WEBHOOK_SECRET');         // UniFi sends this with every alarm
export const TWILIO_ACCOUNT_SID = env('TWILIO_ACCOUNT_SID'); // AC...
// Sending uses an API key, which can be revoked by itself if it leaks.
export const TWILIO_API_KEY_SID = env('TWILIO_API_KEY_SID'); // SK...
export const TWILIO_API_KEY_SECRET = env('TWILIO_API_KEY_SECRET');
// The Auth Token only checks that delivery reports come from Twilio. Never send with it.
export const TWILIO_AUTH_TOKEN = env('TWILIO_AUTH_TOKEN');
export const TWILIO_SMS_FROM = env('TWILIO_SMS_FROM');       // your Twilio number (+...)
export const TWILIO_CALL_FROM = env('TWILIO_CALL_FROM');     // optional; TWILIO_SMS_FROM if empty
export const TWILIO_MESSAGING_SERVICE_SID = env('TWILIO_MESSAGING_SERVICE_SID'); // optional MG...
export const HEARTBEAT_TO = env('HEARTBEAT_TO');             // gets the self-test text

// Example values (REPLACE_WITH..., ACxxxx, your_api_key_secret) count as "not set".
// Otherwise an unchanged example would be a webhook secret that anybody can look up.
export function isPlaceholder(v) {
  return /REPLACE_WITH|^your[_-]|x{5,}/i.test(String(v ?? ''));
}

// This app's own public https URL, or '' if unset or unusable. A bad URL must not
// be passed on: Twilio can reject the whole message over an invalid report address.
export function publicBaseUrl() {
  const v = env('PUBLIC_BASE_URL').replace(/\/+$/, '');
  if (!v || isPlaceholder(v)) return '';
  try { return new URL(v).protocol === 'https:' ? v : ''; } catch { return ''; }
}

// Parse the contacts list. sms/call default to true. A bad entry is kept with an
// empty phone so that it is reported as a failure without stopping the others.
export function getContacts() {
  let list;
  try {
    list = JSON.parse(env('CONTACTS_JSON'));
  } catch {
    // Don't pass on the parser's message: it quotes the text, numbers included.
    throw new Error('CONTACTS_JSON is not valid JSON');
  }
  if (!Array.isArray(list)) throw new Error('CONTACTS_JSON must be a list: [ {...}, {...} ]');
  return list.map((c) => ({
    phone: toE164(c?.phone),
    sms: c?.sms !== false,
    call: c?.call !== false,
  }));
}

// Format a phone number as E.164 (+<country code><number>), which Twilio requires.
// Numbers written with a leading + are the reliable choice. Bare numbers get
// DEFAULT_COUNTRY_CODE (default 1 = US/Canada). Returns '' if the result can't be
// a real number. This checks the FORMAT only, not that the number exists.
const KEEPS_LEADING_ZERO = new Set(['39', '225', '241', '242', '378', '379']); // e.g. Italy
export function toE164(raw, defaultCountryCode = env('DEFAULT_COUNTRY_CODE') || '1') {
  const text = String(raw ?? '').trim();
  const cc = String(defaultCountryCode).replace(/\D/g, '') || '1';
  let digits;
  if (text.startsWith('+')) {
    digits = text.replace(/\(0\)/, '').replace(/\D/g, '');     // +44 (0)20... -> +4420...
  } else {
    digits = text.replace(/\D/g, '');
    if (cc === '1') {
      if (digits.length === 10) digits = '1' + digits;
      if (!digits.startsWith('1')) return '';
    } else if (digits.startsWith('00')) {
      digits = digits.slice(2);                                // 0044... = +44...
    } else if (digits.startsWith('0') && !KEEPS_LEADING_ZERO.has(cc)) {
      digits = cc + digits.slice(1);                           // 020... -> 4420...
    } else if (!digits.startsWith(cc)) {
      digits = cc + digits;
    }
  }
  // US and Canadian numbers have a fixed length, so catch a missing or extra digit.
  if (digits.startsWith('1') && !/^1[2-9]\d{9}$/.test(digits)) return '';
  return /^[1-9]\d{7,14}$/.test(digits) ? '+' + digits : '';
}

// A sender written with a leading + is tidied like any other number, so that
// "+1 202 555 0199" works. Anything else (a short code, a sender name) is passed
// on as it is.
export function tidySender(raw) {
  return (raw.startsWith('+') && toE164(raw)) || raw;
}

// The effective call mode. An unrecognized value falls back to speaking.
export function callMode() {
  const mode = env('CALL_MODE').toLowerCase();
  return ['pager', 'bridge'].includes(mode) ? mode : 'say';
}

// Whole numbers only. Anything else falls back to the default, so a typo such as
// "2m" cannot switch alerts off.
export const MAX_WINDOW_SECONDS = 3600;   // so 120000 cannot mute alerts for a day either
export function whole(name, dflt, max = Number.MAX_SAFE_INTEGER) {
  const v = env(name);
  return /^\d+$/.test(v) ? Math.min(Number(v), max) : dflt;
}
const seconds = (name, dflt) => whole(name, dflt, MAX_WINDOW_SECONDS);
export function limits() {
  return {
    burstS: seconds('BURST_WINDOW_SECONDS', 5),
    cooldownS: seconds('REALERT_COOLDOWN_SECONDS', 120),
    slides: env('COOLDOWN_SLIDES').toLowerCase() === 'true',
    urgentN: whole('URGENT_REPRESS_COUNT', 0),
    global: env('COOLDOWN_SCOPE').toLowerCase() === 'global',
  };
}
