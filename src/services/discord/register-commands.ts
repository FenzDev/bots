import type { Client } from "discord.js";

import { DISCORD_PROMO_GUILD_ID } from "../../config/env.js";
import { promoDiscordCommands } from "./command-registry.js";

export async function registerPromoDiscordCommands(client: Client) {
  const commandData = promoDiscordCommands
    .getAll()
    .map((command) => command.data.toJSON());

  if (DISCORD_PROMO_GUILD_ID) {
    const guild = await client.guilds.fetch(DISCORD_PROMO_GUILD_ID);
    await guild.commands.set(commandData);
    return;
  }

  if (!client.application) {
    throw new Error("Discord application is unavailable after client startup.");
  }

  await client.application.commands.set(commandData);
}
