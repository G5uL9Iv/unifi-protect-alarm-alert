# Guide for AI assistants (and quick-start for developers)

Everything needed to work on this project without earlier context.

## What this is

A webhook service: UniFi Protect alarm in, Twilio SMS and phone calls out. Node.js ES modules, `node:http`, one runtime dependency (`twilio`). It is used as a safety aid, so the worst bug is **a real alarm that reaches nobody, silently**.

**Status: not maintained.** Updates are rare and nobody is waiting to review. Do not write documentation that promises support, replies or releases.

## Commands

```bash
npm ci          # install exact versions
npm test        # all tests; fake Twilio, sends nothing, needs no account
npm audit       # known vulnerabilities in dependencies
docker build -t unifi-protect-alarm-alert .
doctl apps spec validate .do/app.yaml --schema-only   # after editing the app spec
```

Never call `/alert` or `/heartbeat` on a running app to "check" something. They send real messages to real people.

## Where things are

| Need to change | Look in |
|---|---|
| Addresses, request bodies, shutdown | `src/server.mjs` |
| Token, allow-list, answers, self-test | `src/alarm.mjs` |
| Burst window and cooldown | `src/repeats.mjs` |
| Text message and call script | `src/messages.mjs` |
| Sending, retries, delivery reports, error explanations | `src/twilio.mjs` |
| Environment variables, contacts, phone numbers | `src/settings.mjs` |
| Startup check | `src/config-check.mjs` |
| How it runs at home, on DigitalOcean | `compose.yaml`, `.do/app.yaml` |
| Tests on every change, check on a version tag | `.github/workflows/test.yml`, `release.yml` |
| Every setting and default | `docs/CONFIGURATION.md` |
| Design, timing, limits | `docs/ARCHITECTURE.md` |
| Adding a messaging service | `docs/MESSAGING-OPTIONS.md` |
| Ideas not built yet | `docs/ROADMAP.md` |

## Rules

Read "Must stay true" in `docs/ARCHITECTURE.md` before changing anything in `src/` or `.do/app.yaml`. In short:

1. When in doubt, alert. Never add a check that fails by staying silent.
2. One instance only. `instance_count: 1` is not a performance setting.
3. No names, phone numbers or secrets in logs or responses. Log `safeCode(err)`, never `err.message`.
4. Send with the API key only. The Auth Token only checks signatures.
5. Escape everything that goes into TwiML with `xmlEscape()`. Pass caller-supplied text through `cleanText()` before logging it.
6. Every alert that `shouldAlert()` lets through must call `finish(reached)` exactly once. `finish(false)` cancels the cooldown and lets a waiting press take over.
7. No new dependency if a few lines of standard library will do.
8. No real phone numbers, keys, names or addresses anywhere in the repository, commit messages included. Use numbers from the `202-555-01xx` range.

## Finishing a change

- Make the smallest change that is correct.
- Add a test that fails without it. For a "still alerts" rule, assert that something was **sent**, not only the status code.
- Update every document that describes the behavior: `docs/CONFIGURATION.md`, `.env.example`, and `docs/USING-IT.md`, `docs/DEPLOYMENT.md`, `docs/DEPLOY-AT-HOME.md` or `README.md` if users see it.
- For anything users notice: raise the version in `package.json` and `package-lock.json`, and add an entry to `CHANGELOG.md`. `npm test` fails if the three disagree.
- A release is a tag named `v` plus that version, on `main`, for example `git tag v1.2.3 && git push origin v1.2.3`. `.github/workflows/release.yml` then checks the tag, runs the tests and publishes the CHANGELOG entry as a GitHub release.
- Check current Twilio, DigitalOcean and UniFi documentation instead of relying on memory. All three have changed rules that broke this project's docs before.
- Write for a reader who runs servers but does not program. Plain words, short sentences.

## Good to know

- `/panic` is a second name for `/alert`. Existing alarms use it, so keep it.
- Each alarm name has its own burst window and cooldown (`COOLDOWN_SCOPE=global` shares one).
- A raw space in the webhook URL never reaches `route()`: Node answers 400. `clientError` in `src/server.mjs` logs it.
- A repeat that arrives while its alert is still being sent is not answered until that alert ends (`src/repeats.mjs`). In tests, hold the fake Twilio's sends open to reproduce this.
- Every answer carries `Connection: close`. Do not add keep-alive: a reused idle connection is a way to lose an alarm.
- Never start the app with made-up credentials and then call `/alert` with the right token: it would contact Twilio. `/health` and a wrong token are safe.
- Wiring (secret, credentials, senders) is read once at import. Everything else is read when needed. Tests rely on this: set the wiring before importing anything from `src/`, and use `withEnv()` for the rest.
- Functions ending in `ForTest` exist only for tests.
- The Twilio SDK throws **immediately**, not as a rejected promise, when a required value is missing. `send()` handles this. Do not call `messages.create` outside it.
- UniFi's POST body can contain `alarm.thumbnail`, a base64 image of hundreds of kilobytes.
- Pushing to `main` may deploy straight to someone's live alarm. Work on a branch.
