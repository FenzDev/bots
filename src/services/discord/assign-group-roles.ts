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

  const member = await guild.members.fetch(interaction.user.id);
  const previousGroupRoles = member.roles.cache.filter(
    (role) => GROUP_ROLES.includes(role.name) && role.id !== groupRole.id,
  );
  const foreignRole = roles.find((role) => role.name === FOREIGN_ROLE);
  const rolesToRemove = [...previousGroupRoles.values()];

  if (foreignRole && member.roles.cache.has(foreignRole.id)) {
    rolesToRemove.push(foreignRole);
  }

  await member.roles.add([groupRole, studentRole]);

  if (rolesToRemove.length > 0) {
    await member.roles.remove(rolesToRemove);
  }

  await interaction.editReply(
    `You now have the <@&${groupRole.id}> and <@&${studentRole.id}> roles.`,
  );
}
