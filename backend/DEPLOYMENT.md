# Brand Workspace — deploy and change guide

Step-by-step instructions to put Brand Workspace online and to make changes later.
Commands are for macOS / Linux. Each command block is run on its own, in the folder named above it.

## What runs where

| Part | Where it runs | Address |
|---|---|---|
| Frontend (`frontend/`) | Cloudflare Pages, project `ym-brand` | `https://ym-brand.pages.dev` |
| Backend API (`backend/`) | Cloudflare Workers (Smart Placement: runs near the database) | `https://ym-brand.pages.dev/api/v1`, the address the app uses: `frontend/functions/api/[[path]].js` hands it to the Worker inside Cloudflare. Direct address: `https://brand-workspace-api.yesmadam-brand.workers.dev/api/v1` |
| Database | Cloudflare D1, database `brand-workspace` | (only the API talks to it) |

All of it is on free plans. Cloudflare's free limits (100,000 API requests a day, 5 million
database rows read and 100,000 written a day) are far above what a team of 10–50 people uses.
Each API call through the site counts twice towards the 100,000 (the site's forwarding function and the Worker).

Why the app calls the API through the site: Cloudflare answers `ym-brand.pages.dev` from a data centre near
the user (Delhi), while the `workers.dev` address was answered from Paris. The forwarding is set in
`frontend/wrangler.toml` (service binding `API` → Worker `brand-workspace-api`). To bypass it, put the direct
address back in `frontend/.env.production` and deploy the frontend.

Names used below (change them here if yours differ):
- Worker: `brand-workspace-api` (in `backend/wrangler.toml`)
- D1 database: `brand-workspace`
- workers.dev subdomain: `yesmadam-brand`
- Pages project (frontend): `ym-brand` (in `frontend/package.json`, script `deploy`)
- API address used by the frontend: `frontend/.env.production`

---

## Part 1 — First-time setup (once)

### 1.1 Requirements
- Node.js 22.13 or newer: `node -v`
- A free Cloudflare account: https://dash.cloudflare.com/sign-up

### 1.2 Install the tools

In the repository root:
```bash
npm --prefix frontend install
```
```bash
npm --prefix backend install
```

### 1.3 Create the backend on Cloudflare

In `backend/`:

1. Sign in to Cloudflare (opens the browser; click **Allow**):
   ```bash
   npx wrangler login
   ```
2. Create the database in Asia-Pacific (close to India):
   ```bash
   npx wrangler d1 create brand-workspace --location=apac
   ```
   Copy the `database_id` it prints into `backend/wrangler.toml` (replace `PASTE_DATABASE_ID_HERE`).
3. Create the tables:
   ```bash
   npm run cf:migrate
   ```
4. Make a secret for signing sign-in tokens and copy it:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```
   Save it on Cloudflare (paste when asked). Keep it nowhere else:
   ```bash
   npx wrangler secret put JWT_SECRET
   ```
5. Deploy the API. The first time, Wrangler asks for a workers.dev subdomain: enter `yesmadam-brand`.
   ```bash
   npm run cf:deploy
   ```
6. Check it answers (a new subdomain can take 5–30 minutes before HTTPS works):
   ```bash
   curl https://brand-workspace-api.yesmadam-brand.workers.dev/api/v1/health
   ```
   Expected: `{"ok":true}`

### 1.4 Load the data

The D1 database starts empty, so nobody can sign in yet. This copies the local database
(`backend/data/brand_workspace.db`) into D1.

In `backend/`:

1. Start the local backend once so the file is up to date, wait for "Brand Workspace API ready", then press **Ctrl+C**:
   ```bash
   npm run dev
   ```
2. Export it to `d1-import.sql`:
   ```bash
   npm run cf:export-data
   ```
3. Load it into D1 (answer **yes**):
   ```bash
   npx wrangler d1 execute brand-workspace --remote --file=d1-import.sql
   ```
4. Check the users are there:
   ```bash
   npx wrangler d1 execute brand-workspace --remote --command "SELECT id, email, is_active FROM users"
   ```
5. Delete the export (it holds every password, base64-encoded):
   ```bash
   rm d1-import.sql
   ```

Load data only into an **empty** database. Running it twice fails on duplicate rows (nothing is changed).

### 1.5 Secure the accounts (important)

The sample accounts have well-known passwords (`admin123`, `demo123`). For every account people
will use, set a new password (see 3.5), and switch off the ones nobody needs (see 3.5).

### 1.6 Deploy the frontend

The frontend is published to Cloudflare Pages with the same Cloudflare login as the backend.
`frontend/.env.production` already holds the API address, so no settings are needed on the command line.

1. Build and publish, in the repository root. The first time, Wrangler creates the Pages project
   (answer **yes** if asked):
   ```bash
   npm run deploy
   ```
2. Note the address it prints at the end. It is `https://ym-brand.pages.dev`
   unless that name was taken, in which case Cloudflare adds a few letters.
3. If the address differs, put it in `CORS_ORIGINS` in `backend/wrangler.toml` (no path, no
   trailing slash), then in `backend/`:
   ```bash
   npm run cf:deploy
   ```
4. Open the address and sign in.

Each deploy also gets its own preview address (`https://<id>.ym-brand.pages.dev`). Sign-in works there
too, because the app calls the API at its own address (`/api/v1`).

---

## Part 2 — Before every deploy

In the repository root:

1. Run the tests:
   ```bash
   npm run backend:test
   ```
2. Try the change locally, in two terminals:
   ```bash
   npm run backend
   ```
   ```bash
   npm run dev
   ```
   Open the address Vite prints and sign in with `admin@yesmadam.com` / `admin123` (local sample data).
3. Commit and push the change to GitHub (keeps the history; deploys are run by hand).

---

## Part 3 — Making changes

### 3.0 Deploy everything with one command

In the repository root:
```bash
npm run deploy:all
```
It checks the Cloudflare sign-in, backs up D1 to `backend/backups/backup-<date-time>.sql`, applies
new migrations (answer **yes** if asked; nothing happens when there are none), deploys the API,
checks `/health`, then builds and deploys the frontend. It stops at the first failing step.
Safe to run even when only one side changed. The sections below do the same steps one by one.

### 3.1 Frontend only (screens, styles, texts)

Files in `frontend/src/`. After Part 2, in the repository root:
```bash
npm run deploy
```
Live in a minute or two. Users may need to refresh the page.

### 3.2 Backend only (API, business rules)

Files in `backend/src/`. After Part 2, in `backend/`:
```bash
npm run cf:deploy
```
Live within seconds. If it goes wrong, see 4.3 (roll back).

### 3.3 Workflow rules (stages, who may move a campaign where)

They live in `shared/workflows.js`, which the frontend **and** the backend both use.
Deploy **both**: 3.2 first (the server enforces the rules), then 3.1.

### 3.4 Database changes (new table, new column)

The tables are defined only by the files in `backend/migrations/`. They run in name order, once each.

1. Add a new file with the next number. Never edit a file that has already run on D1.
   Example `backend/migrations/0002_add_campaign_budget.sql`:
   ```sql
   ALTER TABLE influencer_campaigns ADD COLUMN budget REAL;
   ```
2. Update the code that reads or writes it (`backend/src/services/...`, and the frontend if it shows it).
3. Test locally (Part 2). The local database gets the new file automatically when the backend starts.
4. Apply it to D1, then deploy the code, in `backend/`:
   ```bash
   npm run cf:migrate
   ```
   ```bash
   npm run cf:deploy
   ```
5. If the frontend changed too, deploy it (3.1).

Order matters: the migration goes first, so the new code never runs against old tables.
Take a backup before a migration that changes or removes data (4.1).

### 3.5 Users and passwords

All commands in `backend/`.

**Change a password** (also unlocks someone who hit the 10-wrong-passwords pause):
```bash
npm run cf:set-password -- someone@yesmadam.com 'NewPassword123'
```
```bash
npx wrangler d1 execute brand-workspace --remote --file=set-password.sql
```
```bash
rm set-password.sql
```

**Add a user.** Create `backend/new-user.sql` (git-ignored), changing the name, email and role.
Roles: `influencer`, `influencer_lead`, `editor`, `editor_lead`, `perf_team`, `admin`.
A user can have several roles: add one `user_roles` row per role.
```sql
INSERT INTO users (name, email, password_hash, is_active, created_at, created_by, modified_at, modified_by)
VALUES ('Asha Rao', 'asha.rao@yesmadam.com', NULL, 1,
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 1);

INSERT INTO user_roles (user_id, role, created_at, created_by, modified_at, modified_by)
VALUES ((SELECT id FROM users WHERE email = 'asha.rao@yesmadam.com'), 'influencer',
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 1);
```
```bash
npx wrangler d1 execute brand-workspace --remote --file=new-user.sql
```
Then give them a password with **Change a password** above (until then they cannot sign in).

**Switch a user off** (they are signed out at their next click):
```bash
npx wrangler d1 execute brand-workspace --remote --command "UPDATE users SET is_active = 0 WHERE email = 'someone@yesmadam.com'"
```
Use `is_active = 1` to switch them back on.

**Change roles:**
```bash
npx wrangler d1 execute brand-workspace --remote --command "DELETE FROM user_roles WHERE user_id = (SELECT id FROM users WHERE email = 'someone@yesmadam.com') AND role = 'editor'"
```
To add a role, use the `user_roles` INSERT from **Add a user**. Role changes apply on the
server at once; the name and roles shown on screen update at the person's next sign-in.

### 3.6 Settings

| Setting | Where | How to apply |
|---|---|---|
| Allowed frontend address (`CORS_ORIGINS`, comma separated) | `backend/wrangler.toml` | `npm run cf:deploy` |
| Sign-in lifetime in seconds (`TOKEN_TTL_SECONDS`, default 86400 = 24h) | `backend/wrangler.toml` | `npm run cf:deploy` |
| Token secret (`JWT_SECRET`) | Cloudflare secret | `npx wrangler secret put JWT_SECRET` |

Changing `JWT_SECRET` signs everyone out (they sign in again). Do it if the secret may have leaked.

---

## Part 4 — Backups, restore and roll back

All commands in `backend/`.

### 4.1 Backup
```bash
npm run cf:backup
```
Writes `backup.sql` (git-ignored). Rename it with the date and keep it somewhere safe, e.g. once a
month and before every migration. It holds every password (base64), so treat it as secret.

### 4.2 Restore the database to an earlier time
D1 keeps 30 days of history. Find the point to go back to:
```bash
npx wrangler d1 time-travel info brand-workspace
```
Restore (replaces the current data; everything after that time is lost):
```bash
npx wrangler d1 time-travel restore brand-workspace --timestamp=2026-11-27T10:00:00Z
```

### 4.3 Roll back the API code
```bash
npx wrangler deployments list
```
```bash
npx wrangler rollback
```
This puts the previous version live. It does not undo database migrations.

### 4.4 Roll back the frontend
Cloudflare dashboard → **Workers & Pages** → `ym-brand` → **Deployments** →
on an earlier deployment, **⋯ → Rollback to this deployment**. Or check out the last good commit
and deploy it again (3.1).

---

## Part 5 — Watching it

- Live API logs (errors appear here), in `backend/`:
  ```bash
  npx wrangler tail
  ```
- Requests, errors, CPU and database usage: Cloudflare dashboard → **Workers & Pages** →
  `brand-workspace-api`, and **Storage & Databases → D1** → `brand-workspace`.

---

## Part 6 — Troubleshooting

| What you see | Cause | Fix |
|---|---|---|
| `curl: (35) … handshake failure` right after the first deploy | The new workers.dev certificate is not ready | Wait 5–30 minutes. If it persists, try another network (office VPNs can block it) |
| `{"error":{"code":"SERVER_MISCONFIGURED"}}` | `JWT_SECRET` missing or under 32 characters | `npx wrangler secret put JWT_SECRET` |
| Browser console: "blocked by CORS policy" | The site's address is not in `CORS_ORIGINS` | Fix `backend/wrangler.toml`, then `npm run cf:deploy` |
| Sign-in page: "Cannot reach the server" | Wrong API address in `frontend/.env.production`, or the API is down | Check `/api/v1/health`, then deploy the frontend again (3.1) |
| `/api/v1/...` on the site answers `SERVER_MISCONFIGURED`, or returns the web page instead of JSON | The site's `API` binding is missing (`frontend/wrangler.toml`), or `frontend/functions/` was not deployed | Deploy the frontend again from `frontend/` with `npm run deploy` (3.1) |
| Site loads blank / files 404 | `base` in `frontend/vite.config.js` is not `"/"` | Set it back to `"/"` and deploy again (3.1) |
| "Too many wrong passwords" | 10 wrong passwords for that email within 15 minutes | Wait 15 minutes, or set a new password (3.5) |
| Everyone signed out at once | `JWT_SECRET` changed | Expected: sign in again |
| `FOREIGN KEY constraint failed` while loading data | Rows inserted before the rows they point to, or the database was not empty | Use `npm run cf:export-data` (it orders tables) on an empty database |
| `no such column` / `no such table` after a deploy | Code deployed before its migration | `npm run cf:migrate` |
| `npm error Missing script` | Run in the wrong folder | Check the folder named above the command |

More detail on the code itself: `backend/README.md` (API, business rules, files) and `README.md` (frontend).
