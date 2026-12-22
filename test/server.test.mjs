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

test('/alert, /panic and small typos in the address all alert; answers are never cached', async () => {
  for (const path of ['/alert', '/panic', '/alert/', '//alert', '/Alert', '/alert?a=Door']) {
    resetRepeatsForTest();
    sent.length = 0;
    const r = await fetch(base + path, { headers: auth });
    assert.equal((await r.json()).status, 'sent', path);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('connection'), 'close', 'a reused connection could lose the next alarm');
    assert.equal(sent.length, 2, path);
  }
  assert.equal((await fetch(`${base}/nope`, { headers: auth })).status, 404);
});

test('no token or a wrong one: 403 on every protected address, nothing sent', async () => {
  for (const path of ['/alert', '/panic', '/heartbeat']) {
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

test('an unusual but readable request still alerts: full address in the request line, no Host header', async () => {
  for (const [line, host] of [['GET http://alerts.example.com/alert?a=Door', 'Host: x\r\n'], ['GET /alert?a=Door', '']]) {
    resetRepeatsForTest();
    sent.length = 0;
    const socket = net.connect(server.address().port, '127.0.0.1');
    socket.write(`${line} HTTP/1.1\r\n${host}X-Webhook-Token: ${SECRET}\r\nConnection: close\r\n\r\n`);
    const [answer] = await once(socket, 'data');
    socket.destroy();
    assert.match(String(answer), /^HTTP\/1\.1 200 /, line);
    assert.equal(sent[0]?.body, 'Door', line);
  }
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

// Starts the app in its own process with a fake Twilio whose sends take `ms`.
// `extra` is run inside every send. The process is stopped when the test ends,
// even if the test fails half way.
async function startApp(t, ms, extra = '') {
  const code = `
    const { setTwilioForTest } = await import('./src/twilio.mjs');
    const create = () => { ${extra}; return new Promise((r) => setTimeout(() => r({}), ${ms})); };
    setTwilioForTest({ messages: { create }, calls: { create } });
    const { server } = await import('./src/server.mjs');
    server.on('listening', () => console.log('PORT=' + server.address().port));`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: new URL('..', import.meta.url), env: process.env });
  t.after(() => child.kill('SIGKILL'));
  const app = { child, out: '' };
  child.stdout.on('data', (d) => { app.out += d; });
  child.stderr.on('data', (d) => { app.out += d; });
  app.until = async (re) => {
    for (let i = 0; i < 100; i++) { const m = re.exec(app.out); if (m) return m; await new Promise((r) => setTimeout(r, 50)); }
    throw new Error('timed out: ' + app.out);
  };
  app.port = (await app.until(/PORT=(\d+)/))[1];
  return app;
}

test('shutdown waits for an alert in progress, even if UniFi has hung up', async (t) => {
  const app = await startApp(t, 1200);
  assert.match(app.out, /unifi-protect-alarm-alert \d+\.\d+\.\d+ listening/, 'the startup line shows the version');
  const req = http.get(`http://127.0.0.1:${app.port}/alert`, { headers: auth });
  req.on('error', () => {});
  setTimeout(() => { req.destroy(); app.child.kill('SIGTERM'); }, 300);
  const [exitCode] = await once(app.child, 'exit');
  assert.equal(exitCode, 0);
  assert.match(app.out, /ALERT handled/);
});

test('shutdown is not held up by a caller that keeps its connection open', async (t) => {
  const app = await startApp(t, 600);
  const agent = new http.Agent({ keepAlive: true });
  const answered = new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${app.port}/alert`, { agent, headers: auth }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    }).on('error', reject);
  });
  setTimeout(() => app.child.kill('SIGTERM'), 200);
  const started = Date.now();
  const [exitCode] = await once(app.child, 'exit');
  agent.destroy();
  assert.equal(await answered, 200, 'the caller still gets its answer');
  assert.equal(exitCode, 0);
  assert.ok(Date.now() - started < 3000, 'it stopped as soon as the alert was done');
});

test('an error that nothing catches lets the alert finish, then exits so the host restarts the app', async (t) => {
  const app = await startApp(t, 300, `setTimeout(() => { throw new Error('stray +12025550101'); }, 50)`);
  const r = await fetch(`http://127.0.0.1:${app.port}/alert`, { headers: auth });
  assert.equal((await r.json()).status, 'sent');
  const [exitCode] = await once(app.child, 'exit');
  assert.equal(exitCode, 1, 'a failure, so that the host starts it again');
  assert.match(app.out, /unexpected error; restarting after 1 request\(s\) finish: Error/);
  assert.ok(!app.out.includes('12025550101'), app.out);
});

test('a stray error elsewhere does not stop an alert that is going out, and is not quoted', async (t) => {
  const app = await startApp(t, 300, `Promise.reject(new Error('stray +12025550101'))`);
  const r = await fetch(`http://127.0.0.1:${app.port}/alert`, { headers: auth });
  assert.equal((await r.json()).status, 'sent');
  app.child.kill('SIGTERM');
  await once(app.child, 'exit');
  assert.match(app.out, /unexpected error; the app keeps running: Error/);
  assert.ok(!app.out.includes('12025550101'), app.out);
});
