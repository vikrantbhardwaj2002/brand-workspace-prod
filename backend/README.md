# Brand Workspace — dummy backend

A small but real backend for the Brand Workspace frontend: **Node's built-in HTTP server + SQLite**
(`node:sqlite`). **No npm packages.** It exists so the team can see — and run — the backend
business logic before the production backend is built.

- Tables follow **`Brand_Workspace_Backend_ERD.excalidraw`** (draft v9) column for column.
- Endpoints, paths and JSON shapes are exactly what the frontend calls (`frontend/src/utils/api.js`).
- Any backend that keeps the same paths and JSON can replace this one with **no frontend change**.

Requires **Node 22.13+** (uses `node:sqlite`).

### How the code is split (ready for Cloudflare Workers + D1)

- `src/app.js` — the whole API as one function, `handleRequest(request, { db, config })`: a Fetch API
  `Request` in, a `Response` out. Node (`server.js`), browser mode (`frontend/src/localApi/`) and, later,
  Cloudflare Workers all call this same function.
- `src/db/database.js` — the async database API every service uses: `db.all`, `db.get`, `db.run`
  and `db.batch` (all or nothing). It maps 1:1 to Cloudflare D1, which has no `BEGIN`/`COMMIT`.
- Only `src/server.js` and `src/db/index.js` use Node-only modules (`node:http`, `node:sqlite`, `node:fs`).
  Everything else uses Web APIs only (`crypto.subtle`, `btoa`, `TextEncoder`, `Request`/`Response`).

## Run it

From the project root, in two terminals:

```bash
npm run backend          # API on http://localhost:4000/api/v1  (creates backend/data/brand_workspace.db)
```

```bash
npm run dev              # the React app, talking to the backend through Vite's /api proxy
```

The frontend has no mock data: it always needs this backend (or a production one) running.
For a deployed build set `VITE_API_BASE_URL=https://<your-api>/api/v1`; GitHub Pages hosts only the frontend.

| Command | What it does |
|---|---|
| `npm run backend` | Start the API for local use (port `PORT`, default 4000; `--dev`, so no `JWT_SECRET` needed) |
| `npm run backend:test` | End-to-end tests of every endpoint and rule (in-memory database) |
| `npm run backend:reset-db` | Delete the database; it is re-created with sample data on next start |

Settings (environment variables): `PORT`, `DB_PATH` (`:memory:` for a throw-away DB),
`JWT_SECRET`, `TOKEN_TTL_SECONDS`, `CORS_ORIGINS`.

`JWT_SECRET` is **required** (32+ random characters): `npm start` refuses to run without it. Only
`--dev` (used by `npm run backend`) falls back to a fixed development secret. Make one with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

After 10 wrong passwords for one email, sign-in for that email pauses for 15 minutes
(`429 TOO_MANY_ATTEMPTS`); a correct sign-in clears the count (table `login_attempts`).

### Sign-in accounts (sample data)

Passwords are stored **base64-encoded** in `users.password_hash`, e.g. `admin123` →
`b64$YWRtaW4xMjM=` (see `src/passwords.js`). Base64 is not encryption: anyone who can read the
database can decode every password. Older plain-text rows are encoded on start-up.

| Email | Password | Roles |
|---|---|---|
| `admin@yesmadam.com` | `admin123` | influencer, influencer_lead, admin |
| `lead@yesmadam.com` | `demo123` | influencer_lead |
| `editorlead@yesmadam.com` | `demo123` | editor_lead |
| `perf@yesmadam.com` | `demo123` | perf_team |
| `priya.mehta@yesmadam.com` (and every person in the sample data, `first.last@yesmadam.com`) | `demo123` | POCs: influencer · editors: editor |

## Endpoints

All under `/api/v1`. Every call needs `Authorization: Bearer <token>` except login and health.
Errors always look like `{ "error": { "code": "CONFLICT", "message": "Agency \"X\" already exists." } }` —
the frontend shows `message` in the red toast.

| Page | Method & path | Body → Response |
|---|---|---|
| Login | `POST /auth/login` | `{ email, password }` → `{ token, user }` |
| Home | `GET /campaigns` | → `Campaign[]` |
| | `PATCH /campaigns/:id` | editable fields → `Campaign` (statuses ignored) |
| | `POST /campaigns/:id/activities` | `{ workflow, status, comment, …extras }` → `Campaign` |
| | `GET /services` | → active `{ id, category, service_name, is_active }[]` |
| Editing & Go-Live | `GET /editing-go-live` | → rows with only the columns that page shows |
| | `POST /editing-go-live/:id/activities` | same as above, `workflow` must be `editor` or `perf` → row |
| Pipeline Summary | `GET /pipeline-summary` | → one slim row per campaign: statuses, "Send to" names, editor, amount, since date and times sent back per workflow, approved date, dropped after approval. No histories or personal fields |
| | `GET /pipeline-summary/:id` | → one campaign's statuses + histories for the approval / editor / perf dialogs (no personal fields) |
| Meta Ads | `GET /meta-ads` | → rows (view only) |
| Add Campaign | `POST /campaigns` | campaign fields → `201 Campaign` |
| Agencies | `GET /agencies` · `POST /agencies` · `PATCH /agencies/:id` | `{ agency_name, poc, mobile_number }` |
| Categories & Services | `GET /categories` · `POST /categories` | `{ name, remarks }` |
| | `GET /services/all` · `POST /services` | `{ category_id, service_name, remarks }` |
| — | `GET /health` | → `{ ok: true }` |

