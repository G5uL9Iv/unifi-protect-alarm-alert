# Other messaging services

**Today the app only uses Twilio.** This page is for anyone who wants to replace Twilio or add a second channel. Nothing below is built yet. Checked December 2026; confirm prices and rules before you start.

## What matters for an alarm

1. **Does it ring?** A push notification or chat message is easy to sleep through.
2. **Does it fail separately?** A second channel helps most when it shares nothing with Twilio.
3. **Can the app do it with one web request?** That keeps the app small and free of extra dependencies.

## Best first addition: Pushover or ntfy

Push does not depend on a phone carrier, SMS registration or Twilio's balance, so it covers exactly the failures that would stop today's alerts.

| Service | Rings? | Good to know |
|---|---|---|
| **[Pushover](https://pushover.net/api/receipts)** | Repeats an alert sound until someone acknowledges | "Emergency" priority keeps notifying until acknowledged or expired, and can tell the app who acknowledged. That is also the simplest route to escalation. |
| **[ntfy](https://docs.ntfy.sh/publish/)** | Push; phone calls on paid plans | Open source, can be self-hosted. Its calls also go through Twilio, so they are not a separate path. |

## Replacing Twilio: text and voice

| Service | Fit | Good to know |
|---|---|---|
| **[SignalWire](https://signalwire.com/docs/compatibility-api)** | Closest | Describes its Compatibility API as a drop-in replacement for Twilio's. |
| **[Telnyx](https://developers.telnyx.com/docs/voice/programmable-voice/texml-twiml-compatibility)** | Close | Its TeXML accepts Twilio's `<Say>`, `<Dial>` and `<Conference>`. Texts use its own API. |
| **[Vonage](https://developer.vonage.com/en/voice/voice-api/overview)** | Moderate | Own call format. One Messages API covers SMS, WhatsApp, Viber and RCS. |
| **[Plivo](https://plivo.com/docs/voice/api/calls)** | Moderate | Fetches the call script from an address you host, so the app needs one more address. |
| **[AWS End User Messaging](https://docs.aws.amazon.com/end-user-messaging/latest/userguide/nx-voice-send-outbound.html)** | Moderate | One request speaks a message to a number. No conference calls. Needs AWS request signing. |
| **VoIP.ms** | Poor | Has an SMS API, but no simple way to place a call that speaks. Needs a phone server such as Asterisk. |

US carrier registration for texting applies with every provider, not only Twilio.

## Chat and team channels

| Service | Good to know |
|---|---|
| **Telegram bot** | One request, free. Each person must message the bot first. |
| **Slack, Discord, Microsoft Teams** | One request to a webhook address. Good as a record, poor as an alarm. |
| **[WhatsApp through Twilio](https://www.twilio.com/docs/whatsapp)** | Same account and library. People must opt in, and the message must be a pre-approved template. |
| **Signal** | Private and free, but has no official API. The community tool needs its own phone number and permanent storage. |
| **Email** | Cheap and independent of phone networks. Slow to be noticed. |
| **PagerDuty** and similar | Adds on-call schedules and escalation. Suits a business. |

Avoid unofficial WhatsApp Web libraries. They break WhatsApp's terms and get numbers banned.

## How to build one

Keep Twilio working exactly as it is, and make the new channel optional.

1. In `src/twilio.mjs`, add the channel's jobs inside `notifyAll()`, next to `smsJobs` and `callJobs`. Use `fetch`, which is built into Node, so no dependency is needed.
2. Wrap each send with `send()` for retries, and return `{ ok, kind, contact, code }` like the others. Return the error **code** only: error text can contain phone numbers.
3. Give every request a time limit, and never make a text or call wait for it.
4. Count the new channel in the answer and in the "nobody was reached" check.
5. Add its settings to `checkConfig()` in `src/config-check.mjs`, [CONFIGURATION.md](CONFIGURATION.md) and `.env.example`.
6. Add tests with a fake: success, failure, and "the other channels still go out when this one fails".

To support several providers for the same job, first split today's Twilio code into two functions, `sendText(to, body)` and `placeCall(to, script)`, and let each provider supply both.
