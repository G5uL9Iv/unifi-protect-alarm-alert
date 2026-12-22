// Server: HTTP only. Every decision is made in alarm.mjs.
//
//   GET|POST /alert         an alarm from UniFi (needs the token)
//            /panic         does the same as /alert
//   GET|POST /heartbeat     self-test: sends one "system OK" text (needs the token)
//   GET      /health        "the server is up"; no token, sends nothing
//   POST     /twilio-status Twilio's delivery reports (signature-checked)
//
// Run exactly ONE copy: recent alerts are remembered in memory (see repeats.mjs).
//
// Never start this with made-up credentials and then call /alert with the right
// token: it would contact Twilio. The tests replace Twilio with a fake first.

import http from 'node:http';
import { readFileSync } from 'node:fs';
import { handleAlarm, sendHeartbeat, isRequestAuthorized } from './alarm.mjs';
import { validateConfig } from './config-check.mjs';
import { validateTwilioSignature, explainTwilioError, safeCode } from './twilio.mjs';

const PORT = process.env.PORT || 8080;
const MB = 1024 * 1024;

// The version, for the startup line. Never worth failing over.
function appVersion() {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || 'unknown';
  } catch {
    return 'unknown';
  }
}

// What may be logged about an unexpected error: its name and code. Never its text,
// which can quote request data or a phone number.
function describe(err) {
  const name = String(err?.name || 'unknown').replace(/[^\w.-]/g, '').slice(0, 40);
  return err?.code == null && err?.status == null ? name : `${name} (${safeCode(err)})`;
}

// Read a request body, up to `limit` bytes. This never rejects and never hangs: if
// the body is too big, too slow or cut off, it resolves to '' so the alarm still
// goes out (just without the body). UniFi's POST can carry a camera image.
function readBody(req, limit, timeoutMs = 5000) {
  return new Promise((resolve) => {
    let chunks = [];
    let size = 0;
    let done = false;
    const finish = (why) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (why) console.warn(`request body ignored: ${why}`);
      resolve(why ? '' : Buffer.concat(chunks).toString('utf8'));
      chunks = [];
    };
    const timer = setTimeout(() => finish('took too long'), timeoutMs);
    req.on('data', (chunk) => {
      size += chunk.length;
      if (done) return;
      if (size <= limit) chunks.push(chunk);
      else finish('too large');   // the rest is read and thrown away
    });
    req.on('end', () => finish());
    req.on('close', () => finish(req.complete ? '' : 'connection closed early'));
    req.on('error', () => {});   // 'close' always follows
  });
}

