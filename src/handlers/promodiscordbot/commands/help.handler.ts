import { EmbedBuilder, SlashCommandBuilder } from "discord.js";

import { promoDiscordCommands } from "../../../services/discord/command-registry.js";

export default async () => {
  promoDiscordCommands.register({
    data: new SlashCommandBuilder()
      .setName("help")
      .setDescription("Show the available bot commands"),
    async execute(interaction) {
      const commandList = promoDiscordCommands
        .getAll()
        .map(({ data }) => {
          const definition = data.toJSON();
          return `\`/${definition.name}\` — ${definition.description}`;
        })
        .join("\n");
      const embed = new EmbedBuilder()
        .setColor(0x1565c0)
        .setTitle("Bot commands")
        .setDescription(commandList);

      await interaction.reply({ embeds: [embed], ephemeral: true });
    },
  });
};
