import type { Channel } from "discord.js";
import { Bot } from "grammy";

import { TELEGRAM_SUPERADMIN_ID } from "../../../../config/env.js";
import logger from "../../../../lib/logger.js";
import { promoDiscordBot } from "../../../../lib/bots/discord.js";
import { runtimeConfig } from "../../../../repositories/runtime_config.repository.js";
import { replyToMessage } from "../../../../helpers/reply-to-message.js";

const DISCORD_CHANNEL_ID_PATTERN = /^\d{17,20}$/;

export default async (bot: Bot) => {
  bot
    .filter((ctx) => ctx.from?.id === TELEGRAM_SUPERADMIN_ID)
    .command("set_edt_discord_channel", async (ctx) => {
      const channelId = ctx.match.trim();

      if (!DISCORD_CHANNEL_ID_PATTERN.test(channelId)) {
        await replyToMessage(
          ctx,
          "Usage: /set_edt_discord_channel <Discord channel ID>",
        );
        return;
      }

      if (!promoDiscordBot.isReady()) {
        await replyToMessage(
          ctx,
          "The Discord bot is not ready; the target channel was not changed.",
        );
        return;
      }

      let channel: Channel | null;

      try {
        channel = await promoDiscordBot.channels.fetch(channelId);
      } catch (err) {
        logger.error(
          { err, channelId },
          "Could not access the Discord timetable target channel.",
        );
        await replyToMessage(
          ctx,
          "Could not access that Discord channel; the target was not changed.",
        );
        return;
      }

      if (!channel?.isSendable() || channel.isDMBased()) {
        await replyToMessage(
          ctx,
          "That Discord channel is unavailable or cannot receive messages.",
        );
        return;
      }

      try {
        await runtimeConfig.get();
        await runtimeConfig.update({ discordEdtChannelId: channel.id });
      } catch (err) {
        logger.error(
          { err, channelId },
          "Failed to save the Discord timetable target channel.",
        );
        await replyToMessage(
          ctx,
          "Could not save the Discord channel setting.",
        );
        return;
      }

      await replyToMessage(
        ctx,
        `Timetable Discord channel set to ${channel.id}.`,
      );
    });
};
