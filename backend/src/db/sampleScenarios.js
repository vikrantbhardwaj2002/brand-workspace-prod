// Extra sample records (campaigns 1008+) that cover every scenario the app handles, added to the
// records in sampleData.js. Campaigns 1001–1007 and their orders stay exactly as they were (the
// tests check them). Everything here is built from the short definitions below, the same way on
// every run (no Math.random), so everybody sees the same numbers.
//
// Scenarios covered
//   Approval   Pending · Sent for approval (waiting since August = long wait) · Changes Requested
//              (sent back twice) · Approved, not live · Live · Rejected · Dropped from Pending
//   Ad Video   not assigned · Pending · WIP · Sent for approval · Changes Requested · Editor Changed ·
//   Status     Sent for performance (once after changes) · Live · Rejected · Rejected → sent again ·
//              Dropped while editing · Dropped while waiting for the perf team
//   Ad Videos  see EXTRA_AD_VIDEOS: 0 to 6 videos per campaign, perf cuts with their own editor and Direct
//              videos (the influencer's post by its Meta Ads Code) in every Direct status ·
//              all live · some ready · all dropped · dropped video left out of the count · unassigned ·
//              editor changed before and during the work · sent back by the lead · ad live before the post
//   Coupons    no coupon (every campaign without a Live Date) · default end (Live + 30) · long period · open
//              (no Coupon End Date) · code reused after the first campaign ended (MEHER100) ·
//              live with no orders yet · live this month
//   Orders     every status (incl. lower case and blank) · every payment source (incl. PAYLATER and
//              blank) · city / category blanks and odd spellings · repeat customers · booking in the
//              next month · orders before the Live Date, after the Coupon End Date, between two uses
//              of a reused code, and with an unknown code (none of these count) · coupon typed in
//              lower case (counts)
//   Insights   live months Jul-2025 → Nov-2026 with no campaign in Oct-2025 and Apr-2026 (0 rows) ·
//              orders the same month, 1, 2 and 3+ months after going live · ties for the Top 5
//              (dense rank: 1018 = 1019 on both metrics; 1009 = 1013 = 1016 on Coupon Applied)
//   Meta Ads   several report months per ad, Android and iOS, every funnel, several locations / formats
//   Masters    an agency with POC and mobile, an agency with no campaigns, an inactive service

const TODAY = "2026-11-28"; // no order is dated after this

