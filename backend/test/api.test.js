// End-to-end tests for every endpoint and business rule. Uses a throw-away in-memory database.
// Run: npm test   (inside backend/)   or   npm run backend:test   (project root)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../src/db/index.js";
import { migrate } from "../src/db/migrate.js";
import { createServer } from "../src/server.js";
import { campaigns as sampleCampaigns } from "../src/db/sampleData.js";

let server;
let base;
const tokens = {};

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const as = (who) => ({
  get: (path) => call("GET", path, { token: tokens[who] }),
  post: (path, body) => call("POST", path, { token: tokens[who], body }),
  patch: (path, body) => call("PATCH", path, { token: tokens[who], body }),
});

before(async () => {
  server = createServer({ db: openDatabase(":memory:"), log: { error() {} } });
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://localhost:${server.address().port}/api/v1`;
  const accounts = {
    admin: ["admin@yesmadam.com", "admin123"],
    lead: ["lead@yesmadam.com", "demo123"],
    editor: ["priya.mehta@yesmadam.com", "demo123"],
    editorLead: ["editorlead@yesmadam.com", "demo123"],
    perf: ["perf@yesmadam.com", "demo123"],
  };
  for (const [who, [email, password]] of Object.entries(accounts)) {
    const res = await call("POST", "/auth/login", { body: { email, password } });
    assert.equal(res.status, 200, `${who} can sign in`);
    tokens[who] = res.body.token;
  }
});
after(() => new Promise((resolve) => server.close(resolve)));

test("passwords are stored base64-encoded", () => {
  const rows = server.db.raw.prepare("SELECT email, password_hash FROM users WHERE email IN ('admin@yesmadam.com', 'lead@yesmadam.com')").all();
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.email, r.password_hash])), { "admin@yesmadam.com": "b64$YWRtaW4xMjM=", "lead@yesmadam.com": "b64$ZGVtbzEyMw==" });
});

test("an old plain-text password still signs in and is switched to base64", async () => {
  server.db.raw.prepare("UPDATE users SET password_hash = 'demo123' WHERE email = 'editorlead@yesmadam.com'").run();
  assert.equal((await call("POST", "/auth/login", { body: { email: "editorlead@yesmadam.com", password: "demo123" } })).status, 200);
  assert.equal(server.db.raw.prepare("SELECT password_hash FROM users WHERE email = 'editorlead@yesmadam.com'").get().password_hash, "b64$ZGVtbzEyMw==");
});

test("an empty stored password never signs in", async () => {
  const { verifyPassword } = await import("../src/passwords.js");
  assert.equal(verifyPassword("", ""), false);
  assert.equal(verifyPassword("", "b64$"), false);
  assert.equal(verifyPassword("", null), false);
});

