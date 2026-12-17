# ⚡ Vihanga MD — Mini Bot

Multi-user WhatsApp mini bot. Users link their own number from the website (pair code or QR), get a dashboard password in their WhatsApp inbox, and manage the bot's settings from the site.

```
mini-bot/
├── backend/    → Heroku (deploy the same code to 10 apps: vmd-1 … vmd-10)
└── frontend/   → Vercel (static site: landing + connect, dashboard)
```

## How it works

- **One shared MongoDB** stores accounts, settings and WhatsApp sessions. Every backend talks to it, so login and settings work on any server.
- **The frontend picks a server.** It checks `/api/health` on every backend listed in `frontend/js/config.js` and links new bots on the least-busy one with free slots (default 50 per app). Full or offline servers are skipped automatically.
- **Sessions survive restarts.** Keys stay in memory for speed and are saved to MongoDB in batches (important keys within seconds, the rest every ~45 min and on every Heroku restart). On boot, each app restores the bots it owns.
- **Failover.** If an app stays silent for 15 minutes (deleted, crashed), other apps with free slots adopt its bots automatically.
- **Accounts.** Number + password. The password is set on the connect page, hashed (scrypt) in the database, and sent to the user's own WhatsApp chat when the bot connects. "Forgot password" sends a temporary password to WhatsApp if the bot is online; if it's offline the user just links again and sets a new password. Settings are kept across re-links. 5 wrong logins lock the account for 15 minutes.

## 1. Database: MongoDB Atlas (free)

Atlas free cluster: no card, 512 MB, never expires (pauses only after 30 days with zero connections).

1. Sign up at <https://www.mongodb.com/cloud/atlas/register> and create a **Free** cluster (pick a region close to Heroku, e.g. AWS `us-east-1` for Heroku US).
2. **Database Access** → add a user with a password.
3. **Network Access** → add `0.0.0.0/0` (Heroku IPs change).
4. **Connect → Drivers** → copy the `mongodb+srv://…` string and put your password in it. That's `MONGODB_URI`.

Collections and indexes are created automatically.

> Free-tier limits worth knowing: 100 ops/s and 10 GB transfer per week. The backend is written to stay well inside them (batched writes, no polling of full documents). 500 bots fits in the 512 MB storage.

## 2. Backend: Heroku × 10

Each app runs the same code with a different `SERVER_ID`.

1. Push `mini-bot/backend` as its own GitHub repo (or use `git subtree push --prefix mini-bot/backend heroku main`).
2. Create apps `vihanga-md-1` … `vihanga-md-10`. Use **Basic** dynos: *Eco dynos sleep after 30 minutes without web traffic, which disconnects every bot on that app.*
3. Set Config Vars on every app (see `backend/.env.example`):

| Var | Value |
|---|---|
| `MONGODB_URI` | Atlas string (same everywhere) |
| `JWT_SECRET` | long random string (**same everywhere**) |
| `SERVER_ID` | `vmd-1`, `vmd-2`, … (**unique per app**) |
| `FRONTEND_URL` | your Vercel URL |
| `CORS_ORIGINS` | your Vercel URL (or `*`) |
| `MAX_SESSIONS` | `50` |
| `BOT_NAME`, `OWNER_NAME`, `OWNER_NUMBER` | branding |

4. Deploy. `https://<app>.herokuapp.com/api/health` should return `{"ok":true,…}`.

Generate a secret: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

## 3. Frontend: Vercel

1. Edit `frontend/js/config.js`: list every backend with the **same id** as its `SERVER_ID` and its Heroku URL (Heroku URLs often have a suffix like `vihanga-md-1-ab12cd34ef56.herokuapp.com`, copy it from the app's *Open app* button).
2. Import the repo in Vercel, set **Root Directory** to `mini-bot/frontend`, framework **Other**, no build command.
3. Deploy. `/` is the landing + connect page, `/dashboard` the user panel.

## Bot features

Auto status view + react · anti-delete (inbox or same chat) · anti view-once · anti-call with custom message · auto read · typing/recording presence · always online · auto react · work modes (public / private / inbox / groups) · custom prefix · sudo numbers.

Commands (35): `menu alive ping uptime owner jid settings` · `sticker toimg vv vv2 save getpp tiktok` · `tagall hidetag kick add promote demote mute unmute link revoke ginfo leave` · `mode setprefix toggle antidelete block unblock setbio restart dashboard`.

Add a command: push an object `{ name, aliases, category, desc, usage, owner, group, run(ctx) }` into one of the files in `backend/src/bot/commands/`.

## API (backend)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/health` | load + free slots |
| POST | `/api/pair` | `{ number, password }` → `{ id, code }` |
| POST | `/api/qr` | `{ password }` → `{ id }` |
| GET / DELETE | `/api/pair/:id` | link status (`qr`, `code`, `connected`, `failed`, `expired`) / cancel |
| POST | `/api/login` | `{ number, password }` → `{ token, user }` |
| POST | `/api/forgot` | `{ number }` |
| GET | `/api/me` | Bearer token |
| PUT | `/api/settings` | Bearer, `{ settings: {…} }` |
| POST | `/api/password` | Bearer, `{ current, next }` |
| POST | `/api/bot/restart` · `/api/bot/logout` | Bearer |
| GET | `/api/admin/sessions` | header `x-admin-key: ADMIN_KEY` |

## Local run

```bash
cd mini-bot/backend
cp .env.example .env   # fill MONGODB_URI and JWT_SECRET
npm install
npm start              # http://localhost:8000/api/health
```

Serve `mini-bot/frontend` with any static server and point `js/config.js` at `http://localhost:8000`.
