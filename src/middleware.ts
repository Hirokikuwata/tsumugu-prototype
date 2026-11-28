import { NextResponse, type NextRequest } from "next/server";
import { getSessionSecret, isAuthEnabled, isGuestMode, labelFromCookie, newGuestLabel, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS, signSession } from "@/lib/session";

/**
 * Blocks every page and API for visitors without a valid invite-code session. In guest
 * mode a visitor without a session gets a new guest session instead.
 */
export async function middleware(req: NextRequest): Promise<NextResponse> {
  if (!isAuthEnabled()) return NextResponse.next();
  const label = await labelFromCookie(req.cookies.get(SESSION_COOKIE)?.value);
  if (label) return NextResponse.next();

  const secret = getSessionSecret();
  if (isGuestMode() && secret) {
    const value = await signSession(newGuestLabel(), secret);
    // Pass the new cookie to this request's handlers too, so the first page already has a user.
    const headers = new Headers(req.headers);
    const others = (req.headers.get("cookie") ?? "").split(";").map((c) => c.trim()).filter((c) => c && !c.startsWith(`${SESSION_COOKIE}=`));
    headers.set("cookie", [...others, `${SESSION_COOKIE}=${value}`].join("; "));
    const res = NextResponse.next({ request: { headers } });
    res.cookies.set(SESSION_COOKIE, value, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_MAX_AGE_SECONDS,
    });
    return res;
  }

  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "ログインしてください" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/welcome";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  runtime: "nodejs",
  matcher: ["/((?!_next/static|_next/image|favicon.ico|welcome|api/auth/).*)"],
};