test("sign-in pauses after 10 wrong passwords for one email; a correct sign-in clears the count", async () => {
  const attempt = (email, password) => call("POST", "/auth/login", { body: { email, password } });
  for (let i = 0; i < 10; i++) assert.equal((await attempt("nobody@yesmadam.com", "wrong")).status, 401);
  const paused = await attempt("Nobody@yesmadam.com", "wrong"); // email case does not matter
  assert.equal(paused.status, 429);
  assert.equal(paused.body.error.code, "TOO_MANY_ATTEMPTS");

  assert.equal((await attempt("lead@yesmadam.com", "wrong")).status, 401); // other emails are not affected
  assert.equal((await attempt("lead@yesmadam.com", "demo123")).status, 200);
  assert.equal(server.db.raw.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE email = 'lead@yesmadam.com'").get().n, 0);
});

test("auth: wrong password → 401, no token → 401, login returns the user", async () => {
  assert.equal((await call("POST", "/auth/login", { body: { email: "admin@yesmadam.com", password: "nope" } })).status, 401);
  assert.equal((await call("GET", "/campaigns")).status, 401);
  assert.equal((await call("GET", "/campaigns", { token: "a.b.c" })).status, 401);
  const { body } = await call("POST", "/auth/login", { body: { email: "admin@yesmadam.com", password: "admin123" } });
  assert.equal(body.user.name, "Workspace Admin");
  assert.deepEqual(body.user.roles, ["admin", "influencer", "influencer_lead"]);
});

test("GET /campaigns returns the UI shape with computed fields", async () => {
  const { status, body } = await as("admin").get("/campaigns");
  assert.equal(status, 200);
  assert.equal(body.length, sampleCampaigns.length); // 1001–1007 + the scenario campaigns (sampleScenarios.js)
  const c = body.find((x) => x.id === 1001);
  assert.equal(c.category, "Beauty");
  assert.equal(c.services, "Korean Waxing ritual");
  assert.equal(c.agency_source, "Direct");
  assert.equal(c.poc, "kashish");
  assert.equal(c.editor_assigned_to, "Priya Mehta");
  assert.equal(c.approval_status, "Live");
  assert.equal(c.coupon_end_date, "2026-02-04"); // sample data: coupons end 30 days after going live
  assert.equal(c.total_engagement, 887 + 11 + 372 + 4 + 258);
  assert.equal(c.coupons_applied, 6); // sample orders in its period (one before Live Date is left out)
  assert.equal(c.coupons_redeemed, 4); // ORDER COMPLETED / ORDER FEEDBACK DONE only
  assert.equal(c.comment_added, "Yes");
  assert.equal(c.editor_status_history.at(-1).status, c.editor_status);
});

test("POST /campaigns: POC = signed-in user, every status Pending with a matching first history row", async () => {
  const { status, body } = await as("admin").post("/campaigns", {
    influencer_name: "New Creator", platform: "Instagram", gender: "Female", category: "Beauty", services: "Korean Mani Pedi",
    agency_source: "blue jelly", live_date: "2026-12-01", influencer_fee: 1000, agency_fee: 200, poc: "someone else",
    approval_status: "Approved", // ignored: statuses are owned by the server
  });
  assert.equal(status, 201);
  assert.equal(body.poc, "Workspace Admin");
  assert.equal(body.agency_source, "Blue Jelly");
  assert.equal(body.coupon_end_date, ""); // never filled automatically
  assert.equal(body.total_cost, 1200);
  assert.ok(!("campaign_status" in body), "campaign_status was removed (Locked = approval Approved)");
  for (const [statusKey, historyKey] of [["approval_status", "approval_history"], ["editor_status", "editor_status_history"]]) {
    assert.equal(body[statusKey], "Pending");
    assert.equal(body[historyKey].length, 1);
    assert.equal(body[historyKey][0].status, "Pending");
    assert.equal(body[historyKey][0].user, "Workspace Admin");
  }
  // perf does not exist until editor status is Closed
  assert.equal(body.perf_team_status, null);
  assert.deepEqual(body.perf_team_history, []);
});

test("POST /campaigns: validation errors", async () => {
  const api = as("admin");
  assert.equal((await api.post("/campaigns", { influencer_name: "  " })).status, 400);
  assert.equal((await api.post("/campaigns", { influencer_name: "X", male_audience_pct: 140 })).status, 400);
  assert.equal((await api.post("/campaigns", { influencer_name: "X", agency_source: "Nobody Media" })).status, 400);
  assert.equal((await api.post("/campaigns", { influencer_name: "X", category: "Beauty", services: "" })).status, 400);
  // NAINAXO100 is used by campaign 1001 until 2026-02-04
  assert.equal((await api.post("/campaigns", { influencer_name: "X", coupon_code: "NAINAXO100", live_date: "2026-01-20" })).status, 409);
});

test("a coupon code needs a Live Date (create and edit)", async () => {
  const api = as("admin");
  const noLiveDate = await api.post("/campaigns", { influencer_name: "Coupon Test", coupon_code: "CPNTEST1" });
  assert.equal(noLiveDate.status, 400);
  assert.equal(noLiveDate.body.error.message, "Live Date is required when a Coupon Code is entered.");

  const created = await api.post("/campaigns", { influencer_name: "Coupon Test", coupon_code: "CPNTEST1", live_date: "2026-03-01" });
  assert.equal(created.status, 201);
  const id = created.body.id;
  // Edit: clearing Live Date while the saved coupon stays → 400; clearing both → fine.
  assert.equal((await api.patch(`/campaigns/${id}`, { live_date: "" })).status, 400);
  assert.equal((await api.patch(`/campaigns/${id}`, { live_date: "", coupon_code: "" })).status, 200);
  // Edit: adding a coupon to a campaign without Live Date → 400.
  assert.equal((await api.patch(`/campaigns/${id}`, { coupon_code: "CPNTEST2" })).status, 400);
  // Coupon End Date cannot be before Live Date.
  assert.equal((await api.patch(`/campaigns/${id}`, { live_date: "2026-03-01", coupon_end_date: "2026-02-01" })).status, 400);
});

test("a coupon code can be reused once the earlier campaign's coupon has ended", async () => {
  const api = as("admin");
  const create = (live_date, coupon_code = "REUSE1") => api.post("/campaigns", { influencer_name: "Reuse Test", coupon_code, live_date });

  const first = await create("2026-05-01"); // Coupon End Date blank = still running
  assert.equal(first.status, 201);

  let res = await create("2026-07-01");
  assert.equal(res.status, 409);
  assert.match(res.body.error.message, /still open on campaign/);

  assert.equal((await api.patch(`/campaigns/${first.body.id}`, { coupon_end_date: "2026-06-30" })).status, 200);
  res = await create("2026-06-15"); // inside the first campaign's period
  assert.equal(res.status, 409);
  assert.match(res.body.error.message, /until 2026-06-30/);

  const second = await create("2026-07-01");
  assert.equal(second.status, 201);
  assert.equal((await create("2026-07-10", "reuse1")).status, 409); // capital/small letters ignored; second is open

  // The earlier campaign cannot be reopened past the later one's Live Date.
  res = await api.patch(`/campaigns/${first.body.id}`, { coupon_end_date: "" });
  assert.equal(res.status, 409);
  assert.match(res.body.error.message, /used again by campaign/);

  // Sales are split by date: each campaign counts only its own period.
  const now = new Date().toISOString();
  // One row per order; applied = orders placed, redeemed = completed orders only.
  const addOrder = server.db.raw.prepare(`INSERT INTO orders (coupon_code, order_date, order_status, created_at, modified_at)
    VALUES ('REUSE1', ?, ?, ?, ?)`);
  addOrder.run("2026-05-10", "ORDER COMPLETED", now, now);
  addOrder.run("2026-05-11", "NEW ORDER", now, now);
  addOrder.run("2026-07-05T11:30:00", "order feedback done", now, now);
  addOrder.run("2026-07-06", "ORDER_COMPLETED", now, now);
  addOrder.run("2026-07-07", "CANCELLED By Agent", now, now);
  const campaigns = (await api.get("/campaigns")).body;
  const byId = (id) => campaigns.find((c) => c.id === id);
  assert.equal(byId(first.body.id).coupons_applied, 2);
  assert.equal(byId(first.body.id).coupons_redeemed, 1);
  assert.equal(byId(second.body.id).coupons_applied, 3);
  assert.equal(byId(second.body.id).coupons_redeemed, 2);
});

test("PATCH /campaigns/:id edits fields but never workflow statuses", async () => {
  const api = as("admin");
  const before = (await api.get("/campaigns")).body.find((x) => x.id === 1002);
  const res = await api.patch("/campaigns/1002", { ...before, city: "Pune", editor_assigned_to: "Karan Verma", approval_status: "Approved", approval_history: [] });
  assert.equal(res.status, 200);
  assert.equal(res.body.city, "Pune");
  assert.equal(res.body.editor_assigned_to, "Karan Verma");
  assert.equal(res.body.approval_status, before.approval_status);
  assert.equal(res.body.approval_history.length, before.approval_history.length);
  assert.equal(res.body.modified_by, "Workspace Admin");
  assert.equal((await api.patch("/campaigns/1002", { editor_assigned_to: "Ghost" })).status, 400);
  assert.equal((await api.patch("/campaigns/9999", { city: "X" })).status, 404);
});

test("activities follow the workflow rules and keep status = last history row", async () => {
  const created = (await as("admin").post("/campaigns", { influencer_name: "Flow Test" })).body;
  const path = `/campaigns/${created.id}/activities`;

  // Influencer lead cannot act on "Pending" (that stage belongs to the influencer) → 403
  assert.equal((await as("lead").post(path, { workflow: "approval", status: "Sent for approval", comment: "x" })).status, 403);
  // Comment is required → 400
  assert.equal((await as("admin").post(path, { workflow: "approval", status: "Sent for approval", comment: " " })).status, 400);

  const leadId = (await as("admin").get("/users/roles")).body.find((u) => u.name === "Influencer Lead").user_id;
  let res = await as("admin").post(path, { workflow: "approval", status: "Sent for approval", comment: "Please review", sent_to: leadId });
  assert.equal(res.status, 200);
  res = await as("lead").post(path, { workflow: "approval", status: "Approved", comment: "Looks good" });
  assert.equal(res.status, 200);
  assert.equal(res.body.approval_status, "Approved");
  assert.deepEqual(res.body.approval_history.map((e) => e.status), ["Pending", "Sent for approval", "Approved"]);
  assert.equal(res.body.approval_history.at(-1).user, "Influencer Lead");
  assert.equal(res.body.approval_history.at(-1).comment, "Looks good");

  // Approved → Live: influencer role only; Live date + Video link are required and travel with the step
  assert.equal((await as("lead").post(path, { workflow: "approval", status: "Live", comment: "x" })).status, 403);
  res = await as("admin").post(path, { workflow: "approval", status: "Live", comment: "Posted" });
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /Live date is required/);
  res = await as("admin").post(path, { workflow: "approval", status: "Live", comment: "Posted", live_date: "2026-12-01" });
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /Video link is required/);
  res = await as("admin").post(path, { workflow: "approval", status: "Live", comment: "Posted", live_date: "1 Dec", video_link: "https://ig/x" });
  assert.equal(res.status, 400); // bad date
  assert.equal((await as("admin").get("/campaigns")).body.find((c) => c.id === created.id).approval_status, "Approved"); // nothing saved
  res = await as("admin").post(path, { workflow: "approval", status: "Live", comment: "Posted", live_date: "2026-12-01", video_link: " https://ig/x " });
  assert.equal(res.status, 200);
  assert.equal(res.body.approval_status, "Live");
  assert.equal(res.body.live_date, "2026-12-01");
  assert.equal(res.body.coupon_end_date, ""); // going Live does not set a Coupon End Date
  assert.equal(res.body.video_link, "https://ig/x");
  assert.deepEqual(res.body.approval_history.map((e) => e.status), ["Pending", "Sent for approval", "Approved", "Live"]);
  // Live is final
  assert.equal((await as("admin").post(path, { workflow: "approval", status: "Dropped", comment: "x" })).status, 403);
  // Approved → Dropped (sample campaign 1004 is Approved)
  assert.equal((await as("lead").post("/campaigns/1004/activities", { workflow: "approval", status: "Dropped", comment: "x" })).status, 403);
  res = await as("admin").post("/campaigns/1004/activities", { workflow: "approval", status: "Dropped", comment: "Influencer backed out" });
  assert.equal(res.status, 200);
  assert.equal(res.body.approval_status, "Dropped");

  // Editor flow with output URL
  res = await as("editor").post(path, { workflow: "editor", status: "WIP", comment: "Editing", editor_output_url: "https://drive/x" });
  assert.equal(res.body.editor_status, "WIP");
  assert.equal(res.body.editor_output_url, "https://drive/x");

  // Perf is blocked until editor status is Closed — for the perf team and for admin
  for (const who of ["perf", "admin"]) {
    const blocked = await as(who).post(path, { workflow: "perf", status: "Live", comment: "too early", per_live_date: "2026-12-05" });
    assert.equal(blocked.status, 403);
    assert.match(blocked.body.error?.message ?? JSON.stringify(blocked.body), /editor status is Closed/);
  }
  assert.equal((await as("perf").get("/editing-go-live")).body.find((c) => c.id === created.id).perf_team_status, null);

  // Editor → Sent for approval → Closed: perf starts at "Pending" with one history row by the editor lead
  const editorLeadId = (await as("admin").get("/users/roles")).body.find((u) => u.name === "Editor Lead").user_id;
  res = await as("editor").post(path, { workflow: "editor", status: "Sent for approval", comment: "Cut ready", sent_to: editorLeadId });
  assert.equal(res.body.perf_team_status, null);
  res = await as("editorLead").post(path, { workflow: "editor", status: "Closed", comment: "Approved cut" });
  assert.equal(res.status, 200);
  assert.equal(res.body.editor_status, "Closed");
  assert.equal(res.body.perf_team_status, "Pending");
  assert.equal(res.body.perf_team_history.length, 1);
  assert.equal(res.body.perf_team_history[0].status, "Pending");
  assert.equal(res.body.perf_team_history[0].user, "Editor Lead");
  assert.equal(res.body.perf_team_history[0].comment, "Editing closed – ready for perf team");

  // Perf flow with live date + ads name (now allowed)
  res = await as("perf").post(path, { workflow: "perf", status: "Live", comment: "Live now", per_live_date: "2026-12-05", ads_name: "Ad A" });
  assert.equal(res.body.perf_team_status, "Live");
  assert.equal(res.body.per_live_date, "2026-12-05");
  assert.equal(res.body.ads_name, "Ad A");
  assert.equal(res.body.perf_team_history.at(-1).ads_name, "Ad A");

  // Unknown workflow / bad date
  assert.equal((await as("admin").post(path, { workflow: "nope", status: "x", comment: "x" })).status, 400);
  assert.equal((await as("perf").post(path, { workflow: "perf", status: "Dropped", comment: "x", per_live_date: "5 Dec" })).status, 400);

  // Perf Dropped is final: no more perf changes
  res = await as("perf").post(path, { workflow: "perf", status: "Dropped", comment: "Stopped ads" });
  assert.equal(res.body.perf_team_status, "Dropped");
  assert.equal((await as("admin").post(path, { workflow: "perf", status: "Pending", comment: "x" })).status, 403);
});

