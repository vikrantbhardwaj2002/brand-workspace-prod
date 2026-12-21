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
// Puts a campaign straight to "draft approved" with its posts Live (a post's Live date / Video link can
// only be entered once it is Live). A campaign without posts gets Post 1.
function makeLive(id) {
  const db = server.db.raw;
  const now = new Date().toISOString();
  db.prepare("UPDATE influencer_campaigns SET approval_stage = 'Shoot Aligned & Draft', approval_status = 'Approved' WHERE id = ?").run(id);
  if (!db.prepare("SELECT 1 FROM campaign_posts WHERE campaign_id = ?").all(id).length) {
    db.prepare("INSERT INTO campaign_posts (campaign_id, post_no, platform, created_at, modified_at) VALUES (?, 1, 'Others', ?, ?)").run(id, now, now);
  }
  db.prepare("UPDATE campaign_posts SET post_status = 'Live' WHERE campaign_id = ?").run(id);
}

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
  assert.equal(c.ad_video_editors, "Priya Mehta");
  assert.equal(c.approval_status, "Live");
  assert.equal(c.coupon_end_date, "2026-02-04"); // sample data: coupons end 30 days after going live
  assert.equal(c.total_engagement, 887 + 11 + 372 + 4 + 258);
  assert.equal(c.coupons_applied, 6); // sample orders in its period (one before Live Date is left out)
  assert.equal(c.coupons_redeemed, 4); // ORDER COMPLETED / ORDER FEEDBACK DONE only
  assert.equal(c.comment_added, "Yes");
  assert.equal(c.ad_videos.length, 1);
  assert.equal(c.ad_videos_ready, "1 of 1 ready"); // summed up over the ad videos
  assert.equal(c.ad_videos[0].video_status_history.at(-1).status, c.ad_videos[0].video_status);
});

test("Audience Age and Top Cities: saved as JSON, tidied, checked, and cleared with null", async () => {
  const api = as("admin");
  const created = await api.post("/campaigns", {
    influencer_name: "Audience Creator", platform: "Instagram", category: "Beauty", services: "Korean Mani Pedi",
    influencer_email: "audience@example.com",
    audience_age_distribution: { "35-44": "9.4", "18-24": 44.7, "25-34": 35.1, "45-54": "" }, // order and blanks tidied
    audience_city_distribution: [{ city: "  Mumbai ", pct: 16.4 }, { city: "Pune", pct: 26 }, { city: "", pct: "" }],
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.influencer_email, "audience@example.com");
  assert.deepEqual(created.body.audience_age_distribution, { "18-24": 44.7, "25-34": 35.1, "35-44": 9.4 });
  assert.deepEqual(Object.keys(created.body.audience_age_distribution), ["18-24", "25-34", "35-44"]);
  assert.deepEqual(created.body.audience_city_distribution, [{ city: "Pune", pct: 26 }, { city: "Mumbai", pct: 16.4 }]); // biggest first
  const id = created.body.id;
  const stored = server.db.raw.prepare("SELECT audience_age_distribution, audience_city_distribution FROM influencer_campaigns WHERE id = ?").get(id);
  assert.deepEqual(JSON.parse(stored.audience_city_distribution), created.body.audience_city_distribution);

  // a campaign with nothing entered reads as {} / []
  assert.deepEqual((await api.get("/campaigns")).body.find((c) => c.id === 1002).audience_city_distribution, []);

  for (const [body, message] of [
    [{ audience_age_distribution: { "18-24": 60, "25-34": 50 } }, /more than 100%/],
    [{ audience_age_distribution: { "20-30": 10 } }, /not an age group/],
    [{ audience_age_distribution: { "18-24": 120 } }, /between 0 and 100/],
    [{ audience_city_distribution: [{ city: "Pune", pct: 10 }, { city: "pune", pct: 5 }] }, /listed twice/],
    [{ audience_city_distribution: [{ city: "Pune", pct: "" }] }, /enter a %/],
    [{ audience_city_distribution: ["A", "B", "C", "D", "E", "F"].map((city) => ({ city, pct: 1 })) }, /at most 5/],
    [{ influencer_email: "not-an-email" }, /valid email/],
  ]) {
    const res = await api.patch(`/campaigns/${id}`, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.match(res.body.error.message, message);
  }

  const cleared = await api.patch(`/campaigns/${id}`, { audience_age_distribution: null, audience_city_distribution: [] });
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.body.audience_age_distribution, {});
  assert.deepEqual(cleared.body.audience_city_distribution, []);
  assert.equal(server.db.raw.prepare("SELECT audience_city_distribution FROM influencer_campaigns WHERE id = ?").get(id).audience_city_distribution, null);
});

test("First Cost (Quote): saved as JSON without CPV, checked, and cleared with null", async () => {
  const api = as("admin");
  const created = await api.post("/campaigns", {
    influencer_name: "Quote Creator", platform: "Instagram", category: "Beauty", services: "Korean Mani Pedi",
    quoted_cost_breakdown: { items: [
      { deliverable: " YT dedicated ", cost: 80000, views: 85000, cpv: 0.94 }, // cpv is not stored
      { deliverable: "YT Shorts", cost: "30000", views: "" },
      { deliverable: "", cost: "", views: "" },                                // empty form row
    ] },
  });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.quoted_cost_breakdown, { items: [
    { deliverable: "YT dedicated", cost: 80000, views: 85000 },
    { deliverable: "YT Shorts", cost: 30000, views: null },
  ] });
  assert.equal(created.body.influencer_fee, null); // the final fees are not part of the quote
  const id = created.body.id;
  assert.deepEqual((await api.get("/campaigns")).body.find((c) => c.id === 1002).quoted_cost_breakdown, { items: [] });

  for (const [items, message] of [
    [[{ deliverable: "", cost: 100 }], /choose a deliverable/],
    [[{ deliverable: "Insta reel", cost: "" }], /enter the cost/],
    [[{ deliverable: "Insta reel", cost: -5 }], /cannot be negative/],
    [[{ deliverable: "Insta reel", cost: 100, views: 10.5 }], /whole number/],
    [Array.from({ length: 11 }, () => ({ deliverable: "Insta reel", cost: 1 })), /at most 10/],
  ]) {
    const res = await api.patch(`/campaigns/${id}`, { quoted_cost_breakdown: { items } });
    assert.equal(res.status, 400, JSON.stringify(items));
    assert.match(res.body.error.message, message);
  }

  const cleared = await api.patch(`/campaigns/${id}`, { quoted_cost_breakdown: null });
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.body.quoted_cost_breakdown, { items: [] });
});

