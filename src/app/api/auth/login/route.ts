import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, validationError } from "@/lib/api";
import { prisma } from "@/lib/db";
import {
  findAccessCode,
  getSessionSecret,
  isAuthEnabled,
  parseAccessCodes,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  signSession,
  userIdForLabel,
} from "@/lib/session";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ code: z.string().trim().min(1, "合言葉を入力してください").max(200) });

// Simple in-memory throttle against guessing codes (per server process).
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 8;
const attempts = new Map<string, { count: number; resetAt: number }>();

function throttled(ip: string): boolean {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || entry.resetAt < now) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  entry.count++;
  return entry.count > MAX_ATTEMPTS;
}

export async function POST(req: Request): Promise<NextResponse> {
  if (!isAuthEnabled()) return jsonError("このサーバーではログインは不要です", 400);
  const secret = getSessionSecret();
  if (!secret) {
    console.error("[auth] SESSION_SECRET is missing or shorter than 32 characters");
    return jsonError("サーバーの設定が完了していません", 500);
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (throttled(ip)) return jsonError("何度も間違えたため、1分ほど待ってからお試しください", 429);

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);

  const match = findAccessCode(parsed.data.code, parseAccessCodes(process.env.ACCESS_CODES));
  if (!match) return jsonError("合言葉が違うようです", 401);

  const id = await userIdForLabel(match.label);
  await prisma.user.upsert({ where: { id }, update: {}, create: { id, displayName: match.label } });

  const res = NextResponse.json({ ok: true, displayName: match.label });
  res.cookies.set(SESSION_COOKIE, await signSession(match.label, secret), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  return res;
}
