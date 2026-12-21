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
Deployed builds read the API address from `frontend/.env.production`; Cloudflare Pages hosts the frontend.

| Command | What it does |
|---|---|
| `npm run backend` | Start the API for local use (port `PORT`, default 4000; `--dev`, so no `JWT_SECRET` needed) |
| `npm run backend:test` | End-to-end tests of every endpoint and rule (in-memory database) |
| `npm run backend:migrate` | Apply new files in `backend/migrations/` to the LOCAL database without starting the server (restart a running backend afterwards). D1: `npm run cf:migrate` |
| `npm run backend:reset-db` | Delete the database; it is re-created with sample data on next start |
| `npm run backend:dummy-orders` | Local only: add 40 dummy coupon orders per live campaign (cities, categories, statuses) for the Influencer Performance page. `npm run backend:dummy-orders -- --remove` deletes them. They are never exported to D1 |

Settings (environment variables): `PORT`, `DB_PATH` (`:memory:` for a throw-away DB),
`JWT_SECRET`, `TOKEN_TTL_SECONDS`, `CORS_ORIGINS`.

`JWT_SECRET` is **required** (32+ random characters): `npm start` refuses to run without it. Only
`--dev` (used by `npm run backend`) falls back to a fixed development secret. Make one with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

After 10 wrong passwords for one email, sign-in for that email pauses for 15 minutes
(`429 TOO_MANY_ATTEMPTS`); a correct sign-in clears the count (table `login_attempts`).

Every sign-in try, successful or not, is saved in `login_history`: user, email, result, the
exact failure reason (`UNKNOWN_EMAIL`, `INACTIVE_USER`, `WRONG_PASSWORD`, `TOO_MANY_ATTEMPTS`),
method, IP address, country, browser and time. The browser still only ever sees "Invalid email
or password." Rows older than 90 days are deleted on the next sign-in.

### Sign-in accounts (sample data)

Passwords are stored **base64-encoded** in `users.password_hash`, e.g. `admin123` →
`b64$YWRtaW4xMjM=` (see `src/passwords.js`). Base64 is not encryption: anyone who can read the
database can decode every password. Older plain-text rows are encoded on start-up.

| Email | Password | Roles |
|---|---|---|
| `admin@yesmadam.com` | `admin123` | influencer, influencer_lead, admin |
| `lead@yesmadam.com` | `demo123` | influencer_lead |
| `editorlead@yesmadam.com` | `demo123` | editor_lead (no workflow steps: influencer leads approve edits) |
| `perf@yesmadam.com` | `demo123` | perf_team |
| `priya.mehta@yesmadam.com` (and every person in the sample data, `first.last@yesmadam.com`) | `demo123` | POCs: influencer · editors: editor |

## Endpoints

All under `/api/v1`. Every call needs `Authorization: Bearer <token>` except login and health.
Errors always look like `{ "error": { "code": "CONFLICT", "message": "Agency \"X\" already exists." } }` —
the frontend shows `message` in the red toast.

