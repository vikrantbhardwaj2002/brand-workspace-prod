import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APPROVAL_STATUS, VIDEO_STATUS, STATUS_GROUPS, WORKFLOWS,
  adVideoCounts, isAdsLive, isAdVideoLocked, isReadyToGoLive, nextVideoStages, statusOptions,
  adVideoFieldsUserCanEdit, checkVideoSource, nextStages,
  APPROVAL_STAGE, POST_STATUS, approvalStepResult, checkApprovalActivity, canEditStageField, canChangePostList,
  postActions, checkPostActivity, liveLabel, isLive, isApproved, statusGroup, approvalLabel,
} from "../src/utils/workflows.js";

const video = (changes = {}) => ({
  video_status: VIDEO_STATUS.WIP, editor_assigned_to_id: 7, campaign_approval_status: APPROVAL_STATUS.APPROVED, ...changes,
});
const user = (role, id = 1) => ({ id, roles: [role] });
const WITH_EDITOR = [VIDEO_STATUS.PENDING, VIDEO_STATUS.WIP, VIDEO_STATUS.CHANGES_REQUESTED, VIDEO_STATUS.EDITOR_CHANGED, VIDEO_STATUS.REJECTED];

test("the status constants are exactly the workflow stages, and every stage is in one group", () => {
  for (const [key, statuses] of [["approval", APPROVAL_STATUS], ["video", VIDEO_STATUS]]) {
    const stages = Object.keys(WORKFLOWS[key].FLOW);
    assert.deepEqual([...Object.values(statuses)].sort(), [...stages].sort(), key);
    for (const step of Object.values(WORKFLOWS[key].FLOW)) assert.ok((step.next ?? []).every((s) => stages.includes(s)));
    assert.deepEqual(STATUS_GROUPS[key].flatMap((g) => g.statuses).sort(), [...stages].sort(), key);
  }
  assert.deepEqual(statusOptions("video"), Object.keys(WORKFLOWS.video.FLOW));
});

test("the Ad Video Status flow: who moves it where", () => {
  const next = (status, role, id) => nextVideoStages(video({ video_status: status }), "video", user(role, id));
  assert.deepEqual(next(VIDEO_STATUS.PENDING, "editor", 7), [VIDEO_STATUS.WIP]);
  assert.deepEqual(next(VIDEO_STATUS.WIP, "editor", 7), [VIDEO_STATUS.SENT_FOR_APPROVAL]);
  assert.deepEqual(next(VIDEO_STATUS.SENT_FOR_APPROVAL, "editor", 7), []);
  assert.deepEqual(next(VIDEO_STATUS.SENT_FOR_APPROVAL, "influencer_lead").sort(),
    [VIDEO_STATUS.SENT_FOR_PERFORMANCE, VIDEO_STATUS.CHANGES_REQUESTED, VIDEO_STATUS.DROPPED].sort());
  assert.deepEqual(next(VIDEO_STATUS.CHANGES_REQUESTED, "editor", 7), [VIDEO_STATUS.WIP]);
  assert.deepEqual(next(VIDEO_STATUS.SENT_FOR_PERFORMANCE, "perf_team").sort(), [VIDEO_STATUS.LIVE, VIDEO_STATUS.REJECTED].sort());
  assert.deepEqual(next(VIDEO_STATUS.SENT_FOR_PERFORMANCE, "editor", 7), []);
  assert.deepEqual(next(VIDEO_STATUS.REJECTED, "editor", 7), [VIDEO_STATUS.WIP]);
  for (const role of ["influencer_lead", "admin", "perf_team"]) assert.deepEqual(next(VIDEO_STATUS.LIVE, role), [], `Live is final (${role})`);
  assert.ok(!next(VIDEO_STATUS.WIP, "editor", 7).includes(VIDEO_STATUS.DROPPED)); // only the lead drops
});

test("Dropped: the influencer lead and admin, at every status before Live", () => {
  for (const status of Object.values(VIDEO_STATUS)) {
    const open = status !== VIDEO_STATUS.LIVE && status !== VIDEO_STATUS.DROPPED;
    for (const role of ["influencer_lead", "admin"]) {
      assert.equal(nextVideoStages(video({ video_status: status }), "video", user(role)).includes(VIDEO_STATUS.DROPPED), open, `${role} ${status}`);
    }
  }
});