test("POST /campaigns: POC = signed-in user, every status Pending with a matching first history row", async () => {
  const { status, body } = await as("admin").post("/campaigns", {
    influencer_name: "New Creator", platform: "Instagram", influencer_gender: "Female", category: "Beauty", services: "Korean Mani Pedi",
    agency_source: "blue jelly", influencer_fee: 1000, agency_fee: 200, poc: "someone else",
    approval_status: "Approved", // ignored: statuses are owned by the server
  });
  assert.equal(status, 201);
  assert.equal(body.poc, "Workspace Admin");
  assert.equal(body.agency_source, "Blue Jelly");
  assert.equal(body.coupon_end_date, ""); // never filled automatically
  assert.equal(body.total_cost, 1200); // the fees went onto Post 1; the campaign shows their totals
  assert.equal(body.posts[0].influencer_fee, 1000);
  assert.equal(body.posts[0].post_status, "Pending");
  assert.ok(!("campaign_status" in body), "campaign_status was removed (Locked = approval Approved)");
  assert.equal(body.approval_stage, "Pending");
  assert.equal(body.approval_status, "Pending");
  assert.deepEqual(body.approval_history.map((h) => [h.status, h.user]), [["Pending", "Workspace Admin"]]);
  assert.deepEqual(body.ad_videos, []); // added by the influencer lead after approval
});

test("POST /campaigns: validation errors", async () => {
  const api = as("admin");
  assert.equal((await api.post("/campaigns", { influencer_name: "  " })).status, 400);
  assert.equal((await api.post("/campaigns", { influencer_name: "X", male_audience_pct: 140 })).status, 400);
  assert.equal((await api.post("/campaigns", { influencer_name: "X", agency_source: "Nobody Media" })).status, 400);
  assert.equal((await api.post("/campaigns", { influencer_name: "X", category: "Beauty", services: "" })).status, 400);
  // NAINAXO100 is used by campaign 1001 until 2026-02-04
  const x = await api.post("/campaigns", { influencer_name: "X" });
  makeLive(x.body.id);
  assert.equal((await api.patch(`/campaigns/${x.body.id}`, { coupon_code: "NAINAXO100", live_date: "2026-01-20" })).status, 409);
});

test("Live date and Video link are entered when a post goes live; then they can be corrected, never cleared", async () => {
  const api = as("admin");
  const onCreate = await api.post("/campaigns", { influencer_name: "Live Rule", live_date: "2026-03-01" });
  assert.equal(onCreate.status, 400); // a new post is Pending
  assert.match(onCreate.body.error.message, /Live date can be entered once the draft is approved/);

  const { body } = await api.post("/campaigns", { influencer_name: "Live Rule", posts: [{ platform: "Instagram" }, { platform: "YouTube" }] });
  const [p1, p2] = body.posts;
  const withLive = (post, values) => ({ posts: [{ ...p1, ...(post === 1 ? values : {}) }, { ...p2, ...(post === 2 ? values : {}) }] });
  assert.equal((await api.patch(`/campaigns/${body.id}`, withLive(2, { video_link: "https://ig/x" }))).status, 400);
  assert.equal((await api.patch(`/campaigns/${body.id}`, withLive(1, { live_date: "2026-03-01" }))).status, 400);
  assert.equal((await api.patch(`/campaigns/${body.id}`, { influencer_city: "Pune", ...withLive(0, {}) })).status, 200); // other fields still editable

  makeLive(body.id);
  let res = await api.patch(`/campaigns/${body.id}`, withLive(2, { live_date: "2026-03-05", video_link: "https://yt/x" }));
  assert.equal(res.status, 200);
  assert.equal(res.body.posts[1].live_date, "2026-03-05");
  res = await api.patch(`/campaigns/${body.id}`, { posts: res.body.posts.map((p, i) => (i === 1 ? { ...p, video_link: "" } : p)) });
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /cannot be cleared/);
  res = await api.patch(`/campaigns/${body.id}`, { posts: [p1] }); // removing a live post
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /live post cannot be removed/);
});

test("a coupon code needs a Live Date (create and edit)", async () => {
  const api = as("admin");
  const noLiveDate = await api.post("/campaigns", { influencer_name: "Coupon Test", coupon_code: "CPNTEST1" });
  assert.equal(noLiveDate.status, 400);
  assert.equal(noLiveDate.body.error.message, "Live Date is required when a Coupon Code is entered.");

  const created = await api.post("/campaigns", { influencer_name: "Coupon Test" });
  const id = created.body.id;
  makeLive(id); // a Live Date can be entered only once the campaign is Live
  assert.equal((await api.patch(`/campaigns/${id}`, { coupon_code: "CPNTEST1", live_date: "2026-03-01" })).status, 200);
  // Edit: a live post's Live Date cannot be cleared.
  assert.equal((await api.patch(`/campaigns/${id}`, { live_date: "" })).status, 400);
  // Edit: adding a coupon to a campaign without Live Date → 400.
  const noLive = (await api.post("/campaigns", { influencer_name: "Coupon Test 2" })).body.id;
  const res = await api.patch(`/campaigns/${noLive}`, { coupon_code: "CPNTEST2" });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.message, "Live Date is required when a Coupon Code is entered.");
  // Coupon End Date cannot be before Live Date.
  assert.equal((await api.patch(`/campaigns/${id}`, { live_date: "2026-03-01", coupon_end_date: "2026-02-01" })).status, 400);
});

