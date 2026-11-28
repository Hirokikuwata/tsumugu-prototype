export const MODERATOR_CHARACTER = {
  id: "moderator",
  name: "つむぐ",
  avatarColor: "#426b61",
};

export interface ModeratorReply {
  reply: string;
  switchTo: string | null;
}

export function moderatorHandoff({ id, name }: { id: string; name: string }): ModeratorReply {
  return { reply: `かしこまりました。${name}につなぎますね。`, switchTo: id };
}
export const MODERATOR_GREETING_KEY = "tsumugu.moderatorGreeted";