| Page | Method & path | Body → Response |
|---|---|---|
| Login | `POST /auth/login` | `{ email, password }` → `{ token, user }` |
| Home | `GET /campaigns?years=2025,2026&months=1,3` | → `Campaign[]`. Optional Month / Year filter on the campaign's `date` (`2026-01-31` or `Jan-2026`); also on `/editing-go-live` and `/pipeline-summary`. Every other filter runs in the browser |
| | `PATCH /campaigns/:id` | editable fields → `Campaign` (statuses ignored) |
| | `POST /campaigns/:id/activities` | `{ workflow, status, comment, …extras }` → `Campaign` |
| | `GET /services` | → active `{ id, category, service_name, is_active }[]` |
| Editing & Go-Live | `GET /editing-go-live` | → rows with only the columns that page shows |
| Ad Videos | `GET` / `POST /campaigns/:id/ad-videos` | list · add `{ video_type, note, editor_id?, meta_ads_code? }` (influencer lead or admin, after approval): `perf_cut` needs `editor_id`, `direct` needs a unique `meta_ads_code` and starts at Sent for performance (emails at once) |
| | `PATCH /ad-videos/:id` | `{ note, editor_id }` until the video is Sent for performance / Live / Dropped (a Direct video never gets an editor) |
| | `POST /ad-videos/:id/activities` | `{ workflow: "video", status, comment, …extras }` → ad video (its one Ad Video Status) |
| | `PATCH /ad-videos/:id/ads` | `{ editor_output_url?, meta_ads_code?, meta_ads_name?, per_live_date? }` → ad video, status unchanged, no email. Perf cut link: assigned editor, influencer, influencer lead, admin; Direct code: influencer, influencer lead, admin (both until Live / Dropped). Name and date: perf team, admin (Sent for performance or Live). The perf team never changes the link or code |
| Pipeline Summary | `GET /pipeline-summary` | → one slim row per campaign: statuses, "Send to" names, editor, amount, since date and times sent back per workflow, approved date, dropped after approval. No histories or personal fields |
| | `GET /pipeline-summary/:id` | → one campaign's statuses + histories for the approval / Ad Video Status dialogs (no personal fields) |
| Influencer Performance | `GET /influencer-performance/coupons?years=2025,2026&months=1,3` | → campaigns with a Live Date and coupon code: total_cost, coupons_applied, coupons_redeemed, cancelled_orders, and coupons_applied split by days after the Live Date: orders_0_7, orders_8_14, orders_15_30, orders_31_plus (year/month filter the Live Date) |
| | `GET /influencer-performance/ads?years=&months=&report_months=2026-01,2026-02` | → Meta Ads rows with campaign details (report_months filters report_date). Other filters run in the browser |
| | `GET /influencer-performance/orders?years=&months=` | → coupon orders of those campaigns (coupon period only) with customer, status, payment and campaign fields; `category_name` = the order's category, else the campaign's; `city` and `order_category` = the order's own (blank when none), for the City × Category matrix |
| | `GET /influencer-performance/coupon-trend?date_by=booking\|order\|live` | Coupon Insights (lifetime, no page filters; campaigns with a Live Date and coupon code, orders linked as above). → `{ date_by, months: [{ month: "YYYY-MM", coupons_applied, coupons_redeemed, cancelled_orders }] }` per month of the order's booking / order date or the campaign's live date; every month from the first to the last with data (gaps = 0). Default `booking` |
| | `GET /influencer-performance/top-campaigns?rank_by=applied\|redeemed` | → `{ rank_by, campaigns: [...] }`: DENSE_RANK by the metric, every campaign ranked 1–5 (ties can give more than 5 rows), 0s left out; within a rank: the other metric desc, then campaign_id. Fields: campaign_rank, campaign_id, influencer_name, profile_url, live_date, video_link, coupons_applied, coupons_redeemed, cancelled_orders |
| | `GET /influencer-performance/issue-month?metric=applied\|redeemed` | → `{ metric, months: [{ month, coupons_issued, total, same_month, m1, m2, m3_plus }] }`: one row per Live month; coupons_issued = campaigns live that month; orders split by calendar months from the Live month to the order_date month (3+ = m3_plus) |
| | `GET /influencer-performance/redeem-month?metric=applied\|redeemed&date_by=booking\|order` | → same shape; one row per month of the order's booking / order date; coupons_issued = campaigns live that month; orders split by the coupon's age (redeem month − Live month). Default `booking` |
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
- Approval: insert the first `Pending` row into `approval_history` **and** set `approval_status` — in one
  transaction. A new campaign has no ad videos.
- `coupon_end_date` is never filled automatically (see **Coupon codes**). Audit fields = now / signed-in user.

**Edit campaign** (`PATCH /campaigns/:id`)
- Only editable fields change. Workflow statuses, histories, POC, computed and audit fields
  in the body are ignored — statuses change **only** through activities.

**Workflow activity** (`POST …/activities`, `addCampaignActivity`)
1. The signed-in user's roles must allow moving from the current stage to `status` → else **403**.
2. Comment required; a campaign can be **Approved only once** → else **400**.
   Stages list their required inputs as `fields` in workflows.js; they come in the same request
   → else **400**, and are saved in the same transaction as the step:
   - `fields: ["sent_to"]` (**Sent for approval**, approval and ad video) → a person with the stage's
     role, saved on the history row and the campaign's / ad video's `*_sent_to` column.
   - `fields: ["live_date", "video_link"]` (approval **Live**) → saved on the campaign
     (`live_date` YYYY-MM-DD; the coupon rules are checked again with the new Live Date).
