import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APPROVAL_STATUS, EDITOR_STATUS, PERF_STATUS, STATUS_GROUPS, WORKFLOWS,
  adVideoCounts, isAdsLive, lockedLabel, nextVideoStages,
} from "../src/utils/workflows.js";

const video = (changes = {}) => ({
  editor_status: EDITOR_STATUS.WIP, editor_assigned_to_id: 7, campaign_approval_status: APPROVAL_STATUS.LIVE, ...changes,
});
const user = (role, id = 1) => ({ id, roles: [role] });

test("the status constants are exactly the workflow stages, and every stage is in one group", () => {
  for (const [key, statuses] of [["approval", APPROVAL_STATUS], ["editor", EDITOR_STATUS], ["perf", PERF_STATUS]]) {
    const stages = Object.keys(WORKFLOWS[key].FLOW);
    assert.deepEqual([...Object.values(statuses)].sort(), [...stages].sort(), key);
    for (const step of Object.values(WORKFLOWS[key].FLOW)) assert.ok((step.next ?? []).every((s) => stages.includes(s)));
    if (STATUS_GROUPS[key]) assert.deepEqual(STATUS_GROUPS[key].flatMap((g) => g.statuses).sort(), [...stages].sort(), key);
  }
});

test("Editor Changed: influencer lead and admin only, from every stage that is not final", () => {
  for (const status of Object.values(EDITOR_STATUS)) {
    const open = status !== EDITOR_STATUS.CLOSED && status !== EDITOR_STATUS.DROPPED;
    const can = (role, id) => nextVideoStages(video({ editor_status: status }), "editor", user(role, id)).includes(EDITOR_STATUS.EDITOR_CHANGED);
    assert.equal(can("influencer_lead"), open, status);
    assert.equal(can("admin"), open, status);
    for (const role of ["editor", "editor_lead", "perf_team", "influencer"]) assert.equal(can(role, 7), false, `${role} ${status}`);
  }
});

test("Editor Changed needs an editor to replace and an approved campaign", () => {
  const lead = user("influencer_lead");
  assert.deepEqual(nextVideoStages(video({ editor_assigned_to_id: null }), "editor", lead), [EDITOR_STATUS.DROPPED]);
  assert.deepEqual(nextVideoStages(video({ campaign_approval_status: APPROVAL_STATUS.DROPPED }), "editor", lead), [EDITOR_STATUS.DROPPED]);
});

test("an editor's steps belong to the assigned editor", () => {
  assert.ok(nextVideoStages(video(), "editor", user("editor", 7)).length > 0);
  assert.deepEqual(nextVideoStages(video(), "editor", user("editor", 8)), []);
  assert.deepEqual(nextVideoStages(video({ editor_assigned_to_id: null }), "editor", user("admin")), [EDITOR_STATUS.DROPPED]);
});

test("perf waits for editing", () => {
  assert.equal(lockedLabel(video(), "perf"), "Waiting for editing");
  assert.equal(lockedLabel(video({ editor_status: EDITOR_STATUS.EDITOR_CHANGED }), "perf"), "Waiting for editing");
  assert.equal(lockedLabel(video({ editor_status: EDITOR_STATUS.DROPPED }), "perf"), "Not applicable");
  assert.equal(lockedLabel(video({ editor_status: EDITOR_STATUS.CLOSED }), "perf"), "");
});

test("dropped videos are left out of the counts", () => {
  const videos = [
    video({ editor_status: EDITOR_STATUS.CLOSED, perf_team_status: PERF_STATUS.LIVE }),
    video({ editor_status: EDITOR_STATUS.CLOSED, perf_team_status: PERF_STATUS.PENDING }),
    video(),
    video({ editor_status: EDITOR_STATUS.DROPPED }),
  ];
  assert.deepEqual(adVideoCounts(videos), { total: 3, ready: 2, live: 1 });
  assert.equal(isAdsLive({ ad_videos: videos }), true);
  assert.equal(isAdsLive({ ad_videos: [] }), false);
});
