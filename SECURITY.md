# Security

## This project is not maintained

Nobody is watching for security reports, and a fix may never come. If you run this app, you are responsible for [keeping it up to date](docs/DEPLOYMENT.md#updating-undoing-changing-secrets).

If you find a vulnerability:

1. Protect yourself first: fix it in your own copy, or stop the app.
2. Look through the **Issues** tab, then open an issue so that other people are warned. There is no private channel, because nobody is there to answer it. Leave out your own phone numbers, keys and app address.

A problem in Twilio's library or in Node.js should be reported to those projects.

## If a key leaked

Replace it first, investigate second. See ["Changing secrets"](docs/DEPLOYMENT.md#updating-undoing-changing-secrets). Deleting a key from a file does not help if it was ever committed: it stays in the history.

## What protects the app

| Risk | Protection |
|---|---|
| A stranger triggers alerts | A long secret, compared in constant time. No secret, or the published example, means everyone is refused. |
| A stranger fakes delivery reports | Twilio's signature is checked when `TWILIO_AUTH_TOKEN` and `PUBLIC_BASE_URL` are set. |
| Phone numbers leak | Logs and answers contain positions, counts and error codes only. |
| A Twilio key leaks | Sending uses an API key that can be revoked by itself. |
| Someone floods the app | The token is checked before the body is read. Sizes and times are limited. |
| Text is smuggled into a call or log | Call scripts are escaped, and control characters are removed. |
| The container is broken into | Unprivileged user, program files it cannot change, one dependency, exact versions installed. |

## What it cannot protect against

- **Anyone who has the webhook secret** can send alerts and self-tests, and so spend your Twilio balance. UniFi cannot sign its requests, so this secret is the only proof.
- Anyone with access to your DigitalOcean, GitHub or Twilio account controls the app.
- Anyone who can push to your deployed branch can run code beside your keys.