3. One transaction: insert the history row (who = signed-in user, comment → `remarks`) and set the
   campaign's status column — so the status always equals the last history row.
   The **Ad Video Status** runs on an **ad video** (`services/adVideos.js`): ONE status
   (`ad_videos.video_status`) and ONE history (`ad_video_history`), up to the ad being live.
   Its `video_type` (migration 0021) is chosen when it is added and never changes:
   - `perf_cut`: our editor makes a new cut. Pending → WIP → Sent for approval → Sent for performance → Live.
   - `direct`: the influencer's own post runs by its `meta_ads_code` (partnership ad code). No editor; it starts
     at Sent for performance. Rejected goes back to the influencer lead, who fixes the code and sends it again
     or drops it (`WORKFLOWS.video.DIRECT_FLOW`).
   `meta_ads_name` starts blank; the perf team enters the real name from Meta. It links the video to its
   `meta_ads_performance` rows (`ad_videos.meta_ads_name = meta_ads_performance.ads_name`).
   Perf cut **Sent for approval** needs `editor_output_url`; its **Live** needs `per_live_date` and a saved
   `meta_ads_name`. Direct **Live** needs the same: `per_live_date` and a saved `meta_ads_name`. The perf team changes the Meta Ads Name /
   Perf Live Date on their own with `PATCH /ad-videos/:id/ads` (the status stays the same). The same call lets the
   editor, influencer and influencer lead change the Editor Output URL (perf cut) or Meta Ads Code (Direct) until
   the video is Live; the perf team never can.
4. → **Sent for performance** emails the perf team ("Request to Live", see DEPLOYMENT.md).

The stages and who may act at each one live in **`shared/workflows.js`** — the same file the
frontend uses, so the UI and the server can never disagree:

```
APPROVAL   Pending →(influencer) Sent for approval →(influencer_lead) Approved / Changes Requested / Rejected / Dropped
           Approved (= "Locked") →(influencer) Live / Dropped   — Live = the influencer's post is live
           any open stage →(influencer_lead) Dropped · Dropped →(influencer_lead) Changes Requested (revive; can be approved again)
AD VIDEO   Pending →(editor) WIP →(editor) Sent for approval →(influencer_lead) Sent for performance / Changes Requested
           Changes Requested →(editor) WIP
           Sent for performance →(perf_team) Live / Rejected · Rejected →(editor) WIP
           while with the editor (Pending, WIP, Changes Requested, Editor Changed, Rejected)
             →(influencer_lead) Editor Changed →(new editor) WIP
           any stage before Live →(influencer_lead) Dropped · Live is final
           Dropped →(influencer_lead) revive, while the campaign is Approved / Live:
             perf cut → Changes Requested (back to its editor) · Direct → Sent for performance (email sent again)
admin can act at every stage of an open workflow.
```

**Validation** — unknown category/service, agency or editor → 400 · service required when a
category is chosen (the campaign stores only `service_id`) · audience % 0–100 · numbers ≥ 0 ·
dates `YYYY-MM-DD` · influencer_city ≤ 25 chars · influencer_email looks like an email · agency name,
category name and service-within-category are unique → 409.

**Audience profile** (`shared/audience.js`, the same rules the forms use) — stored as JSON on the campaign:
`audience_age_distribution` = `{ "18-24": 44.7, … }` (groups 13-17, 18-24, 25-34, 35-44, 45-54, 55+; each 0–100; total ≤ 100%)
and `audience_city_distribution` = `[{ "city": "Pune", "pct": 26 }, …]` (≤ 5 cities, each ≤ 25 chars, no repeats, total ≤ 100%,
saved biggest first). Send `null` (or `{}` / `[]`) to clear. The API always returns `{}` / `[]` when blank.