test("Editor Changed: influencer lead and admin only, while the video is with the editor", () => {
  for (const status of Object.values(VIDEO_STATUS)) {
    const can = (role, id) => nextVideoStages(video({ video_status: status }), "video", user(role, id)).includes(VIDEO_STATUS.EDITOR_CHANGED);
    assert.equal(can("influencer_lead"), WITH_EDITOR.includes(status), status);
    assert.equal(can("admin"), WITH_EDITOR.includes(status), status);
    for (const role of ["editor", "editor_lead", "perf_team", "influencer"]) assert.equal(can(role, 7), false, `${role} ${status}`);
  }
});

test("Editor Changed needs an editor to replace and an approved campaign", () => {
  const lead = user("influencer_lead");
  assert.deepEqual(nextVideoStages(video({ editor_assigned_to_id: null }), "video", lead), [VIDEO_STATUS.DROPPED]);
  assert.deepEqual(nextVideoStages(video({ campaign_approval_status: APPROVAL_STATUS.DROPPED }), "video", lead), [VIDEO_STATUS.DROPPED]);
});

test("an editor's steps belong to the assigned editor", () => {
  assert.ok(nextVideoStages(video(), "video", user("editor", 7)).length > 0);
  assert.deepEqual(nextVideoStages(video(), "video", user("editor", 8)), []);
  assert.deepEqual(nextVideoStages(video({ editor_assigned_to_id: null }), "video", user("admin")), [VIDEO_STATUS.DROPPED]);
});

test("editing is done (locked) at Sent for performance, Live and Dropped", () => {
  for (const status of Object.values(VIDEO_STATUS)) {
    const locked = [VIDEO_STATUS.SENT_FOR_PERFORMANCE, VIDEO_STATUS.LIVE, VIDEO_STATUS.DROPPED].includes(status);
    assert.equal(isAdVideoLocked(video({ video_status: status })), locked, status);
  }
  assert.equal(isReadyToGoLive(video({ video_status: VIDEO_STATUS.SENT_FOR_PERFORMANCE })), true);
  assert.equal(isReadyToGoLive(video({ video_status: VIDEO_STATUS.SENT_FOR_PERFORMANCE, campaign_approval_status: APPROVAL_STATUS.DROPPED })), false);
});

test("dropped videos are left out of the counts", () => {
  const videos = [
    video({ video_status: VIDEO_STATUS.LIVE }),
    video({ video_status: VIDEO_STATUS.SENT_FOR_PERFORMANCE }),
    video(),
    video({ video_status: VIDEO_STATUS.DROPPED }),
  ];
  assert.deepEqual(adVideoCounts(videos), { total: 3, ready: 2, live: 1 });
  assert.equal(isAdsLive({ ad_videos: videos }), true);
  assert.equal(isAdsLive({ ad_videos: [] }), false);
});

test("editor output link and Meta Ads Code: the people who make the video edit them until Live, never the perf team", () => {
  const perfCut = (status) => video({ video_type: "perf_cut", video_status: status });
  const direct = (status) => video({ video_type: "direct", video_status: status, editor_assigned_to_id: null });

  assert.deepEqual(adVideoFieldsUserCanEdit(perfCut(VIDEO_STATUS.WIP), user("editor", 7)), ["editor_output_url"]);
  assert.deepEqual(adVideoFieldsUserCanEdit(perfCut(VIDEO_STATUS.WIP), user("editor", 8)), []); // not their video
  for (const role of ["influencer", "influencer_lead", "admin"]) {
    assert.ok(adVideoFieldsUserCanEdit(perfCut(VIDEO_STATUS.SENT_FOR_PERFORMANCE), user(role)).includes("editor_output_url"), role);
    assert.ok(adVideoFieldsUserCanEdit(direct(VIDEO_STATUS.REJECTED), user(role)).includes("meta_ads_code"), role);
  }
  assert.deepEqual(adVideoFieldsUserCanEdit(direct(VIDEO_STATUS.SENT_FOR_PERFORMANCE), user("editor", 7)), []);
  assert.deepEqual(adVideoFieldsUserCanEdit(perfCut(VIDEO_STATUS.SENT_FOR_PERFORMANCE), user("perf_team")), ["meta_ads_name", "per_live_date"]);
  assert.deepEqual(adVideoFieldsUserCanEdit(direct(VIDEO_STATUS.SENT_FOR_PERFORMANCE), user("perf_team")), ["meta_ads_name", "per_live_date"]);
  for (const finalStatus of [VIDEO_STATUS.LIVE, VIDEO_STATUS.DROPPED]) {
    assert.ok(!adVideoFieldsUserCanEdit(perfCut(finalStatus), user("influencer_lead")).includes("editor_output_url"));
    assert.ok(!adVideoFieldsUserCanEdit(direct(finalStatus), user("influencer_lead")).includes("meta_ads_code"));
  }

  assert.throws(() => checkVideoSource(" ", direct(VIDEO_STATUS.REJECTED)), /needs its Meta Ads Code/);
  assert.throws(() => checkVideoSource("", perfCut(VIDEO_STATUS.SENT_FOR_APPROVAL)), /cannot be cleared/);
  assert.equal(checkVideoSource("", perfCut(VIDEO_STATUS.WIP)), "");
});

