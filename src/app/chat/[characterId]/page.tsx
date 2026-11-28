import { notFound } from "next/navigation";
import { ChatView } from "@/components/chat/chat-view";
import { getCharacter } from "@/lib/characters";
import { parsePersona } from "@/lib/family/persona";
import { activeConsent, memberForCharacter } from "@/lib/family/setup";
import { avatarParamsSchema, parseJson } from "@/lib/family/types";
import { isLiveMode } from "@/lib/llm";
import { getRelationship } from "@/lib/relationship";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

async function familyProps(userId: string, characterId: string) {
  const member = await memberForCharacter(userId, characterId);
  if (!member) return null;
  const consent = await activeConsent(member.id);
  return {
    avatar: consent?.appearance ? parseJson(member.avatar, avatarParamsSchema) : null,
    calledAs: parsePersona(member.persona)?.calledAs ?? member.calledAs,
  };
}

export default async function ChatPage({ params }: { params: Promise<{ characterId: string }> }) {
  const { characterId } = await params;
  const userId = await getCurrentUserId();
  const profile = await getCharacter(characterId, userId);
  if (!profile) notFound();
  const rel = await getRelationship(userId, characterId);
  const stageLabel = rel && rel.interactionCount > 0 ? profile.stageLabels[rel.stage as keyof typeof profile.stageLabels] : "はじめまして";
  const family = profile.kind === "family" ? await familyProps(userId, profile.id) : null;

  return (
    <ChatView
      key={profile.id}
      character={{ id: profile.id, name: profile.name, avatarColor: profile.avatarColor }}
      stageLabel={stageLabel}
      mode={isLiveMode() ? "live" : "demo"}
      family={family}
    />
  );
}
