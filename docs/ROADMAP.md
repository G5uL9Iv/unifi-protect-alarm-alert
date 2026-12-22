# Roadmap

**Nobody is working on these.** The project is not maintained, so this is a list of ideas for anyone who makes their own version. The order of importance has been: easy to share, secure, reliable, cheap. Size: **S** an evening, **M** a few days, **L** more.

## Good first tasks

- **A practice mode (S).** `DRY_RUN=true` does everything except contact Twilio.
- **A photo or short clip of an alert arriving (S)** for the README.
- **Your host's setup steps (S)** in [docs/HOSTING.md](HOSTING.md), once you have really run it there.
- **A `/status` page (S)** behind the token: version, configuration check, number of contacts. No private data.

## Reliability

- **A second, independent channel (M).** Pushover or ntfy. See [Other messaging services](MESSAGING-OPTIONS.md). Probably the most useful addition.
- **Escalation (L).** If nobody acknowledges, call again or call someone else.
- **"Press 1 to join" in bridge mode (M).** Keeps voicemail out of the conference.
- **Self-test by phone call (S).** Today it only sends a text.
- **An alert number in the logs (S).** One short code on every log line of an alert, with times, so an alert can be followed from the press to Twilio's delivery report.
- **Notice a missing self-test (M).** Today a person has to notice that the daily text did not arrive.
- **Log whether a call was answered (S).** Ask Twilio for the `answered` event as well as `completed`. Today the log only shows how a call ended.
- **Try once more when someone keeps pressing (S).** Today, a press that arrives while an earlier one is still being sent counts as a repeat, even if the earlier one then fails.
- **Warn about landlines when the app starts (M).** Twilio's Lookup can tell that a number cannot receive texts. Today this only shows as error 30006 when an alarm fires.
- **A limit on requests that carry the right token (S).** The cooldown limits alerts, not requests. A faulty sender could still keep the app busy.
- **Call before texting (S).** An optional setting for people who care most about the ring. Today the texts are submitted first, without waiting for them.

## Easier to set up

- **A "Deploy to DigitalOcean" button (S).** Needs a public repository and a `.do/deploy.template.yaml`.
- **A ready-made container image (M),** so nobody has to build it.
- **Cloudflare Workers version (L).** See [Hosting](HOSTING.md#could-it-run-on-cloudflare-workers).

## Providers

- **SignalWire or Telnyx in place of Twilio (M).**

## Maintenance

- **Node 26** gets security fixes until April 30, 2029. Move to a newer long-term version before then (`Dockerfile` and `.github/workflows/test.yml`).

## Decided against

| Idea | Why |
|---|---|
| Refusing alarms that have no name | Would turn a small mistake into a missed alarm. |
| Several copies with a shared database | More to break than it protects. UniFi's own notifications are the backup. |
| VoIP.ms for calls | Needs a separate phone server. |
| Free hosting that sleeps, such as DigitalOcean Functions | The first alarm would be delayed or lost while it wakes up. |
| A password on Twilio's delivery reports, on top of the signature | The signature check already proves where a report comes from. |
| Paid caller-name and spam-label services | Meant for calling strangers. Your contacts have saved the number. |
