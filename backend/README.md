# Brand Workspace — dummy backend

A small but real backend for the Brand Workspace frontend: **Node's built-in HTTP server + SQLite**
(`node:sqlite`). **No npm packages.** It exists so the team can see — and run — the backend
business logic before the production backend is built.

- Tables follow **`Brand_Workspace_Backend_ERD.excalidraw`** (draft v9) column for column.
- Endpoints, paths and JSON shapes are exactly what the frontend calls (`src/utils/api.js`).
- Any backend that keeps the same paths and JSON can replace this one with **no frontend change**.

Requires **Node 22.13+** (uses `node:sqlite`).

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
| `npm run backend` | Start the API (port `PORT`, default 4000) |
| `npm run backend:test` | End-to-end tests of every endpoint and rule (in-memory database) |
| `npm run backend:reset-db` | Delete the database; it is re-created with sample data on next start |

Settings (environment variables): `PORT`, `DB_PATH` (`:memory:` for a throw-away DB),
`JWT_SECRET` (**change it anywhere shared**), `TOKEN_TTL_SECONDS`, `CORS_ORIGINS`.

### Sign-in accounts (sample data)

Passwords are stored in **plain text** in `users.password_hash` (dummy backend only — you can read
them straight from the database). A production backend must store a real hash in that column.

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
| | `GET /auth/me` | → `{ id, name, email, roles }` |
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

Saved views on Home are frontend-only config (`src/utils/savedViews.js`) — no endpoint.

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

The stages and who may act at each one live in **`src/utils/workflows.js`** — the same file the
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

- **Hash passwords.** This dummy stores them in plain text; production must use bcrypt / scrypt / argon2.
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
| `src/db/schema.sql` | Flyway/Liquibase migration (type mapping is at the top of the file) |
| `src/services/*.js` | `@Service` classes — one function per use case, rules commented |
| `src/routes.js` | `@RestController`s with the same paths |
| `src/auth.js` | Spring Security + JWT + `BCryptPasswordEncoder` (passwords are plain text here). **Keep the token payload** `{ sub, name, email, roles, exp }` — the frontend reads it |
| `src/http.js` error format | `@ControllerAdvice` returning `{ error: { code, message } }` |
| `test/api.test.js` | The same cases as integration tests |

Then build the frontend with `VITE_API_BASE_URL=https://<your-api>/api/v1 npm run build` — nothing else changes.

## Files

```
backend/
  src/server.js            HTTP server, CORS, auth check, error handling
  src/routes.js            every endpoint → service function
  src/http.js              tiny router, JSON helpers, error type
  src/auth.js              plain-text password check, JWT (HS256), requireUser
  src/config.js            settings
  src/db/schema.sql        tables (ERD v9)
  src/db/index.js          open DB, create tables, seed on first run, transactions
  src/db/seed.js           loads sampleData.js + sign-in accounts on first start
  src/db/sampleData.js     the sample campaigns, agencies, Meta Ads rows and service catalog
  src/services/campaigns.js  campaign + workflow business logic
  src/services/masters.js    agencies, categories & services, Meta Ads
  src/services/lookups.js    name → id conversions
  src/services/users.js      login
  test/api.test.js         end-to-end tests
```
