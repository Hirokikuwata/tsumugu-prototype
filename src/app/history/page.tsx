import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { listCharacters } from "@/lib/characters";
import { getRecentCharacters } from "@/lib/queries";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("ja-JP", { dateStyle: "short", timeZone: "Asia/Tokyo" });
const timeFormat = new Intl.DateTimeFormat("ja-JP", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tokyo" });

export default async function HistoryPage() {
  const userId = await getCurrentUserId();
  const characters = await listCharacters(userId);
  const recent = await getRecentCharacters(userId, characters.map(({ id }) => id));
  const today = dateFormat.format(new Date());

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 pt-4 pb-8">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href="/" prefetch={false}>
          <ArrowLeft aria-hidden="true" />
          戻る
        </Link>
      </Button>
      <h1 className="text-2xl font-bold text-accent-foreground">履歴</h1>
      <Card className="overflow-hidden rounded-3xl">
        {recent.length === 0 ? (
          <p className="px-4 py-8 text-center text-muted-foreground">まだ会話の履歴はありません。</p>
        ) : (
          <ul className="divide-y divide-border/70" aria-label="最近話した相手">
            {recent.map(({ character: { id, name, avatarColor }, lastInteractionAt, lastMessage }) => {
              const sentAt = lastMessage?.createdAt ?? lastInteractionAt;
              const date = dateFormat.format(sentAt);
              return (
                <li key={id}>
                  <Link href={`/chat/${id}`} className="flex min-h-22 items-center gap-3 px-3 py-4 transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:-outline-offset-2 sm:gap-4 sm:px-5">
                    <Avatar characterId={id} name={name} color={avatarColor} size="md" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex min-w-0 items-baseline justify-between gap-2">
                        <span className="truncate font-bold leading-snug">{name}</span>
                        <time dateTime={sentAt.toISOString()} className="shrink-0 text-xs text-muted-foreground tabular-nums" title={`${date} ${timeFormat.format(sentAt)}`}>
                          {date === today ? timeFormat.format(sentAt) : date}
                        </time>
                      </span>
                      <span className="line-clamp-2 text-sm leading-snug text-muted-foreground">
                        {lastMessage?.content.trim() || "メッセージはありません"}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </main>
  );
}
