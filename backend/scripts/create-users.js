// Creates the users listed in USERS below, with their roles. Edit the list, then run in backend/:
//
//   node scripts/create-users.js                              localhost database
//   node scripts/create-users.js --remote                     LIVE database
//   node scripts/create-users.js --list                       only shows the list, writes nothing
//
// Each user's password is their first name + "@2027", e.g. Ajeet Dhillon → Ajeet@2027 (capital letters matter).
// These are easy to guess: change them after the first sign-in with: npm run cf:set-password
// An email that already exists is skipped completely: its name, password and roles stay as they are.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { storedPassword } from "../src/passwords.js";

// ── Edit this list ───────────────────────────────────────────────────────────
// A user can have several roles. Roles: influencer, influencer_lead, editor, perf_team, admin, editor_lead
const USERS = [
  { name: "Vikrant Bhardwaj", email: "vikrant.bhardwaj@yesmadam.com", roles: ["admin"] },
  { name: "Ajeet Dhillon", email: "ajeet.dhillon@yesmadam.in", roles: ["editor"] },
  { name: "Ankit Verma", email: "ankit.verma@yesmadam.in", roles: ["admin"] },
  { name: "Chanchal", email: "chanchal@yesmadam.org", roles: ["influencer"] },
  { name: "Leena", email: "leena@yesmadam.in", roles: ["influencer"] },
  { name: "Nikita Mehta", email: "gunjan.singhal@yesmadam.in", roles: ["influencer"] },
  { name: "Nitya Chawla", email: "nitya.chawla@yesmadam.in", roles: ["influencer"] },
  { name: "Nitya Chawla", email: "nityachawlayb@gmail.com", roles: ["influencer"] },
  { name: "Rajat Bhasin", email: "bhasin.rajat@yesmadam.com", roles: ["admin"] },
  { name: "Richa Arora", email: "richa.arora@yesmadam.org", roles: ["influencer_lead"] },
  { name: "Ruchi Pandey", email: "ruchi.pandey@yesmadam.in", roles: ["influencer_lead"] },
  { name: "Saumya Sharma", email: "saumya.sharma@yesmadam.in", roles: ["influencer"] },
  { name: "Shruti Shelot", email: "shruti.shelot@yesmadam.in", roles: ["influencer"] },
  { name: "Surabhi Pandey", email: "surabhi.pandey@yesmadam.in", roles: ["influencer"] },
  { name: "Kashish Handa", email: "kashish.handa@yesmadam.in", roles: ["influencer_lead"] },
  { name: "Performance team", email: "perf@yesmadam.com", roles: ["perf_team"] },
];

const ROLES = ["influencer", "influencer_lead", "editor", "editor_lead", "perf_team", "admin"];
const PASSWORD_SUFFIX = "@2027";
const SYSTEM_USER = "(SELECT id FROM users WHERE email = 'system@yesmadam.com')";
const DATABASE = "brand-workspace";
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const fail = (message) => { console.error(message); process.exit(1); };

function readOptions() {
  try {
    return parseArgs({ options: { remote: { type: "boolean" }, list: { type: "boolean" } } }).values;
  } catch (error) {
    return fail(error.message);
  }
}

// The list with clean values. Stops on a mistake, before anything is written.
function checkedUsers() {
  const seen = new Set();
  return USERS.map(({ name, email, roles }) => {
    const user = { name: String(name ?? "").trim(), email: String(email ?? "").trim().toLowerCase(), roles: [...new Set(roles ?? [])] };
    if (!user.name) fail(`Name is missing for "${user.email}".`);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email)) fail(`Invalid email "${user.email}" for ${user.name}.`);
    if (seen.has(user.email)) fail(`${user.email} is in the list twice.`);
    seen.add(user.email);
    if (!user.roles.length) fail(`${user.email} has no role.`);
    const unknown = user.roles.filter((role) => !ROLES.includes(role));
    if (unknown.length) fail(`Unknown role for ${user.email}: ${unknown.join(", ")}. Use: ${ROLES.join(", ")}.`);
    return user;
  });
}

const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;

const initialPassword = (name) => name.split(/\s+/)[0] + PASSWORD_SUFFIX;

function buildSql(users) {
  const now = quote(new Date().toISOString());
  const audit = `${now}, ${SYSTEM_USER}, ${now}, ${SYSTEM_USER}`;
  // Marks the rows added by this run, so roles are never added to an account that already existed.
  const created = (email) => `email = ${quote(email)} COLLATE NOCASE AND created_at = ${now}`;
  return users.flatMap(({ name, email, roles }) => [
    `INSERT INTO users (name, email, password_hash, is_active, created_at, created_by, modified_at, modified_by)
  SELECT ${quote(name)}, ${quote(email)}, ${quote(storedPassword(initialPassword(name)))}, 1, ${audit}
  WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = ${quote(email)} COLLATE NOCASE);`,
    ...roles.map((role) => `INSERT INTO user_roles (user_id, role, created_at, created_by, modified_at, modified_by)
  SELECT id, ${quote(role)}, ${audit} FROM users WHERE ${created(email)};`),
  ]).join("\n");
}

async function runLocal(sql) {
  const { openDatabase, DEFAULT_DB_PATH } = await import("../src/db/index.js");
  const { withTransaction } = await import("../src/db/database.js");
  const { raw } = openDatabase();
  const count = () => raw.prepare("SELECT COUNT(*) AS n FROM users").get().n;
  const before = count();
  withTransaction(raw, () => raw.exec(sql));
  const added = count() - before;
  raw.close();
  console.log(`Created ${added} user(s), skipped ${USERS.length - added} that already existed. Database: ${DEFAULT_DB_PATH}`);
}

// The SQL goes through a private temporary file (it holds the passwords), which is always deleted.
function runRemote(sql) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "create-users-"));
  const file = path.join(dir, "users.sql");
  try {
    fs.writeFileSync(file, sql, { mode: 0o600 });
    execFileSync("npx", ["wrangler", "d1", "execute", DATABASE, "--remote", `--file=${file}`], { cwd: BACKEND_DIR, stdio: "inherit" });
    console.log("Finished. Emails that already existed were skipped.");
  } catch {
    process.exitCode = 1;
    console.error("Wrangler stopped with an error (see above).");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const options = readOptions();
const users = checkedUsers();
const target = options.remote ? "LIVE (Cloudflare D1)" : "localhost";
console.log(options.list ? "Users in the list:" : `Creating users on ${target}:`);
console.table(users.map(({ name, email, roles }) => ({ name, email, roles: roles.join(", ") })));

if (!options.list) {
  const sql = buildSql(users);
  if (options.remote) runRemote(sql);
  else await runLocal(sql);
}
