// End-to-end tests for every endpoint and business rule. Uses a throw-away in-memory database.
// Run: npm test   (inside backend/)   or   npm run backend:test   (project root)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../src/db/index.js";
import { createServer } from "../src/server.js";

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

test("passwords are stored in plain text", () => {
  const rows = server.db.prepare("SELECT email, password_hash FROM users WHERE email IN ('admin@yesmadam.com', 'lead@yesmadam.com')").all();
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.email, r.password_hash])), { "admin@yesmadam.com": "admin123", "lead@yesmadam.com": "demo123" });
});

test("an old hashed password still signs in and is switched to plain text", async () => {
  const { verifyPassword } = await import("../src/auth.js");
  const crypto = await import("node:crypto");
  const salt = "00112233445566778899aabbccddeeff";
  const hashed = ["scrypt", salt, crypto.scryptSync("demo123", salt, 32).toString("hex")].join("$");
  assert.ok(verifyPassword("demo123", hashed));
  server.db.prepare("UPDATE users SET password_hash = ? WHERE email = 'perf@yesmadam.com'").run(hashed);
  assert.equal((await call("POST", "/auth/login", { body: { email: "perf@yesmadam.com", password: "demo123" } })).status, 200);
  assert.equal(server.db.prepare("SELECT password_hash FROM users WHERE email = 'perf@yesmadam.com'").get().password_hash, "demo123");
});

test("auth: wrong password → 401, no token → 401, /auth/me returns the user", async () => {
  assert.equal((await call("POST", "/auth/login", { body: { email: "admin@yesmadam.com", password: "nope" } })).status, 401);
  assert.equal((await call("GET", "/campaigns")).status, 401);
  assert.equal((await call("GET", "/campaigns", { token: "a.b.c" })).status, 401);
  const me = await as("admin").get("/auth/me");
  assert.equal(me.body.name, "Workspace Admin");
  assert.deepEqual(me.body.roles, ["admin", "influencer", "influencer_lead"]);
});

test("GET /campaigns returns the UI shape with computed fields", async () => {
  const { status, body } = await as("admin").get("/campaigns");
  assert.equal(status, 200);
  assert.equal(body.length, 7);
  const c = body.find((x) => x.id === 1001);
  assert.equal(c.category, "Beauty");
  assert.equal(c.services, "Korean Waxing ritual");
  assert.equal(c.agency_source, "Direct");
  assert.equal(c.poc, "kashish");
  assert.equal(c.editor_assigned_to, "Priya Mehta");
  assert.equal(c.end_date, "2026-02-01");
  assert.equal(c.total_engagement, 887 + 11 + 372 + 4 + 258);
  assert.equal(c.coupons_applied, 35);
  assert.equal(c.coupons_redeemed, 34);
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
  assert.equal(body.end_date, "2026-12-31");
  assert.equal(body.total_cost, 1200);
  assert.equal(body.campaign_status, "Pending");
  for (const [statusKey, historyKey] of [["approval_status", "approval_history"], ["editor_status", "editor_status_history"], ["perf_team_status", "perf_team_history"]]) {
    assert.equal(body[statusKey], "Pending");
    assert.equal(body[historyKey].length, 1);
    assert.equal(body[historyKey][0].status, "Pending");
    assert.equal(body[historyKey][0].user, "Workspace Admin");
  }
});

test("POST /campaigns: validation errors", async () => {
  const api = as("admin");
  assert.equal((await api.post("/campaigns", { influencer_name: "  " })).status, 400);
  assert.equal((await api.post("/campaigns", { influencer_name: "X", male_audience_pct: 140 })).status, 400);
  assert.equal((await api.post("/campaigns", { influencer_name: "X", agency_source: "Nobody Media" })).status, 400);
  assert.equal((await api.post("/campaigns", { influencer_name: "X", category: "Beauty", services: "" })).status, 400);
  assert.equal((await api.post("/campaigns", { influencer_name: "X", coupon_code: "NAINAXO100" })).status, 409);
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

  // Editor flow with output URL; perf flow with live date + ads name
  res = await as("editor").post(path, { workflow: "editor", status: "WIP", comment: "Editing", editor_output_url: "https://drive/x" });
  assert.equal(res.body.editor_status, "WIP");
  assert.equal(res.body.editor_output_url, "https://drive/x");
  res = await as("perf").post(path, { workflow: "perf", status: "Live", comment: "Live now", per_live_date: "2026-12-05", ads_name: "Ad A" });
  assert.equal(res.body.perf_team_status, "Live");
  assert.equal(res.body.per_live_date, "2026-12-05");
  assert.equal(res.body.ads_name, "Ad A");
  assert.equal(res.body.perf_team_history.at(-1).ads_name, "Ad A");

  // Unknown workflow / bad date
  assert.equal((await as("admin").post(path, { workflow: "nope", status: "x", comment: "x" })).status, 400);
  assert.equal((await as("perf").post(path, { workflow: "perf", status: "Dropped", comment: "x", per_live_date: "5 Dec" })).status, 400);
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
  assert.match(res.body.error.message, /Choose whom to send it to/);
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

test("Meta Ads: rows carry campaign_id and campaign details", async () => {
  const rows = (await as("admin").get("/meta-ads")).body;
  assert.equal(rows.length, 7);
  assert.equal(rows[0].campaign_id, 1001);
  assert.equal(rows[0].influencer_name, "Naina Pahwa");
  assert.equal(rows[0].inf_live_date, "2026-01-02");
});