test("a coupon code can be reused once the earlier campaign's coupon has ended", async () => {
  const api = as("admin");
  // A new campaign, made Live, then given its coupon and Live Date (only a Live campaign can have a Live Date).
  const create = async (live_date, coupon_code = "REUSE1") => {
    const { body } = await api.post("/campaigns", { influencer_name: "Reuse Test" });
    makeLive(body.id);
    return api.patch(`/campaigns/${body.id}`, { coupon_code, live_date });
  };

  const first = await create("2026-05-01"); // Coupon End Date blank = still running
  assert.equal(first.status, 200);

  let res = await create("2026-07-01");
  assert.equal(res.status, 409);
  assert.match(res.body.error.message, /still open on campaign/);

  assert.equal((await api.patch(`/campaigns/${first.body.id}`, { coupon_end_date: "2026-06-30" })).status, 200);
  res = await create("2026-06-15"); // inside the first campaign's period
  assert.equal(res.status, 409);
  assert.match(res.body.error.message, /until 2026-06-30/);

  const second = await create("2026-07-01");
  assert.equal(second.status, 200);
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
  const res = await api.patch("/campaigns/1002", { ...before, influencer_city: "Pune", approval_status: "Approved", approval_history: [] });
  assert.equal(res.status, 200);
  assert.equal(res.body.influencer_city, "Pune");
  assert.equal(res.body.approval_status, before.approval_status);
  assert.equal(res.body.approval_history.length, before.approval_history.length);
  assert.equal(res.body.modified_by, "Workspace Admin");
  assert.equal((await api.patch("/campaigns/9999", { influencer_city: "X" })).status, 404);
});

// One approval step on a campaign.
const approvalStep = (who, id, status, extra = {}) =>
  as(who).post(`/campaigns/${id}/activities`, { workflow: "approval", status, comment: "x", ...extra });
const leadUserId = async () => (await as("admin").get("/users/roles")).body.find((u) => u.name === "Influencer Lead").user_id;
// Sends the campaign for approval (with what the stage needs) and has the lead approve it.
async function approveStage(id, extra = {}) {
  const sent = await approvalStep("admin", id, "Sent for approval", { sent_to: await leadUserId(), ...extra });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const approved = await approvalStep("lead", id, "Approved");
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  return approved.body;
}
// Walks a campaign through every stage: Soft Approval, Negotiation (fees), Scripting, Shoot & Draft (draft link).
async function approveAllStages(id) {
  await approveStage(id); // Pending → Soft Approval · Sent → Negotiation · Pending
  const posts = (await as("admin").get("/campaigns")).body.find((c) => c.id === id).posts;
  await approveStage(id, { post_fees: posts.map((p) => ({ post_id: p.id, influencer_fee: 1000 })) });
  await approveStage(id, { script_link: "https://docs/script" });
  return approveStage(id, { draft_link: "https://drive/draft" });
}

test("approval walks the stages: POC sends, lead approves (next stage) or sends back; each step is a history row", async () => {
  const created = (await as("admin").post("/campaigns", { influencer_name: "Flow Test", posts: [{ platform: "Instagram" }, { platform: "YouTube" }] })).body;
  const id = created.id;

  // Influencer lead cannot send (the POC's turn) → 403; comment is required → 400
  assert.equal((await approvalStep("lead", id, "Sent for approval")).status, 403);
  assert.equal((await approvalStep("admin", id, "Sent for approval", { comment: " ", sent_to: await leadUserId() })).status, 400);

  let res = await approvalStep("admin", id, "Sent for approval", { comment: "Is this profile ok?", sent_to: await leadUserId() });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.approval_stage, res.body.approval_status], ["Soft Approval", "Sent for approval"]);
  res = await approvalStep("lead", id, "Approved", { comment: "Looks good" });
  assert.deepEqual([res.body.approval_stage, res.body.approval_status], ["Negotiation", "Pending"]);
  assert.deepEqual(res.body.approval_history.map((e) => [e.stage, e.status]),
    [["Pending", "Pending"], ["Soft Approval", "Sent for approval"], ["Soft Approval", "Approved"]]);
  assert.equal(res.body.approval_history.at(-1).user, "Influencer Lead");
  assert.equal(res.body.approval_history.at(-1).comment, "Looks good");

  // Negotiation: every post needs its influencer fee, sent with the step
  const [p1, p2] = res.body.posts;
  res = await approvalStep("admin", id, "Sent for approval", { sent_to: await leadUserId(), post_fees: [{ post_id: p1.id, influencer_fee: 30000 }] });
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /Post 2: Influencer fee is required/);
  const fees = [{ post_id: p1.id, influencer_fee: 30000, agency_fee: 3000 }, { post_id: p2.id, influencer_fee: 10000, other_cost: 500 }];
  res = await approvalStep("admin", id, "Sent for approval", { sent_to: await leadUserId(), post_fees: fees });
  assert.equal(res.status, 200);
  assert.equal(res.body.influencer_fee, 40000); // campaign totals = sum of its posts
  assert.equal(res.body.total_cost, 43500);
  assert.equal(res.body.approval_history.at(-1).details.post_fees.length, 2);
  // fees are locked while it is with the lead; admin can always edit
  const changedFees = res.body.posts.map((p) => ({ ...p, influencer_fee: 1 }));
  assert.equal((await as("lead").patch(`/campaigns/${id}`, { posts: changedFees })).status, 400);
  assert.equal((await as("admin").patch(`/campaigns/${id}`, { posts: changedFees })).status, 200);
  res = await approvalStep("lead", id, "Changes Requested", { comment: "Too high" });
  assert.deepEqual([res.body.approval_stage, res.body.approval_status], ["Negotiation", "Changes Requested"]);
  res = await approvalStep("admin", id, "Sent for approval", { sent_to: await leadUserId(), post_fees: fees });
  assert.equal(res.status, 200);
  res = await approvalStep("lead", id, "Approved");
  assert.deepEqual([res.body.approval_stage, res.body.approval_status], ["Service Aligned & Scripting", "Pending"]);
  // nothing for the lead to approve until the POC sends it
  assert.equal((await approvalStep("lead", id, "Approved")).status, 403);

  // Scripting (link optional) → Shoot Aligned & Draft (draft link required) → Approved, the last stage
  res = await approvalStep("admin", id, "Sent for approval", { sent_to: await leadUserId(), script_link: "https://docs/s" });
  assert.equal(res.body.script_link, "https://docs/s");
  res = await approvalStep("lead", id, "Approved");
  assert.deepEqual([res.body.approval_stage, res.body.approval_status], ["Shoot Aligned & Draft", "Pending"]);
  res = await approvalStep("admin", id, "Sent for approval", { sent_to: await leadUserId() });
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /Draft link is required/);
  await approvalStep("admin", id, "Sent for approval", { sent_to: await leadUserId(), draft_link: "https://drive/d" });
  res = await approvalStep("lead", id, "Approved");
  assert.deepEqual([res.body.approval_stage, res.body.approval_status], ["Shoot Aligned & Draft", "Approved"]);
  assert.equal(res.body.draft_link, "https://drive/d");
  // the approved fees cannot change any more (only admin can)
  const lead = await as("lead").patch(`/campaigns/${id}`, { posts: res.body.posts.map((p) => ({ ...p, agency_fee: 1 })) });
  assert.equal(lead.status, 400);
  assert.match(lead.body.error.message, /fees can be changed only/);

  // Ad Video Status steps are not campaign steps
  assert.equal((await as("admin").post(`/campaigns/${id}/activities`, { workflow: "video", status: "WIP", comment: "x" })).status, 400);
});

