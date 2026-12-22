# Troubleshooting

Start with the logs. (DigitalOcean: your app → **Runtime Logs**. At home: `docker compose logs`.) [Using it](USING-IT.md#read-the-log) explains the lines.

## 1. Is the app configured?

Near the top, look for `CONFIG CHECK`. Lines starting with `x` must be fixed. It checks that settings are present and look right. It cannot tell whether Twilio accepts them, so also run the self-test:

```bash
curl -X POST -H "X-Webhook-Token: YOUR_WEBHOOK_SECRET" https://YOUR-APP/heartbeat
```

| Answer | Meaning | What to do |
|---|---|---|
| `200 heartbeat_sent` | Twilio accepted the text. | It has worked when the text arrives. |
| `429 too_soon` | A self-test was sent less than a minute ago. | Wait a minute. |
| `500 config_problem` | The settings cannot work. | Read the `HEARTBEAT FAILED` lines in the log. |
| `502 heartbeat_failed` | Twilio refused the text, or could not be reached. | Look up the `code` in section 4. |
| `503 no_heartbeat_to` | `HEARTBEAT_TO` is empty. | Set it to your own mobile number. |

## 2. What did the app decide?

```mermaid
flowchart TD
    A[Request to /alert] --> B{Token correct?}
    B -->|no| C[403 forbidden]
    B -->|yes| D{Name on the<br/>allow-list?}
    D -->|no| E[200 ignored]
    D -->|yes, no name,<br/>or no list| F{Within burst<br/>or cooldown?}
    F -->|yes| G[200 suppressed]
    F -->|no| H[Text and call everyone]
    H -->|Twilio accepted<br/>at least one| I[200 sent]
    H -->|nobody reached| J[502 failed]
```

| Answer | Meaning | What to do |
|---|---|---|
| `200 sent` | Twilio accepted at least one text or call. | If `failed` is above 0, read the `delivery failed` lines. |
| `200 suppressed` | This alarm alerted a moment ago. The answer comes once that alert has been sent. | Wait for the cooldown (2 minutes) when testing. |
| `200 ignored` | The name is not in `ALARM_ALLOWLIST`. | The log shows the name it received. Add it. |
| `400 Bad Request` | The web address contains a space. | Use `-` or `%20` in the name after `?a=`. The log says `unreadable request`. |
| `403 forbidden` | Wrong or missing token. | Copy `WEBHOOK_SECRET` into the UniFi header again. |
| `404 not_found` | Wrong address. | It should end in `/alert`. If the token was right, the log says `unknown address`. |
| `500 failed` | The settings cannot work. | Read `CONFIG CHECK`. |
| `500 internal_error` | A fault in the app. The log says `request error`. | Trigger the alarm again. If it stays, that log line is what to put in an issue. |
| `502 failed` | Twilio refused everything, or could not be reached. | Read the `delivery failed` lines. The next press tries again. |

## 3. Nothing in the log when the alarm fires

The alarm never reached the app.

1. Open `https://YOUR-APP/health` in a browser. It should say `ok`.
2. Check the address in UniFi, that it contains no spaces, and that the alarm is switched on.
3. Use UniFi's **Test Alarm**. If that works but the real alarm does not, the problem is the sensor, its battery, or the alarm's trigger or schedule.
4. If the app runs at home, check that the computer is on, still has the same address, and that its firewall allows port 8080. Open `http://ITS-ADDRESS:8080/health` from another computer.
5. If your Protect has arming, check whether this alarm only works when armed.

UniFi has its own **Ignore Repeated Actions** option, separate from this app's cooldown. It can also swallow a second test.

## 4. It says "sent" but nothing arrives

`sent` means Twilio took the request. Look at the `twilio-status` lines (they need `PUBLIC_BASE_URL`) or at the message and call logs in the Twilio Console.

| Code | Meaning | Fix |
|---|---|---|
| `20003` | Login failed | Check the Account SID, API key and secret. They must belong to the same account. |
| `21608` | Account may only reach verified numbers | Upgrade from trial, and get the Primary Compliance Profile approved. |
| `21610` | This person replied STOP | They must text START to your Twilio number. |
| `21211` | Contact's number is not valid | Write it as `+`, country code, number. |
| `21215`, `13227`, `21408` | Country is blocked | Allow it under Geo Permissions in Twilio. |
| `30032` | Toll-free number not verified | Finish toll-free verification. |
| `30034` | Local US number not registered | Finish A2P 10DLC registration. |
| `30003`, `30005` | Phone off or unreachable | Check the number and try again. |
| `30006` | Landline | Use a mobile number, or `"sms":false`. |

Codes are explained at `https://www.twilio.com/docs/api/errors/CODE`.

## 5. The phone does not ring out loud

Silent mode, Do Not Disturb and spam filters stop calls from unknown numbers. Follow [the phone settings step](DEPLOYMENT.md#part-5-set-up-each-phone) on every phone.
