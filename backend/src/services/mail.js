// Email through Gmail (Gmail API over HTTPS: works on Cloudflare Workers and in Node, no SMTP).
//
// The only thing to import is sendMail:
//
//   import { sendMail } from "./services/mail.js";
//
//   const result = await sendMail(config, {
//     to: ["perf1@yesmadam.in", "perf2@yesmadam.in"],   // array, or one comma separated string
//     cc: "lead@yesmadam.in",                            // optional
//     template: "sentForPerformance",                    // optional: a key of TEMPLATES below (default: sentForPerformance)
//     data: { campaignId: 142, adVideoNo: 2, influencerName: "Riya Kapoor",
//             editorOutputUrl: "https://drive.google.com/...", metaAdsCode: "1202…", metaAdsName: "Riya_142_AV2", adVideoId: 57 },
//   });
//   // No template and no subject / body → DEFAULT_TEMPLATE ("sentForPerformance") is used.
//   // Or pass subject + body (+ html, optional) yourself instead of template + data.
//
//   result = {
//     status:  "sent" | "failed" | "not sent",   // not sent = no recipients, or Gmail not set up
//     error:   null | "why it failed",
//     to:      ["perf1@…", "perf2@…"],            // the cleaned lists actually used
//     cc:      ["lead@…"],
//     subject: "Request to Live · Riya Kapoor · Ad Video 2",   // exactly as sent
//     body:    "Hi Team, …",                                    // plain-text part, exactly as sent
//     html:    "<!DOCTYPE html>…" | "",                          // HTML part, exactly as sent ("" = text only)
//     messageId: "18c…" | null,                  // Gmail's id when sent
//   }
//
// sendMail NEVER throws: an email problem must not undo or block the work that triggered it.
// Everything a log row needs (to, cc, subject, body, html, status, error) is in the result.
// An email with html is sent as text + HTML (multipart/alternative): mail apps show the HTML, and the
// plain text is the fallback (and the version to copy when sending a failed one again by hand).
//
// Settings (config.mail, from loadConfig in config.js):
//   GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN   secrets of a Google OAuth client allowed
//                                                               to send as MAIL_FROM (scope gmail.send)
//   MAIL_FROM          the Gmail / Google Workspace address mail is sent from
//   MAIL_FROM_NAME     name shown as the sender (default "Brand Workspace")
//   SITE_URL           the site's address, for links in emails
// Setup steps: backend/DEPLOYMENT.md, "Email (Gmail)".
import { toBase64, toBase64Url } from "../base64.js"; // UTF-8 safe (text is encoded as UTF-8 first)

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const TIMEOUT_MS = 15_000;

/* ── Templates ───────────────────────────────────────────────────────────── */

// Used when sendMail gets neither a template nor a subject / body.
export const DEFAULT_TEMPLATE = "sentForPerformance";

