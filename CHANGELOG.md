# Changelog

Versions follow [Semantic Versioning](https://semver.org/).

## 1.0.0 (2026-12-22)

First public release.

### Alerts

- Turns any UniFi Protect alarm into a text message and a phone call for each contact, through Twilio.
- The message and the call can name the alarm.
- Three kinds of call: speak the message, ring silently, or join everyone in one conference call.
- Repeats of the same alarm are combined. Different alarms never silence each other.
- An optional list limits which alarms may alert.

### Reliability

- Alerts when in doubt: with no alarm name, or a request that is too large, slow or damaged.
- Retries after a network failure or a Twilio outage. If nobody was reached, the next press tries again.
- One wrong contact never stops the others.
- Checks the settings at startup, and can send a daily self-test text.
- Lets an alert finish before the app stops.

### Privacy and security

- Protected by a secret token. Example secrets are refused.
- No names, phone numbers or secrets in logs or answers.
- Sends with a Twilio API key that can be revoked by itself, and checks the signature on delivery reports.
- Runs as an unprivileged user in a container.

### Documentation

- Step-by-step guides for DigitalOcean and for your own computer, and a guide for daily use.
- Pages on hosting, settings, troubleshooting, other messaging services and the inner workings, and a guide for AI assistants.
