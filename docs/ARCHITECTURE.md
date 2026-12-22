# How it works

## Files

```mermaid
flowchart LR
    server[server.mjs<br/>web server] --> alarm[alarm.mjs<br/>one alarm, start to finish]
    alarm --> repeats[repeats.mjs<br/>new or repeat?]
    alarm --> twilio[twilio.mjs<br/>texts and calls]
    twilio --> messages[messages.mjs<br/>what people read and hear]
```

| File | Job |
|---|---|
| `src/server.mjs` | The web server: addresses, reading requests, writing answers, shutting down. The app starts here. |
| `src/alarm.mjs` | Handles one alarm: token, allow-list, repeats, sending, answer. Also the self-test. |
| `src/repeats.mjs` | Decides whether an alarm is new or a repeat. |
| `src/messages.mjs` | Builds the text message and the call script. |
| `src/twilio.mjs` | Everything that talks to Twilio: sending, retries, delivery reports, error explanations. |
| `src/settings.mjs` | Reads the environment variables, including contacts and phone numbers. |
| `src/config-check.mjs` | Checks the settings at startup. |
| `test/` | Tests with a fake Twilio: `alarm.test.mjs` for the decisions, `server.test.mjs` for the web server, `release.test.mjs` for the version number. |
| `Dockerfile` | Builds the container. |
| `.do/app.yaml` | Creates the app on DigitalOcean. |
| `compose.yaml` | Runs the app on your own computer. |
| `.github/workflows/` | `test.yml` runs the tests and starts the container on every change. `release.yml` publishes a release when a version tag is pushed. |

Only `server.mjs` knows about HTTP, and only `twilio.mjs` knows about Twilio. That is what makes testing possible without sending anything.

## One alarm, step by step

1. `server.mjs` cleans up the address (`//Alert/` becomes `/alert`; `/panic` means the same) and checks the token **before** reading the body.
2. It reads the body, up to 5 MB and 5 seconds. UniFi can include a camera image. If the body is too big, too slow or broken, the alarm continues without it.
3. `handleAlarm()` checks the token and the allow-list.
4. `shouldAlert()` checks this alarm's burst window and cooldown, and starts both. A repeat is answered `suppressed`. If the alert it repeats is still being sent, the repeat first waits to see how that ends.
5. `notifyAll()` submits every text, then every call. Dropped connections and Twilio outages are retried twice.
6. `handleAlarm()` reports the outcome with `finish()`. If nobody was reached, the cooldown is cancelled and the answer is `502`. The next press tries again, and so does a press that was waiting in step 4: exactly one of them, while the others wait for it in turn.
7. Every answer closes its connection, so no alarm depends on a connection that has been idle.

## Must stay true

Changing one of these breaks the app in a way that is easy to miss.

| Rule | Why | If broken |
|---|---|---|
| **One copy only** | Recent alerts are kept in memory. | Everyone is called twice. |
| **When in doubt, alert** | A false alarm is better than a missed one. | A real alarm reaches nobody. |
| **Failure never starts a cooldown** | The next press may be the one that works. | Pressing again does nothing for 2 minutes. |
| **Every alert that starts calls `finish()` once** | Presses that arrived meanwhile wait for it. `handleAlarm()` does it in a `finally`. | Those presses are never answered. |
| **A repeat never sends while the first alert may still work** | Otherwise every burst from UniFi would ring people twice. | Everyone is called twice. |
| **No names, numbers or secrets in logs or answers** | Logs are widely readable. Twilio's error text often quotes the number, so only error codes are used. | Private data leaks. |
| **Send with the API key only** | A key can be revoked by itself. The Auth Token controls the whole account. | A leak costs far more. |
| **Compare tokens in constant time** | Otherwise response times help guess the token. | The token can be worked out. |
| **Escape everything in a call script** | Messages and alarm names go into XML. | A name could change what the call does. |
| **Example values never count as real** | They are public. | Anyone could trigger alerts. |
| **`/panic` keeps working** | It is a second name for `/alert`, and existing alarms use it. | Those alarms reach nobody. |

## Timing

| Limit | Seconds | Where |
|---|---|---|
| One attempt at Twilio | 8 | `src/twilio.mjs` |
| Three attempts, with pauses | 26 | `src/twilio.mjs` |
| App finishes sending when told to stop | 30 | `src/server.mjs` |
| Host waits before forcing a stop | 40 | `.do/app.yaml`, `compose.yaml` |

Each must be longer than the one above it.

A retry after a timeout can produce a duplicate text or call, if Twilio had accepted the first one. That is deliberate.

A press that takes over from a failed alert starts its own 26 seconds. If the app is told to stop in that time, the 30-second limit can cut it short.

## Errors nobody expected

| What | What the app does | Why |
|---|---|---|
| An error while handling one request | Answers `500`, logs `request error`, carries on. | Other alarms are not affected. |
| A failed promise that nothing handles | Logs `unexpected error; the app keeps running`. | Stopping would take an alert that is going out with it. |
| An error thrown where nothing catches it | Logs `unexpected error; restarting`, finishes the alerts that are going out, then exits with a failure so the host starts it again. | The app may be damaged, so it does not carry on, but it does not drop an alert either. |

Only the error's name and code are logged, never its text.

## Known limits

- `200 sent` means Twilio accepted the request, not that a phone rang.
- Nothing is saved to disk. If the app is killed while sending, that alert is not retried.
- Two different alarms at the same moment ring people twice. A phone that is busy with the first call may send the second to voicemail; both texts still arrive.
- Node refuses a web address that contains a space before the app sees it. The app can only log that it happened.
- UniFi does not document whether it retries a failed webhook. Assume it does not.
- While the app restarts, a new alarm finds nobody listening. On DigitalOcean a new version takes over before the old one stops. At home the gap is a few seconds.
- With `URGENT_REPRESS_COUNT`, a forced alert can start while the earlier one is still being sent. People are then called twice, which is what the setting asks for.
- There is no escalation if nobody answers.
