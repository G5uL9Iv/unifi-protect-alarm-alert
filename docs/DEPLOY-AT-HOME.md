# Run it at home

Run the app on a computer in your own network: a mini PC, a NAS, a Raspberry Pi or a home server. It costs nothing extra, and UniFi reaches it without anything being open to the internet.

**Time:** about 30 minutes, once Twilio has approved you.

> [!WARNING]
> **This does not contact emergency services.** Use it in addition to proper alarms, never instead of them.

**Is home the right place?** If your power or internet is down, UniFi cannot reach a cloud host either. What you take on is the computer itself: it must always be on, and nobody but you notices when it breaks. If you would rather not look after one, use the [DigitalOcean guide](DEPLOYMENT.md).

## What you need

- A computer that is **always on** and never sleeps, on the same network as your UniFi console
- [Docker](https://docs.docker.com/get-started/get-docker/) with Docker Compose on it (included in current versions)
- A finished [Part 1: Twilio](DEPLOYMENT.md#part-1-twilio) from the deployment guide

If you have a battery backup, connect the computer, the UniFi console, the network equipment and the modem to it.

## 1. Give the computer a fixed address

UniFi must always find the app at the same address. In UniFi Network, open the list of **clients**, select the computer, open its **Settings**, and turn on the fixed IP address. Write the address down, for example `192.168.1.50`.

## 2. Download the app

On that computer:

```bash
git clone ADDRESS-FROM-THE-GREEN-CODE-BUTTON unifi-protect-alarm-alert
cd unifi-protect-alarm-alert
```

No `git`? Use **Code → Download ZIP** on this project's page, unpack it, and open a terminal in that folder.

## 3. Enter your settings

```bash
cp .env.example .env
chmod 600 .env                # only you can read it (not needed on Windows)
openssl rand -hex 32          # prints a random webhook secret
```

Open `.env` in a text editor and fill in:

| Setting | Value |
|---|---|
| `WEBHOOK_SECRET` | the random text you just made |
| `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET` | from Twilio |
| `TWILIO_SMS_FROM` | your Twilio number |
| `CONTACTS_JSON` | **only yourself for now**, all on one line |
| `HEARTBEAT_TO` | your own mobile number |

Leave `PUBLIC_BASE_URL` and `TWILIO_AUTH_TOKEN` empty. Twilio cannot reach an app inside your network, so failed deliveries will not appear in the app's log. You can see them in the Twilio Console instead.

Do not put quotes around values, and do not use `$` or `#` in them. This file holds your secrets: do not share it or upload it anywhere.

## 4. Start it

```bash
docker compose up -d --build
docker compose logs
```

You want to see:

```
CONFIG CHECK — all required settings present.
```

A line starting with `x` says what to fix. Change `.env`, then run `docker compose up -d` again.

## 5. Test it

From **another** computer on your network, open `http://192.168.1.50:8080/health` in a browser, using your own address. It should show `"status":"ok"`. If it does not, the computer's firewall probably blocks port 8080.

Then send yourself a real alert:

```bash
curl -H "X-Webhook-Token: YOUR_WEBHOOK_SECRET" "http://192.168.1.50:8080/alert?a=Test"
```

You should get a text and a call. In Windows PowerShell, type `curl.exe` instead of `curl`.

## 6. Connect UniFi and the phones

Continue with [Part 4: UniFi](DEPLOYMENT.md#part-4-unifi) of the deployment guide, using this address:

```
http://192.168.1.50:8080/alert?a=Front-door
```

Then do [Part 5](DEPLOYMENT.md#part-5-set-up-each-phone) and [Part 6](DEPLOYMENT.md#part-6-test-it). Do not skip Part 5: without it, a phone on silent stays silent.

> [!IMPORTANT]
> `http` is not encrypted, so use it only inside a network you trust. **Do not forward port 8080 to the internet.** To reach the app from outside, put an HTTPS proxy such as [Caddy](https://caddyserver.com/docs/quick-starts/reverse-proxy) in front of it, or use a VPN.

## 7. Get a daily self-test text

On Linux, run `crontab -e` and add this line. It asks for a "self-test OK" text every day at 9:00.

```
0 9 * * * curl -fsS -X POST -H "X-Webhook-Token: YOUR_WEBHOOK_SECRET" http://localhost:8080/heartbeat
```

On a NAS or Windows, use its own task scheduler for the same command.

**The day the text does not arrive, something is broken.** That covers the computer, Docker, your internet and Twilio at once. It does not test the call or the UniFi side, so trigger the real alarm once a month.

## Looking after it

| To do this | Run this in the app's folder |
|---|---|
| See what happened | `docker compose logs --since 24h` |
| Apply a changed `.env` | `docker compose up -d` |
| Stop it | `docker compose down` |
| Get security fixes (every 3 months) | `docker compose build --pull` and then `docker compose up -d` |
| Get a newer version of the app | `git pull`, then the two commands above |

After every change, run the self-test and trigger one real alarm. Also install your computer's own updates, and restart it once to check that the app comes back by itself.

This project is not maintained. The table under [Keep it up to date](DEPLOYMENT.md#updating-undoing-changing-secrets) shows what else to watch.

**Moving to another computer?** Copy the folder including `.env`, start it there, change the address in every UniFi alarm, and stop the old one. Never run both.
