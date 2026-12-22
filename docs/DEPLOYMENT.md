# Deployment guide: DigitalOcean

From nothing to a ringing phone, using Twilio, DigitalOcean and UniFi Protect. You copy values into web forms and run a few commands. No programming.

**Time:** about 45 minutes of work, plus up to 7 business days waiting for Twilio's approval. US texting can take longer.

**Cost:** about $5 a month for DigitalOcean and about $1.15 (local) or $2.15 (toll-free) a month for a Twilio number, plus a few cents per alert. US texting has extra fees (Part 1, step 5).

> [!IMPORTANT]
> **This project is not maintained.** The steps were checked in December 2026. Menus, prices and rules at Twilio, DigitalOcean and UniFi change, and nobody may update this guide. Plan to [look after your copy yourself](#updating-undoing-changing-secrets).

> [!WARNING]
> **This does not contact emergency services.** Use it in addition to proper alarms, never instead of them.

- [Part 1: Twilio](#part-1-twilio)
- [Part 2: Your copy of the code](#part-2-your-copy-of-the-code)
- [Part 3: DigitalOcean](#part-3-digitalocean)
- [Part 4: UniFi](#part-4-unifi)
- [Part 5: Set up each phone](#part-5-set-up-each-phone)
- [Part 6: Test it](#part-6-test-it)
- [Part 7: Keep it working](#part-7-keep-it-working)
- [Updating, undoing, changing secrets](#updating-undoing-changing-secrets)

**Prefer your own computer?** Do Part 1, then follow [Run it at home](DEPLOY-AT-HOME.md). It sends you back here for Parts 4 to 7.

### What you need

- A UniFi console with **Protect**, and a sensor, button or camera on it
- A credit card, a photo ID and a mobile phone, for Twilio
- Accounts at Twilio, GitHub and DigitalOcean (you create them along the way)
- A password manager. You will collect keys, and some are shown only once.

---

## Part 1: Twilio

Twilio sends the texts and places the calls.

**1. Create an account** at [twilio.com](https://www.twilio.com/try-twilio) and **upgrade it to paid** by adding about $20. A trial account can only reach numbers you have verified. Turn on two-factor login.

**2. Get your Primary Compliance Profile approved.** Do this first, because it takes longest. Since August 3, 2026, Twilio [requires it for calls to US and Canadian numbers](https://help.twilio.com/articles/42720101060379).

1. In the Twilio Console, open **Communications → Trust Hub → Profiles** and select **Get started**.
2. Choose the type:
   - **Individual Profile** for a private person in the US or Canada. Have your **photo ID** ready. You also take a selfie.
   - **Business Profile** if you have a registered business. Outside the US and Canada, Twilio requires this type to call US or Canadian numbers.
3. Fill in everything exactly as it appears on your ID or registration, and submit.
4. Wait until the status is **Approved**. This often takes a few days. Twilio says to allow up to 7 business days.

**3. Buy a phone number** that can do both **Voice** and **SMS**. Read step 5 first if you will text US phones. 📝 *Write down the number, as `+` and country code: `+12025550199`.*

**4. Create an API key.** In the Console, open **Settings → Account settings → API keys & auth tokens → Create API key**. (Older Console: **Admin → Account management → API keys & tokens**.) Choose the type **Standard**. A [**Restricted** key](https://www.twilio.com/docs/iam/api-keys/restricted-api-keys) that may only create messages and calls is safer still, if you are comfortable setting permissions.

📝 *Write down all four:*

| Value | Starts with | Used for |
|---|---|---|
| Account SID | `AC` | Identifies your account |
| API key SID | `SK` | Sending |
| API key secret | | Sending. **Shown only once.** |
| Auth Token | | Checking delivery reports. Never used to send. |

**5. Register for texting, if you text US phones.** US carriers block texts from unregistered numbers. Calls are not affected by this step.

| Your situation | Choose |
|---|---|
| In the US or Canada, **no** business tax number | A **local** number with [A2P 10DLC Sole Proprietor](https://help.twilio.com/articles/9550596959643). About $4.50 plus $15 once, and $2 a month. Needs a US or Canadian address and mobile number. |
| You have a business number (such as an EIN) | A **toll-free** number with [toll-free verification](https://help.twilio.com/articles/5377174717595), or standard A2P 10DLC. Toll-free also asks for a website with a privacy policy and terms ([checklist](https://help.twilio.com/articles/13264118705051)). |
| Outside the US and Canada, texting your own country | Check [Twilio's rules for your country](https://www.twilio.com/en-us/guidelines/sms). |

For the Sole Proprietor route, open **Communications → Phone numbers & senders → Buy and manage**, find your number and select **Complete A2P registration**. The checklist takes you through a messaging service (create a new one), the brand and the campaign. Twilio sends a code to your mobile phone to confirm the brand. You do not need to enter the messaging service in this app.

The campaign form asks how people agreed to get your texts. Describe what really happens, for example: *"I ask each person in person. They agree verbally and give me their number."* For the description, say what it really is, for example: *"Personal safety alerts. Texts two people who have agreed to receive them when an alarm sensor at my property is triggered."*

**6. Limit the damage if a key ever leaks.**

- **Geo Permissions**, for both Voice and Messaging: allow only the countries you use.
- **Usage triggers**: get an email at an amount you would never normally reach, such as $10 a month. This warns you. It does not stop spending.
- **Auto-recharge or a low-balance alert**, so the account never runs empty.

---

## Part 2: Your copy of the code

DigitalOcean builds the app from a GitHub repository that you control.

1. Create a [GitHub](https://github.com) account if you need one, with two-factor login.
2. Open this project's page and click **Fork**.

Your fork contains no secrets, and none should ever be added. Your keys go into DigitalOcean only.

> [!IMPORTANT]
> Whoever can push to this repository can run code next to your Twilio keys. Do not give others write access.

---

## Part 3: DigitalOcean

**1. Create the webhook secret.** This is the password UniFi sends with each alarm.

```bash
openssl rand -hex 32
```

No `openssl`, as on Windows? Use your password manager to generate 64 letters and numbers. 📝 *Write it down.*

**2. Create the app.** Choose one way.

<details open>
<summary><b>In the browser</b></summary>

1. In [DigitalOcean](https://cloud.digitalocean.com/apps), choose **Create → App Platform**.
2. Choose **GitHub**, and give access to **only** your fork.
3. Pick the repository and the `main` branch, then **Next**. DigitalOcean finds the `Dockerfile` by itself.
4. In the resource settings, select **Edit** next to each of these:

   | Setting | Value |
   |---|---|
   | Instance size | the smallest, 512 MB, $5 a month |
   | Containers | **1** |
   | Public HTTP port | `8080` |
   | Environment variables | everything from step 3 below |

5. Choose a region near you, check the summary, and select **Create App**.

You can also create the app first and enter the settings afterwards. Until they are complete, no alert can go out.

Once the app exists, open **Settings** → your component → **Health Checks** → **Edit**. Choose **HTTP**, port `8080` and, if it asks for a path, `/health`. A new version then only goes live once it really answers.

</details>

<details>
<summary><b>With the command line</b></summary>

1. Install [`doctl`](https://docs.digitalocean.com/reference/doctl/how-to/install/). Create an API token with an expiry date and only the App Platform permissions it needs, then run `doctl auth init`.
2. In DigitalOcean, connect your GitHub account once (**Create App → GitHub**), so it can read your fork.
3. In `.do/app.yaml`, put your GitHub name in `repo:` and choose a `region:` near you.
4. Run:

   ```bash
   doctl apps create --spec .do/app.yaml
   ```

5. Add the settings from step 3 below.

> [!CAUTION]
> Use `.do/app.yaml` to **create** the app, never to update it. Updating with it erases the secrets you entered. See the note at the top of the file.

</details>

**3. Enter your settings.** In an existing app they are under **Settings** → your component (named `web` if you used the command line) → **Environment Variables** → **Edit**. Do not use the app-level ones: if a name exists in both places, the component's value wins, which is confusing later.

For each one, tick **Encrypt** and choose the scope **Run time**, so it is never visible during the build.

| Name | Value |
|---|---|
| `WEBHOOK_SECRET` | from step 1 |
| `TWILIO_ACCOUNT_SID` | `AC...` |
| `TWILIO_API_KEY_SID` | `SK...` |
| `TWILIO_API_KEY_SECRET` | the key's secret |
| `TWILIO_AUTH_TOKEN` | the Auth Token |
| `TWILIO_SMS_FROM` | your Twilio number |
| `CONTACTS_JSON` | **only yourself for now:** `[{"name":"Me","phone":"+1..."}]` |
| `HEARTBEAT_TO` | your own mobile number |

If you created the app in the browser, also add these. They do not need encrypting.

| Name | Value |
|---|---|
| `PUBLIC_BASE_URL` | `${APP_URL}` exactly like that; DigitalOcean fills it in |
| `ALERT_MESSAGE` | `EMERGENCY: {alarm} was triggered. Please respond now.` |
| `CALL_MESSAGE` | `Emergency alert. {alarm} was triggered. Please respond now.` |

If you use a Twilio Messaging Service, add `TWILIO_MESSAGING_SERVICE_SID` too, and keep `TWILIO_SMS_FROM` for the calls.

**4. Check it.** Save, wait a few minutes for the deployment, and open **Runtime Logs**. You want:

```
CONFIG CHECK — all required settings present.
```

Any line starting with `x` says what to fix. Then open `https://YOUR-APP.ondigitalocean.app/health` in a browser. It should show `"status":"ok"`.

**5. Secure the account.** Turn on two-factor login in DigitalOcean. Anyone in that account can change your app.

---

## Part 4: UniFi

In UniFi Protect, open **Alarm Manager**. For each alarm that should text and call:

1. Select **Create Alarm**, or edit an existing one.
2. Choose the **Trigger**: the button, sensor or detection. Set the schedule to **Always**, unless the alarm should only work at certain hours.
3. Choose the **Scope**: which devices it applies to.
4. Under **Action**, keep UniFi's own notification switched on as a second path, and add **Webhook → Custom Webhook**.
5. **Delivery URL:** `https://YOUR-APP.ondigitalocean.app/alert?a=Front-door`

   The name after `?a=` is what people will read and hear. Give every alarm its own. **Do not use spaces:** a web address with a space can be refused, and that alarm would be lost.
6. Open **Advanced Settings**, keep **GET**, and add a custom header:

   | Name | Value |
   |---|---|
   | `X-Webhook-Token` | your webhook secret |

7. Leave **Ignore Repeated Actions** off. This app already handles repeats.
8. Save.

Menu names can differ slightly between UniFi versions.

**Why a header?** Addresses end up in logs and screenshots. Headers do not. `?token=` in the address also works, but only use it if you cannot set a header.

**A button with several functions?** If each function is a separate alarm but they all mean "help", give them the same name after `?a=`. They then count as one alarm.

**Want only certain alarms to get through?** Add `ALARM_ALLOWLIST=Front-door,Smoke` in DigitalOcean. Any other name is then ignored.

---

## Part 5: Set up each phone

**Do not skip this.** A phone on silent will not ring for an unknown number. On **every** contact's phone, save your Twilio number as a contact named, for example, "HOME ALARM". Then:

**iPhone:** open the contact → **Edit** → **Ringtone** → turn on **Emergency Bypass**. Do the same under **Text Tone**.

**Android:** star the contact. Then in **Settings → Do Not Disturb → Calls**, allow **starred contacts**. Menu names differ between brands.

**Tell everyone never to reply STOP.** The carrier would then block all future texts to them. Texting START undoes it.

---

## Part 6: Test it

1. **Press or trigger the real alarm.** You should get a text, then a call that speaks.
2. **Put your phone on silent and do it again** after two minutes. (Sooner, and the app treats it as a repeat.) It must still ring.
3. **Now add the other people** to `CONTACTS_JSON`, warn them, and test once more.

You can also test without the sensor. This sends a real alert. (In Windows PowerShell, type `curl.exe` instead of `curl`.)

```bash
curl -H "X-Webhook-Token: YOUR_WEBHOOK_SECRET" "https://YOUR-APP.ondigitalocean.app/alert?a=Test"
```

Not working? See [Troubleshooting](TROUBLESHOOTING.md).

**You are done when all of these are true:**

- [ ] The log says `CONFIG CHECK — all required settings present.`
- [ ] The real sensor or button causes a text **and** a call
- [ ] The text and the call name the right alarm
- [ ] It rings on every contact's phone while the phone is on silent
- [ ] Every contact knows what to do, and never to reply STOP
- [ ] The daily self-test text arrives (Part 7)

[Using it](USING-IT.md) explains what to agree with your contacts, and how to change people and messages later.

---

## Part 7: Keep it working

An alarm that fails silently is worse than none. Set up both:

**A daily self-test text.** On a Linux computer or Mac that is always on, run `crontab -e` and add this line. It asks for the text every day at 9:00.

```
0 9 * * * curl -fsS -m 30 -X POST -H "X-Webhook-Token: YOUR_WEBHOOK_SECRET" https://YOUR-APP.ondigitalocean.app/heartbeat
```

No such computer? App Platform has [scheduled jobs](https://docs.digitalocean.com/products/app-platform/how-to/manage-jobs/), which keep the secret inside DigitalOcean and are billed while they run. This project has not tested that route.

Think twice before giving the secret to a free online scheduler: whoever holds it can send alerts and spend your Twilio balance. [cron-job.org](https://cron-job.org), for one, [asks users not to send secrets](https://cron-job.org/en/tos/) and [does not check certificates](https://cron-job.org/en/faq/).

You get a "self-test OK" text every day. **The day it does not arrive, something is broken:** an empty Twilio balance, an expired key, a stopped app, or the computer that runs the schedule.

**An uptime check.** Point a free monitor such as [UptimeRobot](https://uptimerobot.com) at `/health`.

The self-test checks texting, not calling. **Once a month, trigger the real alarm.** Do it as well after any change to UniFi, Twilio or the app.

---

## Updating, undoing, changing secrets

**Keep it up to date yourself.** This project is not maintained, so do not wait for a new version. Put these in your calendar:

| How often | What to do |
|---|---|
| Every 3 months | In DigitalOcean, open the **Actions** menu → **Deploy**. This rebuilds the app with the latest security fixes for Node.js and the system underneath. Then run the self-test and trigger one real alarm. |
| Every 3 months | Look at [Twilio's changelog](https://www.twilio.com/en-us/changelog) and your email from Twilio for new registration rules. These have stopped messages before. |
| When GitHub warns you | In your fork, go to **Settings → Advanced Security** and turn on **Dependabot alerts** and **Dependabot security updates**. GitHub then tells you about vulnerabilities and prepares the fix as a pull request. In the **Actions** tab, enable workflows so that the tests run on it. Merge it when they pass, then test. |
| Before April 30, 2029 | Node.js 26 stops getting fixes. Change the version in the `Dockerfile` to the newest long-term one, and test. |

If a new version does appear here, your fork's GitHub page offers **Sync fork**. With automatic deployment on, that goes live at once, so read [CHANGELOG.md](../CHANGELOG.md) first and test afterwards. A new version only takes over if it starts correctly.

**Undo.** In DigitalOcean, open **Activity**, and choose **Rollback** next to the last good deployment. Under **More options**, clear **Automatically Deploy Code Changes**, so the bad version does not come straight back. Settings go back to that deployment too, so check them afterwards.

**Change a secret** if it may have leaked, or when someone with access leaves:

| Secret | How |
|---|---|
| Webhook secret | Make a new one. Change it in DigitalOcean, then in every UniFi alarm and in the scheduler. **Alarms fail in between**, so do it in one go and test. |
| Twilio API key | Create a new key, enter both values in DigitalOcean, test, **then** delete the old key. |
| Twilio Auth Token | Create a secondary token, enter it in DigitalOcean, then promote it in Twilio straight away. Alerts are not affected, but delivery reports are refused until you promote it. |

**Who can see phone numbers?** You in DigitalOcean's settings, and Twilio, which has to dial them. The app never writes them to its logs.