// ── small date helpers (YYYY-MM-DD strings, UTC so time zones never shift a day) ──
const pad = (n) => String(n).padStart(2, "0");
const toDate = (iso) => new Date(`${iso}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (day, n) => { const d = toDate(day); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const monthStart = (day, plus = 0) => { const d = toDate(day); return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + plus, 1))); };
const monthEnd = (day, plus = 0) => addDays(monthStart(day, plus + 1), -1);
const minDay = (...days) => days.filter(Boolean).sort()[0];
const maxDay = (...days) => days.filter(Boolean).sort().at(-1);
const daysBetween = (from, to) => Math.round((toDate(to) - toDate(from)) / 86400000);
const at = (day, time = "10:00") => `${day}T${time}:00+05:30`;
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (day) => `${SHORT_MONTHS[Number(day.slice(5, 7)) - 1]}-${day.slice(0, 4)}`;

// Same sequence for the same seed.
// 32-bit integer maths (Math.imul), so the numbers are exact and identical everywhere.
const seeded = (seed) => {
  let state = Math.imul(seed, 2654435761) >>> 0;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
};

// ── Campaign definitions ────────────────────────────────────────────────────
// live / end:  end omitted = Live + 30 days (as before), null = open (no Coupon End Date).
// approval:    final approval status; changes = times sent back before approval.
// editor:      [name, Ad Video Status] (name "" = not assigned); flags as in videoHistory.
// orders:      how many orders the same month (m0), 1, 2 and 3+ months after going live (m3 spreads
//              over the later months up to the Coupon End Date / today). statusSeed: same seed → same
//              statuses (used for the Top 5 ties).
const DEFS = [
  { id: 1008, name: "Ananya Rao", handle: "ananya.glows", platform: "Instagram", poc: "kashish", category: "Female Spa", service: "Swedish Massage",
    agency: "Direct", region: "DNCR", city: "Delhi", followers: 185000, tier: "Micro", live: "2025-07-10", end: null, coupon: "ANANYA150",
    approval: "Live", editor: ["Priya Mehta", "Live"], fees: [45000, 0, 2500], orders: { m0: 6, m1: 5, m2: 4, m3: 7 } },
  { id: 1009, name: "Rohan Kapoor", handle: "rohan.fitlife", platform: "YouTube", poc: "Ishan", category: "Male Spa", service: "Deep Tissue Massage",
    agency: "Dot7media", region: "DNCR", city: "Gurugram", followers: 920000, tier: "Macro", gender: "Male", live: "2025-08-18", end: "2025-12-31", coupon: "ROHANM200",
    approval: "Live", changes: 1, editor: ["Karan Verma", "Live"], fees: [150000, 15000, 0], orders: { m0: 5, m1: 7, m2: 3, m3: 2 },
    extraOrders: [
      { day: "2025-08-12", status: "ORDER COMPLETED", note: "before the Live Date – not counted" },
      { day: "2026-01-05", status: "ORDER COMPLETED", note: "after the Coupon End Date – not counted" },
    ] },
  { id: 1010, name: "Meher Sethi", handle: "meher.skin", platform: "Instagram", poc: "Surabhi", category: "Beauty", service: "O3 Facial",
    agency: "Blue Jelly", region: "KCSGA", city: "Bengaluru", followers: 64000, tier: "Micro", live: "2025-08-28", coupon: "MEHER100",
    approval: "Live", editor: ["Aarav Sharma", "Live"], fees: [18000, 1800, 0], orders: { m0: 2, m1: 6 },
    extraOrders: [{ day: "2026-01-14", status: "ORDER COMPLETED", note: "between the two MEHER100 campaigns – not counted" }] },
  { id: 1011, name: "Sana Khan", handle: "sana.hydra", platform: "Instagram", poc: "Ravi", category: "Korean Hydraglo Facial", service: "HydraGlo Facial",
    agency: "Blubox", region: "KCSGA", city: "Hyderabad", followers: 47000, tier: "Nano", live: "2025-09-05", end: "2025-11-30", coupon: "SANA250",
    approval: "Live", editor: ["Priya Mehta", "Live"], fees: [12000, 1200, 0], orders: { m0: 4, m1: 4, m2: 2 }, statusSeed: 77 },
  // Oct-2025: no campaign goes live (an empty month in the insight tables).
  { id: 1012, name: "Ishita Verma", handle: "ishita.smooth", platform: "Instagram", poc: "Shruti", category: "LHR", service: "LHR",
    agency: "Direct", region: "BHMP", city: "Patna", followers: 38000, tier: "Nano", live: "2025-11-03", end: "2026-01-31", coupon: "ISHITA250",
    approval: "Live", editor: ["Karan Verma", "Live"], fees: [9000, 0, 0], orders: { m0: 4, m1: 4, m2: 2 }, statusSeed: 77 },
  { id: 1013, name: "Kabir Malhotra", handle: "kabir.grooms", platform: "YouTube", poc: "Ishan", category: "Male Hydra", service: "Male Hydra",
    agency: "Dot7media", region: "DNCR", city: "Noida", followers: 310000, tier: "Mid", gender: "Male", live: "2025-12-15", end: "2026-03-31", coupon: "KABIR300",
    approval: "Live", editor: ["Aarav Sharma", "Live"], editorChanges: 1, fees: [60000, 6000, 3000], orders: { m0: 3, m1: 6, m2: 5, m3: 3 }, statusSeed: 31 },
  { id: 1014, name: "Diya Bansal", handle: "diya.nails", platform: "Instagram", poc: "kashish", category: "Beauty", service: "Korean Mani Pedi",
    agency: "Direct", region: "DNCR", city: "Delhi", followers: 22000, tier: "Nano", live: "2025-12-20", coupon: "DIYA100",
    approval: "Live", editor: ["Priya Mehta", "Sent for performance"], fees: [5000, 0, 0], orders: {} }, // live, no orders at all
  { id: 1015, name: "Tanvi Joshi", handle: "tanvi.hydrates", platform: "Instagram", poc: "Surabhi", category: "Female Hydra", service: "Female Hydra",
    agency: "Pink Ribbon Media", region: "MHGJ", city: "Mumbai", followers: 128000, tier: "Micro", live: "2026-02-10", end: "2026-06-30", coupon: "TANVI200",
    approval: "Live", editor: ["Karan Verma", "Live"], fees: [32000, 4000, 0], orders: { m0: 5, m1: 3, m2: 2, m3: 2 },
    extraOrders: [
      { day: "2026-02-21", status: "ORDER COMPLETED", coupon: "tanvi200", note: "coupon typed in lower case – counts" },
      { day: "2026-03-04", status: "order completed", note: "status in lower case – counts as redeemed" },
      { day: "2026-03-09", status: "", note: "no status – applied, not redeemed" },
    ] },
  { id: 1016, name: "Aditya Nair", handle: "aditya.trims", platform: "Instagram", poc: "Ravi", category: "Male LHR", service: "Male LHR",
    agency: "Blubox", region: "KCSGA", city: "Chennai", followers: 76000, tier: "Micro", gender: "Male", date: "2026-03-02", live: "2026-03-08", end: null, coupon: "ADITYA150",
    approval: "Live", editor: ["Aarav Sharma", "Live"], fees: [24000, 2400, 0], orders: { m0: 4, m1: 4, m2: 4, m3: 5 }, statusSeed: 31 },
  { id: 1017, name: "Riya Sen", handle: "riya.led", platform: "Instagram", poc: "Shruti", category: "Beauty", service: "LED Facial",
    agency: "Direct", region: "BHMP", city: "Kolkata", followers: 54000, tier: "Micro", live: "2026-03-25", coupon: "RIYA100",
    approval: "Live", editor: ["Priya Mehta", "Rejected"], fees: [14000, 0, 0], orders: { m0: 3, m1: 4 } },
  // Apr-2026: no campaign goes live.
  { id: 1018, name: "Neha Gupta", handle: "neha.hairstories", platform: "Instagram", poc: "kashish", category: "Beauty", service: "Hair Spa",
    agency: "Blue Jelly", region: "DNCR", city: "Delhi", followers: 540000, tier: "Macro", live: "2026-05-04", end: "2026-09-30", coupon: "NEHA300",
    approval: "Live", editor: ["Karan Verma", "Live"], fees: [120000, 12000, 5000], orders: { m0: 8, m1: 6, m2: 4, m3: 3 }, statusSeed: 55 },
  { id: 1019, name: "Arjun Mehra", handle: "arjun.unwinds", platform: "YouTube", poc: "Ishan", category: "Male Spa", service: "Cupping Therapy",
    agency: "Direct", region: "DNCR", city: "Gurugram", followers: 410000, tier: "Mid", gender: "Male", live: "2026-05-20", end: "2026-10-31", coupon: "ARJUN200",
    approval: "Live", editor: ["Aarav Sharma", "Live"], fees: [80000, 0, 0], orders: { m0: 8, m1: 6, m2: 4, m3: 3 }, statusSeed: 55 },
  { id: 1020, name: "Pooja Iyer", handle: "pooja.potli", platform: "Instagram", poc: "Ravi", category: "Female Spa", service: "Potli spa",
    agency: "Blubox", region: "KCSGA", city: "Bengaluru", followers: 33000, tier: "Nano", live: "2026-06-12", coupon: "POOJA100",
    approval: "Live", editor: ["Priya Mehta", "Dropped"], droppedAfterEditing: true, fees: [8000, 800, 0], orders: { m0: 6, m1: 3 } },
  { id: 1021, name: "Vikram Rathore", handle: "vikram.recovers", platform: "Instagram", poc: "Ishan", category: "Male Spa", service: "Korean Male body Spa",
    agency: "Dot7media", region: "DNCR", city: "Jaipur", followers: 97000, tier: "Micro", gender: "Male", live: "2026-07-07", end: "2026-10-31", coupon: "VIKRAM250",
    approval: "Live", editor: ["Karan Verma", "Sent for performance"], rejectedOnce: true, fees: [28000, 2800, 0], orders: { m0: 5, m1: 4, m2: 3, m3: 2 } },
  { id: 1022, name: "Meher Sethi", handle: "meher.skin", platform: "Instagram", poc: "Surabhi", category: "Beauty", service: "O3+ Facial",
    agency: "Blue Jelly", region: "KCSGA", city: "Bengaluru", followers: 71000, tier: "Micro", live: "2026-05-12", end: "2026-08-31", coupon: "MEHER100",
    approval: "Live", editor: ["Aarav Sharma", "Live"], fees: [20000, 2000, 0], orders: { m0: 3, m1: 3, m2: 2 } }, // MEHER100 used again
  { id: 1023, name: "Kavya Menon", handle: "kavya.glass.skin", platform: "Instagram", poc: "Shruti", category: "Korean Hydraglo Facial", service: "Korean Hydraglo Facial",
    agency: "Pink Ribbon Media", region: "MHGJ", city: "Pune", followers: 152000, tier: "Micro", live: "2026-08-14", end: "2026-11-30", coupon: "KAVYA200",
    approval: "Live", editor: ["Priya Mehta", "Sent for performance"], fees: [36000, 4500, 0], orders: { m0: 4, m1: 5, m2: 3, m3: 2 } },
  { id: 1024, name: "Simran Gill", handle: "simran.facials", platform: "Instagram", poc: "kashish", category: "Beauty", service: "Korean Facial",
    agency: "Direct", region: "DNCR", city: "Chandigarh", followers: 88000, tier: "Micro", live: "2026-09-09", end: null, coupon: "SIMRAN150",
    approval: "Live", editor: ["Karan Verma", "Dropped"], fees: [22000, 0, 1500], orders: { m0: 5, m1: 4, m2: 3 } }, // dropped while being edited
  { id: 1025, name: "Aisha Qureshi", handle: "aisha.smoothskin", platform: "Instagram", poc: "Surabhi", category: "LHR", service: "LHR",
    agency: "Direct", region: "MHGJ", city: "Mumbai", followers: 41000, tier: "Nano", live: "2026-10-16", coupon: "AISHA100",
    approval: "Live", editor: ["Aarav Sharma", "Sent for performance"], fees: [10000, 0, 0], orders: { m0: 4, m1: 3 } },
  { id: 1026, name: "Nikhil Das", handle: "nikhil.glowup", platform: "YouTube", poc: "Ravi", category: "Male Hydra", service: "Korean Hydra Facial",
    agency: "Blubox", region: "KCSGA", city: "Hyderabad", followers: 260000, tier: "Mid", gender: "Male", live: "2026-11-10", end: null, coupon: "NIKHIL100",
    approval: "Live", editor: ["Priya Mehta", "Sent for approval"], fees: [55000, 5500, 0], orders: { m0: 3 } }, // live this month; the ad video is still with the lead
  { id: 1027, name: "Mira Shah", handle: "mira.everyday", platform: "Instagram", poc: "Shruti", category: "Female Spa", service: "Korean spa ritual",
    agency: "Direct", region: "MHGJ", city: "Ahmedabad", followers: 19000, tier: "Nano", live: "2026-11-20", coupon: "MIRA100",
    approval: "Live", editor: ["Karan Verma", "WIP"], fees: [6000, 0, 0], orders: {} }, // live, no orders yet

  // Not live yet — the pipeline / Needs Action / Editing & Go Live scenarios.
  { id: 1028, name: "Farah Ali", handle: "farah.makeup", platform: "Instagram", poc: "kashish", category: "Beauty", service: "Clean up",
    agency: "Direct", region: "DNCR", city: "Delhi", followers: 15000, tier: "Nano", created: "2026-11-24", approval: "Pending", editor: ["", "Pending"], fees: [4000, 0, 0] },
  { id: 1029, name: "Dev Chauhan", handle: "dev.daily", platform: "Instagram", poc: "Ishan", category: "Male Spa", service: "Male pedicure",
    agency: "Dot7media", region: "DNCR", city: "Faridabad", followers: 27000, tier: "Nano", gender: "Male", created: "2026-10-06", approval: "Rejected", editor: ["", "Pending"], fees: [7000, 700, 0] },
  { id: 1030, name: "Sneha Pillai", handle: "sneha.selfcare", platform: "Instagram", poc: "Surabhi", category: "Female Spa", service: "Deep Tissue spa",
    agency: "Blue Jelly", region: "KCSGA", city: "Kochi", followers: 58000, tier: "Micro", created: "2026-08-03", approval: "Sent for approval", editor: ["Aarav Sharma", "Pending"], fees: [15000, 1500, 0] }, // waiting since August
  { id: 1031, name: "Harsh Vardhan", handle: "harsh.vlogs", platform: "YouTube", poc: "Ravi", category: "Male LHR", service: "Male LHR",
    agency: "Blubox", region: "KCSGA", city: "Mysuru", followers: 133000, tier: "Micro", gender: "Male", created: "2026-09-15",
    approval: "Approved", editor: ["", "Pending"], fees: [30000, 3000, 0] }, // approved, no editor yet
  { id: 1032, name: "Ira Kulkarni", handle: "ira.beautydiary", platform: "Instagram", poc: "Shruti", category: "Beauty", service: "Body polishing",
    agency: "Pink Ribbon Media", region: "MHGJ", city: "Nagpur", followers: 69000, tier: "Micro", created: "2026-10-12", approval: "Approved", editor: ["Priya Mehta", "Sent for approval"], fees: [17000, 2000, 0] },
  { id: 1033, name: "Om Prakash", handle: "om.wellness", platform: "Instagram", poc: "Ishan", category: "Others", service: "Others",
    agency: "Direct", region: "BHMP", city: "Bhopal", followers: 12000, tier: "Nano", gender: "Male", created: "2026-09-02", approval: "Dropped", editor: ["", "Pending"], fees: [3000, 0, 0] }, // dropped from Pending
  { id: 1034, name: "Leela Thomas", handle: "leela.naturals", platform: "Instagram", poc: "Surabhi", category: "Tonning", service: "Tonning",
    agency: "Direct", region: "KCSGA", city: "Kochi", followers: 44000, tier: "Nano", created: "2026-10-01", approval: "Sent for approval", changes: 2, editor: ["", "Pending"], fees: [11000, 0, 0] }, // sent back twice
  { id: 1035, name: "Zara Sheikh", handle: "zara.glam", platform: "Instagram", poc: "kashish", category: "P2C", service: "P2C",
    agency: "Direct", region: "DNCR", city: "Delhi", followers: 99000, tier: "Micro", created: "2026-11-02", approval: "Approved", editor: ["", "Pending"], fees: [26000, 0, 0] }, // approved, waiting for an editor
  { id: 1036, name: "Rhea Kapoor", handle: "rhea.spa", platform: "Instagram", poc: "Ravi", category: "Female Spa", service: "Spa",
    agency: "Blubox", region: "KCSGA", city: "Bengaluru", followers: 36000, tier: "Nano", created: "2026-10-20", approval: "Changes Requested", editor: ["", "Pending"], fees: [9000, 900, 0] },
  { id: 1037, name: "Yash Arora", handle: "yash.grooming", platform: "Instagram", poc: "Ishan", category: "Male Hydra", service: "Others",
    agency: "Direct", region: "DNCR", city: "Delhi", followers: 52000, tier: "Micro", gender: "Male", created: "2026-10-08", approval: "Approved", editor: ["Karan Verma", "Changes Requested"], fees: [13000, 0, 0] },
];

// ── Workflow histories ────────────────────────────────────────────────────────
const step = (user, status, created_at, comment, extra = {}) => ({ user, status, created_at, comment, ...extra });

// Approval steps. Live campaigns: sent 6 days before going live, approved 5 days before, live on the day.
function approvalHistory(def, start) {
  const h = [step("System import", "Pending", at(start, "09:00"), "Imported from sheet")];
  if (def.approval === "Pending") return h;
  if (def.approval === "Dropped") return [...h, step(def.poc, "Dropped", at(addDays(start, 3)), "Influencer not available")];
  let day = addDays(start, 1);
  h.push(step(def.poc, "Sent for approval", at(day, "15:00"), "Draft shared for review", { sent_to: "Influencer Lead" }));
  for (let i = 0; i < (def.changes ?? 0); i += 1) {
    day = addDays(day, 2);
    h.push(step("Influencer Lead", "Changes Requested", at(day, "11:00"), i === 0 ? "Please add the coupon code on screen" : "Hook needs to be shorter"));
    if (def.approval === "Changes Requested" && i === def.changes - 1) return h;
    day = addDays(day, 1);
    h.push(step(def.poc, "Sent for approval", at(day, "16:00"), "Updated draft shared", { sent_to: "Influencer Lead" }));
  }
  if (def.approval === "Changes Requested") {
    return [...h, step("Influencer Lead", "Changes Requested", at(addDays(day, 2), "11:00"), "Please add the coupon code on screen")];
  }
  if (def.approval === "Sent for approval") return h;
  if (def.approval === "Rejected") return [...h, step("Influencer Lead", "Rejected", at(addDays(day, 2), "12:00"), "Audience does not match the brand")];
  h.push(step("Influencer Lead", "Approved", at(addDays(day, 1), "11:00"), "Draft approved"));
  if (def.approval === "Live") h.push(step(def.poc, "Live", at(def.live, "19:00"), "Reel posted"));
  return h;
}

// Editor steps, starting the day the editor was assigned.
// One ad video's Ad Video Status history (shared/workflows.js, WORKFLOWS.video), built from def.editor =
// [editor, final status] and the flags below. Returns [history, per_live_date].
//   leadSentBack / editorChanges  the lead asked for changes once before approving
//   rejectedOnce                  the perf team rejected it once; the editor fixed it and it was sent again
//   droppedAfterEditing           Dropped by the lead while it waited for the perf team (else: while being edited)
function videoHistory(def, start) {
  const [editor, status] = def.editor;
  const added = def.addedLater ? ["Influencer Lead", "Ad video added"] : ["System import", "Imported from sheet"];
  const h = [step(added[0], "Pending", at(start, "09:00"), added[1], { editor_output_url: "", ...(def.firstEditor !== undefined ? { editor: def.firstEditor } : {}) })];
  // `firstEditor` did not keep the video: the lead gave it to somebody else, before or after the work started.
  const changed = (time) => step("Influencer Lead", "Editor Changed", at(addDays(start, def.reassignedDuringWork ? 1 : 0), time),
    `${def.firstEditor} → ${editor}: Editor is on leave`, { editor_output_url: "" });
  if (def.firstEditor === "") h.push(step("Influencer Lead", "Pending", at(start, "12:00"), `Editor: Unassigned → ${editor}`, { editor_output_url: "" }));
  else if (def.firstEditor && !def.reassignedDuringWork) h.push(changed("12:00"));
  if (status === "Editor Changed") return [h, ""];
  if (!editor || status === "Pending") return [h, ""];
  const output = `https://drive.google.com/file/d/edit-${def.id}/view`;
  let day = addDays(start, 1);
  h.push(step(def.reassignedDuringWork ? def.firstEditor : editor, "WIP", at(day, "12:30"), "Started editing the reel",
    { editor_output_url: "", ...(def.reassignedDuringWork ? { editor: def.firstEditor } : {}) }));
  if (def.reassignedDuringWork) {
    h.push(changed("15:00"));
    h.push(step(editor, "WIP", at(day, "17:00"), "Took over the edit", { editor_output_url: "" }));
  }
  if (status === "WIP") return [h, ""];
  if (status === "Dropped" && !def.droppedAfterEditing) {
    return [[...h, step("Influencer Lead", "Dropped", at(addDays(day, 1), "17:00"), "Raw footage unusable", { editor_output_url: "" })], ""];
  }
  day = addDays(day, 1);
  const send = (time, comment) => step(editor, "Sent for approval", at(day, time), comment, { editor_output_url: output, sent_to: "Influencer Lead" });
  h.push(send("16:00", "First cut ready for review"));
  if (def.leadSentBack) {
    h.push(step("Influencer Lead", "Changes Requested", at(day, "18:00"), "Logo is missing at the end", { editor_output_url: output }));
    h.push(step(editor, "WIP", at(day, "18:15"), "Adding the logo", { editor_output_url: "" }));
    h.push(send("20:00", "Logo added"));
  }
  if (status === "Sent for approval") return [h, ""];
  if (status === "Changes Requested" || def.editorChanges) {
    h.push(step("Influencer Lead", "Changes Requested", at(day, "18:30"), "Colour grade is too warm", { editor_output_url: output }));
    if (status === "Changes Requested") return [h, ""];
    h.push(step(editor, "WIP", at(day, "19:00"), "Fixing the colour grade", { editor_output_url: "" }));
    h.push(send("21:00", "Second cut ready"));
  }
  // the influencer lead approves: the perf team takes over (the "Request to Live" email)
  const sentDay = addDays(day, 1);
  h.push(step("Influencer Lead", "Sent for performance", at(sentDay, "11:15"), "Looks great — sent to the perf team", { editor_output_url: output }));
  if (status === "Dropped") return [[...h, step("Influencer Lead", "Dropped", at(addDays(sentDay, 2), "12:00"), "Budget moved to another campaign", {})], ""];
  if (status === "Rejected") return [[...h, step("Perf Team", "Rejected", at(addDays(sentDay, 2)), "Creative fails ad policy", {})], ""];
  if (def.rejectedOnce) {
    const fixDay = addDays(sentDay, 3);
    h.push(step("Perf Team", "Rejected", at(addDays(sentDay, 2)), "Wrong aspect ratio", {}));
    h.push(step(editor, "WIP", at(fixDay, "10:00"), "Exporting in the right ratio", { editor_output_url: "" }));
    h.push(step(editor, "Sent for approval", at(fixDay, "15:00"), "New export ready", { editor_output_url: output, sent_to: "Influencer Lead" }));
    h.push(step("Influencer Lead", "Sent for performance", at(addDays(fixDay, 1), "10:00"), "New export approved", { editor_output_url: output }));
  }
  if (status !== "Live") return [h, ""];
  const ads = def.adsName ?? `YM_${def.name.split(" ")[0]}_${def.service.replace(/[^A-Za-z0-9]+/g, "")}_${def.id}`;
  const liveDay = addDays(sentDay, 3);
  return [[...h, step("Perf Team", "Live", at(liveDay), "Ads live on Meta", { per_live_date: liveDay, ads_name: ads })], liveDay];
}

