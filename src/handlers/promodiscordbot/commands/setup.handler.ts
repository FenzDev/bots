import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";

import { promoDiscordCommands } from "../../../services/discord/command-registry.js";

export default async () => {
  promoDiscordCommands.register({
    data: new SlashCommandBuilder()
      .setName("setup")
      .setDescription("Post the group-selection panel")
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Where to post the group-selection panel")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true),
      ),
    async execute(interaction) {
      const guild = interaction.guild;

      if (!guild) {
        await interaction.reply({
          content: "This command can only be used in a server.",
          ephemeral: true,
        });
        return;
      }

      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        await interaction.reply({
          content: "You need Administrator permission to set up the panel.",
          ephemeral: true,
        });
        return;
      }

      const selectedChannel = interaction.options.getChannel("channel", true);
      const channel = await guild.channels.fetch(selectedChannel.id);

      if (!channel?.isSendable()) {
        await interaction.reply({
          content: "That channel is unavailable or cannot receive messages.",
          ephemeral: true,
        });
        return;
      }

      await interaction.deferReply({ ephemeral: true });

      const embed = new EmbedBuilder()
        .setColor(0x1565c0)
        .setDescription(
          [
            "💻 👨‍🎓 Welcome to **COMPUTER SCIENCE L3**!",
            "",
            "Official Discord server for L3 CS (SIQ + ISIL) students of Blida 1.",
            "Be modest and respectful.",
            "",
            "Official Telegram groups, news, and resources:",
            "**ISIL:** https://t.me/promo26isil",
            "**SIQ:** https://t.me/+bdsiLVO7F5YyZmRk",
            "",
            "Choose your group below, then enter your real full name.",
            "Your server name will be set to Full name [Group], and you will receive that group role and the Student role.",
          ].join("\n"),
        );
      const isilButtons = [1, 2, 3, 4].map((number) =>
        new ButtonBuilder()
          .setCustomId(`group_isil_${number}`)
          .setLabel(`ISIL ${number}`)
          .setStyle(ButtonStyle.Primary),
      );
      const siqButtons = [1, 2, 3, 4].map((number) =>
        new ButtonBuilder()
          .setCustomId(`group_siq_${number}`)
          .setLabel(`SIQ ${number}`)
          .setStyle(ButtonStyle.Secondary),
      );
      const rows = [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          isilButtons[0],
          isilButtons[1],
          siqButtons[0],
          siqButtons[1],
        ),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          isilButtons[2],
          isilButtons[3],
          siqButtons[2],
          siqButtons[3],
        ),
      ];

      await channel.send({ embeds: [embed], components: rows });
      await interaction.editReply(
        `Group selection panel posted in <#${channel.id}>.`,
      );
    },
  });
};
