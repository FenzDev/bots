import { Client, GatewayIntentBits } from "discord.js";
import { fileURLToPath } from "node:url";

import { DISCORD_PROMO_BOT_TOKEN } from "../../config/env.js";
import logger from "../logger.js";
import { loadHandlers } from "./handlers.js";

export const promoDiscordBot = new Client({
  intents: [GatewayIntentBits.Guilds],
});

export async function connectPromoDiscordBot() {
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
