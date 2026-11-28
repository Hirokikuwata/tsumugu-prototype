import { ChatView } from "@/components/chat/chat-view";
import { listCharacters } from "@/lib/characters";
import { isFamilyBridgeEnabled } from "@/lib/family/flags";
import { takeFarewells } from "@/lib/family/lifecycle";
import { isLiveMode } from "@/lib/llm";
import { MODERATOR_CHARACTER } from "@/lib/moderator";
import { getCurrentUser } from "@/lib/user";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getCurrentUser();
  const [characters, farewells] = await Promise.all([
    listCharacters(user.id),
    isFamilyBridgeEnabled() ? takeFarewells(user.id) : [],
  ]);

  return (
    <ChatView
      character={MODERATOR_CHARACTER}
      stageLabel="AI受付"
      mode={isLiveMode() ? "live" : "demo"}
      moderator={{
        characterIds: characters.map(({ id }) => id),
        greeting: `${user.authEnabled ? `${user.displayName}さん、` : ""}こんにちは。誰とお話ししますか？名前や、話したいことを教えてください。`,
        farewells,
      }}
    />
  );
}