// ── Orders ──────────────────────────────────────────────────────────────────
const CUSTOMERS = [
  ["Aarti Agarwal", "U-710231"], ["Bhavna Bhatia", "U-710232"], ["Charu Chopra", "U-710233"], ["Deepa Dutta", "U-710234"],
  ["Esha Gill", "U-710235"], ["Garima Jain", "U-710236"], ["Hina Kapoor", "U-710237"], ["Jyoti Mehta", "U-710238"],
  ["Komal Pillai", "U-710239"], ["Lata Sethi", "U-710240"], ["Mansi Arora", "U-710241"], ["Nidhi Bose", "U-710242"],
  ["Payal Das", "U-710243"], ["Ritu Ghosh", "U-710244"], ["Sakshi Iyer", "U-710245"], ["Tanya Khanna", "U-710246"],
  ["Rahul Saini", "U-710247"], ["Manav Batra", "U-710248"], ["Kunal Rao", "U-710249"], ["Varun Lal", "U-710250"],
];
// Weighted: an entry listed twice comes up twice as often.
const STATUSES = ["ORDER COMPLETED", "ORDER COMPLETED", "ORDER COMPLETED", "ORDER FEEDBACK DONE", "ORDER FEEDBACK DONE", "ORDER_COMPLETED",
  "NEW ORDER", "ORDER ASSIGN TO SERVICE PROVIDER", "START JOB", "CANCELLED CR", "CANCELLED By Agent", "CANCEL WB/DUPLICATE/TESTING"];