// Each template turns `data` (and the site's address) into { subject, body, html }:
// body is the plain-text version, html the same content laid out for mail apps.
export const TEMPLATES = {
  // Ad Video Status → Sent for performance: a perf cut the influencer lead approved, or a Direct video just added
  // (or sent again after a Rejected). Asks the perf team to put it live and fill in the Meta Ads Name and Perf Live Date.
  sentForPerformance: (d, { siteUrl }) => {
    const influencer = d.influencerName || "—";
    const adVideo = d.adVideoNo ?? "—";
    const adVideoTypeLabel = d.isDirectAdVideo ? "Direct" : "Perf cut";
    const link = `${siteUrl}/editing-go-live?video=${encodeURIComponent(d.adVideoId ?? "")}`;
    const detailsShownForEveryType = [
      ["Campaign ID", d.campaignId ?? "—"],
      ["Ad Video", adVideo],
      ["Influencer Name", influencer],
    ];
    const details = d.isDirectAdVideo
      ? [...detailsShownForEveryType, ["Type", "Direct (influencer's post)"], ["Meta Ads Code", d.metaAdsCode || "—"]]
      : [...detailsShownForEveryType, ["Type", "Perf cut"], ["Editor Output URL", d.editorOutputUrl || "—", { url: d.editorOutputUrl }]];
    const introBeforeStatusWords = d.isDirectAdVideo
      ? "The influencer's own post is ready to run as an ad. Please put it live in Meta with its Meta Ads Code, then set its"
      : "Editing of this video is completed and approved. Please upload it to Meta and put it live, then set its";
    const introStatusWordsAsText = "Ad Video Status to Live on the dashboard with the Meta Ads Name and Perf Live Date.";
    const introStatusWordsAsHtml = "<strong>Ad Video Status</strong> to <strong>Live</strong> on the dashboard with the "
      + "<strong>Meta Ads Name</strong> and <strong>Perf Live Date</strong>.";
    const perfTeamStepsAfterTheLink = [
      "Click the \"Sent for performance\" value in the Ad Video Status column.",
      "Choose Live.",
      "Enter the Meta Ads Name and Perf Live Date → Save.",
      "Write a comment → click Add activity.",
    ];
    const htmlSteps = [
      `Log in → open <a href="${esc(link)}" style="color:${COLORS.brandDark};font-weight:bold;text-decoration:underline;">Update details</a>.`,
      ...perfTeamStepsAfterTheLink.map(esc),
    ];
    const sameMetaAdsNameAsInMeta = "Enter exactly the same Meta Ads Name as in Meta: results are matched by it.";
    const remark = d.isDirectAdVideo
      ? `Run the influencer's post in Meta with this partnership ad code (Meta Ads Code). ${sameMetaAdsNameAsInMeta} `
        + "If the code is wrong or expired, choose Rejected: it goes back to the influencer lead."
      : `Upload the video from the Editor Output URL to Meta. ${sameMetaAdsNameAsInMeta} `
        + "If the video is not right, choose Rejected: it goes back to the editor.";
    return {
      subject: `Request to Live · ${influencer} · Ad Video ${adVideo} · ${adVideoTypeLabel}`,
      body: [
        "Hi Team,",
        "",
        `${introBeforeStatusWords} ${introStatusWordsAsText}`,
        "",
        ...details.map(([label, value]) => `${label}: ${value}`),
        "",
        "Steps on the dashboard:",
        `1. Log in → open Update details: ${link}`,
        ...perfTeamStepsAfterTheLink.map((step, i) => `${i + 2}. ${step}`),
        "",
        `Remark: ${remark}`,
        "",
        "Thanks",
      ].join("\n"),
      html: emailLayout({
        eyebrow: `Request to Live · ${adVideoTypeLabel}`,
        title: `${influencer} · Ad Video ${adVideo}`,
        content: `
          ${para("Hi Team,")}
          ${para(`${esc(introBeforeStatusWords)} ${introStatusWordsAsHtml}`, { raw: true })}
          ${detailsTable(details)}
          ${stepList("Steps on the dashboard", htmlSteps)}
          ${button("Update details", link)}
          ${callout("Remark", remark)}
          ${para("Thanks")}`,
        footer: "Sent automatically by Brand Workspace when this video's Ad Video Status was set to Sent for performance.",
      }),
    };
  },
};

/* ── HTML building blocks (email-safe: tables and inline styles only) ───────── */

const COLORS = { brand: "#7048e8", brandDark: "#5f3dc4", ink: "#25213a", muted: "#6e6880", line: "#e8e5f2",
  page: "#f4f2fb", soft: "#faf9fe", warnBg: "#fbf3e3", warnLine: "#e0a43a", warnInk: "#5c4308" };
const FONT = "Arial, Helvetica, sans-serif";

// Text → safe HTML (names and links come from the database).
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const isWebUrl = (value) => /^https?:\/\/\S+$/i.test(String(value ?? "").trim());

function emailLayout({ eyebrow, title, content, footer }) {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${COLORS.page};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.page};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid ${COLORS.line};border-radius:12px;font-family:${FONT};color:${COLORS.ink};">
  <tr><td style="padding:18px 28px;border-bottom:1px solid ${COLORS.line};">
    <span style="display:inline-block;width:26px;height:26px;line-height:26px;text-align:center;background:${COLORS.brand};color:#ffffff;font-weight:bold;font-size:14px;border-radius:7px;vertical-align:middle;">B</span>
    <span style="font-size:14px;font-weight:bold;vertical-align:middle;padding-left:8px;">Brand Workspace</span>
  </td></tr>
  <tr><td style="padding:24px 28px 4px;">
    <div style="font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${COLORS.brand};">${esc(eyebrow)}</div>
    <div style="margin-top:6px;font-size:20px;font-weight:bold;line-height:1.3;">${esc(title)}</div>
  </td></tr>
  <tr><td style="padding:8px 28px 26px;">${content}</td></tr>
  <tr><td style="padding:14px 28px;border-top:1px solid ${COLORS.line};font-size:11px;line-height:1.5;color:${COLORS.muted};">${esc(footer)}</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

