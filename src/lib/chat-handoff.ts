type CharacterName = { id: string; name: string };

export function normalizeCharacterText(text: string): string {
  return text.normalize("NFKC").toLowerCase()
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[\s、。!?]/g, "");
}

const INTRO = /^(?:ジャア|デハ)?(?:次ハ|次ニ|今度ハ|今ハ)?/;
const REQUEST = /^(.+?)(?:ト(?:オ?話シタイ|話シテミタイ|オ話シサセテ|話サセテ|話セル|話セマスカ|話ガシタイ|会話シタイ)|ニ(?:[代変替]ワッテ|カワッテ|[変替]エテ|切リ替エテ|ツナイデ|繋イデ)|ヲ(?:呼ンデ|ヨンデ))(?:デス|ンデス|クダサイ|モラエル|モラエマスカ|オ願イシマス|ナ|ヨ)?$/;
const ANOTHER_PERSON = /^(?:別ノ|他ノ|ホカノ|違ウ)(?:人|方|相手|キャラ(?:クター)?)$/;
const RECEPTION = /^(?:受付|案内役|モデレーター|ツムグ)$/;
const BUILTIN_NAME_READINGS: Partial<Record<string, string>> = { makoto: "マコト", keiko: "ケイコ" };

export function parseHandoffRequest(message: string): { name: string | null } | null {
  const text = normalizeCharacterText(message);
  const name = REQUEST.exec(text.replace(INTRO, ""))?.[1];
  if (!name) return null;
  return { name: ANOTHER_PERSON.test(name) || RECEPTION.test(name) ? null : name };
}

function withoutHonorific(name: string): string {
  return name.replace(/(?:サン|クン|君|チャン|サマ|様)$/, "");
}

/** Normalized ways the user may call a character (full name, without honorific, reading). */
export function characterAliases(character: CharacterName): string[] {
  const full = normalizeCharacterText(character.name);
  const bare = withoutHonorific(full);
  const aliases = [full, bare, bare.replace(/^村ノ/, ""), BUILTIN_NAME_READINGS[character.id] ?? ""];
  return [...new Set(aliases.filter((a) => a.length > 0))];
}

export function findHandoffCharacter(name: string, characters: CharacterName[]): CharacterName | undefined {
  const exact = characters.filter((c) => normalizeCharacterText(c.name) === name);
  if (exact.length > 0) return exact.length === 1 ? exact[0] : undefined;

  const alias = withoutHonorific(name);
  if (!alias) return undefined;
  const matches = characters.filter((c) => {
    const candidate = withoutHonorific(normalizeCharacterText(c.name));
    return candidate === alias || candidate.replace(/^村ノ/, "") === alias || BUILTIN_NAME_READINGS[c.id] === alias;
  });
  return matches.length === 1 ? matches[0] : undefined;
}