test("posts go live one by one once the draft is approved; the lead drops and revives them", async () => {
  const { body: created } = await as("admin").post("/campaigns", { influencer_name: "Posts Live", posts: [{ platform: "Instagram" }, { platform: "YouTube" }, { platform: "Others" }] });
  const [p1, p2, p3] = created.posts;
  const postStep = (who, post, status, extra = {}) => as(who).post(`/posts/${post.id}/activities`, { status, comment: "x", ...extra });

  let res = await postStep("admin", p1, "Live", { live_date: "2026-12-01", video_link: "https://ig/1" });
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /draft is approved/);
  await approveAllStages(created.id);

  assert.equal((await postStep("lead", p1, "Live", { live_date: "2026-12-01", video_link: "https://ig/1" })).status, 403); // the POC's step
  res = await postStep("admin", p1, "Live", { video_link: "https://ig/1" });
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /Live date is required/);
  res = await postStep("admin", p1, "Live", { live_date: "2026-12-01", video_link: " https://ig/1 " });
  assert.equal(res.status, 200);
  assert.equal(res.body.posts[0].post_status, "Live");
  assert.equal(res.body.posts[0].video_link, "https://ig/1");
  assert.equal(res.body.live_date, "2026-12-01"); // the campaign's live date = its earliest post
  assert.deepEqual([res.body.posts_live, res.body.posts_total], [1, 3]);
  const row = res.body.approval_history.at(-1);
  assert.deepEqual([row.status, row.post_id, row.details.post_no], ["Live", p1.id, 1]);
  assert.equal(res.body.approval_status, "Approved"); // a post step is not a campaign step

  // Live is final; a campaign with a live post cannot be dropped
  assert.equal((await postStep("admin", p1, "Dropped")).status, 403);
  assert.equal((await approvalStep("lead", created.id, "Dropped")).status, 403);
  // Drop / revive a post: the lead only; a dropped post is left out of the counts and totals
  assert.equal((await postStep("admin", p3, "Dropped", { comment: "x" })).status, 200); // admin can do everything
  res = await postStep("lead", p3, "Pending");
  assert.equal(res.status, 200);
  res = await postStep("lead", p3, "Dropped");
  assert.deepEqual([res.body.posts_live, res.body.posts_total], [1, 2]);
  assert.equal(res.body.influencer_fee, 2000);
  res = await postStep("admin", p2, "Live", { live_date: "2026-11-25", video_link: "https://yt/2" });
  assert.deepEqual([res.body.posts_live, res.body.posts_total], [2, 2]);
  assert.equal(res.body.live_date, "2026-11-25");
  assert.equal((await as("admin").post("/posts/999999/activities", { status: "Live", comment: "x" })).status, 404);
});

test("Edit Campaign: once the draft is approved, entering both Live date and Video link makes a post Live", async () => {
  const id = await approvedCampaign("Edit Go Live");
  const { posts } = (await as("admin").get("/campaigns")).body.find((c) => c.id === id);
  const save = (values) => as("admin").patch(`/campaigns/${id}`, { posts: [{ ...posts[0], ...values }] });
  let res = await save({ live_date: "2026-12-01" });
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /enter both Live date and Video link/);
  res = await save({ live_date: "2026-12-01", video_link: "https://ig/x" });
  assert.equal(res.status, 200);
  assert.equal(res.body.posts[0].post_status, "Live");
  assert.equal(res.body.live_date, "2026-12-01");
});

test("drop and revive a campaign: the lead only, at the same stage", async () => {
  // sample campaign 1004 was Approved in the old flow → Negotiation · Pending
  const before = (await as("admin").get("/campaigns")).body.find((c) => c.id === 1004);
  assert.deepEqual([before.approval_stage, before.approval_status], ["Negotiation", "Pending"]);
  assert.equal((await approvalStep("editor", 1004, "Dropped")).status, 403);
  let res = await approvalStep("lead", 1004, "Dropped", { comment: "Influencer backed out" });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.approval_stage, res.body.approval_status], ["Negotiation", "Dropped"]);
  // Dropped → Changes Requested (revive) at the same stage; never Dropped again
  assert.equal((await approvalStep("editor", 1004, "Changes Requested")).status, 403);
  assert.equal((await approvalStep("lead", 1004, "Dropped")).status, 403);
  assert.equal((await approvalStep("lead", 1004, "Pending")).status, 403);
  res = await approvalStep("lead", 1004, "Changes Requested", { comment: "Back on" });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.approval_stage, res.body.approval_status], ["Negotiation", "Changes Requested"]);
  // the revived campaign goes through approval again
  const posts = res.body.posts.filter((p) => p.post_status !== "Dropped");
  const approved = await approveStage(1004, { post_fees: posts.map((p) => ({ post_id: p.id, influencer_fee: p.influencer_fee ?? 500 })) });
  assert.deepEqual([approved.approval_stage, approved.approval_status], ["Service Aligned & Scripting", "Pending"]);
});

// A new campaign whose draft is approved (every stage approved).
async function approvedCampaign(name) {
  const id = (await as("admin").post("/campaigns", { influencer_name: name, date: "2026-11-01", posts: [{ platform: "Instagram" }] })).body.id;
  await approveAllStages(id);
  return id;
}
const userId = async (name) => (await as("admin").get("/users/roles")).body.find((u) => u.name === name).user_id;

