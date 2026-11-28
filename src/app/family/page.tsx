import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronRight, Users } from "lucide-react";
import { AddFamilyForm } from "@/components/family/add-family-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { prisma } from "@/lib/db";
import { isFamilyBridgeEnabled } from "@/lib/family/flags";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = {
  setting_up: "セットアップ中",
  pending_review: "公開前の確認待ち",
  active: "村にいます",
  paused: "お休み中",
};

export default async function FamilyPage() {
  if (!isFamilyBridgeEnabled()) notFound();
  const userId = await getCurrentUserId();
  const members = await prisma.familyMember.findMany({ where: { userId, status: { not: "deleted" } }, orderBy: { createdAt: "asc" } });

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 pt-4 pb-8">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href="/settings">
          <ArrowLeft aria-hidden="true" />
          設定に戻る
        </Link>
      </Button>
      <header className="flex flex-col gap-2">
        <p className="flex items-center gap-2 text-sm font-bold tracking-widest text-primary">
          <Users className="size-4" aria-hidden="true" />
          家族の方へ
        </p>
        <h1 className="text-2xl font-bold">家族のキャラクター</h1>
        <p className="text-muted-foreground">
          ご家族の声・見た目・人となりをもとに、村に「AIの家族」が住むようになります。本物の代わりではなく、ご本人と本物の家族をつなぐ架け橋です。セットアップは約10分。家族の方が操作してください。
        </p>
      </header>

      {members.length > 0 && (
        <ul className="flex flex-col gap-3">
          {members.map((m) => (
            <li key={m.id}>
              <Link href={m.status === "active" || m.status === "paused" ? `/family/${m.id}` : `/family/setup/${m.id}`}>
                <Card className="flex items-center justify-between gap-3 p-4 hover:bg-secondary">
                  <span className="flex flex-col gap-1">
                    <span className="text-lg font-bold">{m.calledAs ? `村の${m.calledAs}` : `${m.relation}（準備中）`}</span>
                    <span className="flex gap-1.5">
                      <Badge variant="muted">{m.relation}</Badge>
                      <Badge variant={m.status === "active" ? "soft" : "warning"}>{STATUS[m.status] ?? m.status}</Badge>
                    </span>
                  </span>
                  <ChevronRight aria-hidden="true" />
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <AddFamilyForm />
    </main>
  );
}