test("editor Dropped: perf never starts and stays blocked", async () => {
  const created = (await as("admin").post("/campaigns", { influencer_name: "Dropped Edit" })).body;
  const path = `/editing-go-live/${created.id}/activities`;
  let res = await as("editor").post(path, { workflow: "editor", status: "Dropped", comment: "Influencer backed out" });
  assert.equal(res.status, 200);
  assert.equal(res.body.editor_status, "Dropped");
  assert.equal(res.body.perf_team_status, null);
  assert.deepEqual(res.body.perf_team_history, []);
  for (const who of ["perf", "admin"]) {
    assert.equal((await as(who).post(path, { workflow: "perf", status: "Live", comment: "x" })).status, 403);
  }
});

test("migrate: perf_team_status allows NULL; untouched perf of campaigns whose editing is not Closed is cleared", () => {
  const db = openDatabase(":memory:").raw; // migrate works on the synchronous database
  const notNull = () => db.prepare("PRAGMA table_info(influencer_campaigns)").all().find((c) => c.name === "perf_team_status").notnull;
  const perfOf = (id) => db.prepare("SELECT perf_team_status AS s FROM influencer_campaigns WHERE id = ?").get(id).s;
  const historyOf = (id) => db.prepare("SELECT COUNT(*) AS n FROM perf_team_history WHERE campaign_id = ?").get(id).n;

  // Turn the table back into the old shape: perf_team_status NOT NULL DEFAULT 'Pending', filled everywhere
  const createSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'influencer_campaigns'").get().sql;
  db.exec("PRAGMA foreign_keys = OFF");
  db.exec("UPDATE influencer_campaigns SET perf_team_status = 'Pending' WHERE perf_team_status IS NULL");
  db.exec(createSql
    .replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?influencer_campaigns/i, "CREATE TABLE old_campaigns")
    .replace(/perf_team_status\s+TEXT,/, "perf_team_status TEXT NOT NULL DEFAULT 'Pending',"));
  db.exec("INSERT INTO old_campaigns SELECT * FROM influencer_campaigns");
  db.exec("DROP TABLE influencer_campaigns");
  db.exec("ALTER TABLE old_campaigns RENAME TO influencer_campaigns");
  db.exec("PRAGMA foreign_keys = ON");
  assert.equal(notNull(), 1);

  // Old automatic perf rows: one campaign untouched, one whose perf already moved to Rejected
  const [untouched, moved] = db.prepare("SELECT id FROM influencer_campaigns WHERE editor_status <> 'Closed' ORDER BY id").all().map((r) => r.id);
  const addPerf = db.prepare("INSERT INTO perf_team_history (campaign_id, status, remarks, created_at, modified_at) VALUES (?, ?, '', '2026-01-01', '2026-01-01')");
  addPerf.run(untouched, "Pending");
  addPerf.run(moved, "Pending");
  addPerf.run(moved, "Rejected");
  db.prepare("UPDATE influencer_campaigns SET perf_team_status = 'Rejected' WHERE id = ?").run(moved);
  const liveBefore = db.prepare("SELECT COUNT(*) AS n FROM influencer_campaigns WHERE perf_team_status = 'Live'").get().n;

  migrate(db);
  assert.equal(notNull(), 0);
  assert.equal(perfOf(untouched), null);
  assert.equal(historyOf(untouched), 0);
  assert.equal(perfOf(moved), "Rejected"); // already moved: left as it is
  assert.equal(historyOf(moved), 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM influencer_campaigns WHERE perf_team_status = 'Live'").get().n, liveBefore);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);

  migrate(db); // running again changes nothing
  assert.equal(perfOf(moved), "Rejected");
});

