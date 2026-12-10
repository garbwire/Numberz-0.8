# Putting Numberz online with GitHub + Railway (Windows guide)

Written Nov 27, 2026 (upload step updated Dec 1, 2026 for 1.0; "Site didn't change?" section added; start command and privacy page updated Dec 10, 2026 for 1.1) from Railway's and GitHub's current docs. Nothing here has been done for you yet:
no account, repo or deploy was created. Each step below is something **you** click.

## What you're setting up (in plain words)

- **GitHub** holds the game's files (the "repo").
- **Railway** watches that repo. Each time the files change it builds the game (`npm run build`, which makes a
  `dist` folder of plain web files) and then starts it (`npm start`, which serves that folder to visitors).
- **Your domain** (e.g. `play.yourdomain.com`) points at Railway, so people type your address to play.
- The game has no server-side data: each player's progress is saved in their own browser. Nobody needs an account.

The project is already Railway-ready:

| Piece | What it does |
|---|---|
| `package.json` → `"build": "tsc && vite build"` | Railway runs this to make the `dist` folder |
| `package.json` → `"start": "serve --listen $PORT dist"` | Railway runs this to serve the game; `$PORT` is the port number Railway hands the app. (Up to 1.0 this also had `--single`; 1.1 drops it so the privacy page can open, see the next row) |
| `public/serve.json` (copied to `dist/serve.json` by the build) | the rules `serve` reads: **/privacy** opens the privacy page, and any other unknown address shows the game (the job `--single` used to do) |
| `public/privacy.html` | the privacy statement, linked from the title screen and Settings. After deploying, check that `https://your-site/privacy` shows it |
| `package.json` → `"serve"` in `dependencies` | the small web-file server used by `npm start` |
| `package.json` → `"engines": { "node": "22.x" }` | tells Railway's builder (Railpack) to use Node 22 |
| `.gitignore` | keeps `node_modules` and `dist` out of git (they're rebuilt on Railway) |

## Step 1 — Make the GitHub repo and upload the files

1. Sign in at **github.com** (or create a free account if you don't have one).
2. Top-right **+** → **New repository**. Name it e.g. `numberz`. Public or Private both work with Railway.
   Leave "Add a README" **unticked** (the project has its own). Click **Create repository**.
3. On the new empty repo page, click the link **uploading an existing file**.
4. In File Explorer, open the unzipped `numberz-dev\app` folder. Select **everything inside it except**
   `node_modules` and `dist` if you have them (they're big and Railway rebuilds them). You should be selecting
   things like `src`, `public`, `scripts`, `tests`, `index.html`, `package.json`, `package-lock.json`,
   `tsconfig.json`, `.gitignore`, `README.md`, `DEPLOY-RAILWAY.md`.
   - **The four folders `src`, `tests`, `scripts` and `public` must be dragged in too**, not just the loose files.
     `src` is the game itself: without it the Railway build fails (that's why the first try failed). Easiest: press **Ctrl+A** in the `app` folder, then
     **Ctrl+click** `node_modules` and `dist` (if present) to unselect them, and drag the rest.
   - Important: the browser upload ignores `.gitignore`, so it's up to you not to drag `node_modules` in.
   - Tip: the files from a fresh unzip of `numberz-dev.zip` never contain `node_modules` or `dist`, so that's the easiest source.
   - If you don't see `.gitignore`, it's still fine — it just won't be uploaded. (In File Explorer: View → Show → Hidden items.)
5. Drag the selection onto the GitHub page (folders keep their structure). GitHub allows up to 100 files per
   upload and 25 MB per file through the browser; this project is about 50 files, all small.
   Wait until GitHub has listed every file (folders included) before committing.
6. Type a message such as `Numberz 1.1` and click **Commit changes**.
7. Check: the repo's main page should show `package.json` at the top level (not inside an `app` folder), **and the
   folders `public`, `scripts`, `src` and `tests`**. If a folder is missing, use **Add file → Upload files** and drag
   that folder in (Railway rebuilds by itself after the commit).
   If you uploaded the `app` folder itself by mistake, either redo it, or later set Railway's
   **Root Directory** to `/app` (Service → Settings).

**Updating later:** open the repo → **Add file → Upload files**, drag the changed files/folders in, commit.
Railway rebuilds on its own after each commit to the connected branch.

## Step 2 — Connect the repo in Railway

1. Sign in at **railway.com** → open your dashboard → **New Project** → **GitHub repo** (sometimes shown as
   "Deploy from GitHub repo").
2. If Railway asks, link your GitHub account and allow it to see the `numberz` repo (you can give access to just that repo).
3. Pick `numberz` → **Deploy Now**. Railway detects a Node/Vite project, installs, runs `npm run build`, then `npm start`.
   No variables are needed. Don't set a custom Start Command in Railway — `package.json` already has one.
4. When the deploy is green: click the service → **Settings** → **Networking / Public Networking** →
   **Generate Domain**. You get a free `something.up.railway.app` address — open it and the NUMBERZ title
   screen should appear. (If asked for a port, use the one shown in the deploy logs: `Accepting connections at http://localhost:XXXX`.)
5. If something fails: service → **Deployments** → the failed one → **Build Logs / Deploy Logs**.
   Railway's tip: scroll through the whole log, the real error is often not at the bottom.

## Site didn't change after an upload?

Work down this list; the first two fix it most of the time.

1. **Hard refresh.** Your browser may be showing the old copy it saved. Press **Ctrl+F5** (or **Ctrl+Shift+R**) on
   the game page, or open it in a private / incognito window. The title screen should say **Math Matrix // BUILD 1.1.1**.
2. **Check the version on GitHub.** Open your repo on github.com and click `package.json`. Near the top it should say
   `"version": "1.1.1"`. If it still says `1.1.0`, the new files never reached GitHub: upload again (Add file → Upload
   files), wait until every file is listed, then **Commit changes**. Also check the date next to `src` changed.
3. **Files at the top level, not in a subfolder.** The repo's main page must show `package.json`, `index.html` and
   the folders `public`, `scripts`, `src`, `tests` straight away. If you see an `app` (or `numberz-dev`) folder instead,
   the new files went into that folder and Railway is still building the old ones at the top. Fix: upload the
   **contents** of the `app` folder (not the folder itself) so they replace the top-level files, or set Railway's
   **Root Directory** to that folder (Service → Settings). Don't leave two copies around.
4. **Railway's Deployments tab.** Railway → your project → the service → **Deployments**. The newest deployment should
   be from your latest commit (its message, e.g. `Numberz 1.1`, is shown) and be green / **Active**.
   - No new deployment at all: check Service → Settings → **Source** is connected to the right repo and branch
     (usually `main`); then press **Deploy** / **Redeploy** on the latest commit.
   - A red **Failed** one: open it → **Build Logs** and look for the first error (often a missing `src` folder).
     While a new deploy fails, Railway keeps serving the last working one, which is why the site looks unchanged.
   - Still building: wait until it says Active, then hard refresh again.

## Step 3 — Add your custom domain

Railway's rule: you add **two DNS records** where your domain is managed — a **CNAME** and a **TXT**.
Both are required; without the TXT one the domain shows a 404 even when the CNAME works.

1. Railway → the service → **Settings** → **Public Networking** → **+ Custom Domain**.
2. Type the address you want, e.g. `play.yourdomain.com` (a subdomain is easiest) or `yourdomain.com`.
3. Railway shows the two records. Keep that page open.
4. In a new tab, sign in where your domain's DNS lives (the company you bought it from, or Cloudflare if you moved it there).
   Find **DNS / DNS records / Manage DNS** and add:
   - **CNAME** — Name/Host: `play` (just the subdomain part; for the bare domain use `@`) — Target/Value: the
     `xxxx.up.railway.app` value Railway showed.
   - **TXT** — Name/Host and Value: **exactly** as Railway shows them (copy-paste).
5. Back in Railway, wait for the green check next to the domain. DNS changes can take anywhere from minutes up
   to 72 hours; Railway then issues the free HTTPS certificate on its own (usually within an hour).
   If your PC still shows the old result, run `ipconfig /flushdns` in Command Prompt or try a private window.

**Using the bare domain (`yourdomain.com`, no `play.`):** a CNAME on the root only works at DNS providers that
support "CNAME flattening" or "ALIAS" records. Railway's docs list Cloudflare, Namecheap, DNSimple (ALIAS) and
bunny.net (ANAME) as working, and GoDaddy, Hostinger, Squarespace, NameSilo, AWS Route 53, Azure DNS and
Hurricane Electric as **not** supporting it. On those, either use a subdomain like `play.yourdomain.com`, or move
the domain's DNS (nameservers) to Cloudflare's free plan.

**If your DNS is on Cloudflare:**
- Orange cloud (proxied) is fine for `yourdomain.com` or `play.yourdomain.com`, but then set Cloudflare
  **SSL/TLS → Overview → Full** (not "Full (Strict)") — otherwise you can get `ERR_TOO_MANY_REDIRECTS`.
- For both `yourdomain.com` and `www.yourdomain.com`, Railway's docs suggest: add the root domain in Railway,
  CNAME `@` → Railway's value (orange cloud), CNAME `www` → `@` (orange cloud), the TXT record, SSL **Full**,
  Universal SSL on, and a Cloudflare Bulk Redirect from `https://www.yourdomain.com` to `https://yourdomain.com` (301).

**Domain limits (Railway docs):** Trial plan 1 custom domain; Hobby plan 2 custom domains per service;
Pro 20 per service. Check which plan "basic" is in your Railway account under billing.

## Try the production version on your own PC first (optional)

In Command Prompt inside the `app` folder:

```
npm install
npm run build
npm run preview
```

Then open the address it prints (usually http://localhost:4173). This is the same built game Railway serves
(add `/privacy` to the address to see the privacy page).
(`npm start` itself is written for Railway's Linux machines — `$PORT` doesn't work in Windows Command Prompt —
so use `npm run preview` on your PC.)

## Cost

Railway bills by usage on your plan; a static game like this uses very little (one small web server, no database).
Check your Railway dashboard's usage page after the first few days to see the real number.
