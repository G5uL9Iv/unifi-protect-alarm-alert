# Settings

Every setting is an environment variable. The app reads them when it starts, so restart it after a change. Startup prints a `CONFIG CHECK` that lists anything missing, without showing any values.

Lines marked 🔒 are secrets. Store them in your host's encrypted settings, never in the repository.

## Required

| Setting | What to put |
|---|---|
| 🔒 `WEBHOOK_SECRET` | A long random password that UniFi sends with every alarm. Create it with `openssl rand -hex 32`. |
| 🔒 `TWILIO_ACCOUNT_SID` | Starts with `AC`. |
| 🔒 `TWILIO_API_KEY_SID` | Starts with `SK`. |
| 🔒 `TWILIO_API_KEY_SECRET` | Shown once, when you create the key. |
| 🔒 `TWILIO_SMS_FROM` | Your Twilio number, written as `+`, country code, number: `+12025550199`. |
| 🔒 `CONTACTS_JSON` | Who to alert. See below. |

### Contacts

```json
[{"name":"Alex","phone":"+12025550101"},{"name":"Sam","phone":"+442079460000","call":false}]
```

- Write every number as `+`, country code, number.
- Add `"sms":false` or `"call":false` to skip one of them for a person.
- `name` is only a label for you. The app never logs or sends it. Logs say "contact 1", "contact 2", in this order.
- One wrong entry does not stop the others.

## Recommended

| Setting | Default | Meaning |
|---|---|---|
| `ALERT_MESSAGE` | "EMERGENCY: a monitored alarm was triggered. Please respond now." | The text message. `{alarm}` becomes the alarm's name. |
| `CALL_MESSAGE` | "Emergency alert. A monitored alarm was triggered. Please respond now." | What the call says. `{alarm}` works here too. |
| 🔒 `HEARTBEAT_TO` | none | Number that gets the self-test text. |
| `PUBLIC_BASE_URL` | none | This app's public `https://` address. Lets Twilio report failed deliveries, which then appear in the logs. On DigitalOcean use `${APP_URL}`. |
| 🔒 `TWILIO_AUTH_TOKEN` | none | Only used to check that those reports really come from Twilio. Never used to send. |

## Which alarms may alert

| Setting | Default | Meaning |
|---|---|---|
| `ALARM_ALLOWLIST` | empty (all) | Comma-separated alarm names. Capitals do not matter. |

Write the names exactly as they are after `?a=`, for example `Front-door,Smoke`. An alarm that is not on the list is ignored, and the log says so. A request with **no** name still alerts, because a false alarm is better than a missed one. A name can come from `?a=` in the address or from the body UniFi sends with POST; if there are both, one being on the list is enough.

## Repeats

| Setting | Default | Meaning |
|---|---|---|
| `BURST_WINDOW_SECONDS` | `5` | The same alarm sent several times within this time is one alert. `0` = off. |
| `REALERT_COOLDOWN_SECONDS` | `120` | How long before the same alarm alerts again, counted from the first alert. `0` = off. |
| `COOLDOWN_SCOPE` | `alarm` | `alarm`: each alarm name is counted separately. `global`: all alarms count as one, for example when several alarms are really the same button. |
| `URGENT_REPRESS_COUNT` | `0` (off) | This many presses during a cooldown force a new alert. |
| `COOLDOWN_SLIDES` | `false` | `true`: every press restarts the cooldown. Not recommended, since steady pressing then never alerts again. |

- Two different alarms that fire together send two alerts. That is deliberate: the second one may be the serious one. If one event sets off several of your alarms, give them the same name, or use `global`.
- Alarms without a name count as one alarm. Always add `?a=NAME`.
- Values must be whole seconds, 3600 at most. A typo falls back to the default.

## The call

| Setting | Default | Meaning |
|---|---|---|
| `CALL_MODE` | `say` | `say`: speak the message. `pager`: ring, then silence. `bridge`: speak, then join everyone who answers in one conference call. |
| `CALL_VOICE` | `Polly.Joanna-Neural` | Any [Twilio voice](https://www.twilio.com/docs/voice/twiml/say/text-speech). |
| `CALL_LOOP` | `3` | How many times the message is spoken. `0` or a typo means `3`. |
| `CALL_TIME_LIMIT_SECONDS` | Twilio's limit | Longest a call may last. Set it with `bridge`, which is billed per person per minute. |
| 🔒 `TWILIO_CALL_FROM` | `TWILIO_SMS_FROM` | A different number to call from. |

In `bridge` mode, a voicemail that answers also joins the conference.

## Less common

| Setting | Default | Meaning |
|---|---|---|
| 🔒 `TWILIO_MESSAGING_SERVICE_SID` | none | Send texts through a Twilio Messaging Service (`MG...`). Calls still need a number. |
| `SMS_VALIDITY_SECONDS` | Twilio's limit | Drop a text that could not be delivered in this time, so it does not arrive hours late. |
| `DEFAULT_COUNTRY_CODE` | `1` | Added to numbers written without `+`. Writing the `+` is safer. |
| `PORT` | `8080` | Port to listen on. Most hosts set this for you. |
