# Changelog

Versions follow [Semantic Versioning](https://semver.org/).

## 1.1.0 (2026-12-22)

### Fixed: alarms that could be lost

- A Twilio number written with spaces or dashes, such as `+1 202 555 0199`, was passed to Twilio as it was, although Twilio asks for the plain form. A refused sender means nobody is reached. It is now tidied like the contacts' numbers. The startup check points out a sender it cannot read, and refuses the example number.
- A request sent through a proxy, with the whole address in its first line, got `404` instead of alerting.
- A request without a `Host` header was refused before the app saw it.
- An unexpected error elsewhere in the app could stop it while an alert was going out. It is now logged, by name only, and the app keeps running.

### Added

- `/panic` does the same as `/alert`. Alarms that were set up with that address before the first public release keep working.
- The first log line shows the version.
- A `Release` workflow: pushing a tag such as `v1.1.0` checks that the tag, `package.json` and this file agree, runs the tests, and publishes this entry as a GitHub release. The tests also check that the version is the same everywhere.

### Changed

- When told to stop, the app no longer waits up to 5 extra seconds for a caller that keeps its connection open.
- The container test also checks that the example settings file is read correctly.
- Roadmap: more ideas carried over from earlier notes.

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
