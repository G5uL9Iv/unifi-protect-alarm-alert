# Where to run it

The app is one standard container. Any host works if it meets these four needs:

| Need | Why |
|---|---|
| **Never sleeps** | A host that has to wake up delays or loses the first alarm, which is the one that matters. |
| **Exactly one copy** | Recent alerts are remembered in memory. Two copies would both call. |
| **UniFi can reach it** | Over HTTPS from the internet, or over your own network. |
| **Keeps secrets** | Twilio keys and phone numbers must not be in the repository. |

If the app restarts, it forgets recent alerts. The result is at worst one extra alert, never a missed one.

## Comparison

Hosting prices checked December 2026. Twilio costs the same everywhere.

| Host | Cost | Changes needed | Notes |
|---|---|---|---|
| **DigitalOcean App Platform** | $5/month | none | The [deployment guide](DEPLOYMENT.md) uses this. HTTPS included. |
| **Your own hardware** | $0 plus power | none | NAS, mini PC, Raspberry Pi. See [Run it at home](DEPLOY-AT-HOME.md). |
| **Render**, paid | $7/month | none | The free plan sleeps. Do not use it for alarms. |
| **Fly.io** | about $2 to $4/month | its own settings file | By default it runs two copies and lets them sleep. Turn both off. |
| **Google Cloud Run** | not priced | none | Needs minimum 1 and maximum 1 instance. Can briefly run two during a deployment. |
| **Cloudflare Workers** | $0 to $5/month | small rewrite | See below. |
| **Twilio Functions** | usually $0 | rewrite | 10-second limit, and needs outside storage for recent alerts. |

Only DigitalOcean has been used in production. "None" for the others is based on their documentation.

## At home

[Run it at home](DEPLOY-AT-HOME.md) has the full steps.

## On another host

1. Let the host build the `Dockerfile`, and set the port to `8080`. Many hosts set `PORT` themselves, which works too.
2. Set the number of copies to exactly 1, and switch off sleeping and automatic scaling.
3. Use `/health` for the health check.
4. Give the app at least **40 seconds** to stop. It needs up to 30 to finish an alert.
5. Enter the [settings](CONFIGURATION.md) as secrets. Set `PUBLIC_BASE_URL` to the app's `https` address.
6. Continue with [Part 4](DEPLOYMENT.md#part-4-unifi) of the deployment guide.

## Could it run on Cloudflare Workers?

Yes, with work. In a local test the app ran in Cloudflare's runtime behind a three-line wrapper. Two things would have to change before relying on it:

1. **Recent alerts** would move to a Durable Object, since Cloudflare does not promise that two requests reach the same copy.
2. **Sending** would be registered with `waitUntil`, so it finishes if UniFi disconnects.

It was not deployed, and the free plan's 10 ms of processor time per request was not measured. The gain is up to $5 a month, at the price of a second version to maintain. It is on the [roadmap](ROADMAP.md) if someone wants to build it.

## Sources

[DigitalOcean pricing](https://docs.digitalocean.com/products/app-platform/details/pricing/) ·
[Render sleep behavior](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts) ·
[Fly.io availability](https://docs.fly.io/apps/app-availability) ·
[Cloud Run instances](https://docs.cloud.google.com/run/docs/configuring/max-instances-limits) ·
[Workers limits](https://developers.cloudflare.com/workers/platform/limits/) ·
[Durable Objects](https://developers.cloudflare.com/durable-objects/reference/in-memory-state/) ·
[Twilio Functions limits](https://www.twilio.com/docs/serverless/api)
