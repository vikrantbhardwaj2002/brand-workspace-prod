// Writes set-password.sql: one UPDATE that sets a user's password (base64, see src/passwords.js)
// and clears their failed sign-in count. Then load it into D1:
//
//   npm run cf:set-password -- admin@yesmadam.com 'NewPassword'
//   npx wrangler d1 execute brand-workspace --remote --file=set-password.sql
//
// Delete set-password.sql afterwards: anyone who reads it can decode the password.
import fs from "node:fs";
import { storedPassword } from "../src/passwords.js";

const [email, password] = process.argv.slice(2);
if (!email || !password) {
  console.error("Usage: npm run cf:set-password -- <email> <new password>");
  process.exit(1);
}

const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;
const emailKey = email.trim().toLowerCase();
fs.writeFileSync("set-password.sql", [
  `UPDATE users SET password_hash = ${quote(storedPassword(password))}, modified_at = ${quote(new Date().toISOString())} WHERE email = ${quote(emailKey)} COLLATE NOCASE;`,
  `DELETE FROM login_attempts WHERE email = ${quote(emailKey)};`,
].join("\n") + "\n");
console.log(`Wrote set-password.sql for ${emailKey}. Next:`);
console.log("  npx wrangler d1 execute brand-workspace --remote --file=set-password.sql");