test("revive from Dropped: influencer lead and admin, perf cut → Changes Requested, Direct → Sent for performance", () => {
  const dropped = (changes = {}) => video({ video_status: VIDEO_STATUS.DROPPED, ...changes });
  for (const role of ["influencer_lead", "admin"]) {
    assert.deepEqual(nextVideoStages(dropped(), "video", user(role)), [VIDEO_STATUS.CHANGES_REQUESTED], role);
    assert.deepEqual(nextVideoStages(dropped({ video_type: "direct", editor_assigned_to_id: null }), "video", user(role)),
      [VIDEO_STATUS.SENT_FOR_PERFORMANCE], role);
  }
  for (const role of ["editor", "editor_lead", "perf_team", "influencer"]) {
    assert.deepEqual(nextVideoStages(dropped(), "video", user(role, 7)), [], role);
  }
  // only while the campaign is not Dropped (any stage: a migrated campaign can be back at Negotiation)
  assert.deepEqual(nextVideoStages(dropped({ campaign_approval_status: APPROVAL_STATUS.DROPPED }), "video", user("influencer_lead")), []);
  for (const status of [APPROVAL_STATUS.CHANGES_REQUESTED, APPROVAL_STATUS.PENDING, APPROVAL_STATUS.APPROVED]) {
    assert.deepEqual(nextVideoStages(dropped({ campaign_approval_status: status }), "video", user("admin")), [VIDEO_STATUS.CHANGES_REQUESTED], status);
  }
});

/* ---- Approval in stages ---- */

const POC = ["influencer"];
const LEAD = ["influencer_lead"];
const post = (id, changes = {}) => ({ id, post_no: id, post_status: POST_STATUS.PENDING, influencer_fee: null, agency_fee: null, other_cost: null, ...changes });
const at = (stage, status, changes = {}) => ({ approval_stage: stage, approval_status: status, approval_history: [], posts: [post(1), post(2)], ...changes });
const step = (c, to, roles, values = {}) => checkApprovalActivity(c, { to, comment: "ok", roles, sent_to: 5, values });

test("approval walks the stages: POC sends, lead approves (next stage) or sends back (same stage)", () => {
  const { PENDING, SOFT_APPROVAL, NEGOTIATION, SCRIPTING, SHOOT_DRAFT } = APPROVAL_STAGE;
  const { PENDING: P, SENT_FOR_APPROVAL: SENT, CHANGES_REQUESTED: CR, APPROVED: OK } = APPROVAL_STATUS;
  assert.deepEqual(approvalStepResult(at(PENDING, P), SENT), { stage: SOFT_APPROVAL, status: SENT, historyStage: SOFT_APPROVAL });
  assert.deepEqual(approvalStepResult(at(SOFT_APPROVAL, SENT), OK), { stage: NEGOTIATION, status: P, historyStage: SOFT_APPROVAL });
  assert.deepEqual(approvalStepResult(at(NEGOTIATION, SENT), CR), { stage: NEGOTIATION, status: CR, historyStage: NEGOTIATION });
  assert.deepEqual(approvalStepResult(at(SCRIPTING, SENT), OK), { stage: SHOOT_DRAFT, status: P, historyStage: SCRIPTING });
  assert.deepEqual(approvalStepResult(at(SHOOT_DRAFT, SENT), OK), { stage: SHOOT_DRAFT, status: OK, historyStage: SHOOT_DRAFT }); // last stage
  assert.equal(approvalLabel(at(PENDING, P)), "Pending");
  assert.equal(approvalLabel(at(NEGOTIATION, SENT)), "Negotiation · Sent for approval");

  // who acts: the POC sends, only the lead approves, sends back or drops
  assert.deepEqual(nextStages(at(NEGOTIATION, P), "approval", POC), [SENT]);
  assert.deepEqual(nextStages(at(NEGOTIATION, CR), "approval", POC), [SENT]);
  assert.deepEqual(nextStages(at(NEGOTIATION, SENT), "approval", POC), []);
  assert.deepEqual(nextStages(at(NEGOTIATION, SENT), "approval", LEAD).sort(), [OK, CR, APPROVAL_STATUS.DROPPED].sort());
  assert.deepEqual(nextStages(at(NEGOTIATION, P), "approval", LEAD), [APPROVAL_STATUS.DROPPED]);
  // the draft is approved: no more approval steps, the lead can still drop it until a post is live
  assert.deepEqual(nextStages(at(SHOOT_DRAFT, OK), "approval", POC), []);
  assert.deepEqual(nextStages(at(SHOOT_DRAFT, OK), "approval", LEAD), [APPROVAL_STATUS.DROPPED]);
  assert.deepEqual(nextStages(at(SHOOT_DRAFT, OK, { posts: [post(1, { post_status: POST_STATUS.LIVE })] }), "approval", LEAD), []);
});

