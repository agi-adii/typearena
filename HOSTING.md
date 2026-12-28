# Putting TypeArena online

TypeArena runs in two parts:

- **Vercel** serves the website. This is the address you share.
- **Railway** runs the race server: races, scores, nicknames and certificates.

Both deploy from the GitHub repository and update themselves whenever you push to it.

## 1. Race server on Railway

1. Sign in at https://railway.com with GitHub.
2. Click **New Project**, choose the GitHub repo option, pick `typearena` and click **Deploy Now**.
   Railway finds the `Dockerfile` by itself.
3. Add storage: right-click the project canvas, create a **volume**, select the typearena service and
   set the mount path to `/data`. Without it, scores and certificates are lost at every update.
4. Open the service's **Settings**, find **Networking** and generate a domain. You get an address such
   as `typearena-production.up.railway.app`. Copy it.
5. Open `https://YOUR-RAILWAY-ADDRESS/api/health`. It should show `"ok":true`.

## 2. Website on Vercel

1. Sign in at https://vercel.com with GitHub and import the `typearena` repository.
2. Leave the build settings alone: `vercel.json` sets them. Keep the root directory as it is.
3. Check the race server address in the `buildCommand` line of `vercel.json`. If your Railway address
   is different, change it there, or add this environment variable on Vercel, which takes priority:

   | Name | Value |
   |---|---|
   | `VITE_SERVER_URL` | `https://YOUR-RAILWAY-ADDRESS` |

4. Deploy, then copy the website address, such as `typearena.vercel.app`.

The address is built into the pages, so redeploy on Vercel after changing the environment variable.

## 3. Tell the race server where the website is

In Railway, open the service's **Variables** and add:

| Name | Value |
|---|---|
| `PUBLIC_URL` | `https://YOUR-VERCEL-ADDRESS` |

Certificate QR codes use this address. If you move to your own domain, change it here. Codes on
certificates people already downloaded keep the old address, so keep that working too.

## 4. Check it

1. Open the website on your computer and on a phone using mobile data.
2. Pick a different nickname on each, create a room on one and join it from the other.
3. Finish the race, download a certificate and scan its QR code with the phone.

## Desktop app

In the app, open **Settings**, enter the Railway address under **Race server** and click
**Save and test**. To build an installer that already has it filled in:

```powershell
$env:VITE_SERVER_URL='https://YOUR-RAILWAY-ADDRESS'; npm run dist:win
```

## Good to know

- Railway starts you on a 30-day trial. When it ends the server stops: choose **Free** on Railway's Plans
  page and redeploy. The Free plan costs nothing and includes $5 of usage a month.
- On Railway's Free plan the server sleeps when idle. The website keeps retrying for about 15 seconds
  while it wakes, so the first visitor may wait a moment.
- Updating the race server restarts it, which ends any race in progress.
- Run only one copy of the race server. Rooms live in its memory, so two copies would split players.
- The leaderboard day and the daily passage follow Indian time. Change `TZ` in the `Dockerfile` or set
  a `TZ` variable on Railway.
- Your browser reports your keystrokes, and the server checks that they look human. That stops casual
  cheating, but a determined programmer could still fake a score.
- Scores on your own computer (`data/typearena.db`) are separate from the online ones.
