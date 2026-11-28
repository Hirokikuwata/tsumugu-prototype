/** Smallest and largest number of characters in a group conversation (the user is not counted). */
export const MIN_GROUP_MEMBERS = 2;
export const MAX_GROUP_MEMBERS = 4;

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Unique, sorted character ids; null when the count or an id is invalid. */
export function normalizeMemberIds(ids: readonly string[]): string[] | null {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))].sort();
  if (unique.length < MIN_GROUP_MEMBERS || unique.length > MAX_GROUP_MEMBERS) return null;
  return unique.every((id) => ID_PATTERN.test(id)) ? unique : null;
}

/** Key of one member combination. The same people always map to the same key. */
export function toMemberKey(ids: readonly string[]): string {
  return [...new Set(ids)].sort().join("+");
}

/** Parse "a,b,c" from a query string. */
export function parseMemberParam(value: string | null | undefined): string[] {
  return (value ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}
