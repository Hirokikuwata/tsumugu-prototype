import { characterAliases, normalizeCharacterText } from "../chat-handoff";

export interface GroupMember {
  id: string;
  name: string;
}

/** Characters who reply to one user message (when nobody in particular is addressed). */
export const REPLIES_PER_USER_TURN = 2;
/** Recent character turns considered when balancing who speaks. */
export const FAIRNESS_WINDOW = 16;

const EVERYONE = /(?:ミンナ|皆|全員|ミナサン|皆サン)/;

/** Members called by name in the message, in the order they appear. */
export function findAddressed(message: string, members: readonly GroupMember[]): string[] {
  const text = normalizeCharacterText(message);
  return members
    .map((m) => {
      const positions = characterAliases(m).map((a) => text.indexOf(a)).filter((i) => i >= 0);
      return { id: m.id, at: positions.length > 0 ? Math.min(...positions) : -1 };
    })
    .filter((m) => m.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((m) => m.id);
}

/**
 * Order members so that whoever spoke least recently and least often comes first.
 * `history` lists speaker ids of past turns, oldest first (null = the user).
 */
export function rankByFairness(members: readonly GroupMember[], history: readonly (string | null)[]): string[] {
  const characterTurns = history.filter((s): s is string => s !== null);
  const window = characterTurns.slice(-FAIRNESS_WINDOW);
  const stats = members.map((m, order) => ({
    id: m.id,
    order,
    count: window.filter((s) => s === m.id).length,
    last: characterTurns.lastIndexOf(m.id),
  }));
  return stats
    .sort((a, b) => a.count - b.count || a.last - b.last || a.order - b.order)
    .map((s) => s.id);
}

/**
 * Decide who speaks next and in which order.
 * - A user message comes first: anyone called by name answers first ("みんな" lets everyone answer),
 *   then the members who have spoken the least fill the remaining reply slots.
 * - Without a user message (the user is listening), one member continues: the one who has
 *   spoken the least, never the same member twice in a row.
 */
export function planSpeakers(args: {
  members: readonly GroupMember[];
  history: readonly (string | null)[];
  userMessage: string | null;
}): string[] {
  const { members, history, userMessage } = args;
  if (members.length === 0) return [];
  const ranked = rankByFairness(members, history);

  if (userMessage === null) {
    const last = history.at(-1);
    return [ranked.find((id) => id !== last) ?? ranked[0]!];
  }

  if (EVERYONE.test(normalizeCharacterText(userMessage))) return ranked;

  const addressed = findAddressed(userMessage, members);
  const slots = Math.max(Math.min(REPLIES_PER_USER_TURN, members.length), addressed.length);
  const order = [...addressed, ...ranked.filter((id) => !addressed.includes(id))];
  return order.slice(0, slots);
}
