import { EmbedBuilder, SlashCommandBuilder } from "discord.js";

import { promoDiscordCommands } from "../../../services/discord/command-registry.js";

export default async () => {
  promoDiscordCommands.register({
    data: new SlashCommandBuilder()
      .setName("userinfo")
      .setDescription("Show account and server-role information")
      .addUserOption((option) =>
        option
          .setName("user")
          .setDescription("User to look up (defaults to you)")
          .setRequired(false),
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

      await interaction.deferReply({ ephemeral: true });

      const user = interaction.options.getUser("user") ?? interaction.user;
      const member = await guild.members.fetch(user.id);
      const roles = member.roles.cache
        .filter((role) => role.id !== guild.id)
        .map((role) => `<@&${role.id}>`);
      const visibleRoles = roles.slice(0, 20);
      const roleList =
        visibleRoles.length > 0
          ? `${visibleRoles.join(", ")}${
              roles.length > visibleRoles.length
                ? `, and ${roles.length - visibleRoles.length} more`
                : ""
            }`
          : "No roles";
      const embed = new EmbedBuilder()
        .setColor(member.displayColor || 0x1565c0)
        .setTitle(user.tag)
        .setThumbnail(user.displayAvatarURL())
        .addFields(
          { name: "User ID", value: user.id, inline: true },
          {
            name: "Account created",
            value: `<t:${Math.floor(user.createdTimestamp / 1000)}:D>`,
            inline: true,
          },
          {
            name: "Joined server",
            value: member.joinedTimestamp
              ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>`
              : "Unknown",
            inline: true,
          },
          { name: "Roles", value: roleList },
        );

      await interaction.editReply({ embeds: [embed] });
    },
  });
};