test("ad videos: added by the lead after approval, Perf cut with its editor or Direct with its Meta Ads Code", async () => {
  const pending = (await as("admin").post("/campaigns", { influencer_name: "Not Approved" })).body.id;
  assert.equal((await as("lead").post(`/campaigns/${pending}/ad-videos`, {})).status, 400);

  const campaignId = await approvedCampaign("Flow Videos");
  const listPath = `/campaigns/${campaignId}/ad-videos`;
  const priya = await userId("Priya Mehta");
  assert.equal((await as("editor").post(listPath, {})).status, 403);
  assert.equal((await as("lead").post(listPath, { editor_id: await userId("Perf Team") })).status, 400);
  assert.equal((await as("lead").post(listPath, {})).status, 400); // a perf cut needs its editor
  assert.equal((await as("lead").post(listPath, { video_type: "reel", editor_id: priya })).status, 400);
  assert.equal((await as("lead").post(listPath, { video_type: "direct" })).status, 400); // a Direct video needs its Meta Ads Code
  const one = (await as("lead").post(listPath, { note: "15 sec", editor_id: priya })).body;
  const two = (await as("lead").post(listPath, { video_type: "perf_cut", editor_id: await userId("Karan Verma") })).body;
  const three = (await as("lead").post(listPath, { video_type: "direct", meta_ads_code: "IG-CODE-1", editor_id: priya })).body;
  assert.equal((await as("lead").post(listPath, { video_type: "direct", meta_ads_code: "ig-code-1" })).status, 400); // code used
  assert.deepEqual([one, two, three].map((v) => v.video_no), [1, 2, 3]);
  assert.deepEqual([one, two, three].map((v) => v.video_type), ["perf_cut", "perf_cut", "direct"]);
  assert.deepEqual([one, two, three].map((v) => v.video_status), ["Pending", "Pending", "Sent for performance"]);
  assert.equal(three.editor_assigned_to, ""); // a Direct video never has an editor
  assert.equal(three.meta_ads_code, "IG-CODE-1");
  assert.equal(one.meta_ads_name, ""); // blank until the perf team enters the Meta Ads Name
  const step = (who, video, body) => as(who).post(`/ad-videos/${video.id}/activities`, { workflow: "video", comment: "x", ...body });

  // only the assigned editor; a video without an editor cannot move; the perf team waits for "Sent for performance"
  assert.equal((await step("editor", two, { status: "WIP" })).status, 403);
  assert.equal((await step("admin", three, { status: "WIP" })).status, 403);
  assert.equal((await step("perf", one, { status: "Live", per_live_date: "2026-12-05" })).status, 403);
  assert.equal((await step("editor", one, { workflow: "perf", status: "WIP" })).status, 400); // one workflow only
  assert.equal((await step("editor", one, { status: "Dropped" })).status, 403); // only the influencer lead drops

  assert.equal((await step("editor", one, { status: "WIP" })).body.video_status, "WIP");
  const lead = await userId("Influencer Lead");
  const send = { status: "Sent for approval", sent_to: lead, editor_output_url: "https://drive/x" };
  assert.equal((await step("editor", one, { ...send, editor_output_url: " " })).status, 400); // output URL required
  assert.equal((await step("editor", one, { ...send, sent_to: priya })).status, 400); // an editor cannot review
  let res = await step("editor", one, send);
  // the editor can change the output link until Live; the perf team never can
  const editAdsDetails = (who, video, values) => as(who).patch(`/ad-videos/${video.id}/ads`, values);
  assert.equal((await editAdsDetails("editor", one, { editor_output_url: "" })).status, 400); // cannot be cleared now
  assert.equal((await editAdsDetails("perf", one, { editor_output_url: "https://drive/perf" })).status, 403);
  assert.equal((await editAdsDetails("editor", one, { meta_ads_name: "Not mine" })).status, 403);
  res = await editAdsDetails("editor", one, { editor_output_url: "https://drive/x2" });
  assert.equal(res.body.editor_output_url, "https://drive/x2");
  assert.equal(res.body.video_status, "Sent for approval"); // the status stays
  assert.match(res.body.video_status_history.at(-1).comment, /Editor Output URL: https:\/\/drive\/x → https:\/\/drive\/x2/);
  res = await editAdsDetails("lead", one, { editor_output_url: "https://drive/x" });
  assert.equal(res.body.video_status, "Sent for approval");
  assert.equal(res.body.editor_approval_sent_to, "Influencer Lead");
  assert.equal(res.body.editor_output_url, "https://drive/x");
  assert.equal(res.body.meta_ads_code, ""); // a perf cut has no Meta Ads Code

  // the influencer lead approves or sends it back to the editor
  assert.equal((await step("editorLead", one, { status: "Sent for performance" })).status, 403);
  assert.equal((await step("lead", one, { status: "WIP" })).status, 403); // not straight back to WIP any more
  assert.equal((await step("lead", one, { status: "Changes Requested" })).body.video_status, "Changes Requested");
  assert.equal((await step("editor", one, { status: "WIP" })).status, 200);
  assert.equal((await step("editor", one, send)).status, 200);
  res = await step("lead", one, { status: "Sent for performance", sent_to: priya });
  assert.equal(res.body.video_status, "Sent for performance");
  assert.equal(res.body.editor_approval_sent_to, "Influencer Lead"); // other statuses ignore sent_to
  assert.equal(res.body.video_status_history.at(-1).sent_to, "");
  assert.equal((await as("lead").patch(`/ad-videos/${one.id}`, { note: "late" })).status, 400); // editing done

  // Ads details: perf team only, Meta Ads Name / Perf Live Date; nobody changes the Meta Ads Code there
  assert.equal((await as("editor").patch(`/ad-videos/${one.id}/ads`, { meta_ads_name: "New" })).status, 403);
  assert.equal((await as("perf").patch(`/ad-videos/${one.id}/ads`, { meta_ads_code: "OTHER" })).status, 403);
  assert.equal((await step("perf", one, { status: "Live", per_live_date: "2026-12-05" })).status, 400); // a perf cut needs its Meta Ads Name
  res = await as("perf").patch(`/ad-videos/${one.id}/ads`, { meta_ads_name: "Flow_AV1_Meta" });
  assert.equal(res.status, 200);
  assert.equal(res.body.meta_ads_name, "Flow_AV1_Meta");
  assert.equal(res.body.video_status, "Sent for performance");

  // the perf team rejects → back to the editor
  assert.equal((await step("perf", one, { status: "Rejected" })).body.video_status, "Rejected");
  assert.equal((await step("perf", one, { status: "Live", per_live_date: "2026-12-05" })).status, 403);
  assert.equal((await as("perf").patch(`/ad-videos/${one.id}/ads`, { meta_ads_name: "Again" })).status, 403);
  assert.equal((await step("editor", one, { status: "WIP" })).status, 200);
  assert.equal((await step("editor", one, send)).status, 200);
  assert.equal((await step("lead", one, { status: "Sent for performance" })).status, 200);

  assert.equal((await step("perf", one, { status: "Live" })).status, 400); // live date required
  assert.equal((await step("perf", one, { status: "Live", per_live_date: "5 Dec" })).status, 400);
  res = await step("perf", one, { status: "Live", per_live_date: "2026-12-05", meta_ads_name: "ignored" });
  assert.equal(res.body.video_status, "Live");
  assert.equal(res.body.per_live_date, "2026-12-05");
  assert.equal(res.body.meta_ads_name, "Flow_AV1_Meta");
  // Live is final, for the influencer lead and admin too
  assert.equal((await step("lead", one, { status: "Dropped" })).status, 403);
  assert.equal((await step("admin", one, { status: "Dropped" })).status, 403);

  await step("admin", two, { status: "WIP" });

  // "Editor Changed": influencer lead only, while the video is with the editor; the new editor starts again
  const change = { status: "Editor Changed", new_editor_id: priya };
  const karan = await userId("Karan Verma");
  assert.equal((await as("lead").patch(`/ad-videos/${two.id}`, { editor_id: priya })).status, 400); // not through Edit
  for (const who of ["editor", "editorLead", "perf"]) assert.equal((await step(who, two, change)).status, 403);
  assert.equal((await step("lead", two, { ...change, comment: " " })).status, 400);
  assert.equal((await step("lead", two, { ...change, new_editor_id: "" })).status, 400);
  assert.equal((await step("lead", two, { ...change, new_editor_id: karan })).status, 400); // the same person
  assert.equal((await step("lead", two, { ...change, new_editor_id: await userId("Perf Team") })).status, 400);
  assert.equal((await step("lead", one, change)).status, 403); // Live
  assert.equal((await step("lead", three, change)).status, 403); // Direct: no editor

  await step("admin", two, { ...send, editor_output_url: "https://drive/old" });
  assert.equal((await step("lead", two, change)).status, 403); // Sent for approval: with the lead, not the editor
  assert.equal((await step("lead", two, { status: "Changes Requested" })).status, 200);
  res = await step("lead", two, change);
  assert.equal(res.status, 200);
  assert.equal(res.body.video_status, "Editor Changed");
  assert.equal(res.body.editor_assigned_to, "Priya Mehta");
  assert.equal(res.body.editor_output_url, "");
  assert.equal(res.body.editor_approval_sent_to, "");
  assert.equal(res.body.video_status_history.at(-1).comment, "Karan Verma → Priya Mehta: x");
  assert.ok(res.body.video_status_history.some((h) => h.editor_output_url === "https://drive/old"));
  assert.equal((await step("editorLead", two, { status: "Sent for performance" })).status, 403);
  // the influencer lead can drop a video at any status before Live
  assert.equal((await step("lead", two, { status: "Dropped" })).body.video_status, "Dropped");
  assert.equal((await step("admin", two, { status: "WIP" })).status, 403);
  // Dropped → Changes Requested (revive, perf cut): influencer lead and admin only; back to the same editor
  for (const who of ["editor", "editorLead", "perf"]) assert.equal((await step(who, two, { status: "Changes Requested" })).status, 403);
  assert.equal((await step("lead", two, { status: "Dropped" })).status, 403);
  res = await step("lead", two, { status: "Changes Requested", comment: "Back on" });
  assert.equal(res.status, 200);
  assert.equal(res.body.video_status, "Changes Requested");
  assert.equal(res.body.editor_assigned_to, "Priya Mehta");
  assert.equal((await step("lead", two, { status: "Dropped" })).body.video_status, "Dropped"); // dropped again (counts below)

  // Direct: the influencer lead can change the Meta Ads Code until Live (no email); the perf team never can
  assert.equal((await editAdsDetails("perf", three, { meta_ads_code: "IG-PERF" })).status, 403);
  assert.equal((await editAdsDetails("lead", three, { meta_ads_code: " " })).status, 400);
  assert.equal((await editAdsDetails("lead", three, { meta_ads_code: "IG-CODE-1B" })).body.meta_ads_code, "IG-CODE-1B");
  // Direct: Rejected goes back to the influencer lead, who fixes the Meta Ads Code and sends it again
  assert.equal((await step("editor", three, { status: "WIP" })).status, 403);
  assert.equal((await step("perf", three, { status: "Rejected" })).body.video_status, "Rejected");
  assert.equal((await step("editor", three, { status: "WIP" })).status, 403);
  assert.equal((await as("lead").patch(`/ad-videos/${three.id}`, { editor_id: priya })).status, 400);
  assert.equal((await step("lead", three, { status: "Sent for performance", meta_ads_code: " " })).status, 400);
  res = await step("lead", three, { status: "Sent for performance", meta_ads_code: "IG-CODE-2" });
  assert.equal(res.body.video_status, "Sent for performance");
  assert.equal(res.body.meta_ads_code, "IG-CODE-2");
  assert.equal((await step("perf", three, { status: "Live", per_live_date: "2026-12-06" })).status, 400); // Meta Ads Name first
  assert.equal((await editAdsDetails("perf", three, { meta_ads_name: "Flow_Direct_Meta" })).status, 200);
  res = await step("perf", three, { status: "Live", per_live_date: "2026-12-06" });
  assert.equal(res.body.video_status, "Live");
  assert.equal((await editAdsDetails("lead", three, { meta_ads_code: "IG-CODE-3" })).status, 403); // locked once Live

  // Direct: Dropped → Sent for performance (revive = sent again), with its Meta Ads Code
  const four = (await as("lead").post(listPath, { video_type: "direct", meta_ads_code: "IG-CODE-4" })).body;
  assert.equal((await step("lead", four, { status: "Dropped" })).body.video_status, "Dropped");
  assert.equal((await step("perf", four, { status: "Sent for performance", meta_ads_code: "IG-CODE-4" })).status, 403);
  assert.equal((await step("lead", four, { status: "Sent for performance", meta_ads_code: " " })).status, 400);
  assert.equal((await step("lead", four, { status: "Sent for performance", meta_ads_code: "IG-CODE-2" })).status, 400); // used by three
  res = await step("lead", four, { status: "Sent for performance", meta_ads_code: "IG-CODE-4" });
  assert.equal(res.status, 200);
  assert.equal(res.body.video_status, "Sent for performance");
  assert.equal((await step("lead", four, { status: "Dropped" })).body.video_status, "Dropped"); // dropped again (counts below)

  const campaign = (await as("admin").get(`/campaigns/${campaignId}`)).body;
  assert.equal(campaign.ad_videos_ready, "2 of 2 ready"); // Dropped videos are left out
  assert.equal(campaign.ad_videos_live, "2 of 2 live");
});

