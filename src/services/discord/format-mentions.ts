export function formatDiscordMentions(
  mentionIds: string[],
  roleIds: ReadonlySet<string>,
) {
  const mentionsEveryone = mentionIds.includes("@everyone");
  const ids = mentionIds.filter((id) => id !== "@everyone");
  const roles = ids.filter((id) => roleIds.has(id));
  const users = ids.filter((id) => !roleIds.has(id));

  return {
    text: mentionIds
      .map((id) =>
        id === "@everyone"
          ? "@everyone"
          : roleIds.has(id)
            ? `<@&${id}>`
            : `<@${id}>`,
      )
      .join(" "),
    allowedMentions: {
      parse: mentionsEveryone ? (["everyone"] as const) : ([] as const),
      users,
      roles,
    },
  };
}
