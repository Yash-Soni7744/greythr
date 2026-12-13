# greytHR Attendance Automation (Cloud + Android PWA + Web Push)

Automate your daily greytHR **Sign In (10:15 AM IST)** and **Sign Out (7:45 PM IST)** on **Mon–Fri** without keeping your Mac on and with **zero phone battery drain** — no Telegram or third-party messaging app required.

Control everything from your Android phone via the **Mobile Web App (PWA)** saved to your home screen, using plain English like:
- *"Today don't mark my attendance, I'm on leave"*
- *"Holiday tomorrow"*
- *"Skip Dec 24 to Dec 26"*
- *"Don't sign out today"*
- *"Cancel skip today"*

You receive **native Android Push Notifications** whenever the automation signs in, signs out, skips for leave/holiday, or needs manual attention.

---

## How It Works

1. **GitHub Actions (Cloud Runner, Free):** Runs Mon–Fri at `10:15 AM IST` (`04:45 UTC`) and `7:45 PM IST` (`14:15 UTC`).
   - Checks `data/state.json` first. If today is marked as leave/holiday (or a weekend), it skips the punch and sends a push notification to your phone.
   - Otherwise, opens your greytHR ESS portal in headless Chromium (Playwright), signs in, clicks **Sign In** / **Sign Out**, saves the log, and sends a native push notification.
2. **Vercel (Android PWA + Web Push API, Free):**
   - Serves a mobile web app you install to your Android home screen (`Chrome → Add to Home screen`).
   - Registers your phone for standard **Web Push (VAPID)** notifications — Android only wakes the app briefly when a notification arrives (~0% battery usage).
   - Updates `data/state.json` in your private GitHub repository whenever you add/remove leave or holiday skips.

---

## Setup Guide (10 Minutes)

### Step 1: Generate VAPID Keys (One-Time)
Run locally inside this folder (or any Node environment after `npm install`):
```bash
npm install
npm run generate-vapid
```
Copy the printed `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (and set `VAPID_SUBJECT=mailto:your-email@example.com`).

### Step 2: Push to a **Private** GitHub Repository
1. Create a **private** repo on GitHub (e.g. `greythr-attendance-automation`).
2. Push this project folder to `main`.
3. In GitHub **Settings → Secrets and variables → Actions**, add these repository secrets:
   - `GREYTHR_URL` — e.g. `https://yourcompany.greythr.com`
   - `GREYTHR_USER` — your greytHR Employee ID / username
   - `GREYTHR_PASS` — your greytHR password
   - `NEXT_PUBLIC_VAPID_PUBLIC_KEY` — from Step 1
   - `VAPID_PRIVATE_KEY` — from Step 1
   - `VAPID_SUBJECT` — e.g. `mailto:your-email@example.com`

### Step 3: Create a Fine-Grained GitHub Token (for Vercel → GitHub sync)
1. Go to GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens**.
2. Grant **Only select repositories** → select your private `greythr-attendance-automation` repo.
3. Under **Repository permissions**, set **Contents: Read and write**.
4. Copy the token (`GH_STATE_TOKEN`).

### Step 4: Deploy Mobile PWA to Vercel (Free)
1. Import the private GitHub repo into [Vercel](https://vercel.com) and add these Environment Variables:
   - `APP_PASSCODE` — e.g. a 4–6 digit PIN for the phone web UI
   - `NEXT_PUBLIC_VAPID_PUBLIC_KEY` — from Step 1
   - `VAPID_PRIVATE_KEY` — from Step 1
   - `VAPID_SUBJECT` — e.g. `mailto:your-email@example.com`
   - `GH_STATE_TOKEN` — token from Step 3
   - `GH_STATE_REPO` — `your-username/greythr-attendance-automation`
   - `GH_STATE_BRANCH` — `main`
2. Deploy!
3. Open your Vercel URL in **Android Chrome**, tap **⋮ → Add to Home screen**, open the app, and tap **Enable Push Notifications** → **Send Test Alert** to verify it rings on your phone!

### Step 5: Dry-Run Test Before Going Live
1. On GitHub, go to the **Actions** tab → **greytHR Attendance Automation** → **Run workflow**.
2. Select `action: signin` and check **`dry_run: true`**.
3. You should receive a push notification on your Android phone confirming it logged in and detected the **Sign In** button (and you can view the screenshot in the workflow's `attendance-screenshot` artifact).

---

## Note on Scheduling Precision & Days
* In `.github/workflows/attendance.yml`, both Sign In (`10:15 AM IST`) and Sign Out (`7:45 PM IST`) are set to **Mon–Fri** (`1-5`). If you work Saturdays or want Sign In 7 days a week, change `"45 4 * * 1-5"` to `"45 4 * * *"` and update `workdays` in `data/state.json`.
* GitHub Actions free-tier cron schedules can occasionally trigger 3–15 minutes after the scheduled minute during peak UTC times. If you ever need exact-second timing, you can point a free scheduler like `cron-job.org` at GitHub's `workflow_dispatch` API.