const PAYMENTS = ["UPI", "UPI", "UPI", "Card", "Card", "Wallet", "paylater", "paylater", "PAYLATER", ""];
const CITY_SPELLINGS = (city) => [city, city, city, city, `${city.toLowerCase()} `, city.toUpperCase(), ""];
const FEEDBACK = ["Loved the service, very professional.", "Therapist was on time and friendly.", "Good experience, will book again.", ""];

let orderSeq = 5000;
function makeOrder(def, rand, day, status, coupon = def.coupon, note = "") {
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const [customer_name, user_id] = pick(CUSTOMERS); // the same customer can order more than once
  const hour = 8 + Math.floor(rand() * 14);
  const minute = Math.floor(rand() * 60);
  // Booking 0–4 days after the order (often into the next month at a month's end), never after today.
  const booking = minDay(addDays(day, Math.floor(rand() * 5)), TODAY);
  const cancelled = status.toUpperCase().includes("CANCEL");
  const categoryRoll = rand();
  orderSeq += 1;
  return {
    coupon_code: coupon,
    order_id: `YM-${day.slice(2, 4)}${day.slice(5, 7)}${day.slice(8, 10)}-${orderSeq}`,
    customer_name,
    user_id,
    order_date: `${day} ${pad(hour)}:${pad(minute)}:00`,
    booking_date: booking,
    order_status: status,
    city: pick(CITY_SPELLINGS(def.city)),
    // Mostly the campaign's category; sometimes another one or blank (→ "Others" in the matrix).
    category: categoryRoll < 0.75 ? def.category : categoryRoll < 0.9 ? pick(["Beauty", "Female Spa", "Male Spa", "LHR"]) : "",
    payment_source: pick(PAYMENTS),
    additional_comment: note || (rand() < 0.15 ? "Customer asked for a morning slot" : ""),
    action_type: cancelled ? pick(["Cancelled by customer", "Cancelled by agent"]) : "",
    reason: cancelled ? pick(["Plans changed", "Slot not available", "Duplicate booking"]) : "",
    feedback: /FEEDBACK/i.test(status) ? pick(FEEDBACK) : "",
    mobile: `98${String(10000000 + Math.floor(rand() * 89999999))}`,
  };
}

