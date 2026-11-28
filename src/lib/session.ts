/**
 * Invite-code access for shared deployments.
 *
 * ACCESS_CODES="Taro=code-1,Hanako=code-2" gives each person their own code. The
 * session cookie carries the person's label signed with SESSION_SECRET (HMAC-SHA256),
 * and is only valid while that label is still listed, so removing a code revokes it.
 * When ACCESS_CODES is empty the app runs as a single local user without login.
 *
 * GUEST_MODE=true gives every new browser its own guest user instead:
 * no login, a random "guest-…" label in the same signed cookie.
 *
 * Uses Web Crypto only, so it works in middleware as well as route handlers.
 */
export const SESSION_COOKIE = "tsumugu_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 180;
const MIN_CODE_LENGTH = 8;
const MIN_SECRET_LENGTH = 32;

interface AccessCode {
  label: string;
  code: string;
}

export function parseAccessCodes(raw: string | undefined): AccessCode[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => {
      const idx = entry.indexOf("=");
      if (idx <= 0) return null;
      const label = entry.slice(0, idx).trim();
      const code = entry.slice(idx + 1).trim();
      return label && code.length >= MIN_CODE_LENGTH ? { label, code } : null;
    })
    .filter((c): c is AccessCode => c !== null);
}

const GUEST_PREFIX = "guest-";

export function isGuestMode(): boolean {
  return process.env.GUEST_MODE?.trim().toLowerCase() === "true";
}

/** Each visitor is a separate user (invite codes or guests), not the single local user. */
export function isAuthEnabled(): boolean {
  return Boolean(process.env.ACCESS_CODES?.trim()) || isGuestMode();
}

export function isGuestLabel(label: string): boolean {
  return label.startsWith(GUEST_PREFIX);
}

export function newGuestLabel(): string {
  return `${GUEST_PREFIX}${crypto.randomUUID()}`;
}

/** Returns the secret, or null when it is missing/too short (auth then fails closed). */
export function getSessionSecret(): string | null {
  const secret = process.env.SESSION_SECRET?.trim();
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

const encoder = new TextEncoder();

function toBase64Url(bytes: ArrayBuffer): string {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): string | null {
  try {
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toBase64Url(await crypto.subtle.sign("HMAC", key, encoder.encode(data)));
}

/** Constant-time string comparison. */
function safeEqual(a: string, b: string): boolean {
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < Math.max(ab.length, bb.length); i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

export function findAccessCode(input: string, codes: AccessCode[]): AccessCode | null {
  const trimmed = input.trim();
  let match: AccessCode | null = null;
  // Check every entry so timing does not reveal which code matched.
  for (const c of codes) if (safeEqual(trimmed, c.code)) match = c;
  return match;
}

export async function signSession(label: string, secret: string): Promise<string> {
  const payload = toBase64Url(encoder.encode(label).buffer as ArrayBuffer);
  return `${payload}.${await hmac(secret, payload)}`;
}

/** Returns the label for a valid, non-revoked session cookie (guest labels only when `guests`). */
export async function verifySession(value: string | undefined, secret: string, codes: AccessCode[], guests = false): Promise<string | null> {
  if (!value) return null;
  const [payload, sig] = value.split(".");
  if (!payload || !sig) return null;
  if (!safeEqual(sig, await hmac(secret, payload))) return null;
  const label = fromBase64Url(payload);
  if (!label) return null;
  if (isGuestLabel(label)) return guests ? label : null;
  return codes.some((c) => c.label === label) ? label : null;
}

/** Stable database user id for a person's label. */
export async function userIdForLabel(label: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(label));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `user-${hex.slice(0, 20)}`;
}

/** Resolve the signed-in label from a cookie value using the current environment. */
export async function labelFromCookie(value: string | undefined): Promise<string | null> {
  const secret = getSessionSecret();
  if (!secret) return null;
  return verifySession(value, secret, parseAccessCodes(process.env.ACCESS_CODES), isGuestMode());
}