test("each stage asks for its own fields when it is sent for approval", () => {
  const { NEGOTIATION, SHOOT_DRAFT, SCRIPTING } = APPROVAL_STAGE;
  const SENT = APPROVAL_STATUS.SENT_FOR_APPROVAL;
  assert.throws(() => step(at(NEGOTIATION, APPROVAL_STATUS.PENDING), SENT, POC), /Post 1: Influencer fee is required/);
  const fees = { post_fees: [{ post_id: 1, influencer_fee: 30000 }, { post_id: 2, influencer_fee: 10000, agency_fee: 2000 }] };
  assert.equal(step(at(NEGOTIATION, APPROVAL_STATUS.PENDING), SENT, POC, fees).status, SENT);
  // a dropped post needs no fee
  assert.ok(step(at(NEGOTIATION, APPROVAL_STATUS.PENDING, { posts: [post(1, { influencer_fee: 5 }), post(2, { post_status: POST_STATUS.DROPPED })] }), SENT, POC));
  assert.throws(() => step(at(NEGOTIATION, APPROVAL_STATUS.PENDING), SENT, POC, { post_fees: [{ post_id: 1, influencer_fee: -1 }] }), /cannot be negative/);
  assert.throws(() => step(at(SHOOT_DRAFT, APPROVAL_STATUS.CHANGES_REQUESTED), SENT, POC), /Draft link is required/);
  assert.ok(step(at(SHOOT_DRAFT, APPROVAL_STATUS.CHANGES_REQUESTED), SENT, POC, { draft_link: "https://drive/x" }));
  assert.ok(step(at(SCRIPTING, APPROVAL_STATUS.PENDING), SENT, POC)); // the script link is optional
  assert.throws(() => checkApprovalActivity(at(SCRIPTING, APPROVAL_STATUS.PENDING), { to: SENT, comment: "ok", roles: POC }), /Send to is required/);
});

test("fees can change only on the POC's turn at Negotiation or earlier; admin always", () => {
  const { PENDING, SOFT_APPROVAL, NEGOTIATION, SCRIPTING } = APPROVAL_STAGE;
  assert.equal(canEditStageField({}, "influencer_fee", POC), true); // a new campaign
  assert.equal(canEditStageField(at(SOFT_APPROVAL, APPROVAL_STATUS.CHANGES_REQUESTED), "influencer_fee", POC), true);
  assert.equal(canEditStageField(at(NEGOTIATION, APPROVAL_STATUS.PENDING), "influencer_fee", POC), true);
  assert.equal(canEditStageField(at(NEGOTIATION, APPROVAL_STATUS.CHANGES_REQUESTED), "agency_fee", POC), true);
  assert.equal(canEditStageField(at(NEGOTIATION, APPROVAL_STATUS.SENT_FOR_APPROVAL), "influencer_fee", POC), false);
  assert.equal(canEditStageField(at(SCRIPTING, APPROVAL_STATUS.PENDING), "influencer_fee", POC), false); // approved: locked
  assert.equal(canEditStageField(at(SCRIPTING, APPROVAL_STATUS.PENDING), "influencer_fee", ["admin"]), true);
  assert.equal(canEditStageField(at(SCRIPTING, APPROVAL_STATUS.PENDING), "script_link", POC), true);
  assert.equal(canChangePostList(at(PENDING, APPROVAL_STATUS.PENDING), POC), true);
  assert.equal(canChangePostList(at(SCRIPTING, APPROVAL_STATUS.PENDING), POC), false);
});

