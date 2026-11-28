import { NextResponse } from "next/server";
import { getModelName, getProviderLabel, isLiveMode } from "@/lib/llm";

export const dynamic = "force-dynamic";

/** Exposes only the mode, provider and model name; API keys never leave the server. */
export function GET(): NextResponse {
  return NextResponse.json({ mode: isLiveMode() ? "live" : "demo", provider: getProviderLabel(), model: getModelName() });
}
