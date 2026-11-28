import { cookies } from "next/headers";
import { prisma } from "./db";
import { LOCAL_USER_ID } from "./constants";
import { isAuthEnabled, isGuestLabel, labelFromCookie, SESSION_COOKIE, userIdForLabel } from "./session";

class UnauthorizedError extends Error {
  constructor() {
    super("Not signed in");
    this.name = "UnauthorizedError";
  }
}

interface CurrentUser {
  id: string;
  displayName: string;
  /** false in single-user local mode (no ACCESS_CODES). */
  authEnabled: boolean;
}

/**
 * Resolve the acting user. Local mode uses a single built-in user; shared mode
 * (ACCESS_CODES set) uses the signed session cookie. Middleware already blocks
 * unauthenticated requests, this is the second line of defence.
 */
export async function getCurrentUser(): Promise<CurrentUser> {
  if (!isAuthEnabled()) {
    const user = await prisma.user.upsert({ where: { id: LOCAL_USER_ID }, update: {}, create: { id: LOCAL_USER_ID } });
    return { id: user.id, displayName: user.displayName, authEnabled: false };
  }
  const store = await cookies();
  const label = await labelFromCookie(store.get(SESSION_COOKIE)?.value);
  if (!label) throw new UnauthorizedError();
  const id = await userIdForLabel(label);
  const user = await prisma.user.upsert({ where: { id }, update: {}, create: { id, displayName: isGuestLabel(label) ? "ゲスト" : label } });
  return { id: user.id, displayName: user.displayName, authEnabled: true };
}

export async function getCurrentUserId(): Promise<string> {
  return (await getCurrentUser()).id;
}
