import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BookOpen, CalendarHeart, Clock, Heart, MessagesSquare, NotebookPen, Sparkles, Sprout } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { FictionNotice } from "@/components/fiction-notice";
import { MemoryManager } from "@/components/memory-manager";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getJourney } from "@/lib/queries";
import { getCurrentUserId } from "@/lib/user";
import { formatJaDate, formatJaDateFull } from "@/lib/utils";

export const dynamic = "force-dynamic";

const KIND_ICON = {
  taught: NotebookPen,
  organized: BookOpen,
  next_topic: MessagesSquare,
  shared: Heart,
  story: Sparkles,
  milestone: Sprout,
} as const;

function EmptyText({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground">{children}</p>;
}

export default async function JourneyPage({ params }: { params: Promise<{ characterId: string }> }) {
  const { characterId } = await params;
  const userId = await getCurrentUserId();
  const data = await getJourney(userId, characterId);
  if (!data) notFound();
  const { profile, relationship, knowledge, openThreads, sharedMemories, timeline, upcoming } = data;
  const isYuta = profile.id === "yuta";
  const recent = knowledge.filter((k) => k.status === "learned");
  const organized = knowledge.filter((k) => k.status === "organized");

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 pt-4 pb-8">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href={`/chat/${profile.id}`}>
          <ArrowLeft aria-hidden="true" />
          戻る
        </Link>
      </Button>

      <Card className="p-5">
        <div className="flex items-center gap-4">
          <Avatar characterId={profile.id} name={profile.name} color={profile.avatarColor} size="lg" />
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-bold">{profile.name}の、これまでの歩み</h1>
            <p className="text-sm text-muted-foreground">{profile.kind === "family" ? `AI · ${profile.role}` : `${profile.age}歳 · ${profile.role}`}</p>
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="soft">{profile.relationshipType}</Badge>
              <Badge variant="muted">{data.relationshipLabel}</Badge>
            </div>
          </div>
        </div>
        <p className="mt-4">{profile.intro}</p>
        <p className="mt-1 text-sm text-muted-foreground">{profile.appearance}</p>
        <dl className="mt-4 grid grid-cols-1 gap-2 rounded-xl bg-muted p-4 text-sm">
          <div className="flex items-center gap-2">
            <CalendarHeart className="size-4 text-primary" aria-hidden="true" />
            <dt className="font-semibold">関係のはじまり</dt>
            <dd>{relationship && relationship.interactionCount > 0 ? formatJaDateFull(relationship.firstInteractionAt) : "まだ話していません"}</dd>
          </div>
          <div className="flex items-start gap-2">
            <Sprout className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <dt className="sr-only">いまの関係</dt>
            <dd>{data.relationshipDescription}</dd>
          </div>
        </dl>
      </Card>

      <section id="memories" className="flex flex-col gap-3" aria-labelledby="memory-heading">
        <h2 id="memory-heading" className="text-xl font-bold">{profile.name}の記憶</h2>
        <MemoryManager key={profile.id} character={{ id: profile.id, name: profile.name }} />
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <NotebookPen className="size-5 text-primary" aria-hidden="true" />
            {isYuta ? "あなたから教わったこと" : "あなたから聞いたこと"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <EmptyText>
              {isYuta ? "まだ何も教わっていません。料理のコツや、思い出の味を教えてあげてください。" : "まだありません。"}
            </EmptyText>
          ) : (
            <ul className="flex flex-col gap-3">
              {recent.map((k) => (
                <li key={k.id} className="rounded-xl border border-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">{k.topic}</span>
                    <Badge variant="muted">{formatJaDate(k.createdAt)}に教わった</Badge>
                  </div>
                  <p className="mt-1">{k.content}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="border-primary/30 bg-accent/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BookOpen className="size-5 text-primary" aria-hidden="true" />
            {profile.name}の{profile.notebookName}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {profile.name}が教わったことを整理した記録です（{isYuta ? `習得した${profile.knowledgeDomain}の知識` : "大切にしている話"}）。
          </p>
        </CardHeader>
        <CardContent>
          {organized.length === 0 ? (
            <EmptyText>まだ整理された項目はありません。教わったことは、次に会うときまでにここへまとめられます。</EmptyText>
          ) : (
            <ul className="flex flex-col gap-3">
              {organized.map((k) => (
                <li key={k.id} className="rounded-xl bg-card p-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">{k.topic}</span>
                    <Badge variant="soft">あなたのおかげで覚えた</Badge>
                  </div>
                  <p className="mt-1">{k.content}</p>
                  {k.organizedAt && <p className="mt-1 text-xs text-muted-foreground">{formatJaDate(k.organizedAt)}に整理</p>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessagesSquare className="size-5 text-primary" aria-hidden="true" />
            続いている話題
          </CardTitle>
        </CardHeader>
        <CardContent>
          {openThreads.length === 0 ? (
            <EmptyText>「次は〜を教えてね」といった約束の話題がここに表示されます。</EmptyText>
          ) : (
            <ul className="flex flex-col gap-2">
              {openThreads.map((m) => (
                <li key={m.id} className="flex gap-2">
                  <span aria-hidden="true">・</span>
                  {m.content}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Heart className="size-5 text-primary" aria-hidden="true" />
            あなたとの思い出
          </CardTitle>
        </CardHeader>
        <CardContent>
          {sharedMemories.length === 0 ? (
            <EmptyText>会話の中で一緒に盛り上がったことが、ここに残っていきます。</EmptyText>
          ) : (
            <ul className="flex flex-col gap-2">
              {sharedMemories.map((m) => (
                <li key={m.id} className="flex gap-2">
                  <span aria-hidden="true">・</span>
                  {m.content}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sprout className="size-5 text-primary" aria-hidden="true" />
            成長のタイムライン
          </CardTitle>
        </CardHeader>
        <CardContent>
          {timeline.length === 0 ? (
            <EmptyText>まだ記録はありません。</EmptyText>
          ) : (
            <ol className="relative flex flex-col gap-4 border-l-2 border-primary/25 pl-5">
              {timeline.map((e) => {
                const Icon = KIND_ICON[e.kind as keyof typeof KIND_ICON] ?? Sprout;
                return (
                  <li key={e.id} className="relative">
                    <span className="absolute top-1 -left-[1.95rem] flex size-6 items-center justify-center rounded-full bg-card text-primary ring-2 ring-primary/25">
                      <Icon className="size-3.5" aria-hidden="true" />
                    </span>
                    <p>
                      <span className="font-bold">{formatJaDate(e.date)}</span>：{e.title}
                    </p>
                    {e.detail && <p className="text-sm text-muted-foreground">{e.detail}</p>}
                    {e.isFictional && (
                      <Badge variant="outline" className="mt-1">
                        <Sparkles aria-hidden="true" />
                        物語の中の出来事
                      </Badge>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {upcoming.length > 0 && (
            <div className="mt-5 rounded-xl bg-muted p-4">
              <p className="flex items-center gap-2 text-sm font-bold">
                <Clock className="size-4" aria-hidden="true" />
                次に話すときまでに
              </p>
              <ul className="mt-1 text-sm">
                {upcoming.map((u) => (
                  <li key={u.id}>・{u.title.replace(/した$/, "する予定")}</li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>

      <FictionNotice name={profile.name} kind={profile.kind} />
    </main>
  );
}
