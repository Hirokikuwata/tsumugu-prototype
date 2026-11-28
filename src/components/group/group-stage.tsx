"use client";

import { CharacterFigure, type FigureState } from "@/components/chat/character-figure";
import { FamilyFigure } from "@/components/family/family-figure";
import { DEFAULT_AVATAR, type AvatarParams } from "@/lib/family/types";
import { stageLayout } from "@/lib/group/layout";
import { cn } from "@/lib/utils";

export interface GroupMemberView {
  id: string;
  name: string;
  avatarColor: string;
  /** Family characters (family bridge) are drawn with their own parts avatar. */
  family: { avatar: AvatarParams | null } | null;
}

export function MemberFigure({ member, state, className }: { member: GroupMemberView; state: FigureState; className?: string }) {
  return member.family ? (
    <FamilyFigure params={member.family.avatar ?? DEFAULT_AVATAR} state={state} className={className} />
  ) : (
    <CharacterFigure characterId={member.id} state={state} className={className} />
  );
}

/** All members side by side; the one speaking is drawn larger and the rest step back. */
export function GroupStage({ members, activeId, states }: { members: GroupMemberView[]; activeId: string | null; states: Record<string, FigureState> }) {
  const layout = stageLayout(members.length);
  return (
    <ul className={cn("grid w-full items-end gap-1", layout.columns)} aria-label="会話のメンバー">
      {members.map((m) => {
        const active = m.id === activeId;
        return (
          <li key={m.id} className="flex min-w-0 flex-col items-center gap-1" aria-current={active ? "true" : undefined}>
            <MemberFigure
              member={m}
              state={states[m.id] ?? "idle"}
              className={cn(
                "aspect-[200/240] max-w-full shrink-0 transition-all duration-300",
                active ? layout.activeHeight : cn(layout.restHeight, activeId ? "opacity-70" : ""),
              )}
            />
            <span
              className={cn("max-w-full truncate rounded-full px-2.5 py-0.5 text-xs font-bold text-white transition-transform", active && "scale-110")}
              style={{ backgroundColor: m.avatarColor }}
            >
              {m.name}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
