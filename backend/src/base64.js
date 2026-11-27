// base64 and base64url for text and bytes, using only btoa / atob / TextEncoder, which Node,
// browsers and Cloudflare Workers all have (no Buffer).

const toBytes = (value) => (typeof value === "string" ? new TextEncoder().encode(value) : value);

export function toBase64(value) {
  let binary = "";
  for (const byte of toBytes(value)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
export const fromBase64 = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

export const toBase64Url = (value) => toBase64(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const fromBase64Url = (text) =>
  fromBase64(text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "="));

export const bytesToText = (bytes) => new TextDecoder().decode(bytes);
