import { Bot } from "grammy";

import { forwardTelegramMessageToDiscord } from "../../services/discord/forward-telegram-message.js";

export default async (bot: Bot) => {
  bot.on("message", async (ctx) => {
    await forwardTelegramMessageToDiscord(bot, ctx.message);
  });

  bot.on("channel_post", async (ctx) => {
    await forwardTelegramMessageToDiscord(bot, ctx.channelPost);
  });
};
