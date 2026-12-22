// Tests for the alarm logic, with a fake Twilio. Run with `npm test`. No account is
// needed and nothing is ever sent.
//
// Secrets and senders are read once when the app is loaded, so they are set first. All
// phone numbers are from the 555-01xx range, which is reserved for fiction.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import twilio from 'twilio';

const SECRET = 'test-secret-0123456789abcdef';
Object.assign(process.env, {
  WEBHOOK_SECRET: SECRET + '\n',                    // pasted with a stray newline
  TWILIO_ACCOUNT_SID: 'AC' + 'a'.repeat(32),
  TWILIO_API_KEY_SID: 'SK' + 'a'.repeat(32),
  TWILIO_API_KEY_SECRET: 'fake-api-key-for-tests',
  TWILIO_AUTH_TOKEN: 'fake-auth-token-for-tests',   // checks signatures, never sends
  TWILIO_SMS_FROM: '+12025550199',
  CONTACTS_JSON: JSON.stringify([
    { name: 'Alex Example', phone: '+12025550101' },
    { name: 'Sam Example', phone: '(202) 555-0102' },
  ]),
  ALARM_ALLOWLIST: 'Front door, Smoke ,PANIC',
  HEARTBEAT_TO: '+12025550100',
  PUBLIC_BASE_URL: 'https://alerts.example.com/',
});
const { handleAlarm, isAuthorized, sendHeartbeat, resetHeartbeatForTest } = await import('../src/alarm.mjs');
const { checkConfig, validateConfig } = await import('../src/config-check.mjs');
const { buildCallTwiml } = await import('../src/messages.mjs');
const { resetRepeatsForTest } = await import('../src/repeats.mjs');
const { toE164 } = await import('../src/settings.mjs');
const { setTwilioForTest, explainTwilioError, validateTwilioSignature } = await import('../src/twilio.mjs');
const reset = () => { resetRepeatsForTest(); resetHeartbeatForTest(); };

// ---- Helpers -------------------------------------------------------------------

let fake;
beforeEach(() => {
  reset();
  fake = { log: [] };
  const recorder = (type) => ({ create: async (params) => { fake.log.push({ type, params }); return {}; } });
  fake.messages = recorder('sms');
  fake.calls = recorder('call');
  setTwilioForTest(fake);
});

const HEADERS = { 'x-webhook-token': SECRET };
async function press(alarm, extra = {}) {
  const res = await handleAlarm({ method: 'GET', headers: HEADERS, query: alarm ? { a: alarm } : {}, ...extra });
  return { http: res.statusCode, raw: res.body, ...JSON.parse(res.body) };
}