**First Cost (Quote)** (`shared/quote.js`) — the influencer's quote while profiling, stored as JSON in
`quoted_cost_breakdown`: `{ "items": [{ "deliverable": "YT dedicated", "cost": 80000, "views": 85000 }, …] }`
(≤ 10 lines; deliverable required, ≤ 40 chars; cost required, ≥ 0; views optional whole number). CPV = cost ÷ views
is calculated by the app and never stored. Send `null` to clear; the API returns `{ "items": [] }` when blank.
Add Campaign asks only for the quote; the final Influencer Fee / Agency Fee / Other Cost are entered from Edit.

**Coupon codes** (`assertCouponRules` in `services/campaigns.js`, on create, edit and the approval
"Live" step) — a coupon runs from the campaign's **Live Date** to its **Coupon End Date**
(`coupon_end_date`, entered by the user; blank = still running):
- a coupon code needs a Live Date → 400 · Coupon End Date cannot be before Live Date → 400
- the same code can be used again, by one campaign at a time (capital/small letters ignored):
  an earlier campaign with the code must have a Coupon End Date before the new Live Date → 409
  ("still open" / "used until …"); a later campaign with the code must start after this one's
  Coupon End Date → 409.
- coupons applied / redeemed on a campaign count only the sales of its own period
  (`order_date` between Live Date and Coupon End Date).

**Computed, never stored** (as on the ERD note): `total_engagement = likes + comments + shares +
reposts + saves` · `orders` holds one row per order placed with a coupon code (order_id, customer_name, user_id, mobile,
order_date, booking_date, order_status, payment_source, action_type, reason, feedback,
additional_comment): `coupons_applied` = number of orders
placed, `coupons_redeemed` = orders whose `order_status` is `ORDER COMPLETED`, `ORDER_COMPLETED` or
`ORDER FEEDBACK DONE` (capital/small letters ignored), both by coupon code · `total_cost = influencer_fee +
agency_fee + other_cost` · Meta Ads `influencer_name`, `inf_live_date`, `video_link` come from the campaign.
Meta Ads rows are one per ad per reporting period: `report_date` (the date the numbers are for;
month = `substr(report_date, 1, 7)`), plus `funnel`, `location`, `ad_format`.

## Names in the API, IDs in the database

The UI works with names; the tables store foreign keys. `services/lookups.js` converts:

| API field | Column |
|---|---|
| `category` + `services` | `service_id` (category comes from the service) |
| `agency_source` (`"Direct"` = none) | `agency_id` (NULL = Direct) |
| `poc` | `poc_user_id` → `users.id` |
| ad video `editor_id` (null = unassigned), `editor_assigned_to` (name) | `ad_videos.editor_id` → `users.id` |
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
- Orders (`orders`) are seeded as one row per order (sample data); real data will come from the order system.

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
  src/auth.js              JWT (HS256, Web Crypto), tokenClaims + loadUser (sign-in check)
  src/passwords.js         base64 password storage
  src/base64.js            base64 / base64url without Buffer
  src/config.js            settings (from process.env or the Worker's env)
  src/db/database.js       async database API (all / get / run / batch) over node:sqlite, sql.js or D1
  src/db/migrations.js     applies migrations/*.sql locally (same d1_migrations table as wrangler)
  src/db/migrate.js        legacy fixes for local databases made before migrations/ existed
  src/db/index.js          Node only: open DB file, apply migrations, seed on first run
  src/db/seed.js           loads sampleData.js + sign-in accounts on first start
  src/db/sampleData.js     the sample campaigns, agencies, Meta Ads rows and service catalog (1001–1007, used by the tests)
  src/db/sampleScenarios.js  campaigns 1008+ with their orders / ads, built from short definitions to cover every scenario
                             (all workflow states, coupon periods and reuse, order edge cases, insight lags and Top 5 ties)
  src/services/campaigns.js  campaign + workflow business logic
  src/services/adVideos.js   ad videos: add, assign editor, editor / perf workflow
  src/services/shared.js     helpers used by campaigns.js and adVideos.js
  src/services/masters.js    agencies, categories & services
  src/services/performance.js  Influencer Performance reports (coupons, Meta Ads)
  src/services/lookups.js    name → id conversions
  src/services/users.js      login
  src/services/mail.js       sendMail: email through Gmail, with its templates (setup: DEPLOYMENT.md 3.7)
  test/api.test.js         end-to-end tests
```
