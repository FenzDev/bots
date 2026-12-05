import { Events, type Client } from "discord.js";

import logger from "../../lib/logger.js";
import {
  assignGroupRoles,
  showGroupNameModal,
} from "../../services/discord/assign-group-roles.js";
import { promoDiscordCommands } from "../../services/discord/command-registry.js";

export default async (client: Client) => {
  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isButton() && interaction.customId.startsWith("group_")) {
        await showGroupNameModal(interaction);
        return;
      }

      if (
        interaction.isModalSubmit() &&
        interaction.customId.startsWith("group_name_")
      ) {
        await assignGroupRoles(interaction);
        return;
      }

      if (!interaction.isChatInputCommand()) {
        return;
      }

      const command = promoDiscordCommands.find(interaction.commandName);

      if (!command) {
        await interaction.reply({
          content: "That command is not available.",
          ephemeral: true,
        });
        return;
      }

      await command.execute(interaction);
    } catch (err) {
      logger.error(
        { err, interactionId: interaction.id },
        "Failed to handle Discord interaction.",
      );

      if (!interaction.isRepliable()) {
        return;
      }

      const response = {
        content: "The interaction failed. Please try again or contact an administrator.",
        ephemeral: true,
      };

      if (interaction.deferred) {
        await interaction.editReply(response);
      } else if (interaction.replied) {
        await interaction.followUp(response);
      } else {
        await interaction.reply(response);
      }
    }
  });
};
