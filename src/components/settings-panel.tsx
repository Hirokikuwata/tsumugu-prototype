"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, FastForward, LogOut, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { AUTO_SEND_KEY, AUTO_SPEAK_KEY, VOICE_INPUT_KEY, useLocalSetting } from "@/hooks/use-local-setting";

interface Props {
  characters: { id: string; name: string }[];
  mode: "live" | "demo";
  model: string;
  provider: string;
  account: { displayName: string } | null;
  showDevTools: boolean;
}

export function SettingsPanel({ characters, mode, model, provider, account, showDevTools }: Props) {
  const router = useRouter();
  const [voiceInput, setVoiceInput] = useLocalSetting(VOICE_INPUT_KEY, true);
  const [autoSpeak, setAutoSpeak] = useLocalSetting(AUTO_SPEAK_KEY, true);
  const [autoSend, setAutoSend] = useLocalSetting(AUTO_SEND_KEY, false);
  const [scope, setScope] = useState("all");
  const [message, setMessage] = useState<string | null>(null);

  const scopeName = scope === "all" ? "すべてのキャラクター" : (characters.find((c) => c.id === scope)?.name ?? scope);

  const deleteData = async (target: "conversations" | "memories" | "all"): Promise<void> => {
    const label = { conversations: "会話履歴", memories: "記憶と成長の記録", all: "すべてのデータ" }[target];
    if (!window.confirm(`${scopeName}の${label}を削除します。元に戻せません。よろしいですか？`)) return;
    const res = await fetch("/api/data", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target, ...(scope === "all" ? {} : { characterId: scope }) }),
    });
    setMessage(res.ok ? `${scopeName}の${label}を削除しました。` : "削除に失敗しました。");
  };

  const fastForward = async (): Promise<void> => {
    const res = await fetch("/api/dev/fast-forward", { method: "POST" });
    const data = (await res.json()) as { count?: number };
    setMessage(res.ok ? `予定中の出来事 ${data.count ?? 0} 件を「期限到来」にしました。チャットを開くと反映されます。` : "失敗しました。");
  };

  return (
    <div className="flex flex-col gap-4">
      {message && (
        <p role="status" className="rounded-xl bg-accent px-4 py-3 text-accent-foreground">
          {message}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>AIとの接続</CardTitle>
        </CardHeader>
        <CardContent>
          {mode === "live" ? (
            <p>
              {provider} API に接続しています（モデル：<code>{model}</code>）。APIキーはサーバー側だけで使われ、ブラウザには送られません。
            </p>
          ) : (
            <p>
              <strong>デモモード</strong>です。AIには接続しておらず、返答は用意された文章です。<code>.env</code> に GEMINI_API_KEY を設定すると、実際の会話ができます。
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>音声（試験的な機能）</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-1">
          <Switch checked={voiceInput} onCheckedChange={setVoiceInput} label="声で話しかける" description="対応ブラウザでのみ使えます。オフにすると文字入力だけになります" />
          <Switch checked={autoSend} onCheckedChange={setAutoSend} label="話し終わったらすぐ送る" description="オフのときは、送る前に聞き取った言葉を確認できます" />
          <Switch checked={autoSpeak} onCheckedChange={setAutoSpeak} label="キャラクターの声を出す" description="ブラウザの読み上げ機能のため、声の自然さには限界があります" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-primary" aria-hidden="true" />
            データの管理
          </CardTitle>
          <p className="text-sm text-muted-foreground">会話と記憶はこのアプリのデータベースにだけ保存され、ほかの利用者や外部には公開されません（AIの返答を作るときだけ、必要な部分がGemini の API に送られます）。</p>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Button asChild variant="outline">
            <a href="/api/export" download>
              <Download aria-hidden="true" />
              すべてのデータを書き出す（JSON）
            </a>
          </Button>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-semibold">削除する対象</span>
            <NativeSelect value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="all">すべてのキャラクター</option>
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </label>
          <div className="grid gap-2">
            <Button variant="secondary" onClick={() => void deleteData("conversations")}>
              <Trash2 aria-hidden="true" />
              会話履歴を削除
            </Button>
            <Button variant="secondary" onClick={() => void deleteData("memories")}>
              <Trash2 aria-hidden="true" />
              記憶と成長の記録を削除
            </Button>
            <Button variant="destructive" onClick={() => void deleteData("all")}>
              <Trash2 aria-hidden="true" />
              すべて削除して最初から
            </Button>
          </div>
        </CardContent>
      </Card>

      {account && (
        <Card>
          <CardHeader>
            <CardTitle>アカウント</CardTitle>
            <p className="text-sm text-muted-foreground">{account.displayName}さんとして使っています。別の端末でも、同じ合言葉で同じ記録を使えます。</p>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              onClick={() => {
                void fetch("/api/auth/logout", { method: "POST" }).then(() => {
                  router.replace("/welcome");
                  router.refresh();
                });
              }}
            >
              <LogOut aria-hidden="true" />
              この端末からログアウト
            </Button>
          </CardContent>
        </Card>
      )}

      {showDevTools && (
        <Card className="border-dashed">
          <CardHeader>
            <CardTitle>開発用ツール</CardTitle>
            <p className="text-sm text-muted-foreground">「数日後の再訪」を確かめるため、予定中の出来事（ノートの整理など）をすぐに期限到来にします。開発環境でのみ表示されます。</p>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={() => void fastForward()}>
              <FastForward aria-hidden="true" />
              予定中の出来事を今すぐ有効にする
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