test("migrations 0018 + 0019: editor + perf status become one Ad Video Status with one history; old tables removed", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { applyMigrations } = await import("../src/db/migrations.js");
  const fs = await import("node:fs");
  const dir = new URL("../migrations/", import.meta.url);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((name) => ({ name, sql: fs.readFileSync(new URL(name, dir), "utf8") }));
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  applyMigrations(db, files.filter((f) => f.name < "0018"));
  db.exec("INSERT INTO influencer_campaigns (id, influencer_name, created_at, modified_at) VALUES (1, 'A', 't', 't')");
  const video = db.prepare("INSERT INTO ad_videos (campaign_id, video_no, editor_status, perf_team_status, created_at, modified_at) VALUES (1, ?, ?, ?, 't', 't')");
  const before = [["WIP", null], ["Closed", null], ["Closed", "Pending"], ["Closed", "Live"], ["Closed", "Rejected"], ["Dropped", null]];
  before.forEach(([editor, perf], i) => video.run(i + 1, editor, perf));
  const editorStep = db.prepare("INSERT INTO editor_status_history (campaign_id, ad_video_id, status, created_at, modified_at) VALUES (1, ?, ?, ?, ?)");
  const perfStep = db.prepare("INSERT INTO perf_team_history (campaign_id, ad_video_id, status, per_live_date, created_at, modified_at) VALUES (1, ?, ?, ?, ?, ?)");
  for (const id of [4, 5]) {
    editorStep.run(id, "Pending", "t1", "t1");
    editorStep.run(id, "Closed", "t2", "t2");
    perfStep.run(id, "Pending", null, "t2", "t2"); // the automatic first perf row: not copied
  }
  perfStep.run(4, "Live", "2026-12-05", "t3", "t3");
  perfStep.run(5, "Rejected", null, "t3", "t3");
  perfStep.run(5, "Pending", null, "t4", "t4");
  applyMigrations(db, files);

  const statuses = db.prepare("SELECT video_status FROM ad_videos ORDER BY video_no").all().map((r) => r.video_status);
  assert.deepEqual(statuses, ["WIP", "Sent for performance", "Sent for performance", "Live", "Rejected", "Dropped"]);
  const history = (id) => db.prepare("SELECT status, per_live_date FROM ad_video_history WHERE ad_video_id = ? ORDER BY created_at, id").all(id)
    .map((r) => (r.per_live_date ? `${r.status} ${r.per_live_date}` : r.status));
  assert.deepEqual(history(4), ["Pending", "Sent for performance", "Live 2026-12-05"]);
  assert.deepEqual(history(5), ["Pending", "Sent for performance", "Rejected", "Sent for performance"]);
  const cols = db.prepare("PRAGMA table_info(ad_videos)").all().map((c) => c.name);
  assert.ok(cols.includes("video_status") && !cols.includes("editor_status") && !cols.includes("perf_team_status"));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  assert.ok(tables.includes("ad_video_history") && !tables.includes("editor_status_history") && !tables.includes("perf_team_history"));
  migrate(db); // the legacy fixes run on every start: they must not fail now the old tables are gone
});

