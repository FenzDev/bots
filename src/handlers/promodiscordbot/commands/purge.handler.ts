import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";

import logger from "../../../lib/logger.js";
import { discordForwardedMessages } from "../../../repositories/discord_forwarded_message.repository.js";
import { promoDiscordCommands } from "../../../services/discord/command-registry.js";

export default async () => {
  promoDiscordCommands.register({
    data: new SlashCommandBuilder()
      .setName("purge")
      .setDescription("Delete the newest messages from this channel")
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addIntegerOption((option) =>
        option
          .setName("amount")
          .setDescription("Number of newest messages to delete (1-100)")
          .setMinValue(1)
          .setMaxValue(100)
          .setRequired(true),
      ),
    async execute(interaction) {
      if (!interaction.guild) {
        await interaction.reply({
          content: "This command can only be used in a server.",
          ephemeral: true,
        });
        return;
      }

      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        await interaction.reply({
          content: "You need Administrator permission to purge messages.",
          ephemeral: true,
        });
        return;
      }

      const channel = interaction.channel;

      if (!channel?.isTextBased() || !("bulkDelete" in channel)) {
        await interaction.reply({
          content: "This command can only be used in a text channel.",
          ephemeral: true,
        });
        return;
      }

      if (!interaction.appPermissions.has(PermissionFlagsBits.ManageMessages)) {
        await interaction.reply({
          content: "I need Manage Messages permission in this channel.",
          ephemeral: true,
        });
        return;
      }

      const amount = interaction.options.getInteger("amount", true);
      await interaction.deferReply({ ephemeral: true });

      const deleted = await channel.bulkDelete(amount, true);
      let forwardingRecordsDeleted = 0;

      try {
        forwardingRecordsDeleted =
          await discordForwardedMessages.deleteSentByDiscordMessageIds(
            channel.id,
            [...deleted.keys()],
          );
      } catch (error) {
        logger.error(
          { err: error, channelId: channel.id, deletedMessages: deleted.size },
          "Messages were purged, but their Discord forwarding records could not be cleaned up.",
        );
        await interaction.editReply(
          `Deleted ${deleted.size} of ${amount} requested messages, but could not clean up their forwarding records. Discord skips messages older than 14 days.`,
        );
        return;
      }

      await interaction.editReply(
        `Deleted ${deleted.size} of ${amount} requested messages and cleaned up ${forwardingRecordsDeleted} forwarding records. Discord skips messages older than 14 days.`,
      );
    },
  });
};
