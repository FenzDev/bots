import { Bot } from "grammy";

import {
  forwardTelegramMessageToDiscord,
  updateForwardedTelegramMessageInDiscord,
} from "../../services/discord/forward-telegram-message.js";

export default async (bot: Bot) => {
  bot.on("message", async (ctx) => {
    await forwardTelegramMessageToDiscord(bot, ctx.message);
  });

  bot.on("channel_post", async (ctx) => {
    await forwardTelegramMessageToDiscord(bot, ctx.channelPost);
  });

  bot.on("edited_message", async (ctx) => {
    await updateForwardedTelegramMessageInDiscord(bot, ctx.editedMessage);
  });

  bot.on("edited_channel_post", async (ctx) => {
    await updateForwardedTelegramMessageInDiscord(bot, ctx.editedChannelPost);
  });
};
