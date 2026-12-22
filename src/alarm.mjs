// Alarm: handles one request from start to finish.
//
//   1. check the secret token
//   2. check the alarm name against the allow-list, if there is one
//   3. drop repeats (a repeat of an alert that is still being sent waits for it)
//   4. text and call everyone
//
// TWO RULES FOR THE WHOLE APP
//   * When in doubt, alert. A false alarm is better than a missed one.
//   * No names, phone numbers or secrets in logs or answers.

import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { env, isPlaceholder, getContacts, WEBHOOK_SECRET, HEARTBEAT_TO } from './settings.mjs';
import { cleanText } from './messages.mjs';
import { shouldAlert } from './repeats.mjs';
import { notifyAll, sendSelfTest, safeCode, explainTwilioError } from './twilio.mjs';
import { checkConfig } from './config-check.mjs';

// Compare in constant time, so response times give no hint about the token. Hashing
// first hides its length too.
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const hb = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// A missing or example secret matches nothing, so an app that is not set up refuses
// everyone.
export function isAuthorized(token) {
  return Boolean(token) && Boolean(WEBHOOK_SECRET) && !isPlaceholder(WEBHOOK_SECRET) &&
    safeEqual(token, WEBHOOK_SECRET);
}

// The token may arrive as the X-Webhook-Token header (recommended) or ?token=.
// One of them being right is enough.
export function isRequestAuthorized({ query = {}, headers = {} } = {}) {
  return isAuthorized(headers['x-webhook-token']) || isAuthorized(query.token);
}

// The alarm can be named in the URL (?a=NAME or ?alarm=NAME), in UniFi's POST body
// (alarm.name), or both. Returns every name present, URL first.
function alarmNames(body, query) {
  return [query?.a, query?.alarm, body?.alarm?.name]
    .filter((n) => typeof n === 'string')
    .map((n) => cleanText(n))
    .filter(Boolean);
}

// An answer for server.mjs to send.
function reply(statusCode, obj) {
  return { statusCode, body: JSON.stringify(obj) };
}

// The UniFi webhook. server.mjs passes a plain object, so tests need no web server.
export async function handleAlarm(request = {}) {
  const { method = 'POST', query = {}, body = {}, headers = {} } = request;

  // 1) Authenticate.
  if (!isRequestAuthorized({ query, headers })) {
    console.warn('unauthorized /alert attempt', { method: cleanText(method, 10) });
    return reply(403, { error: 'forbidden' });
  }

  // 2) Allow-list (optional). If the URL and the body both name the alarm, either
  // one being listed is enough. No name at all alerts anyway: better a false alarm.
  const names = alarmNames(body, query);
  const allow = env('ALARM_ALLOWLIST').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const listed = names.find((n) => allow.includes(n.toLowerCase()));
  const name = listed || names[0] || '';
  if (allow.length > 0 && names.length > 0 && !listed) {
    console.warn(`ignored: alarm ${JSON.stringify(name)} is not in ALARM_ALLOWLIST`);
    return reply(200, { status: 'ignored', reason: 'not_allowlisted' });
  }
  // Alarms without a name also share one cooldown, so point this out every time.
  if (!name) console.warn('no alarm name in the request; alerting anyway (add ?a=NAME to the URL)');

  // 3) Limit repeats. A press made while an earlier alert for this alarm is still
  // being sent waits here until that alert's outcome is known (see repeats.mjs).
  const decision = await shouldAlert(name);
  if (!decision.alert) {
    console.log(`alarm ${JSON.stringify(name)} suppressed (${decision.reason})`);
    return reply(200, { status: 'suppressed', reason: decision.reason });
  }

  // 4) Notify everyone. Whatever happens, tell repeats.mjs how it ended: reaching
  // nobody cancels the cooldown, and presses that are waiting then try themselves.
  let reached = false;
  try {
    let results;
    try {
      results = await notifyAll(getContacts(), name);
    } catch (e) {
      // Unusable settings end up here. Failed sends are counted below instead.
      console.error('ALERT FAILED — nobody was notified. Read the CONFIG CHECK lines from startup.', safeCode(e));
      return reply(500, { status: 'failed', sms: 0, calls: 0, failed: 0 });
    }

    const failures = results.filter((r) => !r.ok);
    const sms = results.filter((r) => r.ok && r.kind === 'sms').length;
    const calls = results.filter((r) => r.ok && r.kind === 'call').length;
    for (const f of failures) {
      const hint = explainTwilioError(f.code);
      console.error(`delivery failed: ${f.kind} to contact ${f.contact}, code ${f.code}${hint ? ' — ' + hint : ''}`);
    }
    const counts = { sms, calls, failed: failures.length };

    reached = sms + calls > 0;
    if (!reached) {
      console.error('ALERT FAILED — nobody was notified', counts);
      return reply(502, { status: 'failed', ...counts });
    }
    console.log('ALERT handled', counts);
    return reply(200, { status: 'sent', ...counts });
  } finally {
    decision.finish(reached);
  }
}

// Self-test: text HEARTBEAT_TO. The TEXT ARRIVING is the proof; a 200 here only
// means Twilio accepted it. Anything short of that is a non-2xx answer, so a
// scheduler that watches for failures will notice.
const HEARTBEAT_MIN_INTERVAL_S = 60;   // a looping scheduler must not drain the balance
let lastHeartbeat = -Infinity;
export async function sendHeartbeat() {
  const { problems } = checkConfig();
  if (problems.length) {
    console.error(`HEARTBEAT FAILED — ${problems.length} configuration problem(s):`);
    for (const p of problems) console.error('  x ' + p);
    return reply(500, { status: 'config_problem', problems: problems.length });
  }
  if (!HEARTBEAT_TO) return reply(503, { status: 'no_heartbeat_to' });
  const now = performance.now() / 1000;
  if (now - lastHeartbeat < HEARTBEAT_MIN_INTERVAL_S) return reply(429, { status: 'too_soon' });
  lastHeartbeat = now;
  try {
    await sendSelfTest();
    return reply(200, { status: 'heartbeat_sent' });
  } catch (e) {
    lastHeartbeat = -Infinity;
    const code = safeCode(e);
    const hint = explainTwilioError(code);
    console.error(`HEARTBEAT FAILED — alerts may not be getting out. code ${code}${hint ? ' — ' + hint : ''}`);
    return reply(502, { status: 'heartbeat_failed', code });
  }
}

// For tests only.
export function resetHeartbeatForTest() { lastHeartbeat = -Infinity; }
