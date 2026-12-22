# Using it

For after the setup: what people receive, what to agree on, and how to change things.

- [What happens in an alarm](#what-happens-in-an-alarm)
- [Prepare your contacts](#prepare-your-contacts)
- [Change who is alerted](#change-who-is-alerted)
- [Change the message or the call](#change-the-message-or-the-call)
- [Examples](#examples)
- [Pause it](#pause-it)
- [Read the log](#read-the-log)
- [Regular checks](#regular-checks)

## What happens in an alarm

1. A sensor or button triggers an alarm in UniFi Protect.
2. Within seconds, every contact gets a text:

   > EMERGENCY: Front-door was triggered. Please respond now.

3. At the same moment, every contact's phone rings, for about 20 seconds. Whoever answers hears the message three times.
4. If the same alarm triggers again within two minutes, nothing more is sent. After that, it alerts again.

If nobody answers, the app does **not** call again by itself. A call that goes to voicemail leaves the message there.

## Prepare your contacts

The app only gets people's attention. Agree beforehand on what happens next:

- **Who does what?** For example: the first person checks the camera and calls 911, the second drives over.
- **How do you tell each other?** A group chat saves everybody from calling at once.
- **What counts as an emergency?** A doorbell is not a panic button. Use clear alarm names.

You can send this to each person:

> I have set up an alarm that texts and calls you if something happens at my place. The number is (your Twilio number). Please save it as "HOME ALARM" and allow it to ring even when your phone is on silent. Never reply STOP to it, because then you would get no more alarms. If it goes off: (what you agreed).

Then help them with the [phone settings](DEPLOYMENT.md#part-5-set-up-each-phone).

## Change who is alerted

Edit `CONTACTS_JSON`, keeping everything on one line:

```json
[{"name":"Alex","phone":"+12025550101"},{"name":"Sam","phone":"+12025550102","sms":false}]
```

Here Alex gets a text and a call, and Sam only a call. `"call":false` does the opposite.

| Where it runs | How to apply it |
|---|---|
| DigitalOcean | Your app → **Settings** → the component → **Environment Variables** → **Edit** → **Save**. It restarts by itself. |
| At home | Edit `.env`, then run `docker compose up -d`. |

Check that the log says `CONFIG CHECK — all required settings present`, warn everyone, and send a test. A missing comma or quote stops **all** alerts, and the check tells you so.

**Every contact is alerted by every alarm.** To alert different people for different alarms, set up the app a second time with its own contacts and its own webhook secret, and point those alarms at it.

## Change the message or the call

| I want... | Setting |
|---|---|
| other words in the text | `ALERT_MESSAGE=Alarm at the shop: {alarm}. Call 911 if you see an intruder.` |
| other words in the call | `CALL_MESSAGE=Alarm at the shop. {alarm}.` |
| another voice or language | `CALL_VOICE`, with one of [Twilio's voices](https://www.twilio.com/docs/voice/twiml/say/text-speech). Write the message in that language. |
| everybody who answers to talk to each other | `CALL_MODE=bridge`, and `CALL_TIME_LIMIT_SECONDS=600` to limit the cost |
| only ringing, no voice | `CALL_MODE=pager` |

`{alarm}` becomes the name after `?a=` in UniFi. Keep texts under 160 characters and without emoji: longer ones cost more. [All settings](CONFIGURATION.md)

## Examples

| Situation | What to set |
|---|---|
| **Panic button** | UniFi schedule **Always**. Address `/alert?a=Panic-button`. |
| **A button with several functions that all mean "help"** | Give all of them the same name after `?a=`. |
| **Smoke or water sensor** | Schedule **Always**. A clear name, such as `Smoke-kitchen`. |
| **Door at night** | A custom schedule in UniFi. The app itself has no schedule. |
| **Pressing again must always alert** | `REALERT_COOLDOWN_SECONDS=30`, or `URGENT_REPRESS_COUNT=3` so that the third extra press gets through. |
| **Two homes** | Both can use one app. Put the place in the name: `Cabin-door`. |

Avoid motion or person detection as a trigger, unless it is limited to hours when nobody should be there. People stop reacting to an alarm that is usually nothing.

If your version of Protect has arming, such as **Away** and **Night**, check that a panic button and smoke alarms also work when it is disarmed. Test this with the real sensor.

## Pause it

Before building work or a sensor test, switch off that alarm in UniFi's **Alarm Manager**. The other alarms keep working. Set yourself a reminder to switch it on again, and then trigger it once.

Do not pause by stopping the app: that silences every alarm.

## Read the log

DigitalOcean: your app → **Runtime Logs**. At home: `docker compose logs`.

| Line | Meaning |
|---|---|
| `CONFIG CHECK — all required settings present.` | It is ready. |
| `ALERT handled { sms: 2, calls: 2, failed: 0 }` | Twilio accepted two texts and two calls. |
| `alarm "Front-door" suppressed (cooldown)` | A repeat within two minutes. Nothing was sent. |
| `ignored: alarm "Garage" is not in ALARM_ALLOWLIST` | You limited the alarms, and this one is not on the list. |
| `delivery failed: sms to contact 2, code 21610` | It did not work for the second person in your list. The reason follows. |
| `ALERT FAILED — nobody was notified` | **Act on this now.** See [Troubleshooting](TROUBLESHOOTING.md). |
| `unauthorized /alert attempt` | Someone used a wrong secret. If it happens whenever your alarm fires, UniFi has the wrong one. |
| `unexpected error` | A fault in the app. It finishes the alerts that are going out, and restarts itself if it has to. Send a test afterwards. |

Names and phone numbers never appear in the log.

## Regular checks

| When | What |
|---|---|
| Every day | The "self-test OK" text arrives. |
| Every month | Trigger the real alarm, with one phone on silent. |
| Every month | Look at the sensor batteries in UniFi and at your Twilio balance. |
| Every 3 months | [Get security fixes](DEPLOYMENT.md#updating-undoing-changing-secrets). |
| After any change | Test the real alarm. New phones need the phone settings again. |
