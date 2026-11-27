// How passwords are kept in users.password_hash: base64 with a "b64$" prefix,
// e.g. "admin123" → "b64$YWRtaW4xMjM=". The prefix tells these rows apart from older plain-text ones.
//
// Base64 is an ENCODING, not encryption: anyone who can read the database can decode it
// (atob("YWRtaW4xMjM=") gives "admin123"). It only stops a password being read at a glance.
import { toBase64, fromBase64, bytesToText } from "./base64.js";

const PREFIX = "b64$";

// Value written to users.password_hash.
export const storedPassword = (password) => PREFIX + toBase64(String(password));

// True for rows saved before passwords were base64-encoded (plain text).
// db/index.js encodes those on start-up; login also re-saves any it meets.
export const needsReencoding = (stored) => Boolean(stored) && !String(stored).startsWith(PREFIX);

// True when `password` matches a "b64$..." row or an older plain-text row. Empty never matches.
export function verifyPassword(password, stored) {
  const value = String(stored ?? "");
  let expected = value;
  if (value.startsWith(PREFIX)) {
    try {
      expected = bytesToText(fromBase64(value.slice(PREFIX.length)));
    } catch {
      return false; // not valid base64
    }
  }
  return expected !== "" && String(password) === expected;
}
