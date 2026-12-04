export function formatDiscordMentions(
  mentionIds: string[],
  roleIds: ReadonlySet<string>,
) {
  const roles = mentionIds.filter((id) => roleIds.has(id));
  const users = mentionIds.filter((id) => !roleIds.has(id));

  return {
    text: mentionIds
      .map((id) => (roleIds.has(id) ? `<@&${id}>` : `<@${id}>`))
      .join(" "),
    allowedMentions: {
      parse: [] as const,
      users,
      roles,
    },
  };
}