test("migrate: drops the old campaign_status column; Approved + Live campaigns move to approval Live", () => {
  const db = openDatabase(":memory:").raw; // migrate works on the synchronous database
  db.exec("ALTER TABLE influencer_campaigns ADD COLUMN campaign_status TEXT NOT NULL DEFAULT 'Pending'");
  db.exec("UPDATE influencer_campaigns SET approval_status = 'Approved', campaign_status = 'Live' WHERE id = 1004");
  db.exec("UPDATE influencer_campaigns SET approval_status = 'Pending', campaign_status = 'Live' WHERE id = 1005");
  migrate(db);
  const cols = db.prepare("PRAGMA table_info(influencer_campaigns)").all().map((c) => c.name);
  assert.ok(!cols.includes("campaign_status"));
  assert.equal(db.prepare("SELECT approval_status AS s FROM influencer_campaigns WHERE id = 1004").get().s, "Live");
  assert.equal(db.prepare("SELECT status FROM approval_history WHERE campaign_id = 1004 ORDER BY id DESC LIMIT 1").get().status, "Live");
  assert.equal(db.prepare("SELECT approval_status AS s FROM influencer_campaigns WHERE id = 1005").get().s, "Pending");
  migrate(db); // running again changes nothing
});

test("GET /users/roles: one row per active user with their roles", async () => {
  const { status, body } = await as("admin").get("/users/roles");
  assert.equal(status, 200);
  const admin = body.find((u) => u.name === "Workspace Admin");
  assert.deepEqual(Object.keys(admin), ["user_id", "name", "roles"]);
  assert.deepEqual(admin.roles, ["admin", "influencer", "influencer_lead"]);
  assert.ok(!body.some((u) => u.name === "System import"), "inactive users are left out");
  assert.ok(!body.some((u) => u.name === "Neha Kapoor"), "users without a role are left out");
});