const para = (text, { raw = false, muted = false } = {}) =>
  `<p style="margin:14px 0 0;font-size:14px;line-height:1.6;color:${muted ? COLORS.muted : COLORS.ink};">${raw ? text : esc(text)}</p>`;

// [label, value, { url }] rows; a value with a web url becomes a link.
function detailsTable(rows) {
  const cells = rows.map(([label, value, opts = {}], i) => {
    const border = i < rows.length - 1 ? `border-bottom:1px solid ${COLORS.line};` : "";
    const shown = opts.url && isWebUrl(opts.url)
      ? `<a href="${esc(opts.url.trim())}" style="color:${COLORS.brandDark};text-decoration:underline;word-break:break-all;">${esc(value)}</a>`
      : esc(value);
    return `<tr>
      <td width="38%" style="padding:11px 14px;${border}background:${COLORS.soft};font-size:13px;color:${COLORS.muted};vertical-align:top;">${esc(label)}</td>
      <td style="padding:11px 14px;${border}font-size:14px;font-weight:bold;color:${COLORS.ink};vertical-align:top;word-break:break-word;">${shown}</td>
    </tr>`;
  }).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px;border:1px solid ${COLORS.line};border-radius:10px;border-collapse:separate;overflow:hidden;">${cells}</table>`;
}

// Numbered steps: a small heading, then one row per step with its number in a brand-coloured circle.
// Each step is HTML already (escaped by the caller), so a step can hold a link.
const stepList = (title, steps) => `<div style="margin-top:22px;font-size:13px;font-weight:bold;color:${COLORS.ink};">${esc(title)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:6px;">${steps.map((html, i) => `
    <tr><td width="30" style="padding:7px 0;vertical-align:top;">
      <span style="display:inline-block;width:22px;height:22px;line-height:22px;text-align:center;background:${COLORS.brand};color:#ffffff;font-size:12px;font-weight:bold;border-radius:11px;">${i + 1}</span>
    </td><td style="padding:8px 0 7px;font-size:14px;line-height:1.5;color:${COLORS.ink};vertical-align:top;">${html}</td></tr>`).join("")}
  </table>`;

const callout = (title, text) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;">
  <tr><td style="background:${COLORS.warnBg};border-left:4px solid ${COLORS.warnLine};border-radius:6px;padding:12px 14px;font-size:13px;line-height:1.55;color:${COLORS.warnInk};">
    <strong>${esc(title)}:</strong> ${esc(text)}
  </td></tr></table>`;

const button = (label, href) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;">
  <tr><td style="border-radius:8px;background:${COLORS.brand};">
    <a href="${esc(href)}" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px;">${esc(label)}</a>
  </td></tr></table>
  <p style="margin:10px 0 0;font-size:12px;line-height:1.5;color:${COLORS.muted};">Or open this link: <a href="${esc(href)}" style="color:${COLORS.brandDark};word-break:break-all;">${esc(href)}</a></p>`;

/* ── sendMail ────────────────────────────────────────────────────────────── */

