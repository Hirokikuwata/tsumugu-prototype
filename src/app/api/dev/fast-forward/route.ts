import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { fastForwardScheduledEvents } from "@/lib/events";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

/** Development only: make scheduled follow-ups due now to test the revisit flow. */
export async function POST(): Promise<NextResponse> {
  if (process.env.NODE_ENV === "production") return jsonError("Not available", 404);
  const userId = await getCurrentUserId();
  const count = await fastForwardScheduledEvents(userId);
  return NextResponse.json({ count });
}
