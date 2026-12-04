import type { Message } from "grammy/types";

export function isBareTextTelegramMessage(message: Message): boolean {
  if (!("text" in message) || !message.text) {
    return false;
  }

  const hasLinkEntity = message.entities?.some(
    (entity) => entity.type === "url" || entity.type === "text_link",
  );
  const hasVisibleUrl = /(?:https?:\/\/|www\.)\S+/i.test(message.text);

  return !hasLinkEntity && !hasVisibleUrl;
}
