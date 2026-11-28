"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Moon, ShieldOff, Sun, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatJaDateFull } from "@/lib/utils";
import { familyFetch, postJson, type MemberView } from "./api";
import { FamilyMessages } from "./family-messages";
import { FamilyUpdates } from "./family-updates";
import { ReviewStep } from "./review-step";

/** Family page for a published character: messages, updates, settings, pause, withdrawal and deletion. */
export function FamilyManage({ initial }: { initial: MemberView }) {
  const router = useRouter();
  const [member, setMember] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = member.persona ? `村の${member.persona.calledAs}` : member.relation;
  const userName = member.persona?.callsUserAs ?? "ご本人";
  const base = `/api/family/members/${member.id}`;

  const act = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "うまくいきませんでした");
    } finally {
      setBusy(false);
    }
  };

  const withdraw = (scope: "voice" | "appearance"): Promise<void> =>
    act(async () => {
      const label = scope === "voice" ? "声" : "見た目";
      if (!window.confirm(`${label}の同意を取り消します。${label}のデータを消して、標準の${label}に切り替えます。よろしいですか？`)) return;
      const res = await postJson<{ member: MemberView }>(`${base}/withdraw`, { [scope]: true });
      setMember(res.member);
    });

  const remove = (): Promise<void> =>
    act(async () => {
      if (!window.confirm(`${name}を消します。声・録音・写真・見た目・キャラクター設定・伝言がすべて消え、元に戻せません。よろしいですか？`)) return;
      if (!window.confirm("本当に消しますか？")) return;
      await familyFetch(base, { method: "DELETE" });
      router.push("/family");
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-5">
      <Link href="/family" className="flex items-center gap-1 font-semibold text-primary">
        <ArrowLeft className="size-5" aria-hidden="true" />
        家族向けページ
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold">{name}</h1>
        {member.status === "paused" ? <Badge variant="warning">お休み中</Badge> : <Badge variant="soft">村にいます</Badge>}
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 font-semibold text-destructive">
          {error}
        </p>
      )}
      {member.voiceRenewalDue && member.voice && (
        <p className="rounded-xl bg-warning px-4 py-3 text-warning-foreground">
          声の保存期限（{formatJaDateFull(member.voice.expiresAt)}）が近づいています。続けて使う場合は、同意と声の録り直しをお願いします（声の同意を取り消してから、もう一度セットアップしてください）。
        </p>
      )}

      <Card className="p-5">
        <FamilyMessages memberId={member.id} userName={userName} />
      </Card>
      <Card className="p-5">
        <FamilyUpdates member={member} onChange={setMember} />
      </Card>
      <Card className="p-5">
        <ReviewStep member={member} onChange={setMember} />
      </Card>

      <Card className="flex flex-col gap-3 p-5">
        <h2 className="text-xl font-bold">データと同意</h2>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() =>
            void act(async () => {
              const res = await postJson<{ member: MemberView }>(`${base}/pause`, { paused: member.status !== "paused" });
              setMember(res.member);
            })
          }
        >
          {member.status === "paused" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          {member.status === "paused" ? "お休みを終えて、村に戻す" : `お休みにする（${userName}には見えなくなります）`}
        </Button>
        {member.consent?.voice && (
          <Button variant="outline" disabled={busy} onClick={() => void withdraw("voice")}>
            <ShieldOff aria-hidden="true" />
            声の同意を取り消す
          </Button>
        )}
        {member.consent?.appearance && (
          <Button variant="outline" disabled={busy} onClick={() => void withdraw("appearance")}>
            <ShieldOff aria-hidden="true" />
            見た目の同意を取り消す
          </Button>
        )}
        <Button variant="destructive" disabled={busy} onClick={() => void remove()}>
          <Trash2 aria-hidden="true" />
          このキャラを消す
        </Button>
        <p className="text-sm text-muted-foreground">
          消すと、Google 側に保存された声がある場合はそれも含めて、すべて削除します。{userName}には「村から引っ越した」とだけ、穏やかに伝えます。
        </p>
      </Card>
    </div>
  );
}
