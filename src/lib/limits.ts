import { prisma } from "./db";
import { isAuthEnabled } from "./session";

const DEFAULT_SHARED_DAILY_LIMIT = 150;

/**
 * Messages a user may send per rolling 24 hours, protecting the shared API budget.
 * DAILY_MESSAGE_LIMIT overrides; 0 disables. Local single-user mode has no limit by default.
 */
export function getDailyMessageLimit(raw: string | undefined = process.env.DAILY_MESSAGE_LIMIT, shared: boolean = isAuthEnabled()): number | null {
  const value = raw?.trim();
  if (value) {
    const n = Number.parseInt(value, 10);
    if (Number.isFinite(n) && n >= 0) return n === 0 ? null : n;
  }
  return shared ? DEFAULT_SHARED_DAILY_LIMIT : null;
}

export async function hasReachedDailyLimit(userId: string, now: Date = new Date()): Promise<boolean> {
  const limit = getDailyMessageLimit();
  if (limit === null) return false;
  const since = new Date(now.getTime() - 86_400_000);
  const [messages, groupMessages, moderatorTurns] = await Promise.all([
    prisma.message.count({ where: { role: "user", createdAt: { gte: since }, conversation: { userId } } }),
    prisma.groupMessage.count({ where: { role: "user", createdAt: { gte: since }, conversation: { userId } } }),
    prisma.apiUsageLog.count({ where: { userId, characterId: null, purpose: "chat", createdAt: { gte: since } } }),
  ]);
  return messages + groupMessages + moderatorTurns >= limit;
}
