import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { FamilyEntryCard } from "@/components/family/family-entry-card";
import { SettingsPanel } from "@/components/settings-panel";
import { Button } from "@/components/ui/button";
import { isFamilyBridgeEnabled } from "@/lib/family/flags";
import { listCharacters } from "@/lib/characters";
import { getModelName, getProviderLabel, isLiveMode } from "@/lib/llm";
import { getCurrentUser } from "@/lib/user";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getCurrentUser();
  const characters = await listCharacters(user.id);
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 pt-4 pb-8">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href="/" prefetch={false}>
          <ArrowLeft aria-hidden="true" />
          戻る
        </Link>
      </Button>
      <h1 className="text-2xl font-bold">設定</h1>
      {isFamilyBridgeEnabled() && <FamilyEntryCard />}
      <SettingsPanel
        characters={characters.map((c) => ({ id: c.id, name: c.name }))}
        mode={isLiveMode() ? "live" : "demo"}
        model={getModelName()}
        provider={getProviderLabel() ?? "AI"}
        account={user.authEnabled ? { displayName: user.displayName } : null}
        showDevTools={process.env.NODE_ENV !== "production"}
      />
    </main>
  );
}
