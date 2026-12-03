import { SlashCommandBuilder } from "discord.js";

import { promoDiscordCommands } from "../../../services/discord/command-registry.js";

export default async () => {
  promoDiscordCommands.register({
    data: new SlashCommandBuilder()
      .setName("ping")
      .setDescription("Check whether the bot is responding"),
    async execute(interaction) {
      await interaction.reply(
        `Pong! Gateway latency: ${interaction.client.ws.ping} ms.`,
      );
    },
  });
};