test("Send to: required for Sent for approval, must have the stage role, saved on history and campaign", async () => {
  const users = (await as("admin").get("/users/roles")).body;
  const idOf = (name) => users.find((u) => u.name === name).user_id;
  const created = (await as("admin").post("/campaigns", { influencer_name: "Send To Test" })).body;
  const path = `/campaigns/${created.id}/activities`;

  // missing / wrong person → 400
  let res = await as("admin").post(path, { workflow: "approval", status: "Sent for approval", comment: "x" });
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /Send to is required for "Sent for approval"/);
  res = await as("admin").post(path, { workflow: "approval", status: "Sent for approval", comment: "x", sent_to: idOf("Editor Lead") });
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /influencer_lead/);

  // right person → saved on the history row and the campaign
  res = await as("admin").post(path, { workflow: "approval", status: "Sent for approval", comment: "Please review", sent_to: idOf("Influencer Lead") });
  assert.equal(res.status, 200);
  assert.equal(res.body.approval_sent_to, "Influencer Lead");
  assert.equal(res.body.approval_sent_to_id, idOf("Influencer Lead"));
  assert.equal(res.body.approval_history.at(-1).sent_to, "Influencer Lead");
  assert.equal(res.body.approval_history[0].sent_to, "");

  // editor review goes to an editor lead and is stored apart from editor_assigned_to
  await as("admin").post(path, { workflow: "editor", status: "WIP", comment: "start" });
  res = await as("admin").post(path, { workflow: "editor", status: "Sent for approval", comment: "cut ready", sent_to: idOf("Priya Mehta") });
  assert.equal(res.status, 400, "an editor cannot review");
  res = await as("admin").post(path, { workflow: "editor", status: "Sent for approval", comment: "cut ready", sent_to: idOf("Editor Lead") });
  assert.equal(res.status, 200);
  assert.equal(res.body.editor_approval_sent_to, "Editor Lead");
  assert.equal(res.body.editor_assigned_to, "");
  assert.equal(res.body.editor_status_history.at(-1).sent_to, "Editor Lead");

  // other stages ignore sent_to
  res = await as("admin").post(path, { workflow: "editor", status: "Closed", comment: "done", sent_to: idOf("Priya Mehta") });
  assert.equal(res.status, 200);
  assert.equal(res.body.editor_approval_sent_to, "Editor Lead");
  assert.equal(res.body.editor_status_history.at(-1).sent_to, "");
});