// `count` days spread evenly from `from` to `to` (both included).
const spread = (from, to, count) => {
  const span = daysBetween(from, to);
  return Array.from({ length: count }, (_, i) => addDays(from, Math.floor(((i + 0.5) * (span + 1)) / count)));
};

function campaignOrders(def) {
  if (!def.live || !def.coupon) return [];
  const rand = seeded(def.statusSeed ?? def.id);
  const statusRand = seeded((def.statusSeed ?? def.id) + 1000);
  const last = minDay(def.endDay ?? TODAY, TODAY);
  const rows = [];
  const add = (days) => days.forEach((day) => rows.push(makeOrder(def, rand, day, STATUSES[Math.floor(statusRand() * STATUSES.length)])));
  const plan = def.orders ?? {};
  // m0, m1, m2: inside that calendar month (never before the Live Date or after the coupon / today).
  ["m0", "m1", "m2"].forEach((key, k) => {
    const n = plan[key] ?? 0;
    if (!n) return;
    const from = maxDay(def.live, monthStart(def.live, k));
    const to = minDay(monthEnd(def.live, k), last);
    if (from > to) throw new Error(`Sample campaign ${def.id}: no days left for ${key}`);
    add(spread(from, to, n));
  });
  // m3: spread from the start of the 3rd month after going live to the end of the coupon period.
  if (plan.m3) {
    const from = monthStart(def.live, 3);
    if (from > last) throw new Error(`Sample campaign ${def.id}: no days left for m3`);
    add(spread(from, last, plan.m3));
  }
  for (const extra of def.extraOrders ?? []) rows.push(makeOrder(def, rand, extra.day, extra.status, extra.coupon ?? def.coupon, extra.note));
  return rows;
}