// Parse a JSON body, tolerating an empty or non-JSON one (UniFi's GET has no body).
function parseJsonBody(raw) {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

// Every answer closes its connection. Alarms are rare, so a kept-open connection
// saves nothing, and it has two costs: Node drops an idle one after 5 seconds, and a
// sender that reuses it at that moment loses the request; and an open one delays a
// stop.
function send(res, statusCode, headers = {}, text = '') {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(statusCode, { connection: 'close', ...headers });
  res.end(text);
}

function sendJson(res, statusCode, body) {
  send(res, statusCode, {
    'content-type': 'application/json',
    'cache-control': 'no-store',   // a cached /alert answer would swallow an alarm
  }, typeof body === 'string' ? body : JSON.stringify(body));
}

// Refuse without reading the body, so strangers can't make us store anything.
function forbid(res) {
  sendJson(res, 403, { error: 'forbidden' });
}

// Twilio's delivery reports. Logging them is the only way a text that Twilio
// accepted but could not deliver shows up in this app's log.
async function twilioStatus(req, res) {
  const params = {};
  for (const [k, v] of new URLSearchParams(await readBody(req, 64 * 1024))) {
    // Keep repeated names as a list, so what we log is exactly what was signed.
    params[k] = Object.hasOwn(params, k) ? [].concat(params[k], v) : v;
  }
  const verdict = validateTwilioSignature(req.headers['x-twilio-signature'], params);
  if (verdict === 'invalid') {
    console.error('twilio-status: REJECTED — bad or missing X-Twilio-Signature');
    return forbid(res);
  }
  // Log only values of the expected shape; anything else could forge log lines.
  const pick = (names, shape) =>
    names.map((n) => params[n]).find((v) => typeof v === 'string' && shape.test(v)) || '';
  const status = pick(['MessageStatus', 'CallStatus'], /^[a-z-]{1,20}$/) || 'unknown';
  const sid = pick(['MessageSid', 'CallSid'], /^[A-Z]{2}[0-9a-fA-F]{32}$/);
  const errorCode = pick(['ErrorCode'], /^\d{1,6}$/);
  const failed = errorCode || ['failed', 'undelivered', 'busy', 'no-answer', 'canceled'].includes(status);
  const hint = explainTwilioError(errorCode);
  console[failed ? 'error' : 'log'](
    `twilio-status${verdict === 'skipped' ? ' (unverified)' : ''}: ${status}` +
      `${errorCode ? ' errorCode=' + errorCode : ''} sid=${sid}${hint ? ' — ' + hint : ''}`
  );
  send(res, 204);
}

async function route(req, res) {
  // Tolerate //alert, /alert/ and /Alert: a small typo must not lose an alarm. A
  // proxy may send the whole address (http://host/alert), so drop that part first.
  const [rawPath, ...rest] = req.url.replace(/^https?:\/\/[^/?#]*/i, '').split('?');
  const path = (rawPath.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1')).toLowerCase();
  const query = Object.fromEntries(new URLSearchParams(rest.join('?')));

  if (path === '/health' && (req.method === 'GET' || req.method === 'HEAD')) {
    return sendJson(res, 200, { status: 'ok', time: new Date().toISOString() });
  }
  if (path === '/twilio-status' && req.method === 'POST') return twilioStatus(req, res);

  const authorized = isRequestAuthorized({ query, headers: req.headers });

  // /panic is a second name for /alert. Alarms set up with it must keep working.
  if (path === '/alert' || path === '/panic') {
    // Without a valid token, handleAlarm logs it and answers 403; skip the body.
    const raw = authorized && req.method !== 'GET' ? await readBody(req, 5 * MB) : '';
    const result = await handleAlarm({ method: req.method, query, body: parseJsonBody(raw), headers: req.headers });
    return result.statusCode === 403 ? forbid(res) : sendJson(res, result.statusCode, result.body);
  }

  if (path === '/heartbeat' && (req.method === 'POST' || req.method === 'GET')) {
    if (!authorized) return forbid(res);
    const result = await sendHeartbeat();
    return sendJson(res, result.statusCode, result.body);
  }

  // Someone with the right token is probably a misconfigured alarm: say so.
  if (authorized) console.error('request with a valid token to an unknown address; check the webhook URL (it should end in /alert)');
  return sendJson(res, 404, { error: 'not_found' });
}

// Requests still being handled. An alarm keeps running even if UniFi disconnects,
// so shutdown waits for this list, not just for open connections.
const inFlight = new Set();

// A request without a Host header is unusual, but it may still be an alarm.
export const server = http.createServer({ requireHostHeader: false }, (req, res) => {
  const job = route(req, res)
    .catch((err) => {
      console.error('request error:', describe(err));
      sendJson(res, 500, { error: 'internal_error' });
    })
    .finally(() => inFlight.delete(job));
  inFlight.add(job);
});
// Node refuses a malformed request before route() ever sees it. The likely cause is a
// space in the webhook URL, so log it: otherwise that alarm would vanish silently.
server.on('clientError', (err, socket) => {
  if (err.code === 'ECONNRESET' || !socket.writable) return socket.destroy();
  if (String(err.code).startsWith('HPE_')) {
    console.error('unreadable request refused; if an alarm is missing, check its webhook URL for spaces (use - or %20)');
  }
  socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
});
server.headersTimeout = 10_000;    // drop clients that dribble their request in
server.requestTimeout = 20_000;

// Listen on 0.0.0.0, not localhost: inside a container, localhost is unreachable
// from outside and the host's health check would fail.
server.listen(PORT, '0.0.0.0', () => {
  console.log(`unifi-protect-alarm-alert ${appVersion()} listening on port ${server.address().port}`);
  validateConfig();
});

// A stray failed promise must not stop the app while an alert is going out.
process.on('unhandledRejection', (err) => {
  console.error('unexpected error; the app keeps running:', describe(err));
});

// Stop, but let alerts that are already going out finish first, including ones whose
// sender has hung up. The host must allow a little longer than the limit
// (.do/app.yaml and compose.yaml set 40 seconds).
const SHUTDOWN_LIMIT_MS = 30_000;
function stop(exitCode) {
  setTimeout(() => process.exit(1), SHUTDOWN_LIMIT_MS).unref();
  // The callback runs once every connection has closed, also on a second signal.
  server.close(async () => {
    await Promise.allSettled([...inFlight]);
    process.exit(exitCode);
  });
}
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    console.log(`received ${sig}, finishing ${inFlight.size} request(s)`);
    stop(0);
  });
}

// An error thrown where nothing catches it would end the app on the spot, together
// with any alert it is sending. The app may be damaged, so it does not carry on: it
// finishes what is going out and exits with a failure, and the host starts it again
// (restart: unless-stopped in compose.yaml; App Platform does the same).
process.on('uncaughtException', (err) => {
  console.error(`unexpected error; restarting after ${inFlight.size} request(s) finish:`, describe(err));
  stop(1);
});
