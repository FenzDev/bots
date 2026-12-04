import type { ButtonInteraction } from "discord.js";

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
const memberRoleAssignments = new Map<string, Promise<void>>();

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

export async function assignGroupRoles(interaction: ButtonInteraction) {
  if (!interaction.guild) {
    await interaction.reply({
      content: "Group selection can only be used in a server.",
      ephemeral: true,
    });
    return;
  }

  await interaction.deferReply({ ephemeral: true });

  const group = interaction.customId
    .replace("group_", "")
    .replace("_", " ")
    .toUpperCase();

  if (!GROUP_ROLES.includes(group)) {
    await interaction.editReply("Invalid group selection.");
    return;
  }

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

      await member.roles.set(roleIds);
      await interaction.editReply(
        `You now have the <@&${groupRole.id}> and <@&${studentRole.id}> roles.`,
      );
    },
  );
}