// ── Ad videos ───────────────────────────────────────────────────────────────
// Ad Video 1 of a campaign comes from its DEFS `editor` / `perf` (no editor = no Ad Video 1). These are
// added on top, in order. start = the day the lead added it; status and flags as in DEFS.
// Campaign posts beyond Post 1 (one deal, one cost, several posts). Post 1 is the campaign's own
// platform / profile / live date / numbers above. Shows: a campaign live on two platforms, one with a
// post still to go live, and an approved campaign whose three posts are all still to go live.
// `due` = the agreed publish date (migrations/0013): a past one on a post that is not live = overdue.
const EXTRA_POSTS = {
  1009: [ // YouTube video + an Instagram reel a week later
    { platform: "Instagram", post_type: "Reel", handle: "rohan.fitlife", followers: 380000, live: "2025-08-25", views: 210000, likes: 9800 },
  ],
  1018: [ // Instagram reel + story + a YouTube short
    { platform: "Instagram", post_type: "Story", handle: "neha.hairstories", followers: 540000, live: "2026-05-05", views: 96000, likes: null },
    { platform: "YouTube", post_type: "Short", handle: "neha.hairstories", followers: 210000, live: "2026-05-12", views: 154000, likes: 6100 },
  ],
  1019: [ // YouTube video live, Instagram reel live, Instagram story not live yet
    { platform: "Instagram", post_type: "Reel", handle: "arjun.unwinds", followers: 125000, live: "2026-05-22", views: 88000, likes: 4200 },
    { platform: "Instagram", post_type: "Story", handle: "arjun.unwinds", followers: 125000, due: "2026-05-29" },
  ],
  1035: [ // approved: none of the three posts is live yet
    { platform: "Instagram", post_type: "Story", handle: "zara.glam", followers: 99000, due: "2026-06-10" },
    { platform: "YouTube", post_type: "Short", handle: "zara.glam", followers: 41000, due: "2027-03-01" },
  ],
};
const profileUrl = (platform, handle) => `https://www.${platform === "YouTube" ? "youtube" : "instagram"}.com/${platform === "YouTube" ? "@" : ""}${handle}`;
function buildExtraPosts(def) {
  return (EXTRA_POSTS[def.id] ?? []).map((p) => ({
    platform: p.platform,
    post_type: p.post_type,
    profile_url: profileUrl(p.platform, p.handle),
    follower_count: p.followers,
    live_date: p.live ?? "",
    due_date: p.due ?? "",
    video_link: p.live ? (p.platform === "YouTube" ? `https://www.youtube.com/shorts/YM${def.id}${p.post_type}` : `https://www.instagram.com/${p.post_type === "Story" ? "stories" : "reel"}/YM${def.id}${p.post_type}/`) : "",
    views: p.live ? p.views : null,
    likes: p.live ? p.likes : null,
    comments: p.live && p.likes ? Math.round(p.likes * 0.05) : null,
    shares: p.live && p.likes ? Math.round(p.likes * 0.3) : null,
    reposts: null,
    saves: p.live && p.likes ? Math.round(p.likes * 0.2) : null,
    comment_added: p.live ? "Yes" : "",
  }));
}

const EXTRA_AD_VIDEOS = {
  // 1 live, 1 being edited, 1 without an editor
  1009: [{ note: "15 sec", editor: "Priya Mehta", status: "WIP", start: "2026-11-20" },
         { note: "10 sec hook", editor: "", status: "Pending", start: "2026-11-24" }],
  // sent for performance after changes, ad not live yet · long note
  1016: [{ note: "Second edit", editor: "Aarav Sharma", status: "Sent for performance", editorChanges: 1, start: "2026-11-18" },
         { note: "Use the first three seconds of the raw reel as the hook, keep the price on screen until the end, add Hindi captions, remove the background music and finish with the app download screen.",
           editor: "Priya Mehta", status: "Pending", start: "2026-11-25" }],
  // a dropped video is left out of the count: "1 of 1 ready"
  1019: [{ note: "Teaser", editor: "Karan Verma", status: "Dropped", start: "2026-06-15" }],
  // the first ad was stopped, a new ad video replaced it
  1020: [{ note: "Replacement cut", editor: "Priya Mehta", status: "Live", start: "2026-07-20" }],
  // every ad video dropped: shows "Dropped"
  1024: [{ note: "Second try", editor: "Priya Mehta", status: "Dropped", start: "2026-10-05" }],
  // one waiting for the lead (Ad Video 1), one not started
  1026: [{ note: "6 sec bumper", editor: "Karan Verma", status: "Pending", start: "2026-11-22" }],
  // editor changed before the work started · changed while the work was going on · assigned later
  1027: [{ note: "15 sec", editor: "Priya Mehta", firstEditor: "Karan Verma", status: "Editor Changed", start: "2026-11-23" },
         { note: "10 sec", editor: "Aarav Sharma", firstEditor: "Priya Mehta", reassignedDuringWork: true, status: "WIP", start: "2026-11-23" },
         { note: "Reel cover", editor: "Karan Verma", firstEditor: "", status: "WIP", start: "2026-11-24" }],
  // approved, ad videos added, nobody assigned yet (needs the influencer lead). 1031 is approved with no ad videos.
  1035: [{ note: "15 sec", editor: "", status: "Pending", start: "2026-11-12" },
         { note: "", editor: "", status: "Pending", start: "2026-11-26" }],
  // approved but the post is not live: one ad is ready, one is already running (no Meta results yet)
  1037: [{ note: "Ready early", editor: "Priya Mehta", status: "Sent for performance", start: "2026-11-10" },
         { note: "Live before the post", editor: "Aarav Sharma", status: "Live", start: "2026-11-14" },
         // Direct: the influencer's own post, waiting for the perf team
         { type: "direct", note: "Run the original reel", status: "Sent for performance", start: "2026-11-27" }],
  // every perf cut is live, three different editors · the influencer's own post is live too (Direct)
  1013: [{ note: "15 sec", editor: "Karan Verma", status: "Live", start: "2026-01-05" },
         { note: "Hindi voice-over", editor: "Priya Mehta", status: "Live", start: "2026-01-20" },
         { type: "direct", note: "Original post", status: "Live", start: "2026-01-08" }],
  // rejected by the perf team, fixed and sent again · sent back by the influencer lead, waiting for approval again ·
  // Direct: the code was wrong, the influencer lead fixed it and sent it again
  1015: [{ note: "Square format", editor: "Aarav Sharma", status: "Sent for performance", rejectedOnce: true, start: "2026-03-02" },
         { note: "Story format", editor: "Karan Verma", status: "Sent for approval", leadSentBack: true, start: "2026-11-21" },
         { type: "direct", note: "Original reel", status: "Sent for performance", rejectedOnce: true, start: "2026-11-19" }],
  // one campaign, six ad videos: Live (Ad Video 1), Live, Dropped, Rejected · Direct rejected (code expired),
  // back with the influencer lead · Direct dropped after a rejection
  1018: [{ note: "Female audience", editor: "Priya Mehta", status: "Live", start: "2026-06-01" },
         { note: "Male audience", editor: "Aarav Sharma", status: "Dropped", droppedAfterEditing: true, start: "2026-06-10" },
         { note: "Offer first", editor: "Karan Verma", status: "Rejected", start: "2026-07-01" },
         { type: "direct", note: "Original post", status: "Rejected", start: "2026-11-25" },
         { type: "direct", note: "Second post", status: "Dropped", start: "2026-07-05" }],
};

