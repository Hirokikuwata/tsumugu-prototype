import { NextResponse } from "next/server";
import { familyRoute } from "@/lib/family/http";
import { monthlyVoiceCost } from "@/lib/family/voice-service";

export const dynamic = "force-dynamic";

/** This month's synthesized audio, estimated TTS cost and average time to first audio. */
export async function GET(): Promise<Response> {
  return familyRoute(async (userId) => NextResponse.json(await monthlyVoiceCost(userId)));
}