test("an older database gets the new sent_to columns added on start", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { migrate } = await import("../src/db/migrate.js");
  const old = new DatabaseSync(":memory:");
  old.exec("CREATE TABLE influencer_campaigns (id INTEGER PRIMARY KEY); CREATE TABLE approval_history (id INTEGER PRIMARY KEY); CREATE TABLE editor_status_history (id INTEGER PRIMARY KEY); CREATE TABLE users (id INTEGER PRIMARY KEY);");
  migrate(old);
  migrate(old); // safe to run twice
  const cols = (t) => old.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  assert.ok(cols("influencer_campaigns").includes("approval_sent_to"));
  assert.ok(cols("influencer_campaigns").includes("editor_approval_sent_to"));
  assert.ok(cols("approval_history").includes("sent_to"));
  assert.ok(cols("editor_status_history").includes("sent_to"));
});

test("Editing & Go-Live: own GET with page columns, activities limited to editor / perf", async () => {
  const rows = (await as("admin").get("/editing-go-live")).body;
  assert.ok(rows.length >= 7);
  assert.equal(rows[0].influencer_fee, undefined);
  assert.ok("editor_status_history" in rows[0]);
  const target = rows.find((r) => r.editor_status === "Pending" && r.editor_assigned_to);
  assert.equal((await as("admin").post(`/editing-go-live/${target.id}/activities`, { workflow: "approval", status: "Dropped", comment: "x" })).status, 400);
  const res = await as("admin").post(`/editing-go-live/${target.id}/activities`, { workflow: "editor", status: "WIP", comment: "start" });
  assert.equal(res.status, 200);
  assert.equal(res.body.editor_status, "WIP");
  assert.equal(res.body.influencer_fee, undefined);
});

test("agencies: create, duplicate name → 409, update", async () => {
  const api = as("admin");
  const created = await api.post("/agencies", { agency_name: "Fresh Media", poc: "Asha", mobile_number: "99999" });
  assert.equal(created.status, 201);
  assert.equal(created.body.created_by, "Workspace Admin");
  assert.equal((await api.post("/agencies", { agency_name: "fresh media" })).status, 409);
  assert.equal((await api.post("/agencies", { agency_name: "" })).status, 400);
  const updated = await api.patch(`/agencies/${created.body.id}`, { agency_name: "Fresh Media Co", poc: "Asha", mobile_number: "1" });
  assert.equal(updated.body.agency_name, "Fresh Media Co");
  assert.equal((await api.get("/agencies")).body[0].agency_name, "Fresh Media Co");
});

test("categories & services: create, duplicates → 409, catalog shows active ones", async () => {
  const api = as("admin");
  const cat = await api.post("/categories", { name: "Wellness" });
  assert.equal(cat.status, 201);
  assert.equal(cat.body.service_count, 0);
  assert.equal((await api.post("/categories", { name: "wellness" })).status, 409);
  const svc = await api.post("/services", { category_id: cat.body.id, service_name: "Head Massage" });
  assert.equal(svc.status, 201);
  assert.equal(svc.body.category, "Wellness");
  assert.equal((await api.post("/services", { category_id: cat.body.id, service_name: "head massage" })).status, 409);
  assert.equal((await api.post("/services", { category_id: 99999, service_name: "X" })).status, 400);
  const catalog = (await api.get("/services")).body;
  assert.ok(catalog.some((s) => s.category === "Wellness" && s.service_name === "Head Massage"));
  assert.ok((await api.get("/services/all")).body.length >= catalog.length);
});