// A Direct ad video's history: added at "Sent for performance" by the influencer lead, then the perf team acts.
function directVideoHistory(video, metaAdsCode, firstMetaAdsCode) {
  const lead = "Influencer Lead";
  const perf = "Perf Team";
  const added = step(lead, "Sent for performance", at(video.start, "09:00"), "Ad video added (Direct)", { meta_ads_code: firstMetaAdsCode });
  const rejected = step(perf, "Rejected", at(addDays(video.start, 1)), "Partnership code expired");
  const sentAgainWithNewCode = step(lead, "Sent for performance", at(addDays(video.start, 2)), "New code from the influencer", { meta_ads_code: metaAdsCode });
  const liveDay = addDays(video.start, 2);
  if (video.status === "Live") return [[added, step(perf, "Live", at(liveDay), "Ads live on Meta", { per_live_date: liveDay })], liveDay];
  if (video.status === "Rejected") return [[added, rejected], ""];
  if (video.status === "Dropped") return [[added, rejected, step(lead, "Dropped", at(addDays(video.start, 3)), "Influencer has no new code")], ""];
  return [video.rejectedOnce ? [added, rejected, sentAgainWithNewCode] : [added], ""];
}

function buildExtraVideos(def) {
  const firstNo = def.editor[0] ? 2 : 1;
  return (EXTRA_AD_VIDEOS[def.id] ?? []).map((video, i) => {
    const no = firstNo + i;
    const adsName = `${def.name.replace(/[^\p{L}\p{N}]+/gu, "")}_${def.id}_AV${no}`; // as the server generates it
    if (video.type === "direct") {
      const metaAdsCode = `PA_${def.id}_${no}`;
      const firstMetaAdsCode = video.rejectedOnce ? `${metaAdsCode}_OLD` : metaAdsCode;
      const [history, liveDate] = directVideoHistory(video, metaAdsCode, firstMetaAdsCode);
      return {
        video_no: no, video_type: "direct", created_at: at(video.start, "09:00"),
        editor_assigned_to: "", editor_assigned_date: "", editor_assigned_to_remarks: video.note,
        video_status: video.status, editor_output_url: "", meta_ads_code: metaAdsCode,
        ads_name: video.status === "Live" ? adsName : "", per_live_date: liveDate, video_status_history: history,
      };
    }
    const [history, liveDate] = videoHistory({ ...video, id: `${def.id}-${no}`, name: def.name, service: def.service, adsName,
      editor: [video.editor, video.status], addedLater: true }, video.start);
    return {
      video_no: no,
      created_at: at(video.start, "09:00"),
      editor_assigned_to: video.editor,
      editor_assigned_date: !video.editor ? "" : video.reassignedDuringWork ? addDays(video.start, 1) : video.start,
      editor_assigned_to_remarks: video.note,
      video_status: video.status,
      editor_output_url: history.map((e) => e.editor_output_url).filter(Boolean).at(-1) ?? "",
      ads_name: adsName,
      per_live_date: liveDate,
      video_status_history: history,
    };
  });
}