export async function sendMail(config, { to, cc, template, data = {}, subject, body, html } = {}) {
  const mail = config?.mail ?? {};
  const result = { status: "failed", error: null, to: [], cc: [], subject: "", body: "", html: "", messageId: null };

  try {
    // 1. The text: from a template, or as given. Neither given → the default template.
    if (template === undefined && subject === undefined && body === undefined) template = DEFAULT_TEMPLATE;
    if (template !== undefined) {
      const render = Object.hasOwn(TEMPLATES, template) ? TEMPLATES[template] : null;
      if (!render) return { ...result, error: `Unknown email template "${template}".` };
      ({ subject, body, html } = render(data, { siteUrl: (mail.siteUrl || "").replace(/\/+$/, "") }));
    }
    result.subject = oneLine(subject);
    result.body = String(body ?? "");
    result.html = String(html ?? "");
    if (!result.subject) return { ...result, error: "The email has no subject." };

    // 2. The recipients: cleaned, no duplicates, nobody in both To and Cc.
    const toList = emailList(to);
    const ccList = emailList(cc).filter((email) => !toList.some((t) => t.toLowerCase() === email.toLowerCase()));
    result.to = toList;
    result.cc = ccList;
    const invalid = [...toList, ...ccList].filter((email) => !isEmail(email));
    if (invalid.length) return { ...result, error: `Not valid email address: ${invalid.join(", ")}` };
    if (!toList.length) return { ...result, status: "not sent", error: "No recipients (To is empty)." };

    // 3. Gmail must be set up (locally it usually is not: nothing is sent, nothing breaks).
    const missing = [["GMAIL_CLIENT_ID", mail.clientId], ["GMAIL_CLIENT_SECRET", mail.clientSecret],
      ["GMAIL_REFRESH_TOKEN", mail.refreshToken], ["MAIL_FROM", mail.from]].filter(([, v]) => !v).map(([k]) => k);
    if (missing.length) return { ...result, status: "not sent", error: `Gmail is not set up: ${missing.join(", ")} missing.` };
    if (!isEmail(mail.from)) return { ...result, error: `MAIL_FROM is not a valid email address: ${mail.from}` };

    // 4. Send.
    const raw = mimeMessage({ from: mail.from, fromName: mail.fromName || "Brand Workspace", to: toList, cc: ccList,
      subject: result.subject, body: result.body, html: result.html });
    const token = await accessToken(mail);
    const response = await fetch(SEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw: toBase64Url(raw) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const answer = await readJson(response);
    if (!response.ok) {
      if (response.status === 401) cachedToken = null; // token revoked or expired early: fetch a new one next time
      return { ...result, error: `Gmail refused the email (${response.status}): ${googleError(answer)}` };
    }
    return { ...result, status: "sent", messageId: answer?.id ?? null };
  } catch (error) {
    const reason = error?.name === "TimeoutError" ? "Gmail did not answer in time." : error?.message || String(error);
    return { ...result, status: "failed", error: clip(reason) };
  }
}

/* ── Gmail access token (OAuth refresh token → short-lived access token) ── */

let cachedToken = null; // { key, token, expiresAt } — reused while it is valid (per Worker instance / Node process)

async function accessToken(mail) {
  const key = `${mail.clientId}|${mail.refreshToken}`;
  if (cachedToken?.key === key && cachedToken.expiresAt > Date.now()) return cachedToken.token;

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: mail.clientId, client_secret: mail.clientSecret,
      refresh_token: mail.refreshToken, grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const answer = await readJson(response);
  if (!response.ok || !answer?.access_token) {
    throw new Error(`Gmail sign-in failed (${response.status}): ${googleError(answer)}`);
  }
  // Renew a minute before Google's expiry.
  cachedToken = { key, token: answer.access_token, expiresAt: Date.now() + (Number(answer.expires_in || 3600) - 60) * 1000 };
  return cachedToken.token;
}

/* ── Building the message ────────────────────────────────────────────────── */

// An RFC 2822 message: plain text, or text + HTML (multipart/alternative) when there is html.
// Subject and sender name are encoded so "·", "–" and Hindi names arrive intact; each part is base64
// for the same reason.
function mimeMessage({ from, fromName, to, cc, subject, body, html }) {
  const headers = [
    `From: ${encodeWord(oneLine(fromName))} <${from}>`,
    `To: ${to.join(", ")}`,
    ...(cc.length ? [`Cc: ${cc.join(", ")}`] : []),
    `Subject: ${encodeWord(subject)}`,
    "MIME-Version: 1.0",
  ];
  const part = (type, content) =>
    `Content-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${base64Lines(content)}`;
  if (!html) return `${headers.join("\r\n")}\r\n${part("text/plain", body)}`;

  const boundary = `bw-${crypto.randomUUID()}`;
  return [
    ...headers,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    part("text/plain", body),
    `--${boundary}`,
    part("text/html", html),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

const base64Lines = (text) => toBase64(String(text).replace(/\r?\n/g, "\r\n")).replace(/.{1,76}/g, "$&\r\n");

const encodeWord = (text) => (/^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${toBase64(text)}?=`);

/* ── Small helpers ───────────────────────────────────────────────────────── */

// "a@x.com, b@x.com" or ["a@x.com", " b@x.com "] → ["a@x.com", "b@x.com"] (blanks and repeats removed).
function emailList(value) {
  const items = Array.isArray(value) ? value : String(value ?? "").split(/[,;]/);
  const seen = new Set();
  return items.map((v) => String(v ?? "").trim()).filter((email) => {
    const k = email.toLowerCase();
    if (!email || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// One address, nothing else: no names, spaces or line breaks (so nothing can be slipped into the headers).
const isEmail = (email) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(email);

const oneLine = (text) => String(text ?? "").replace(/[\r\n]+/g, " ").trim();
const clip = (text) => (text.length > 500 ? `${text.slice(0, 497)}...` : text);

async function readJson(response) {
  try { return await response.json(); } catch { return null; }
}

const googleError = (answer) =>
  clip(String(answer?.error?.message || answer?.error_description || answer?.error || "no details"));
