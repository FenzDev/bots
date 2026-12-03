import { Client } from "discord.js";
import { DISCORD_PROMO_BOT_TOKEN } from "../../config/env.js";

export const promoDiscordBot = new Client({ intents: [] });

export async function connectPromoDiscordBot() {
  await promoDiscordBot.login(DISCORD_PROMO_BOT_TOKEN);
}
