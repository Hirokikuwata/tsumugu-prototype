import { prisma } from "./db";
import type { LlmUsage } from "./llm";

export async function logUsage(args: {
  userId: string;
  characterId?: string;
  purpose: "chat" | "extraction" | "opening" | "consolidation";
  model: string;
  usage: LlmUsage | null;
  latencyMs: number;
  success: boolean;
  errorMessage?: string;
}): Promise<void> {
  try {
    await prisma.apiUsageLog.create({
      data: {
        userId: args.userId,
        characterId: args.characterId,
        purpose: args.purpose,
        model: args.model,
        promptTokens: args.usage?.promptTokens ?? 0,
        completionTokens: args.usage?.completionTokens ?? 0,
        totalTokens: args.usage?.totalTokens ?? 0,
        latencyMs: args.latencyMs,
        success: args.success,
        errorMessage: args.errorMessage?.slice(0, 500),
      },
    });
  } catch (e) {
    console.error("[usage] failed to log", e);
  }
}
