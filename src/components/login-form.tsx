"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MODERATOR_GREETING_KEY } from "@/lib/moderator";

export function LoginForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!code.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "うまくいきませんでした。もう一度お試しください。");
        return;
      }
      try {
        window.sessionStorage.removeItem(MODERATOR_GREETING_KEY);
      } catch {
        // Login still succeeds when browser storage is unavailable.
      }
      router.replace("/");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="p-5">
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <label className="flex flex-col gap-2">
          <span className="text-lg font-bold">合言葉</span>
          <input
            type="password"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="current-password"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="h-14 rounded-xl border-2 border-input bg-card px-4 text-lg focus-visible:border-primary focus-visible:outline-none"
            aria-describedby={error ? "login-error" : undefined}
          />
        </label>
        {error && (
          <p id="login-error" role="alert" className="rounded-xl bg-[#fbe9e7] px-3 py-2 text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" disabled={!code.trim() || submitting}>
          <LogIn aria-hidden="true" />
          {submitting ? "確認しています…" : "はじめる"}
        </Button>
      </form>
    </Card>
  );
}
