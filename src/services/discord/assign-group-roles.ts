import {
  ActionRowBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ModalSubmitInteraction,
} from "discord.js";

import logger from "../../lib/logger.js";

const GROUP_ROLES = [
  "ISIL 1",
  "ISIL 2",
  "ISIL 3",
  "ISIL 4",
  "SIQ 1",
  "SIQ 2",
  "SIQ 3",
  "SIQ 4",
];
const STUDENT_ROLE = "Student";
const FOREIGN_ROLE = "Foreign";
const NAME_INPUT_ID = "real_name";
const memberRoleAssignments = new Map<string, Promise<void>>();

function getGroup(customId: string, prefix: string): string | null {
  const match = customId.match(new RegExp(`^${prefix}(isil|siq)_([1-4])$`, "i"));
  return match ? `${match[1]} ${match[2]}`.toUpperCase() : null;
}

function enqueueMemberRoleAssignment(
  key: string,
  assign: () => Promise<void>,
): Promise<void> {
  const previous = memberRoleAssignments.get(key) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(assign);

  memberRoleAssignments.set(key, current);

  return current.finally(() => {
    if (memberRoleAssignments.get(key) === current) {
      memberRoleAssignments.delete(key);
    }
  });
}

export async function showGroupNameModal(interaction: ButtonInteraction) {
  if (!interaction.guild) {
    await interaction.reply({
      content: "Group selection can only be used in a server.",
      ephemeral: true,
    });
    return;
  }

  const group = getGroup(interaction.customId, "group_");

  if (!group || !GROUP_ROLES.includes(group)) {
    await interaction.reply({
      content: "Invalid group selection.",
      ephemeral: true,
    });
    return;
  }

  const maxNameLength = 32 - ` [${group}]`.length;
  const nameInput = new TextInputBuilder()
    .setCustomId(NAME_INPUT_ID)
    .setLabel("Your real full name")
    .setPlaceholder("Enter your first and last name")
    .setStyle(TextInputStyle.Short)
    .setMinLength(1)
    .setMaxLength(maxNameLength)
    .setRequired(true);
  const modal = new ModalBuilder()
    .setCustomId(`group_name_${group.toLowerCase().replace(" ", "_")}`)
    .setTitle(`Select ${group}`)
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(nameInput),
    );

  await interaction.showModal(modal);
}

export async function assignGroupRoles(
  interaction: ModalSubmitInteraction,
) {
  if (!interaction.guild) {
    await interaction.reply({
      content: "Group selection can only be used in a server.",
      ephemeral: true,
    });
    return;
  }

  const group = getGroup(interaction.customId, "group_name_");

  if (!group || !GROUP_ROLES.includes(group)) {
    await interaction.reply({
      content: "Invalid group selection.",
      ephemeral: true,
    });
    return;
  }

  const fullName = interaction.fields
    .getTextInputValue(NAME_INPUT_ID)
    .trim()
    .replace(/\s+/g, " ");
  const nickname = `${fullName} [${group}]`;

  if (!fullName || nickname.length > 32) {
    await interaction.reply({
      content:
        "Enter a valid full name that fits within Discord's nickname limit.",
      ephemeral: true,
    });
    return;
  }

  await interaction.deferReply({ ephemeral: true });

  const guild = interaction.guild;

  await enqueueMemberRoleAssignment(
    `${guild.id}:${interaction.user.id}`,
    async () => {
      const roles = await guild.roles.fetch();
      const groupRole = roles.find((role) => role.name === group);
      const studentRole = roles.find((role) => role.name === STUDENT_ROLE);

      if (!groupRole) {
        await interaction.editReply(
          `The "${group}" role was not found. Please contact a server administrator.`,
        );
        return;
      }

      if (!studentRole) {
        await interaction.editReply(
          `The "${STUDENT_ROLE}" role was not found. Please contact a server administrator.`,
        );
        return;
      }

      const member = await guild.members.fetch({
        user: interaction.user.id,
        force: true,
      });
      const foreignRole = roles.find((role) => role.name === FOREIGN_ROLE);
      const rolesToKeep = member.roles.cache
        .filter(
          (role) =>
            !GROUP_ROLES.includes(role.name) && role.id !== foreignRole?.id,
        )
        .map((role) => role.id);
      const roleIds = [
        ...new Set([...rolesToKeep, groupRole.id, studentRole.id]),
      ];

      const botMember = guild.members.me ?? (await guild.members.fetchMe());

      if (
        !botMember.permissions.has(PermissionFlagsBits.ManageNicknames) ||
        !member.manageable
      ) {
        await interaction.editReply(
          "I could not set your server name. Please ask an administrator to check my Manage Nicknames permission and role position.",
        );
        return;
      }

      await member.setNickname(nickname);
      await member.roles.set(roleIds);

      let dmSent = true;

      try {
        await interaction.user.send({
          content: `Welcome ${fullName}\nto the server of L3 !\nYou have been set to group ${group}\n\nIf you have made any mistake contact an Admin.`,
          allowedMentions: { parse: [] },
        });
      } catch (error) {
        dmSent = false;
        logger.warn(
          { err: error, guildId: guild.id, userId: interaction.user.id },
          "Could not DM the group-selection welcome message.",
        );
      }

      await interaction.editReply(
        `Your server name is now **${nickname}**, and you have the <@&${groupRole.id}> and <@&${studentRole.id}> roles.${
          dmSent
            ? " I sent you a welcome DM."
            : " I couldn't DM you; your DMs may be closed."
        }`,
      );
    },
  );
}
