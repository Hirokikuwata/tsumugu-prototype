import { normalizeCharacterText as normalize } from "./chat-handoff";
import { moderatorHandoff, type ModeratorReply } from "./moderator";
import type { CharacterProfile } from "./types";

type Candidate = Pick<CharacterProfile, "id" | "name" | "role" | "interests">;

export function demoModeratorReply(message: string, characters: Candidate[], previousReply?: string): ModeratorReply {
  const text = normalize(message);
  const named = characters.filter(({ name }) => {
    const alias = normalize(name).replace(/^村ノ|サン$/g, "");
    return text.includes(normalize(name)) || (alias.length > 0 && text.includes(alias));
  });
  const accepted = /^(ハイ|ウン|オ願イシマス|ソノ人デ)$/.test(text)
    ? characters.find(({ name }) => previousReply?.endsWith(`${name}と話してみますか？`))
    : undefined;
  const match = accepted ?? named[0];
  if (match && (accepted || (named.length === 1 && !/ジャナ|デハナ|以外|ヨリ|ドンナ|ドウイウ|誰|ダレ|ニツイテ|ノ話|話シタクナイ/.test(text)))) {
    return moderatorHandoff(match);
  }

  const topic = /^(.{2,}?)(?:ノ話|ニツイテ)/.exec(text)?.[1];
  const topics = characters.filter(({ role, interests }) =>
    [role, ...interests].some((description) => {
      const normalized = normalize(description);
      return normalized.length > 0 && (text.includes(normalized) || (topic && normalized.includes(topic)));
    }),
  );
  const choices = named.length ? named : topics.length ? topics : characters;
  const suggestion = choices.length === 1 ? choices[0] : undefined;
  if (suggestion) {
    return { reply: `${suggestion.role}の${suggestion.name}がいます。${suggestion.name}と話してみますか？`, switchTo: null };
  }
  const names = choices.slice(0, 5).map(({ name }) => name).join("、");
  return {
    reply: names ? `たとえば、${names}とお話しできます。どなたにしますか？` : "今は話せる相手がいません。",
    switchTo: null,
  };
}
