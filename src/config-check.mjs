// Configuration check: finds settings that would stop an alert, and prints them at
// startup. Shows setting names and contact positions only, never values.

import {
  env, isPlaceholder, whole, limits, callMode, publicBaseUrl, getContacts, toE164, MAX_WINDOW_SECONDS,
} from './settings.mjs';

// Returns { ok, problems, notes }. A problem stops alerts and makes the self-test
// fail; a note is only worth knowing. Reads the settings afresh on every call.
export function checkConfig() {
  const problems = [];
  const notes = [];
  const missing = (name) => !env(name) || isPlaceholder(env(name));

  if (missing('WEBHOOK_SECRET')) {
    problems.push('WEBHOOK_SECRET is not set (or is still the example value). Every request will be refused.');
  } else if (env('WEBHOOK_SECRET').length < 24) {
    notes.push('WEBHOOK_SECRET is short. Use a long random one: openssl rand -hex 32');
  }
  for (const [name, prefix] of [['TWILIO_ACCOUNT_SID', 'AC'], ['TWILIO_API_KEY_SID', 'SK']]) {
    if (missing(name)) problems.push(`${name} is not set (it starts with ${prefix}).`);
    else if (!new RegExp(`^${prefix}[0-9a-fA-F]{32}$`).test(env(name))) {
      problems.push(`${name} does not look right: expected ${prefix} followed by 32 letters and digits.`);
    }
  }
  if (missing('TWILIO_API_KEY_SECRET')) {
    problems.push('TWILIO_API_KEY_SECRET is not set. An API key is required to send; the Auth Token is not used for sending.');
  }

  let contacts = [];
  try {
    contacts = getContacts();
    if (contacts.length === 0) problems.push('CONTACTS_JSON is an empty list: nobody would be notified.');
  } catch (e) {
    problems.push(e.message + '.');
  }
  contacts.forEach((c, i) => {
    if (!c.phone) problems.push(`Contact ${i + 1} has no usable phone number. Write it as + country code and number.`);
    // The example numbers in the docs (area code 555 does not exist).
    else if (/^\+1555/.test(c.phone)) problems.push(`Contact ${i + 1} still has an example phone number.`);
    if (!c.sms && !c.call) notes.push(`Contact ${i + 1} has both sms and call turned off.`);
  });
  const wantsSms = contacts.some((c) => c.sms);
  const wantsCall = contacts.some((c) => c.call);
  if (contacts.length > 0 && !wantsSms && !wantsCall) problems.push('Every contact has sms and call turned off: nobody would be notified.');
  if (wantsSms && missing('TWILIO_SMS_FROM') && missing('TWILIO_MESSAGING_SERVICE_SID')) {
    problems.push('No SMS sender: set TWILIO_SMS_FROM (or TWILIO_MESSAGING_SERVICE_SID).');
  }
  if (wantsCall && missing('TWILIO_CALL_FROM') && missing('TWILIO_SMS_FROM')) {
    problems.push('No number to call from: set TWILIO_SMS_FROM (or TWILIO_CALL_FROM).');
  }
  for (const name of ['TWILIO_SMS_FROM', 'TWILIO_CALL_FROM']) {
    const v = env(name);
    if (!v || isPlaceholder(v)) continue;
    if (/^\+1555/.test(toE164(v))) problems.push(`${name} is still an example phone number.`);
    else if (!(v.startsWith('+') && toE164(v))) {
      notes.push(`${name} is not written as + country code and number. Unless it is a short code or a sender name, Twilio may refuse it.`);
    }
  }
  if (env('HEARTBEAT_TO') && !toE164(env('HEARTBEAT_TO'))) problems.push('HEARTBEAT_TO is not a usable phone number.');

  if (!publicBaseUrl()) {
    notes.push('PUBLIC_BASE_URL is not set to an https:// address: failed deliveries will not be reported in these logs.');
  } else if (missing('TWILIO_AUTH_TOKEN')) {
    notes.push('TWILIO_AUTH_TOKEN is not set: delivery reports are accepted without checking that they came from Twilio.');
  }
  if (!env('HEARTBEAT_TO')) notes.push('HEARTBEAT_TO is not set: there is no self-test text.');
  if (!env('ALARM_ALLOWLIST')) notes.push('ALARM_ALLOWLIST is empty: every alarm with the right token will alert.');

  for (const name of ['BURST_WINDOW_SECONDS', 'REALERT_COOLDOWN_SECONDS',
    'URGENT_REPRESS_COUNT', 'SMS_VALIDITY_SECONDS', 'CALL_TIME_LIMIT_SECONDS', 'CALL_LOOP']) {
    const v = env(name);
    if (v && !/^\d+$/.test(v)) notes.push(`${name} is not a whole number, so the default is used.`);
    else if (/BURST|COOLDOWN/.test(name) && Number(v) > MAX_WINDOW_SECONDS) notes.push(`${name} is above ${MAX_WINDOW_SECONDS}, so ${MAX_WINDOW_SECONDS} is used.`);
  }
  const { burstS, cooldownS, slides, urgentN, global } = limits();
  notes.push(
    `Repeats: burst ${burstS}s, cooldown ${cooldownS}s ${global ? 'shared by all alarms' : 'per alarm'}` +
      `${slides ? ', restarted by every press' : ''}${urgentN > 0 ? `, forced after ${urgentN} presses` : ''}` +
      `${burstS + cooldownS === 0 ? ' (off: every press alerts)' : ''}.`
  );
  const mode = env('CALL_MODE').toLowerCase();
  if (mode && !['say', 'pager', 'bridge'].includes(mode)) notes.push('CALL_MODE is not say, pager or bridge, so "say" is used.');
  notes.push(`Call mode: ${callMode()}.`);
  if (callMode() === 'bridge' && !whole('CALL_TIME_LIMIT_SECONDS', 0)) {
    notes.push('bridge mode: set CALL_TIME_LIMIT_SECONDS to cap the cost of each call.');
  }
  return { ok: problems.length === 0, problems, notes };
}

// Print the check at startup. It only warns: the server still starts, so /health
// answers and the logs stay readable while you fix the settings.
export function validateConfig() {
  const result = checkConfig();
  if (result.ok) {
    console.log('CONFIG CHECK — all required settings present.');
  } else {
    console.error('CONFIG CHECK — problems found (alerts may NOT send):');
    for (const p of result.problems) console.error('  x ' + p);
  }
  for (const n of result.notes) console.log('  - ' + n);
  return result;
}
