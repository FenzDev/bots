import { Client, GatewayIntentBits, Partials } from "discord.js";
import { fileURLToPath } from "node:url";

import { DISCORD_PROMO_BOT_TOKEN, NODE_ENV } from "../../config/env.js";
import logger from "../logger.js";
import { loadHandlers } from "./handlers.js";

export const promoDiscordBot = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessageReactions],
  partials: [
    Partials.Channel,
    Partials.Message,
    Partials.Reaction,
    Partials.User,
  ],
});

export async function connectPromoDiscordBot() {
  if (NODE_ENV === 'development' && !DISCORD_PROMO_BOT_TOKEN) {
    logger.info(
      "Discord bot token is not configured; skipping Discord in development.",
    );
    return;
  }

  const handlersDirectory = fileURLToPath(
    new URL("../../handlers/promodiscordbot/", import.meta.url),
  );
  const { num, maxNum } = await loadHandlers(
    promoDiscordBot,
    handlersDirectory,
  );

  logger.info(`${num}/${maxNum} Discord handlers were loaded.`);

  await promoDiscordBot.login(DISCORD_PROMO_BOT_TOKEN);
}
