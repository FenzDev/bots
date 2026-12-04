import { EmbedBuilder } from "discord.js";
import type { Message } from "grammy/types";

import { getTelegramMessageLink } from "./telegram-message-link.js";

export function createTelegramPollEmbed(message: Message): EmbedBuilder | null {
  if (!("poll" in message) || !message.poll) {
    return null;
  }

  const messageLink = getTelegramMessageLink(message);

  if (!messageLink) {
    return null;
  }

  return new EmbedBuilder()
    .setTitle((`📊 ${message.poll.question}`).slice(0, 256))
    .setURL(messageLink)
    .setDescription(`[Open Telegram poll](${messageLink})`);
}
