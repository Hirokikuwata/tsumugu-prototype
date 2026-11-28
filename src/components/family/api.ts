"use client";

import type { MemberView } from "@/lib/family/http";

export type { MemberView };

export async function familyFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; issues?: string[] };
  if (!res.ok) throw new Error(data.issues?.[0] ?? data.error ?? "うまくいきませんでした。もう一度お試しください。");
  return data;
}

export function postJson<T>(url: string, body: unknown, method = "POST"): Promise<T> {
  return familyFetch<T>(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export function uploadFile<T>(url: string, kind: string, file: Blob, name = "upload"): Promise<T> {
  const form = new FormData();
  form.append("kind", kind);
  form.append("file", file, name);
  return familyFetch<T>(url, { method: "POST", body: form });
}

/**
 * Play synthesized speech for a family character. Falls back to the browser's
 * voice when the server has no audio (mock provider, no voice consent, errors).
 */
export async function playSynth(url: string, body: unknown, fallbackText: string): Promise<void> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 200 && res.headers.get("Content-Type")?.startsWith("audio/")) {
      const blob = await res.blob();
      const audio = new Audio(URL.createObjectURL(blob));
      await audio.play();
      return;
    }
  } catch {
    // fall through to the browser voice
  }
  if ("speechSynthesis" in window) {
    const u = new SpeechSynthesisUtterance(fallbackText);
    u.lang = "ja-JP";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }
}
