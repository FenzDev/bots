import { Events, type Client } from "discord.js";

import logger from "../../lib/logger.js";
import { registerPromoDiscordCommands } from "../../services/discord/register-commands.js";

export default async (client: Client) => {
  client.once(Events.ClientReady, async (readyClient) => {
    try {
      await registerPromoDiscordCommands(readyClient);
      logger.info(
        { user: readyClient.user.tag },
        "Discord bot is ready and commands are registered.",
      );
    } catch (err) {
      logger.error({ err }, "Failed to register Discord slash commands.");
    }
  });
};
