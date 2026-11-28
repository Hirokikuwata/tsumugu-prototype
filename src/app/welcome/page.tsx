import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { isAuthEnabled, isGuestMode } from "@/lib/session";

export const dynamic = "force-dynamic";

export default function WelcomePage() {
  if (!isAuthEnabled() || isGuestMode()) redirect("/");
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-5 py-10">
      <header className="flex flex-col gap-2">
        <p className="text-sm font-bold tracking-widest text-primary">つむぐ · Tsumugu</p>
        <h1 className="text-[1.7rem] leading-snug font-bold">今日も、話したくなる誰かがいる。</h1>
        <p className="text-muted-foreground">招待された方だけが使えます。お知らせした合言葉を入力してください。</p>
      </header>
      <LoginForm />
      <p className="text-sm text-muted-foreground">
        登場するキャラクターはすべてAIが演じる架空の人物です。会話の内容は、あなた専用の記録としてサーバーに保存されます。
      </p>
    </main>
  );
}
