// Tests for the real web server, with a fake Twilio. Nothing is ever sent.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { once } from 'node:events';
import { spawn } from 'node:child_process';

const SECRET = 'test-secret-0123456789abcdef';
Object.assign(process.env, {
  PORT: '0',
  WEBHOOK_SECRET: SECRET,
  TWILIO_ACCOUNT_SID: 'AC' + 'a'.repeat(32),
  TWILIO_API_KEY_SID: 'SK' + 'a'.repeat(32),
  TWILIO_API_KEY_SECRET: 'fake-api-key-for-tests',
  TWILIO_SMS_FROM: '+12025550199',
  CONTACTS_JSON: '[{"phone":"+12025550101"}]',
  ALARM_ALLOWLIST: '',
  ALERT_MESSAGE: '{alarm}',
});
const { setTwilioForTest } = await import('../src/twilio.mjs');
const { resetRepeatsForTest } = await import('../src/repeats.mjs');
const sent = [];
const create = async (p) => { sent.push(p); return {}; };
setTwilioForTest({ messages: { create }, calls: { create } });
const { server } = await import('../src/server.mjs');
if (!server.listening) await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
const auth = { 'x-webhook-token': SECRET };

beforeEach(() => { resetRepeatsForTest(); sent.length = 0; });
after(() => { server.close(); server.closeAllConnections(); });

test('/health answers without a token and sends nothing', async () => {
  const r = await fetch(`${base}/health`);
  assert.equal(r.status, 200);
  assert.equal(sent.length, 0);
});

test('/alert and small typos in the address all alert; answers are never cached', async () => {
  for (const path of ['/alert', '/alert/', '//alert', '/Alert', '/alert?a=Door']) {
    resetRepeatsForTest();
    sent.length = 0;
    const r = await fetch(base + path, { headers: auth });
    assert.equal((await r.json()).status, 'sent', path);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(sent.length, 2, path);
  }
  assert.equal((await fetch(`${base}/nope`, { headers: auth })).status, 404);
});

test('no token or a wrong one: 403 on every protected address, nothing sent', async () => {
  for (const path of ['/alert', '/heartbeat']) {
    assert.equal((await fetch(base + path)).status, 403);
    assert.equal((await fetch(base + path, { method: 'POST', body: '{}', headers: { 'x-webhook-token': 'x' } })).status, 403);
  }
  assert.equal(sent.length, 0);
});

test('a POST carrying a camera image, or an enormous or broken body, still alerts', async () => {
  const image = JSON.stringify({ alarm: { name: 'Door', thumbnail: 'data:image/jpeg;base64,' + 'A'.repeat(400_000) } });
  for (const body of [image, 'A'.repeat(6 * 1024 * 1024), '{"alarm":', '[1]', 'null']) {
    resetRepeatsForTest();
    const r = await fetch(`${base}/alert`, { method: 'POST', headers: auth, body });
    assert.equal((await r.json()).status, 'sent', `${body.length} bytes`);
    if (body === image) assert.equal(sent[0].body, 'Door', 'the alarm name is read from a large body');
  }
});

test('a body that stops half way still alerts', async () => {
  const req = http.request(`${base}/alert`, { method: 'POST', headers: { ...auth, 'content-length': 100 } });
  req.on('error', () => {});
  req.write('{"alarm"');
  setTimeout(() => req.destroy(), 100);
  for (let i = 0; i < 50 && sent.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(sent.length, 2);
});

test('a space in the webhook URL is refused by Node, but never silently', async () => {
  const errors = [];
  const original = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    const socket = net.connect(server.address().port, '127.0.0.1');
    socket.write(`GET /alert?a=Front door HTTP/1.1\r\nHost: x\r\nX-Webhook-Token: ${SECRET}\r\n\r\n`);
    const [answer] = await once(socket, 'data');
    assert.match(String(answer), /^HTTP\/1\.1 400 /);
    assert.match(errors.join('\n'), /check its webhook URL for spaces/);
    assert.ok(!errors.join('\n').includes(SECRET));
  } finally {
    console.error = original;
  }
  assert.equal((await fetch(`${base}/alert?a=Front%20door`, { headers: auth })).status, 200);
  assert.equal(sent[0].body, 'Front door');
});

test('/twilio-status: caller-supplied text cannot forge log lines', async () => {
  const lines = [];
  const { log, error } = console;
  console.log = console.error = (...a) => lines.push(a.join(' '));
  try {
    const r = await fetch(`${base}/twilio-status`, {
      method: 'POST',
      body: new URLSearchParams({ MessageStatus: 'delivered\nALERT handled', MessageSid: '+12025550101', ErrorCode: 'x\ny' }),
    });
    assert.equal(r.status, 204);
  } finally { Object.assign(console, { log, error }); }
  assert.deepEqual(lines, ['twilio-status (unverified): unknown sid=']);
});

test('shutdown waits for an alert in progress, even if UniFi has hung up', async () => {
  const code = `
    const { setTwilioForTest } = await import('./src/twilio.mjs');
    const create = () => new Promise((r) => setTimeout(() => r({}), 1200));
    setTwilioForTest({ messages: { create }, calls: { create } });
    const { server } = await import('./src/server.mjs');
    server.on('listening', () => console.log('PORT=' + server.address().port));`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: new URL('..', import.meta.url), env: process.env });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  const until = async (re) => {
    for (let i = 0; i < 100; i++) { const m = re.exec(out); if (m) return m; await new Promise((r) => setTimeout(r, 50)); }
    throw new Error('timed out: ' + out);
  };
  const port = (await until(/PORT=(\d+)/))[1];
  const req = http.get(`http://127.0.0.1:${port}/alert`, { headers: auth });
  req.on('error', () => {});
  setTimeout(() => { req.destroy(); child.kill('SIGTERM'); }, 300);
  const [exitCode] = await once(child, 'exit');
  assert.equal(exitCode, 0);
  assert.match(out, /ALERT handled/);
});
