import { GroupChatView } from "@/components/group/group-chat-view";
import { GroupPicker } from "@/components/group/group-picker";
import type { GroupMemberView } from "@/components/group/group-stage";
import { listCharacters } from "@/lib/characters";
import { activeConsent, memberForCharacter } from "@/lib/family/setup";
import { avatarParamsSchema, parseJson } from "@/lib/family/types";
import { normalizeMemberIds, parseMemberParam } from "@/lib/group/members";
import { isLiveMode } from "@/lib/llm";
import type { CharacterProfile } from "@/lib/types";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

async function toView(userId: string, c: CharacterProfile): Promise<GroupMemberView> {
  if (c.kind !== "family") return { id: c.id, name: c.name, avatarColor: c.avatarColor, family: null };
  const member = await memberForCharacter(userId, c.id);
  const consent = member ? await activeConsent(member.id) : null;
  return { id: c.id, name: c.name, avatarColor: c.avatarColor, family: { avatar: consent?.appearance && member ? parseJson(member.avatar, avatarParamsSchema) : null } };
}

export default async function GroupPage({ searchParams }: { searchParams: Promise<{ ids?: string; pick?: string }> }) {
  const { ids, pick } = await searchParams;
  const userId = await getCurrentUserId();
  const characters = await listCharacters(userId);
  const views = await Promise.all(characters.map((c) => toView(userId, c)));
  const requested = normalizeMemberIds(parseMemberParam(ids));
  const members = requested?.map((id) => views.find((v) => v.id === id)).filter((v): v is GroupMemberView => !!v) ?? [];

  if (pick !== undefined || !requested || members.length !== requested.length) {
    return <GroupPicker candidates={views} initial={parseMemberParam(pick ?? ids)} />;
  }
  return <GroupChatView key={requested.join("+")} members={members} mode={isLiveMode() ? "live" : "demo"} />;
}
