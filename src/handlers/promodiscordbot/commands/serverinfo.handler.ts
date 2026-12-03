import { EmbedBuilder, SlashCommandBuilder } from "discord.js";

import { promoDiscordCommands } from "../../../services/discord/command-registry.js";

export default async () => {
  promoDiscordCommands.register({
    data: new SlashCommandBuilder()
      .setName("serverinfo")
      .setDescription("Show basic information about this server"),
    async execute(interaction) {
      const guild = interaction.guild;

      if (!guild) {
        await interaction.reply({
          content: "This command can only be used in a server.",
          ephemeral: true,
        });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(0x1565c0)
        .setTitle(guild.name)
        .addFields(
          { name: "Server ID", value: guild.id, inline: true },
          { name: "Members", value: String(guild.memberCount), inline: true },
          {
            name: "Created",
            value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`,
            inline: true,
          },
        );
      const iconUrl = guild.iconURL();

      if (iconUrl) {
        embed.setThumbnail(iconUrl);
      }

      await interaction.reply({ embeds: [embed], ephemeral: true });
    },
  });
};
