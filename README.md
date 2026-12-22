# UniFi Protect Alarm Alert

**Get a text message and a real phone call when a UniFi Protect alarm goes off.** Self-hosted, one small container, no Home Assistant or other hub.

UniFi Protect can send push notifications and email. Both are easy to miss when you are asleep, driving or away from a screen. This app receives the alarm from UniFi's Alarm Manager and uses [Twilio](https://www.twilio.com) to text and **ring** the people you choose, with a voice that says what happened.

It works with anything Alarm Manager can trigger on: a panic button, door or window sensor, smoke or CO alarm, motion or person detection, doorbell.

```mermaid
flowchart LR
    A[UniFi Protect<br/>alarm] -->|webhook| B[UniFi Protect Alarm Alert]
    B --> C[Twilio]
    C -->|text message| D[Your contacts]
    C -->|phone call| D
```

> [!IMPORTANT]
> **This project is not maintained.** It was last checked in December 2026 with automated tests that use a stand-in for Twilio. The 1.x releases have not been run against a real Twilio account, UniFi console or DigitalOcean app, so trigger a real test alarm before you rely on it. Updates will be rare, and questions, issues and pull requests may never be answered. You are welcome to [make it your own](CONTRIBUTING.md). If you rely on it, [keeping it up to date](docs/DEPLOYMENT.md#updating-undoing-changing-secrets) is up to you.

> [!WARNING]
> **This does not call 911 or any emergency service, and it is not a monitored alarm.** Your internet, your host, Twilio and the phone networks can each fail. Use it in addition to proper alarms and emergency services, never instead of them.

## Is this for you?

| If you... | Then |
|---|---|
| want a phone to ring for a UniFi alarm, with as little to run as possible | this is for you |
| already run Home Assistant or HomeKit and are happy with it | add a Twilio step there instead |
| only need a push notification | use UniFi's own, or [Pushover or ntfy](docs/MESSAGING-OPTIONS.md) |
| need someone to respond and send help | use professional monitoring. Since Protect 7.4, UniFi offers this in the US through [Noonlight](https://blog.ui.com/article/introducing-protect-7-4) |
| need software that someone supports | choose another product; nobody supports this one |

**What it costs:** hosting from $0 (your own hardware) to $5 a month (DigitalOcean), plus Twilio: a phone number and a few cents per alert. US texting also has registration fees; see the [guide](docs/DEPLOYMENT.md#part-1-twilio).

## What it does

- **Texts everyone, then calls everyone**, without waiting for the texts.
- **Says which alarm fired.** Put `{alarm}` in your message.
- **One event, one alert.** Repeats of the same alarm are combined for two minutes. Each alarm is counted separately, so a doorbell cannot silence a smoke alarm.
- **Leans towards alerting.** Missing alarm name, oversized request, brief network failure: it still alerts. If nobody could be reached, pressing again tries again straight away.
- **Keeps phone numbers private.** No names or numbers in logs or responses.
- **Tests itself.** A daily "system OK" text shows that the whole chain still works.
- **Small enough to read.** A few short source files and one dependency.

## Try it in five minutes

You need Docker and a Twilio account with a phone number.

```bash
git clone ADDRESS-FROM-THE-GREEN-CODE-BUTTON unifi-protect-alarm-alert
cd unifi-protect-alarm-alert
cp .env.example .env          # open .env and fill it in
docker compose up -d --build
docker compose logs
```

The log should say `CONFIG CHECK — all required settings present.` If not, it lists what to fix. Then send yourself a real alert:

```bash
curl -H "X-Webhook-Token: YOUR_WEBHOOK_SECRET" "http://localhost:8080/alert?a=Test"
```

```json
{"status":"sent","sms":1,"calls":1,"failed":0}
```

**`sent` means Twilio accepted it.** It has worked when your phone rings.

> [!NOTE]
> Twilio requires an approved [Primary Compliance Profile](https://help.twilio.com/articles/42720101060379) before an account can call US or Canadian numbers (since August 3, 2026). Approval takes up to 7 business days, so start there.

## Set it up properly

No programming needed. Each guide goes step by step, from the Twilio account to a tested alarm.

| I want to... | Read |
|---|---|
| run it in the cloud, with the least to look after ($5 a month) | **[Deploy on DigitalOcean](docs/DEPLOYMENT.md)** |
| run it on my own computer or NAS (free) | **[Run it at home](docs/DEPLOY-AT-HOME.md)** |
| use another host | [Hosting options](docs/HOSTING.md) |
| change people and messages, pause it, read the log | **[Using it](docs/USING-IT.md)** |
| look up a setting | [All settings](docs/CONFIGURATION.md) |
| find out why it does not work | [Troubleshooting](docs/TROUBLESHOOTING.md) |

### Point UniFi at it

In UniFi Protect, open **Alarm Manager**, edit an alarm, and add the action **Webhook → Custom Webhook**:

| Setting | Value |
|---|---|
| Delivery URL | `https://YOUR-APP/alert?a=Front-door` |
| Method (Advanced Settings) | GET |
| Custom header name | `X-Webhook-Token` |
| Custom header value | your `WEBHOOK_SECRET` |

Give each alarm its own name after `?a=`. **Do not use spaces in it:** a web address with a space can be refused, and that alarm would be lost.

## Addresses

| Address | Token? | What it does |
|---|---|---|
| `GET` or `POST /alert` | yes | Sends the alert. `/panic` does the same. |
| `GET` or `POST /heartbeat` | yes | Sends one "system OK" text to `HEARTBEAT_TO`. |
| `GET /health` | no | Says the server is up. Sends nothing. |
| `POST /twilio-status` | Twilio's signature | Receives Twilio's delivery reports and logs failures. |

## One rule: run exactly one copy

The app remembers recent alerts in memory. A second copy would have its own memory, and people would be called twice. Do not scale it up, and choose a host that never puts it to sleep.

## Changing it, security, license

`npm install && npm test` runs everything against a fake Twilio: no account needed, nothing is ever sent. Copy it, change it and publish your version: the license allows all of that. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to take it over, and the [roadmap](docs/ROADMAP.md) lists ideas.

- How it works inside: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- For AI assistants: [AGENTS.md](AGENTS.md)
- Security, and what to do about a vulnerability: [SECURITY.md](SECURITY.md)
- What changed: [CHANGELOG.md](CHANGELOG.md)

[MIT license](LICENSE), with no warranty. Not affiliated with or endorsed by Ubiquiti, Twilio or DigitalOcean.