test("migration 0009: old editing data becomes Ad Video 1; 0010 removes the old columns", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { applyMigrations } = await import("../src/db/migrations.js");
  const fs = await import("node:fs");
  const dir = new URL("../migrations/", import.meta.url);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((name) => ({ name, sql: fs.readFileSync(new URL(name, dir), "utf8") }));
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  applyMigrations(db, files.filter((f) => f.name < "0009"));
  db.exec(`INSERT INTO users (id, name, email, created_at, modified_at) VALUES (1, 'Ed', 'ed@x', 't', 't')`);
  const add = db.prepare(`INSERT INTO influencer_campaigns (id, influencer_name, ads_name, editor_assigned_to, editor_status, editor_assigned_to_remarks, created_at, modified_at)
    VALUES (?, ?, ?, ?, ?, ?, 't', 't')`);
  add.run(1, "A One", "Same", 1, "Closed", "note");
  add.run(2, "B Two", "same", 1, "WIP", "");
  add.run(3, "C Three", "", null, "Pending", ""); // nothing done: no ad video
  db.exec("INSERT INTO meta_ads_performance (campaign_id, spends, created_at, modified_at) VALUES (2, 10, 't', 't')");
  db.exec("INSERT INTO editor_status_history (campaign_id, status, created_at, modified_at) VALUES (1, 'Closed', 't', 't'), (3, 'Pending', 't', 't')");
  applyMigrations(db, files.filter((f) => f.name < "0018")); // 0019 removes editor_status_history

  const videos = db.prepare("SELECT campaign_id, video_no, note, ads_name, remarks FROM ad_videos ORDER BY campaign_id").all().map((r) => ({ ...r }));
  assert.deepEqual(videos, [
    { campaign_id: 1, video_no: 1, note: "note", ads_name: "Same", remarks: "" },
    { campaign_id: 2, video_no: 1, note: "", ads_name: "BTwo_2_AV1", remarks: "Old ads name: same" },
  ]);
  assert.equal(db.prepare("SELECT ads_name FROM meta_ads_performance").get().ads_name, "BTwo_2_AV1");
  assert.deepEqual(db.prepare("SELECT ad_video_id FROM editor_status_history ORDER BY campaign_id").all().map((r) => r.ad_video_id !== null), [true, false]);
  const cols = db.prepare("PRAGMA table_info(influencer_campaigns)").all().map((c) => c.name);
  for (const old of ["editor_assigned_to", "editor_status", "editor_approval_sent_to", "perf_team_status", "ads_name", "per_live_date"]) assert.ok(!cols.includes(old), old);
  migrate(db); // the legacy fixes must not add them back
  assert.ok(!db.prepare("PRAGMA table_info(influencer_campaigns)").all().some((c) => c.name === "editor_approval_sent_to"));
});