test("Influencer Performance: Meta Ads rows carry campaign details; dates filter on the server", async () => {
  const api = as("admin");
  const rows = (await api.get("/influencer-performance/ads")).body;
  // Campaigns 1001–1007: only the two whose ads are live (perf Live). Scenario campaigns (1008+) add more.
  const sample = (list) => list.map((r) => r.campaign_id).filter((id) => id <= 1007);
  assert.equal(sample(rows).length, 2);
  assert.equal(rows[0].campaign_id, 1001);
  assert.equal(rows[0].influencer_name, "Naina Pahwa");
  assert.equal(rows[0].inf_live_date, "2026-01-05");
  assert.equal(rows[0].report_date, "2026-01-31");
  assert.ok("profile_url" in rows[0] && "editor_output_url" in rows[0] && "category" in rows[0]);

  assert.deepEqual(sample((await api.get("/influencer-performance/ads?year=2026&month=2")).body), [1003]);
  assert.deepEqual(sample((await api.get("/influencer-performance/ads?report_month=2026-01")).body), [1001]);
  assert.equal((await api.get("/influencer-performance/ads?month=13")).status, 400);
  assert.equal((await api.get("/influencer-performance/ads?report_month=2026-1")).status, 400);
});

test("Influencer Performance: coupon report counts applied, redeemed and cancelled orders", async () => {
  const api = as("admin");
  const rows = (await api.get("/influencer-performance/coupons")).body;
  // Only campaigns with a Live Date and a coupon code, newest Live Date first. Earlier tests add
  // campaigns too, so check the sample ones: 1001, 1003, 1006 have both; 1002 has no Live Date.
  assert.ok(rows.every((r) => r.live_date && r.coupon_code));
  assert.deepEqual(rows.map((r) => r.campaign_id).filter((id) => id >= 1001 && id <= 1007), [1003, 1006, 1001]);
  const naina = rows.find((r) => r.campaign_id === 1001);
  assert.equal(naina.coupons_applied, 6); // the order before the Live Date is left out
  assert.equal(naina.coupons_redeemed, 4);
  assert.equal(naina.cancelled_orders, 1);
  assert.equal(typeof naina.total_cost, "number");
  // Live Date 2026-01-05; orders on days 1, 4 | 9 | 15, 22, 28 after it.
  assert.deepEqual([naina.orders_0_7, naina.orders_8_14, naina.orders_15_30, naina.orders_31_plus], [2, 1, 3, 0]);
  for (const r of rows) {
    assert.equal(r.orders_0_7 + r.orders_8_14 + r.orders_15_30 + r.orders_31_plus, r.coupons_applied);
  }

  const january = (await api.get("/influencer-performance/coupons?year=2026&month=1")).body;
  assert.ok(january.every((r) => r.live_date.startsWith("2026-01")));
  assert.deepEqual(january.map((r) => r.campaign_id).filter((id) => id >= 1001 && id <= 1007), [1006, 1001]);
  assert.equal((await api.get("/influencer-performance/coupons?year=1999")).status, 400);
});

test("Influencer Performance: orders are those in each campaign's coupon period", async () => {
  const api = as("admin");
  const rows = (await api.get("/influencer-performance/orders")).body;
  const naina = rows.filter((r) => r.campaign_id === 1001);
  assert.equal(naina.length, 6); // the 2025-12-28 order is before the Live Date
  assert.ok(naina.every((r) => r.order_date >= "2026-01-05"));
  assert.equal(naina.filter((r) => r.payment_source.toLowerCase() === "paylater").length, 1);
  const first = naina[0];
  for (const key of ["customer_name", "mobile", "order_id", "order_date", "booking_date", "category_name", "order_status",
    "payment_source", "additional_comment", "action_type", "reason", "feedback", "coupon_code", "category", "region",
    "city", "order_category"]) {
    assert.ok(key in first, key);
  }
  // Sample orders carry their own city and category; category_name uses the order's category when it has one.
  assert.ok(naina.every((r) => r.city && r.order_category && r.category_name === r.order_category));
  // JANIKAA100 has one order without a category: order_category stays blank (the matrix shows "Others"),
  // category_name falls back to the campaign's category.
  const noCategory = rows.find((r) => r.order_id === "YM-260219-1005");
  assert.equal(noCategory.order_category, "");
  assert.ok(noCategory.category_name);
  assert.equal(rows.find((r) => r.order_id === "YM-260226-1748").city, ""); // no city → the matrix's "No city" row

  const february = (await api.get("/influencer-performance/orders?year=2026&month=2")).body;
  assert.ok(february.length > 0 && february.every((r) => r.coupon_code === "JANIKAA100" || r.campaign_id > 1007));
});