Saved views on Home are frontend-only config (`frontend/src/utils/savedViews.js`) — no endpoint.

## Deploying to Cloudflare (Workers + D1)

Production runs `src/worker.js` on Cloudflare Workers with a D1 database (free plan, no card).
Run every command below inside `backend/`. The first time only:

```bash
npm install                                    # installs wrangler (Cloudflare's CLI); the API itself has no npm packages
npx wrangler login                             # opens the browser to sign in to Cloudflare
npx wrangler d1 create brand-workspace         # prints a database_id: paste it into wrangler.toml
npm run cf:migrate                             # creates the tables (migrations/*.sql) in D1
npx wrangler secret put JWT_SECRET             # paste 32+ random characters (command under "Run it")
npm run cf:deploy                              # prints the API address: https://brand-workspace-api.<you>.workers.dev
```

Check `CORS_ORIGINS` in `wrangler.toml` is the address the frontend is served from.

**Data.** The tables start empty, so nobody can sign in yet. To copy the local database
(`backend/data/brand_workspace.db`, sample data unless you changed it) into D1, start
`npm run backend` once (so the file has every migration), stop it, then:

```bash
npm run cf:export-data                                              # writes d1-import.sql
npx wrangler d1 execute brand-workspace --remote --file=d1-import.sql
```

**Updating later.**

| Change | Command |
|---|---|
| Code | `npm run cf:deploy` |
| Schema | add `migrations/000N_what.sql` (never edit one that has run), then `npm run cf:migrate`, then `npm run cf:deploy` |
| Backup | `npm run cf:backup` writes `backup.sql`. D1 also keeps 30 days of history (`npx wrangler d1 time-travel`) |
| Logs | `npx wrangler tail` |

**Try the Worker locally** (local D1 copy in `.wrangler/`): put `JWT_SECRET=<32+ characters>` in
`backend/.dev.vars` (git-ignored), then `npm run cf:dev`.

## Business rules (what a production backend must also do)