test("migrate: drops the old campaign_status column; Approved + Live campaigns move to draft approved", () => {
  const db = openDatabase(":memory:").raw; // migrate works on the synchronous database
  db.exec("ALTER TABLE influencer_campaigns ADD COLUMN campaign_status TEXT NOT NULL DEFAULT 'Pending'");
  db.exec("UPDATE influencer_campaigns SET approval_status = 'Approved', campaign_status = 'Live' WHERE id = 1004");
  db.exec("UPDATE influencer_campaigns SET approval_status = 'Pending', campaign_status = 'Live' WHERE id = 1005");
  migrate(db);
  const cols = db.prepare("PRAGMA table_info(influencer_campaigns)").all().map((c) => c.name);
  assert.ok(!cols.includes("campaign_status"));
  assert.deepEqual({ ...db.prepare("SELECT approval_stage, approval_status FROM influencer_campaigns WHERE id = 1004").get() },
    { approval_stage: "Shoot Aligned & Draft", approval_status: "Approved" });
  assert.deepEqual({ ...db.prepare("SELECT stage, status FROM approval_history WHERE campaign_id = 1004 ORDER BY id DESC LIMIT 1").get() },
    { stage: "Shoot Aligned & Draft", status: "Approved" });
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

test("Editing & Go-Live: one row per ad video; an editor sees only their own", async () => {
  const rows = (await as("admin").get("/editing-go-live")).body;
  assert.ok(rows.length >= 7);
  assert.equal(rows[0].influencer_fee, undefined);
  assert.ok("video_status_history" in rows[0]);
  assert.ok("video_no" in rows[0] && "meta_ads_name" in rows[0] && "meta_ads_code" in rows[0]);
  const priya = await userId("Priya Mehta");
  const own = (await as("editor").get("/editing-go-live")).body;
  assert.ok(own.length > 0 && own.every((r) => r.editor_assigned_to_id === priya)); // an editor sees only their own
  assert.ok([...rows, ...own].every((r) => typeof r.campaign_cost === "number"));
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
  // Lists: any of the picked years / months / report months.
  assert.deepEqual(sample((await api.get("/influencer-performance/ads?years=2025,2026&months=1,2")).body), [1001, 1003]);
  assert.deepEqual(sample((await api.get("/influencer-performance/ads?report_months=2025-01,2026-01")).body), [1001]);
  assert.equal((await api.get("/influencer-performance/ads?month=13")).status, 400);
  assert.equal((await api.get("/influencer-performance/ads?months=1,13")).status, 400);
  assert.equal((await api.get("/influencer-performance/ads?report_months=2026-01,2026-13")).status, 400);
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
  assert.ok((await api.get("/editing-go-live?year=2025&month=7")).body.every((r) => r.date === "Jul-2025" || r.date.startsWith("2025-07")));
  assert.ok(ids(await api.get("/pipeline-summary?years=2024")).includes(named.id));
  assert.ok((await api.get("/campaigns")).body.length >= 9); // no filter = all

  assert.equal((await api.get("/campaigns?months=13")).status, 400);
  assert.equal((await api.get("/campaigns?years=abc")).status, 400);
});

test("Pipeline Summary: one slim row per campaign; counts match /campaigns; since + sent back from histories", async () => {
  const { STATUS_GROUPS, statusGroup } = await import("../../shared/workflows.js");
  const api = as("admin");
  const full = (await api.get("/campaigns")).body;
  const rows = (await api.get("/pipeline-summary")).body;
  assert.equal(rows.length, full.length);

  // no histories or personal fields
  for (const field of ["influencer_mobile", "approval_history", "video_status_history", "influencer_fee"]) {
    assert.equal(rows[0][field], undefined, `${field} is not sent`);
  }

  // every approval status is in exactly one group → the groups add up to Submitted
  const byGroup = {};
  for (const row of rows) {
    const group = statusGroup(row, "approval"); // slim rows carry posts_total / posts_live for "live"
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
    assert.deepEqual(row.ad_videos.map((v) => v.video_status), c.ad_videos.map((v) => v.video_status));
    assert.equal(row.approval_sent_back, c.approval_history.filter((h) => h.status === "Changes Requested").length);
    assert.equal(row.approval_since, c.approval_history.at(-1)?.created_at ?? c.created_at);
  }

  // ad video: Changes Requested counts as sent back; WIP since = that step
  const lead = (await api.get("/users/roles")).body.find((u) => u.roles.includes("influencer_lead"));
  const campaignId = await approvedCampaign("Pipeline Test");
  const video = (await api.post(`/campaigns/${campaignId}/ad-videos`, { editor_id: await userId("Priya Mehta") })).body;
  const path = `/ad-videos/${video.id}/activities`;
  await api.post(path, { workflow: "video", status: "WIP", comment: "start" });
  await api.post(path, { workflow: "video", status: "Sent for approval", comment: "done", sent_to: lead.user_id, editor_output_url: "https://drive/x" });
  await api.post(path, { workflow: "video", status: "Changes Requested", comment: "redo" });
  const back = await api.post(path, { workflow: "video", status: "WIP", comment: "redoing" });
  assert.equal(back.status, 200);
  const row = (await api.get("/pipeline-summary")).body.find((r) => r.id === campaignId);
  assert.equal(row.ad_videos[0].video_status, "WIP");
  assert.equal(row.ad_videos[0].sent_back, 1);
  assert.equal(row.ad_videos[0].status_since, back.body.video_status_history.at(-1).created_at);
  assert.equal(row.dropped_after_approval, false);

  // dialog data for one campaign: histories, but still no personal fields
  const one = await api.get(`/pipeline-summary/${campaignId}`);
  assert.equal(one.status, 200);
  assert.equal(one.body.ad_videos[0].video_status_history.length, 5);
  assert.equal(one.body.influencer_mobile, undefined);
  assert.equal((await api.get("/pipeline-summary/999999")).status, 404);
});