test("posts go live one by one once the draft is approved; the lead drops and revives them", () => {
  const draftApproved = at(APPROVAL_STAGE.SHOOT_DRAFT, APPROVAL_STATUS.APPROVED);
  const notYet = at(APPROVAL_STAGE.SHOOT_DRAFT, APPROVAL_STATUS.SENT_FOR_APPROVAL);
  assert.deepEqual(postActions(post(1), draftApproved, POC), [POST_STATUS.LIVE]);
  assert.deepEqual(postActions(post(1), draftApproved, LEAD), [POST_STATUS.DROPPED]);
  assert.deepEqual(postActions(post(1), notYet, POC), []);
  assert.deepEqual(postActions(post(1, { post_status: POST_STATUS.LIVE }), draftApproved, ["admin"]), []); // Live is final
  assert.deepEqual(postActions(post(1, { post_status: POST_STATUS.DROPPED }), draftApproved, LEAD), [POST_STATUS.PENDING]);
  assert.deepEqual(postActions(post(1), at(APPROVAL_STAGE.SHOOT_DRAFT, APPROVAL_STATUS.DROPPED), ["admin"]), []);
  assert.throws(() => checkPostActivity(post(1), notYet, { to: POST_STATUS.LIVE, comment: "ok", roles: POC, live_date: "2026-12-20", video_link: "x" }), /draft is approved/);
  assert.throws(() => checkPostActivity(post(1), draftApproved, { to: POST_STATUS.LIVE, comment: "ok", roles: POC, video_link: "x" }), /Live date is required/);
  assert.throws(() => checkPostActivity(post(1), draftApproved, { to: POST_STATUS.LIVE, comment: "ok", roles: POC, live_date: "2026-12-20" }), /Video link is required/);
  checkPostActivity(post(1), draftApproved, { to: POST_STATUS.LIVE, comment: "ok", roles: POC, live_date: "2026-12-20", video_link: "https://x" });

  const oneLive = { ...draftApproved, posts: [post(1, { post_status: POST_STATUS.LIVE }), post(2), post(3, { post_status: POST_STATUS.DROPPED })] };
  assert.equal(liveLabel(draftApproved), "Not live");
  assert.equal(liveLabel(oneLive), "Live 1 of 2"); // the dropped post is not counted
  assert.equal(liveLabel({ ...oneLive, posts: [post(1, { post_status: POST_STATUS.LIVE }), post(3, { post_status: POST_STATUS.DROPPED })] }), "All live");
  assert.equal(isLive(oneLive), true);
  assert.equal(isLive({ posts_total: 2, posts_live: 0 }), false); // a slim Pipeline Summary row
  assert.equal(isApproved(oneLive), true);
  assert.equal(statusGroup(oneLive, "approval"), "live");
  assert.equal(statusGroup(draftApproved, "approval"), "waiting_live");
});

test("revive a Dropped campaign: Changes Requested at the same stage, then it can be approved again", () => {
  const { NEGOTIATION } = APPROVAL_STAGE;
  const history = (...rows) => rows.map(([stage, status]) => ({ stage, status }));
  const dropped = at(NEGOTIATION, APPROVAL_STATUS.DROPPED, { approval_history: history(["Negotiation", "Sent for approval"], ["Negotiation", "Dropped"]) });
  assert.deepEqual(nextStages(dropped, "approval", LEAD), [APPROVAL_STATUS.CHANGES_REQUESTED]);
  assert.deepEqual(nextStages(dropped, "approval", ["admin"]), [APPROVAL_STATUS.CHANGES_REQUESTED]);
  assert.deepEqual(nextStages(dropped, "approval", POC), []);
  assert.deepEqual(approvalStepResult(dropped, APPROVAL_STATUS.CHANGES_REQUESTED).stage, NEGOTIATION);

  const fees = { post_fees: [{ post_id: 1, influencer_fee: 1 }, { post_id: 2, influencer_fee: 1 }] };
  const revivedAndSent = at(APPROVAL_STAGE.SHOOT_DRAFT, APPROVAL_STATUS.SENT_FOR_APPROVAL, {
    approval_history: history(["Shoot Aligned & Draft", "Approved"], ["Shoot Aligned & Draft", "Dropped"], ["Shoot Aligned & Draft", "Sent for approval"]),
  });
  assert.equal(step(revivedAndSent, APPROVAL_STATUS.APPROVED, LEAD, fees).status, APPROVAL_STATUS.APPROVED);
  const approvedTwiceInOneRun = { ...revivedAndSent, approval_history: history(["Shoot Aligned & Draft", "Approved"], ["Shoot Aligned & Draft", "Sent for approval"]) };
  assert.throws(() => step(approvedTwiceInOneRun, APPROVAL_STATUS.APPROVED, LEAD), /Already approved once/);
  // a dropped POST is not a dropped campaign
  const postDropped = { ...approvedTwiceInOneRun, approval_history: [...approvedTwiceInOneRun.approval_history, { status: "Dropped", post_id: 2 }] };
  assert.throws(() => step(postDropped, APPROVAL_STATUS.APPROVED, LEAD), /Already approved once/);
});
