import {
  EmbedBuilder,
  type MessageCreateOptions,
  type SendableChannels,
} from 'discord.js';

import logger from '../../lib/logger.js';
import { promoDiscordBot } from '../../lib/bots/discord.js';
import { runtimeConfig } from '../../repositories/runtime_config.repository.js';
import { formatAlgiersDate } from '../../utils/formatAlgiersDate.js';

type TimetableGroupUpdate = {
  group: string;
  isWholeSection: boolean;
} & (
  | {
      type: 'modify';
      day: string;
      startTime: string;
      isAdd: boolean;
      isRemove: boolean;
      diff: { type: 'equal' | 'remove' | 'add'; text: string }[];
    }
  | {
      type: 'transfer';
      day: { from: string; to: string };
      startTime: { from: string; to: string };
      sessionTitle: string;
    }
);

type ForwardTimetableUpdateInput = {
  text: string;
  groupsUpdates: TimetableGroupUpdate[][];
  sectionDisplayShort: string;
};

const DISCORD_EMBED_DESCRIPTION_LIMIT = 4096;

function getGroupRoleName(group: string): string | null {
  const normalized = group
    .trim()
    .replace(/^#/, '')
    .toUpperCase()
    .replace(/[_-]+/g, ' ');
  const match = /^(ISIL|SIQ)\s+([1-4])$/.exec(normalized);

  return match ? `${match[1]} ${match[2]}` : null;
}

function unescapeTelegramMarkdownV2(value: string): string {
  let result = '';

  for (let index = 0; index < value.length; index++) {
    if (value[index] === '\\' && index + 1 < value.length) {
      result += value[++index];
    } else {
      result += value[index];
    }
  }

  return result;
}

function getSourceUrl(text: string): string | undefined {
  const match = /\[🔗source\]\(([^)]+)\)/i.exec(text);
  return match ? unescapeTelegramMarkdownV2(match[1]) : undefined;
}

function escapeDiscordMarkdown(value: string): string {
  const specialCharacters = new Set([
    '\\',
    '*',
    '_',
    '~',
    '`',
    '|',
    '[',
    ']',
    '(',
    ')',
  ]);

  return [...value]
    .map((character) =>
      specialCharacters.has(character) ? `\\${character}` : character,
    )
    .join('');
}

function getRoleNamesForGroupUpdate(
  input: ForwardTimetableUpdateInput,
  updates: TimetableGroupUpdate[],
): string[] {
  const roleNames = new Set<string>();
  const isWholeSection = updates.some((update) => update.isWholeSection);

  if (isWholeSection) {
    const groupSources = [
      input.sectionDisplayShort,
      ...updates.map((update) => update.group),
    ].map((value) => value.toUpperCase());
    const families = ['ISIL', 'SIQ'].filter((family) =>
      groupSources.some((value) => value.includes(family)),
    );
    if (families.length === 0) {
      logger.warn(
        { sectionDisplayShort: input.sectionDisplayShort },
        'Could not determine timetable group roles for a whole-section update.',
      );
    }

    for (const family of families) {
      for (const number of [1, 2, 3, 4]) {
        roleNames.add(`${family} ${number}`);
      }
    }
  } else {
    for (const update of updates) {
      const roleName = getGroupRoleName(update.group);

      if (roleName) {
        roleNames.add(roleName);
      }
    }
  }

  return [...roleNames];
}

function getRoleNamesForUpdate(input: ForwardTimetableUpdateInput): string[] {
  return [
    ...new Set(
      input.groupsUpdates.flatMap((updates) =>
        getRoleNamesForGroupUpdate(input, updates),
      ),
    ),
  ];
}

function formatGroupLabel(
  update: TimetableGroupUpdate,
  sectionDisplayShort: string,
): string {
  if (update.isWholeSection) {
    return `Whole section — ${sectionDisplayShort}`;
  }

  return getGroupRoleName(update.group) ?? update.group.replace(/[_-]+/g, ' ');
}

function formatSessionUpdate(update: TimetableGroupUpdate): string {
  if (update.type === 'transfer') {
    const from = `${update.day.from} ${update.startTime.from}`;
    const to = `${update.day.to} ${update.startTime.to}`;

    return [
      `~~${escapeDiscordMarkdown(from)}~~`,
      `➜ **${escapeDiscordMarkdown(to)}**`,
      escapeDiscordMarkdown(update.sessionTitle),
    ].join('\n');
  }

  const icon = update.isAdd ? '➕' : update.isRemove ? '➖' : '✏';
  const diff = update.diff
    .map((part) => {
      const text = escapeDiscordMarkdown(part.text);

      if (part.type === 'add') {
        return `**__${text}__**`;
      }
      if (part.type === 'remove') {
        return `~~${text}~~`;
      }
      return text;
    })
    .join(' ');

  return `**${escapeDiscordMarkdown(`${update.day} ${update.startTime}`)}**\n${icon} ${diff}`;
}

