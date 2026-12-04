import type { Message } from "grammy/types";

export function getTelegramMessageLink(message: Message): string | null {
  const threadPath =
    message.is_topic_message && message.message_thread_id
      ? `/${message.message_thread_id}`
      : "";

  if (message.chat.username) {
    return `https://t.me/${message.chat.username}${threadPath}/${message.message_id}`;
  }

  const chatId = String(message.chat.id);

  if (chatId.startsWith("-100")) {
    return `https://t.me/c/${chatId.slice(4)}${threadPath}/${message.message_id}`;
  }

  return null;
}