**Create campaign** (`POST /campaigns`, `services/campaigns.js → createCampaign`)
- Influencer Name required. POC = the signed-in user (the form's value is ignored).
- Approval and editor: insert the first `Pending` row into `approval_history` and
  `editor_status_history` **and** set `approval_status`, `editor_status` on the campaign — in one
  transaction. Perf team gets **nothing yet**: `perf_team_status` stays `NULL` with no
  `perf_team_history` until editor status is Closed (see below).
- `end_date = live_date + 30 days`. Audit fields = now / signed-in user.

**Edit campaign** (`PATCH /campaigns/:id`)
- Only editable fields change. Workflow statuses, histories, POC, computed and audit fields
  in the body are ignored — statuses change **only** through activities.

**Workflow activity** (`POST …/activities`, `addCampaignActivity`)
0. The workflow must be open: **perf only after editor status is Closed** → else **403**
   (admin included).
1. The signed-in user's roles must allow moving from the current stage to `status` → else **403**.
2. Comment required; a campaign can be **Approved only once** → else **400**.
   Stages list their required inputs as `fields` in workflows.js; they come in the same request
   → else **400**, and are saved in the same transaction as the step:
   - `fields: ["sent_to"]` (**Sent for approval**, approval and editor) → a person with the stage's
     role, saved on the history row and the campaign's `*_sent_to` column.
   - `fields: ["live_date", "video_link"]` (approval **Live**) → saved on the campaign
     (`live_date` YYYY-MM-DD, `end_date = live_date + 30 days`).
3. One transaction: insert the history row (who = signed-in user, comment → `remarks`) and set the
   campaign's status column — so the status always equals the last history row.
   Editor steps also save `editor_output_url`; perf steps save `per_live_date` and `ads_name`.
4. Same transaction: editor → **Closed** starts perf — `perf_team_status = 'Pending'` plus its first
   `perf_team_history` row (by the same user, "Editing closed – ready for perf team").
   Editor → **Dropped** starts nothing: perf stays `NULL` and blocked for good.

The stages and who may act at each one live in **`frontend/src/utils/workflows.js`** — the same file the
frontend uses, so the UI and the server can never disagree:

```
APPROVAL   Pending →(influencer) Sent for approval →(influencer_lead) Approved / Changes Requested / Rejected / Dropped
           Approved (= "Locked") →(influencer) Live / Dropped   — Live = the influencer's post is live
EDITOR     Pending →(editor) WIP →(editor) Sent for approval →(editor_lead) Closed / Changes Requested / WIP / Dropped
PERF TEAM  (starts only when EDITOR is Closed)  Pending →(perf_team) Live / Rejected / Dropped
           Live → Dropped · Rejected → Pending / Dropped · Dropped is final
           EDITOR Dropped → perf never starts (shown as "Not applicable")
admin can act at every stage of an open workflow.
```

**Validation** — unknown category/service, agency or editor → 400 · service required when a
category is chosen (the campaign stores only `service_id`) · audience % 0–100 · numbers ≥ 0 ·
dates `YYYY-MM-DD` · city ≤ 25 chars · coupon code, agency name, category name and
service-within-category are unique → 409.

**Computed, never stored** (as on the ERD note): `total_engagement = likes + comments + shares +
reposts + saves` · `coupons_applied = SUM(coupon_sales.coupon_applied)` and
`coupons_redeemed = SUM(coupon_sales.num_of_orders)` by coupon code · `total_cost = influencer_fee +
agency_fee + other_cost` · Meta Ads `influencer_name`, `inf_live_date`, `video_link` come from the campaign.

## Names in the API, IDs in the database

The UI works with names; the tables store foreign keys. `services/lookups.js` converts:

| API field | Column |
|---|---|
| `category` + `services` | `service_id` (category comes from the service) |
| `agency_source` (`"Direct"` = none) | `agency_id` (NULL = Direct) |
| `poc`, `editor_assigned_to` (`"Unassigned"` = none) | `poc_user_id`, `editor_assigned_to` → `users.id` |
| `created_by`, `modified_by`, history `user` | audit columns → `users.id` |
| `comment_added` `"Yes"`/`"No"` | `comment_added` 1 / 0 |

## Open points for the production backend

- **Hash passwords.** They are only base64-encoded (readable by anyone with the database); a real hash (bcrypt / scrypt / argon2) would protect them if the database leaks.
- **Who may create/edit campaigns, agencies, categories?** Today any signed-in user can; only the
  workflow steps are role-checked. Decide the RBAC rules.
- **`date` column**: the ERD says `date`, but the UI sends `"Jan-2026"` (Edit dialog) or
  `"2026-11-24"` (Add Campaign). Stored as text here; pick one format.
- Sample-data fields `video_url` and `data_last_updated` are not in the ERD and not used by any
  screen, so they are not stored.
- Coupon sales are seeded as one total row per coupon; real data will come from the sales job.

## Moving to Spring Boot + PostgreSQL

| Here | Production |
|---|---|
| `migrations/*.sql` | Flyway/Liquibase migrations (type mapping is at the top of `0001_initial.sql`) |
| `src/services/*.js` | `@Service` classes — one function per use case, rules commented |
| `src/routes.js` | `@RestController`s with the same paths |
| `src/auth.js` | Spring Security + JWT + `BCryptPasswordEncoder` (passwords are only base64-encoded here). **Keep the token payload** `{ sub, name, email, roles, exp }` — the frontend reads it |
| `src/http.js` error format | `@ControllerAdvice` returning `{ error: { code, message } }` |
| `test/api.test.js` | The same cases as integration tests |

Then build the frontend with `VITE_API_BASE_URL=https://<your-api>/api/v1 npm run build` — nothing else changes.

## Files

```
backend/
  wrangler.toml            Cloudflare settings: Worker name, D1 database, CORS_ORIGINS
  migrations/0001_initial.sql  every table (ERD v10); later changes = new 000N_*.sql files
  scripts/export-data.js   local SQLite data → d1-import.sql (INSERTs for D1)
  src/app.js               handleRequest(): CORS, routing, auth check, error handling (every runtime)
  src/worker.js            Cloudflare Workers entry (production): app.js + D1
  src/server.js            Node entry: http server + SQLite file (local dev, tests)
  src/routes.js            every endpoint → service function
  src/http.js              tiny router, JSON helpers, error type
  src/auth.js              JWT (HS256, Web Crypto), requireUser
  src/passwords.js         base64 password storage
  src/base64.js            base64 / base64url without Buffer
  src/config.js            settings (from process.env or the Worker's env)
  src/db/database.js       async database API (all / get / run / batch) over node:sqlite, sql.js or D1
  src/db/migrations.js     applies migrations/*.sql locally (same d1_migrations table as wrangler)
  src/db/migrate.js        legacy fixes for local databases made before migrations/ existed
  src/db/index.js          Node only: open DB file, apply migrations, seed on first run
  src/db/seed.js           loads sampleData.js + sign-in accounts on first start
  src/db/sampleData.js     the sample campaigns, agencies, Meta Ads rows and service catalog
  src/services/campaigns.js  campaign + workflow business logic
  src/services/masters.js    agencies, categories & services, Meta Ads
  src/services/lookups.js    name → id conversions
  src/services/users.js      login
  test/api.test.js         end-to-end tests
```