// Run fn with these variables set (undefined = unset), then put everything back.
async function withEnv(vars, fn) {
  const apply = (o) => {
    for (const [k, v] of Object.entries(o)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  };
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  apply(vars);
  try { return await fn(); } finally { apply(saved); }
}

async function captureLogs(fn) {
  const lines = [];
  const original = { log: console.log, warn: console.warn, error: console.error };
  const record = (...a) => lines.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  Object.assign(console, { log: record, warn: record, error: record });
  try { return { result: await fn(), lines }; } finally { Object.assign(console, original); }
}

const twilioError = (status, code, message = 'x') => Object.assign(new Error(message), { status, code });
const failWith = (err) => { fake.messages.create = fake.calls.create = async () => { throw err; }; };

// Make every send wait until the test settles it. Returns the waiting sends, and
// `working()`, which puts back a Twilio that answers at once.
function holdSends() {
  const held = [];
  const { messages, calls } = { messages: fake.messages.create, calls: fake.calls.create };
  fake.messages.create = fake.calls.create = () => new Promise((resolve, reject) => held.push({ resolve, reject }));
  held.working = () => { fake.messages.create = messages; fake.calls.create = calls; };
  return held;
}
const PHONE = /\+?\d[\d ().-]{8,}\d/;
const NO_LIMITS = { BURST_WINDOW_SECONDS: '0', REALERT_COOLDOWN_SECONDS: '0' };

// ---- Authentication --------------------------------------------------------------

test('auth: only the exact token passes', () => {
  assert.equal(isAuthorized(SECRET), true);
  for (const bad of ['wrong', '', undefined, null, SECRET + 'x', 'undefined']) {
    assert.equal(isAuthorized(bad), false);
  }
});

test('auth: header or ?token= works, a stale ?token= does not defeat a good header', async () => {
  assert.equal((await press('Smoke')).status, 'sent');
  reset();
  assert.equal((await press(null, { headers: {}, query: { a: 'Smoke', token: SECRET } })).status, 'sent');
  reset();
  assert.equal((await press(null, { query: { a: 'Smoke', token: 'old' } })).status, 'sent');
});

test('auth: a missing or wrong token gets 403 and sends nothing', async () => {
  assert.equal((await press('Smoke', { headers: {} })).http, 403);
  assert.equal((await press('Smoke', { headers: { 'x-webhook-token': 'nope' } })).http, 403);
  assert.equal(fake.log.length, 0);
});

// ---- The normal alert --------------------------------------------------------------

test('alert: texts every contact, then calls every contact', async () => {
  const r = await press('Smoke');
  assert.deepEqual([r.http, r.status, r.sms, r.calls, r.failed], [200, 'sent', 2, 2, 0]);
  assert.deepEqual(fake.log.map((e) => [e.type, e.params.to]), [
    ['sms', '+12025550101'], ['sms', '+12025550102'],
    ['call', '+12025550101'], ['call', '+12025550102'],
  ]);
  for (const { params } of fake.log) {
    assert.equal(params.from, '+12025550199');
    assert.equal(params.statusCallback, 'https://alerts.example.com/twilio-status');
  }
  assert.ok(!PHONE.test(r.raw) && !r.raw.includes('Example'));
});

test('alert: a slow SMS never delays the calls', async () => {
  const waiting = [];
  fake.messages.create = () => new Promise((resolve) => waiting.push(resolve));
  const pending = press('Smoke');
  await sleep(20);
  assert.equal(fake.log.filter((e) => e.type === 'call').length, 2);
  waiting.forEach((resolve) => resolve({}));
  assert.equal((await pending).sms, 2);
});

test('alert: per-contact sms/call switches are respected', () =>
  withEnv({ CONTACTS_JSON: '[{"phone":"+12025550101","call":false},{"phone":"+12025550102","sms":false}]' }, async () => {
    await press('Smoke');
    assert.deepEqual(fake.log.map((e) => [e.type, e.params.to]), [['sms', '+12025550101'], ['call', '+12025550102']]);
  }));

test('alert: {alarm} becomes the alarm name, and is escaped in the call script', () =>
  withEnv({ ALERT_MESSAGE: '{alarm}!', CALL_MESSAGE: '{alarm} fired', ALARM_ALLOWLIST: undefined }, async () => {
    await press('Back <Door> $&');
    assert.equal(fake.log.find((e) => e.type === 'sms').params.body, 'Back <Door> $&!');
    assert.match(fake.log.find((e) => e.type === 'call').params.twiml, />Back &lt;Door&gt; \$&amp; fired</);
  }));

test('alert: SMS_VALIDITY_SECONDS and CALL_TIME_LIMIT_SECONDS are passed on only when set', async () => {
  await press('Smoke');
  assert.ok(fake.log.every(({ params }) => !('validityPeriod' in params) && !('timeLimit' in params)));
  reset();
  fake.log.length = 0;
  await withEnv({ SMS_VALIDITY_SECONDS: '300', CALL_TIME_LIMIT_SECONDS: '60' }, () => press('Smoke'));
  assert.equal(fake.log[0].params.validityPeriod, 300);
  assert.equal(fake.log[2].params.timeLimit, 60);
});

test('alert: a Messaging Service is used for texts only', () => {
  // The sender is read once at startup, so this needs its own process.
  const code = `const { handleAlarm } = await import('./src/alarm.mjs');
    const { setTwilioForTest } = await import('./src/twilio.mjs');
    const seen = [];
    const create = async (p) => { seen.push(p); return {}; };
    setTwilioForTest({ messages: { create }, calls: { create } });
    await handleAlarm({ headers: { 'x-webhook-token': '${SECRET}' } });
    process.stdout.write('RESULT ' + JSON.stringify([seen[0].messagingServiceSid, seen[0].from ?? null, seen.at(-1).from]));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: new URL('..', import.meta.url), encoding: 'utf8',
    env: { ...process.env, TWILIO_MESSAGING_SERVICE_SID: 'MG' + 'a'.repeat(32) },
  });
  assert.match(r.stdout, /RESULT \["MGa{32}",null,"\+12025550199"\]$/);
});

test('alert: a sender written with spaces is tidied; a short code or name is left alone', () => {
  // Senders are read once at startup, so each needs its own process.
  const code = `const { handleAlarm } = await import('./src/alarm.mjs');
    const { setTwilioForTest } = await import('./src/twilio.mjs');
    const seen = [];
    const create = async (p) => { seen.push(p); return {}; };
    setTwilioForTest({ messages: { create }, calls: { create } });
    await handleAlarm({ headers: { 'x-webhook-token': '${SECRET}' } });
    process.stdout.write('RESULT ' + JSON.stringify([seen[0].from, seen.at(-1).from]));`;
  for (const [sms, call, expected] of [
    ['+1 (202) 555-0199', '', '["+12025550199","+12025550199"]'],
    ['Alarm', '+1 202-555-0198', '["Alarm","+12025550198"]'],
    ['746581', '', '["746581","746581"]'],
  ]) {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: new URL('..', import.meta.url), encoding: 'utf8',
      env: { ...process.env, TWILIO_SMS_FROM: sms, TWILIO_CALL_FROM: call, DEFAULT_COUNTRY_CODE: '44' },
    });
    assert.ok(r.stdout.endsWith('RESULT ' + expected), `${sms}: ${r.stdout}${r.stderr}`);
  }
});

// ---- Allow-list ----------------------------------------------------------------------

test('allow-list: an unlisted alarm is ignored; case and spaces do not matter', async () => {
  assert.equal((await press('Driveway motion')).status, 'ignored');
  assert.equal(fake.log.length, 0);
  assert.equal((await press(' FRONT DOOR ')).status, 'sent');
});

test('allow-list: no alarm name at all still alerts', async () => {
  assert.equal((await press(null)).status, 'sent');
});

test('allow-list: the POST body name is read, and either name being listed is enough', async () => {
  const post = (query, name) => press(null, { method: 'POST', query, body: { alarm: { name } } });
  assert.equal((await post({}, 'Driveway motion')).status, 'ignored');
  assert.equal((await post({}, 'Smoke')).status, 'sent');
  reset();
  assert.equal((await post({ a: 'Smoke' }, 'Kitchen detector')).status, 'sent');
});

// ---- Limiting repeats -------------------------------------------------------------------

test('repeats: the same alarm sent several times is ONE alert', async () => {
  assert.equal((await press('Smoke')).status, 'sent');
  assert.equal((await press('SMOKE')).reason, 'burst');
  assert.equal(fake.log.length, 4);
});

test('repeats: simultaneous requests are ONE alert', async () => {
  const all = await Promise.all(Array.from({ length: 8 }, () => press('Smoke')));
  assert.equal(all.filter((r) => r.status === 'sent').length, 1);
});

test('repeats: a press made while an alert is still being sent waits for it, and stays a repeat when it works', async () => {
  const held = holdSends();
  const first = press('Smoke');
  await sleep(20);
  let answered = false;
  const second = press('Smoke').then((r) => { answered = true; return r; });
  await sleep(20);
  assert.equal(answered, false, 'no answer before the first alert is known to have worked');
  assert.equal(held.length, 4, 'and nothing is sent a second time meanwhile');
  held.working();
  assert.equal((await press('Front door')).status, 'sent', 'a different alarm does not wait');
  held.forEach((send) => send.resolve({}));
  assert.equal((await first).status, 'sent');
  assert.equal((await second).reason, 'burst');
  assert.equal(held.length + fake.log.length, 8, 'four sends for each of the two alarms');
});

test('repeats: both windows 0 alerts on every press', () => withEnv(NO_LIMITS, async () => {
  for (let i = 0; i < 3; i++) assert.equal((await press('Smoke')).status, 'sent');
}));

test('repeats: URGENT_REPRESS_COUNT forces a new alert after N suppressed presses', () =>
  withEnv({ URGENT_REPRESS_COUNT: '2' }, async () => {
    const seen = [];
    for (let i = 0; i < 4; i++) seen.push((await press('Smoke')).status);
    assert.deepEqual(seen, ['sent', 'suppressed', 'sent', 'suppressed']);
  }));

// Press at 0s, mid-window, and after the first window would have ended. Only a
// fixed cooldown lets the third press through.
for (const [slides, expected] of [['false', 'sent'], ['true', 'suppressed']]) {
  test(`repeats: COOLDOWN_SLIDES=${slides} makes the third press "${expected}"`, () =>
    withEnv({ BURST_WINDOW_SECONDS: '0', REALERT_COOLDOWN_SECONDS: '1', COOLDOWN_SLIDES: slides }, async () => {
      assert.equal((await press('Smoke')).status, 'sent');
      await sleep(600);
      assert.equal((await press('Smoke')).reason, 'cooldown');
      await sleep(600);
      assert.equal((await press('Smoke')).status, expected);
    }));
}

test('repeats: one alarm never silences a different one, unless COOLDOWN_SCOPE=global', async () => {
  for (const [burst, reason] of [['5', 'burst'], ['0', 'cooldown']]) {
    reset();
    fake.log.length = 0;
    await withEnv({ BURST_WINDOW_SECONDS: burst }, async () => {
      assert.equal((await press('Front door')).status, 'sent');
      assert.equal((await press('Smoke')).status, 'sent');
      assert.equal((await press('Front door')).reason, reason);
      assert.equal(fake.log.length, 8);
    });
    reset();
    await withEnv({ BURST_WINDOW_SECONDS: burst, COOLDOWN_SCOPE: 'global' }, async () => {
      assert.equal((await press('Front door')).status, 'sent');
      assert.equal((await press('Smoke')).reason, reason);
    });
  }
});

test('repeats: defaults are 5s and 120s; typos and huge values cannot mute alerts', async () => {
  const shown = (vars) => withEnv(vars, () => checkConfig().notes.find((n) => n.startsWith('Repeats:')));
  assert.match(await shown({}), /burst 5s, cooldown 120s per alarm/);
  assert.match(await shown({ REALERT_COOLDOWN_SECONDS: '2m' }), /cooldown 120s/);
  assert.match(await shown({ REALERT_COOLDOWN_SECONDS: '120000' }), /cooldown 3600s/);
});

// ---- Failures: where an alarm could reach nobody -------------------------------------------

test('failure: if nobody was reached, answer 502 and let the next press try again', async () => {
  const { messages, calls } = { messages: fake.messages.create, calls: fake.calls.create };
  failWith(twilioError(401, 20003));
  const r = await press('Smoke');
  assert.deepEqual([r.http, r.status, r.failed], [502, 'failed', 4]);
  fake.messages.create = messages;
  fake.calls.create = calls;
  assert.equal((await press('Smoke')).status, 'sent');
});

test('failure: presses made while a failing alert is still being sent are not lost; exactly one takes over', async () => {
  const held = holdSends();
  const first = press('Smoke');
  await sleep(20);
  held.working();
  const later = [press('Smoke'), press('SMOKE'), press('Smoke')];
  await sleep(20);
  assert.equal(fake.log.length, 0, 'nothing more is sent while the first alert may still work');
  held.forEach((send) => send.reject(twilioError(401, 20003)));
  assert.equal((await first).http, 502);
  const statuses = (await Promise.all(later)).map((r) => r.status);
  assert.deepEqual(statuses, ['sent', 'suppressed', 'suppressed']);
  assert.deepEqual(fake.log.map((e) => e.type), ['sms', 'sms', 'call', 'call'], 'everyone is alerted once, not three times');
});

test('failure: if every waiting press fails too, each one tries in turn and the cooldown never starts', async () => {
  failWith(twilioError(401, 20003));
  const all = await Promise.all([press('Smoke'), press('Smoke'), press('Smoke')]);
  assert.deepEqual(all.map((r) => r.http), [502, 502, 502]);
  fake.messages.create = fake.calls.create = async () => ({});
  assert.equal((await press('Smoke')).status, 'sent');
});

test('failure: a press waiting for a failing alert is counted once towards URGENT_REPRESS_COUNT', () =>
  withEnv({ URGENT_REPRESS_COUNT: '3' }, async () => {
    const held = holdSends();
    const first = press('Smoke');
    await sleep(20);
    held.working();
    const waiting = [press('Smoke'), press('Smoke')];
    await sleep(20);
    held.forEach((send) => send.reject(twilioError(401, 20003)));
    assert.equal((await first).http, 502);
    assert.deepEqual((await Promise.all(waiting)).map((r) => r.status), ['sent', 'suppressed']);
    // The press that waited twice counted for nothing in the new alert: two more
    // presses are repeats, and only the third forces an alert.
    const seen = [];
    for (let i = 0; i < 3; i++) seen.push((await press('Smoke')).status);
    assert.deepEqual(seen, ['suppressed', 'suppressed', 'sent']);
  }));

test('failure: a partial failure is counted, and repeats are still limited', async () => {
  fake.messages.create = async () => { throw twilioError(400, 21610); };
  const r = await press('Smoke');
  assert.deepEqual([r.http, r.sms, r.calls, r.failed], [200, 0, 2, 2]);
  assert.equal((await press('Smoke')).status, 'suppressed');
});

test('failure: a dropped connection or Twilio outage is retried; a refusal is not', async () => {
  for (const [err, tries] of [
    [Object.assign(new Error('x'), { code: 'ECONNRESET' }), 2],
    [twilioError(503, 20503), 2],
    [twilioError(400, 21211), 1],
  ]) {
    reset();
    let n = 0;
    fake.messages.create = async (p) => {
      if (p.to === '+12025550101' && ++n === 1) throw err;
      return {};
    };
    const r = await press('Smoke');
    assert.deepEqual([n, r.sms], [tries, tries]);
  }
});

test('failure: one bad contact never stops the others, and the config check reports it', () =>
  withEnv({ CONTACTS_JSON: JSON.stringify([null, { name: 'A' }, { phone: 'abc' }, { phone: '+12025550102' }]) }, async () => {
    const r = await press('Smoke');
    assert.deepEqual([r.status, r.sms, r.calls, r.failed], ['sent', 1, 1, 6]);
    assert.equal(checkConfig().problems.length, 3);
  }));

test('failure: unusable CONTACTS_JSON is reported without quoting it, and starts no cooldown', async () => {
  for (const bad of ['[{"phone":+12025550101}]', '{"phone":"+12025550101"}', 'null', '']) {
    await withEnv({ CONTACTS_JSON: bad }, async () => {
      const { result, lines } = await captureLogs(() => { validateConfig(); return press('Smoke'); });
      assert.equal(result.http, 500);
      assert.ok(!PHONE.test(lines.join('\n')), lines.join('\n'));
    });
    assert.equal((await press('Smoke')).status, 'sent');
    reset();
  }
});

test('failure: an unusable PUBLIC_BASE_URL is left out instead of breaking the send', async () => {
  for (const bad of ['alerts.example.com', 'http://alerts.example.com', 'https://your-app-xxxxx.example.com']) {
    reset();
    await withEnv({ PUBLIC_BASE_URL: bad }, () => press('Smoke'));
  }
  assert.equal(fake.log.length, 12);
  assert.ok(fake.log.every((e) => !('statusCallback' in e.params)));
});

// ---- Privacy ----------------------------------------------------------------------------------

test('privacy: no number, name or secret is logged or returned when Twilio refuses a number', async () => {
  fake.messages.create = fake.calls.create = async (p) => {
    throw twilioError(400, 21211, `The number ${p.to} is not valid (${SECRET})`);
  };
  const { result, lines } = await captureLogs(async () => [(await press('Smoke')).raw, (await sendHeartbeat()).body]);
  const out = [...lines, ...result].join('\n');
  assert.match(out, /code 21211 — invalid "To" number/);
  assert.ok(!PHONE.test(out) && !out.includes('Example') && !out.includes(SECRET), out);
});

test('privacy: an alarm name cannot forge log lines', async () => {
  const { lines } = await captureLogs(() => press('x\nALERT handled\u001b[2J'));
  assert.ok(lines.length > 0 && lines.every((l) => !/[\n\u001b]/.test(l)));
});

test('privacy: the config check never shows a value', async () => {
  const { result, lines } = await captureLogs(() => validateConfig());
  assert.equal(result.ok, true, result.problems.join());
  const out = lines.join('\n');
  assert.ok(!PHONE.test(out) && !out.includes(SECRET) && !out.includes('fake-') && !out.includes('Example'));
});

// ---- Phone numbers -----------------------------------------------------------------------------

test('phone numbers: common ways of writing them become +<country><number>', () => {
  for (const [input, cc, expected] of [
    ['2025550102', undefined, '+12025550102'],
    ['(202) 555-0102', undefined, '+12025550102'],
    ['1-202-555-0102', undefined, '+12025550102'],
    ['+1 202 555 0102', undefined, '+12025550102'],
    ['+447700900123', undefined, '+447700900123'],
    ['+44 (0)7700 900123', undefined, '+447700900123'],
    ['07700 900123', '44', '+447700900123'],
    ['7700900123', '44', '+447700900123'],
    ['0044 7700 900123', '44', '+447700900123'],
    ['0212345678', '39', '+390212345678'],         // Italy keeps its leading 0
    ['202-555-0102 x5', undefined, ''],            // not guessed at
    ['5550102', undefined, ''],
    ['+1 202 555 010', undefined, ''],             // one digit short
    ['+1 202 555 0102 x5', undefined, ''],
    ['', undefined, ''],
    [undefined, undefined, ''],
  ]) {
    assert.equal(toE164(input, cc), expected, `${input} (${cc})`);
  }
});

// ---- Call scripts ----------------------------------------------------------------------------------

test('call: speaks by default, and for an unknown CALL_MODE', async () => {
  for (const CALL_MODE of [undefined, 'pagr']) {
    const twiml = await withEnv({ CALL_MODE }, () => buildCallTwiml());
    assert.match(twiml, /<Pause length="1"\/><Say voice="Polly\.Joanna-Neural" loop="3">Emergency alert\./);
  }
});

test('call: pager mode is silent', async () => {
  const twiml = await withEnv({ CALL_MODE: 'pager' }, () => buildCallTwiml());
  assert.match(twiml, /<Response><Pause length="20"\/><\/Response>$/);
});

test('call: everything placed in the script is escaped', async () => {
  const vars = { CALL_MESSAGE: 'Front & back <door> "now"', CALL_VOICE: 'x"><Hangup/>', CALL_LOOP: '2' };
  const say = await withEnv(vars, () => buildCallTwiml());
  assert.match(say, /Front &amp; back &lt;door&gt; &quot;now&quot;/);
  assert.match(say, /loop="2"/);
  for (const CALL_LOOP of ['0', '2m', '-1']) {
    assert.match(await withEnv({ CALL_LOOP }, () => buildCallTwiml()), /loop="3"/, `CALL_LOOP=${CALL_LOOP} never loops forever`);
  }
  const bridge = await withEnv({ ...vars, CALL_MODE: 'bridge' }, () => buildCallTwiml('room"><Hangup/>'));
  assert.ok(!say.includes('<Hangup/>') && !bridge.includes('<Hangup/>'));
});

test('call: bridge mode puts one alert in one room, and the next alert in another', () =>
  withEnv({ ...NO_LIMITS, CALL_MODE: 'bridge' }, async () => {
    await press('Smoke');
    await press('Smoke');
    const calls = fake.log.filter((e) => e.type === 'call').map((e) => e.params.twiml);
    assert.match(calls[0], /startConferenceOnEnter="true" endConferenceOnExit="false"/);
    const [a, b, c, d] = calls.map((t) => />(alarm-[0-9a-f]+)<\/Conference>/.exec(t)[1]);
    assert.equal(a, b);
    assert.equal(c, d);
    assert.notEqual(a, c);
  }));

// ---- Self-test, delivery reports, config check --------------------------------------------------------

test('heartbeat: only says OK when Twilio accepted a text', async () => {
  const create = fake.messages.create;
  await withEnv({ CONTACTS_JSON: '[]' }, async () => assert.equal((await sendHeartbeat()).statusCode, 500));
  assert.equal(fake.log.length, 0);
  failWith(twilioError(401, 20003));
  assert.equal((await sendHeartbeat()).statusCode, 502);
  fake.messages.create = create;
  assert.equal((await sendHeartbeat()).statusCode, 200);
  assert.equal(fake.log[0].params.to, '+12025550100');
  assert.equal((await sendHeartbeat()).statusCode, 429, 'a looping scheduler is stopped');
});

test('delivery reports: a genuine signature passes, a forged or changed one does not', () => {
  const url = 'https://alerts.example.com/twilio-status';
  const params = { MessageStatus: 'delivered', MessageSid: 'SM' + '1'.repeat(32) };
  const signature = twilio.getExpectedTwilioSignature('fake-auth-token-for-tests', url, params);
  assert.equal(validateTwilioSignature(signature, params), 'valid');
  assert.equal(validateTwilioSignature('forged', params), 'invalid');
  assert.equal(validateTwilioSignature(undefined, params), 'invalid');
  assert.equal(validateTwilioSignature(signature, { ...params, MessageStatus: ['failed', 'delivered'] }), 'invalid');
});

test('config check: missing settings and the published example values are problems', async () => {
  for (const [name, value] of [
    ['WEBHOOK_SECRET', undefined],
    ['WEBHOOK_SECRET', 'REPLACE_WITH_openssl_rand_hex_32'],
    ['TWILIO_ACCOUNT_SID', 'ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'],
    ['TWILIO_ACCOUNT_SID', 'XX123'],
    ['TWILIO_API_KEY_SID', undefined],
    ['TWILIO_API_KEY_SECRET', 'your_api_key_secret'],   // the Auth Token being set doesn't help
    ['TWILIO_SMS_FROM', undefined],
    ['CONTACTS_JSON', '[{"phone":"+15555550100"}]'],
    ['CONTACTS_JSON', '[{"phone":"+12025550101","sms":false,"call":false}]'],
  ]) {
    await withEnv({ [name]: value }, () => assert.equal(checkConfig().ok, false, `${name}=${value}`));
  }
});

test('config check: a texts-only setup still needs an SMS sender', () =>
  withEnv({ TWILIO_SMS_FROM: undefined, CONTACTS_JSON: '[{"phone":"+12025550101","call":false}]' }, () => {
    assert.match(checkConfig().problems.join(), /No SMS sender/);
  }));

test('config check: an example sender is a problem; one without + is pointed out', async () => {
  await withEnv({ TWILIO_SMS_FROM: '+15555550199' }, () =>
    assert.match(checkConfig().problems.join(), /TWILIO_SMS_FROM is still an example phone number/));
  for (const [value, noted] of [['2025550199', true], ['+1 202 555 0199', false], ['+12025550199', false]]) {
    await withEnv({ TWILIO_CALL_FROM: value }, () => {
      const r = checkConfig();
      assert.equal(r.ok, true);
      assert.equal(r.notes.some((n) => n.startsWith('TWILIO_CALL_FROM is not written as +')), noted, value);
    });
  }
});

test('auth: the published example secret is refused even if someone sends it', () => {
  const example = 'REPLACE_WITH_openssl_rand_hex_32';
  const r = spawnSync(process.execPath, ['--input-type=module', '-e',
    `const { isAuthorized } = await import('./src/alarm.mjs'); process.stdout.write(String(isAuthorized('${example}')));`],
  { cwd: new URL('..', import.meta.url), encoding: 'utf8', env: { ...process.env, WEBHOOK_SECRET: example } });
  assert.equal(r.stdout, 'false');
});

test('error hints: known codes explain themselves, unknown ones stay quiet', () => {
  assert.match(explainTwilioError('21610'), /STOP/);
  assert.match(explainTwilioError(20003), /authentication/);
  assert.equal(explainTwilioError('99999'), '');
  assert.equal(explainTwilioError(undefined), '');
});