function splitMessage(text: string, limit: number): string[] {
  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > limit) {
    let splitAt = remaining.lastIndexOf('\n', limit - 1);

    if (splitAt <= 0) {
      splitAt = limit;
    } else {
      splitAt++;
    }

    chunks.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt);
  }

  if (remaining || chunks.length === 0) {
    chunks.push(remaining);
  }

  return chunks;
}

async function resolveGroupRoleIds(
  channel: SendableChannels,
  roleNames: Set<string>,
): Promise<Map<string, string>> {
  if (channel.isDMBased()) {
    return new Map();
  }

  try {
    const roles = await channel.guild.roles.fetch();
    const roleIds = new Map<string, string>();

    for (const roleName of roleNames) {
      const role = roles.find((item) => item.name === roleName);

      if (role) {
        roleIds.set(roleName, role.id);
      } else {
        logger.warn(
          { roleName, channelId: channel.id },
          'Could not find a Discord role for a timetable group.',
        );
      }
    }

    return roleIds;
  } catch (err) {
    logger.warn(
      { err, channelId: channel.id },
      'Could not load Discord roles for timetable mentions.',
    );
    return new Map();
  }
}

async function sendTimetableUpdate(
  channel: SendableChannels,
  input: ForwardTimetableUpdateInput,
): Promise<void> {
  const roleNames = getRoleNamesForUpdate(input);
  const requestedRoleNames = new Set(roleNames);
  const roleIdByName = await resolveGroupRoleIds(channel, requestedRoleNames);
  const sourceUrl = getSourceUrl(input.text);
  const timetableLabel = sourceUrl
    ? `[Timetable](${sourceUrl})`
    : 'Timetable';
  const timestamp = formatAlgiersDate();

  for (const updates of input.groupsUpdates) {
    if (updates.length === 0) {
      continue;
    }

    const groupRoleNames = getRoleNamesForGroupUpdate(input, updates);
    const roleIds = groupRoleNames
      .map((roleName) => roleIdByName.get(roleName))
      .filter((roleId): roleId is string => roleId !== undefined);
    const roleLabels = groupRoleNames.map((roleName) => {
      const roleId = roleIdByName.get(roleName);
      return roleId ? `<@&${roleId}>` : `@${roleName}`;
    });
    const groupLabel = formatGroupLabel(updates[0], input.sectionDisplayShort);
    const descriptionChunks = splitMessage(
      updates.map(formatSessionUpdate).join('\n\n'),
      DISCORD_EMBED_DESCRIPTION_LIMIT,
    );

    for (const [index, description] of descriptionChunks.entries()) {
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(
          `${groupLabel} timetable update${index > 0 ? ' (continued)' : ''}`.slice(
            0,
            256,
          ),
        )
        .setDescription(description);
      const roleHeader =
        roleLabels.length > 0
          ? roleLabels.join(' ')
          : `**${escapeDiscordMarkdown(groupLabel)}**`;
      const content =
        index === 0
          ? `🚨 ${roleHeader} ${timetableLabel} was updated (${timestamp})`
          : `🚨 ${roleHeader} ${timetableLabel} update continued (${timestamp})`;
      const payload: MessageCreateOptions = {
        content,
        embeds: [embed],
        allowedMentions: {
          parse: [],
          roles: index === 0 ? roleIds : [],
        },
      };

      await channel.send(payload);
    }
  }
}

export async function forwardTimetableUpdateToDiscord(
  input: ForwardTimetableUpdateInput,
): Promise<void> {
  let channelId: string | undefined;

  try {
    channelId = (await runtimeConfig.get()).discordEdtChannelId;

    if (!channelId) {
      logger.info(
        'Skipping Discord timetable forwarding because no target channel is configured.',
      );
      return;
    }

    if (!promoDiscordBot.isReady()) {
      logger.warn(
        { channelId },
        'Skipping Discord timetable forwarding because the Discord bot is not ready.',
      );
      return;
    }

    const channel = await promoDiscordBot.channels.fetch(channelId);

    if (!channel?.isSendable() || channel.isDMBased()) {
      throw new Error(
        `Discord timetable target ${channelId} is unavailable or not a guild text channel.`,
      );
    }

    await sendTimetableUpdate(channel, input);
  } catch (err) {
    logger.error(
      {
        err,
        channelId,
      },
      'Failed to forward timetable update to Discord.',
    );
  }
}