test("Month / Year filters run on the server for /campaigns, /editing-go-live and /pipeline-summary", async () => {
  const api = as("admin");
  const iso = (await api.post("/campaigns", { influencer_name: "Date Filter ISO", date: "2025-03-15" })).body;
  const named = (await api.post("/campaigns", { influencer_name: "Date Filter Named", date: "March 2024" })).body;
  const ids = (res) => res.body.map((c) => c.id);

  // Sample campaigns are all "Jan-2026".
  const january = await api.get("/campaigns?years=2026&months=1");
  assert.equal(january.status, 200);
  assert.ok([1001, 1002, 1003].every((id) => ids(january).includes(id)));
  assert.ok(!ids(january).includes(iso.id) && !ids(january).includes(named.id));

  assert.deepEqual(ids(await api.get("/campaigns?years=2025")).filter((id) => id === iso.id), [iso.id]);
  assert.ok(!ids(await api.get("/campaigns?years=2025")).includes(1001));
  assert.ok(ids(await api.get("/campaigns?years=2024,2025&months=3")).includes(named.id)); // "March 2024" read as 2024-03
  assert.ok(ids(await api.get("/editing-go-live?year=2025&month=3")).includes(iso.id));
  assert.ok(ids(await api.get("/pipeline-summary?years=2024")).includes(named.id));
  assert.ok((await api.get("/campaigns")).body.length >= 9); // no filter = all

  assert.equal((await api.get("/campaigns?months=13")).status, 400);
  assert.equal((await api.get("/campaigns?years=abc")).status, 400);
});

test("Pipeline Summary: one slim row per campaign; counts match /campaigns; since + sent back from histories", async () => {
  const { STATUS_GROUPS, statusGroup } = await import("../../frontend/src/utils/workflows.js");
  const api = as("admin");
  const full = (await api.get("/campaigns")).body;
  const rows = (await api.get("/pipeline-summary")).body;
  assert.equal(rows.length, full.length);

  // no histories or personal fields
  for (const field of ["mobile", "approval_history", "editor_status_history", "perf_team_history", "influencer_fee"]) {
    assert.equal(rows[0][field], undefined, `${field} is not sent`);
  }

  // every approval status is in exactly one group → the groups add up to Submitted
  const byGroup = {};
  for (const row of rows) {
    const group = statusGroup({ approval_status: row.approval_status }, "approval");
    assert.ok(group, `${row.approval_status} has a group`);
    byGroup[group] = (byGroup[group] ?? 0) + 1;
  }
  assert.equal(Object.values(byGroup).reduce((a, b) => a + b, 0), rows.length);
  assert.ok(Object.keys(byGroup).every((k) => STATUS_GROUPS.approval.some((g) => g.key === k)));

  // amount, statuses and approval "sent back" match the full campaigns
  for (const c of full) {
    const row = rows.find((r) => r.id === c.id);
    assert.equal(row.amount, c.total_cost);
    assert.equal(row.approval_status, c.approval_status);
    assert.equal(row.perf_team_status, c.perf_team_status);
    assert.equal(row.approval_sent_back, c.approval_history.filter((h) => h.status === "Changes Requested").length);
    assert.equal(row.approval_since, c.approval_history.at(-1)?.created_at ?? c.created_at);
  }

  // editor: Sent for approval → WIP counts as sent back; WIP since = that step
  const editorLead = (await api.get("/users/roles")).body.find((u) => u.roles.includes("editor_lead"));
  const created = (await api.post("/campaigns", { influencer_name: "Pipeline Test", date: "2026-11-01" })).body;
  await api.post(`/campaigns/${created.id}/activities`, { workflow: "editor", status: "WIP", comment: "start" });
  await api.post(`/campaigns/${created.id}/activities`, { workflow: "editor", status: "Sent for approval", comment: "done", sent_to: editorLead.user_id });
  const back = await api.post(`/campaigns/${created.id}/activities`, { workflow: "editor", status: "WIP", comment: "redo" });
  assert.equal(back.status, 200);
  const row = (await api.get("/pipeline-summary")).body.find((r) => r.id === created.id);
  assert.equal(row.editor_status, "WIP");
  assert.equal(row.editor_sent_back, 1);
  assert.equal(row.editor_since, back.body.editor_status_history.at(-1).created_at);
  assert.equal(row.dropped_after_approval, false);

  // dialog data for one campaign: histories, but still no personal fields
  const one = await api.get(`/pipeline-summary/${created.id}`);
  assert.equal(one.status, 200);
  assert.equal(one.body.editor_status_history.length, 4);
  assert.equal(one.body.mobile, undefined);
  assert.equal((await api.get("/pipeline-summary/999999")).status, 404);
});