// ── Build the campaigns ─────────────────────────────────────────────────────
function buildCampaign(def) {
  const isLive = Boolean(def.live);
  const start = def.created ?? addDays(def.live, -8);
  // Coupon End Date: omitted = Live + 30 (as the older samples), null = open.
  def.endDay = !isLive ? null : def.end === undefined ? addDays(def.live, 30) : def.end;
  const approval_history = approvalHistory(def, start);
  const [editorName, videoStatus] = def.editor;
  const assigned = Boolean(editorName);
  const editorStart = assigned ? (isLive ? addDays(def.live, -5) : addDays(start, 3)) : start;
  const [video_status_history, per_live_date] = videoHistory(def, editorStart);
  const rand = seeded(def.id + 500);
  const views = isLive ? Math.round(def.followers * (0.2 + rand() * 0.8)) : null;
  const likes = views === null ? null : Math.round(views * (0.03 + rand() * 0.03));
  const modifiedAt = [...approval_history, ...video_status_history].map((e) => e.created_at).sort().at(-1);
  const female = def.gender === "Male" ? 20 + Math.floor(rand() * 15) : 70 + Math.floor(rand() * 20);

  return {
    id: def.id,
    date: def.date ?? monthLabel(def.live ?? start), // "Jul-2025" style, or ISO when given
    influencer_name: def.name,
    platform: def.platform,
    poc: def.poc,
    post_type: def.platform === "YouTube" ? "Long video" : "Reel", // Post 1's type
    profile_url: profileUrl(def.platform, def.handle),
    follower_count: def.followers,
    influencer_mobile: `97${String(def.id).padStart(8, "0")}`,
    influencer_gender: def.gender ?? "Female",
    influencer_language: ["Hindi", "English", "Hinglish"][def.id % 3],
    influencer_city: def.city,
    region: def.region,
    niche: def.category.includes("Spa") ? "Wellness" : def.gender === "Male" ? "Grooming" : "Skincare",
    influencer_tier: def.tier,
    male_audience_pct: 100 - female,
    female_audience_pct: female,
    category: def.category,
    services: def.service,
    agency_source: def.agency,
    cohort: `${monthLabel(def.live ?? start).replace("-", " ")} · Wave ${1 + (def.id % 2)}`,
    content_type: ["Performance", "Awareness", "UGC"][def.id % 3],
    live_date: def.live ?? "",
    coupon_code: def.coupon ?? "",
    coupon_end_date: def.endDay, // null = open
    video_link: isLive ? `https://www.instagram.com/reel/YM${def.id}${def.handle.replace(/\W/g, "").slice(0, 6)}/` : "",
    ads_name: video_status_history.find((e) => e.ads_name)?.ads_name ?? "",
    ad_rights_days: [30, 60, 90][def.id % 3],
    comment_added: isLive ? (def.id % 4 === 0 ? "No" : "Yes") : "",
    influencer_fee: def.fees[0],
    agency_fee: def.fees[1],
    other_cost: def.fees[2],
    views,
    likes,
    comments: likes === null ? null : Math.round(likes * 0.05),
    shares: likes === null ? null : Math.round(likes * 0.3),
    reposts: likes === null ? null : Math.round(likes * 0.01),
    saves: likes === null ? null : Math.round(likes * 0.25),
    approval_status: def.approval,
    editor_assigned_to: editorName,
    editor_assigned_date: assigned ? editorStart : "",
    editor_assigned_to_remarks: assigned && def.id % 3 === 0 ? "Priority edit – brand launch" : "",
    video_status: videoStatus,
    editor_output_url: video_status_history.map((e) => e.editor_output_url).filter(Boolean).at(-1) ?? "",
    per_live_date,
    created_at: at(start, "09:00"),
    modified_at: modifiedAt,
    created_by: "System import",
    modified_by: "System import",
    approval_history,
    video_status_history,
    extra_ad_videos: buildExtraVideos(def),
    extra_posts: buildExtraPosts(def),
  };
}

export const scenarioCampaigns = DEFS.map(buildCampaign);

// Orders of the campaigns above, plus one with a code no campaign uses (never counted).
export const scenarioOrders = [
  ...DEFS.flatMap(campaignOrders),
  makeOrder({ city: "Delhi", category: "Beauty" }, seeded(9), "2026-06-18", "ORDER COMPLETED", "RANDOM50", "unknown coupon code – not counted"),
];

// ── Meta Ads: one row per ad per report month, from the month its ads went live (up to 3 months, never
// a month that has not ended) ──
const FUNNELS = ["TOF", "MOF", "BOF"];
const LOCATIONS = ["Delhi NCR", "Mumbai", "Bengaluru", "Pan India", "Tier 2 cities"];
const FORMATS = ["Reel", "Story", "Carousel", "Video"];
const adResults = scenarioCampaigns
  .flatMap((c) => [
    { id: c.id, per_live_date: c.per_live_date, ads_name: c.ads_name, seed: c.id + 900 },
    ...c.extra_ad_videos.map((v) => ({ id: c.id, per_live_date: v.per_live_date, ads_name: v.ads_name, seed: c.id * 10 + v.video_no })),
  ])
  .filter((c) => c.per_live_date)
  .flatMap((c) => {
    const rand = seeded(c.seed);
    const value = (min, max, digits = 2) => Number((min + rand() * (max - min)).toFixed(digits));
    return [0, 1, 2]
      .map((k) => monthEnd(c.per_live_date, k))
      .filter((reportDate) => reportDate < monthStart(TODAY))
      .flatMap((report_date, k) => ["Android", "iOS"].slice(0, c.id % 2 === 0 ? 2 : 1).map((platform) => ({
        platform,
        campaign_id: c.id,
        ads_name: c.ads_name,
        perf_live_date: c.per_live_date,
        report_date,
        funnel: FUNNELS[(c.id + k) % 3],
        location: LOCATIONS[(c.id + k) % LOCATIONS.length],
        ad_format: FORMATS[(c.id + k) % FORMATS.length],
        spends: Math.round(value(4000, 60000, 0)),
        ctr: value(0.8, 3.2),
        cpv: value(0.2, 0.9),
        cpi: value(25, 90),
        cpr: value(1.2, 4.5),
        cpla: value(80, 260),
        hook_pct: value(18, 40, 1),
        hold_pct: value(8, 20, 1),
        vtr25: value(35, 60, 1),
        vtr50: value(20, 40, 1),
        vtr100: value(5, 16, 1),
      })));
  });

// Name matching: a name in small letters still matches; a name changed in Meta matches no ad video
// (the report shows the row without an ad video).
const sampleAd = adResults.find((r) => r.campaign_id === 1018);
export const scenarioMetaAds = [
  ...adResults,
  { ...sampleAd, ads_name: sampleAd.ads_name.toLowerCase(), report_date: "2026-09-30", spends: 11000 },
  { ...sampleAd, ads_name: `${sampleAd.ads_name} - Copy`, report_date: "2026-09-30", spends: 9000 },
];

// ── Masters ─────────────────────────────────────────────────────────────────
export const scenarioAgencies = [
  { agency_name: "Pink Ribbon Media", poc: "Nisha Rawat", mobile_number: "9811122233",
    created_at: "2025-06-20T10:30:00.000Z", modified_at: "2025-11-02T12:00:00.000Z", created_by: "System import", modified_by: "System import" },
  { agency_name: "Glow Collective", poc: "Arnav Bedi", mobile_number: "9822233344", // no campaigns yet
    created_at: "2025-10-14T08:15:00.000Z", modified_at: "2025-10-14T08:15:00.000Z", created_by: "System import", modified_by: "System import" },
];

export const scenarioServices = [
  { id: 64, category: "Female Spa", service_name: "Aroma Spa (retired)", is_active: false }, // inactive service
];
