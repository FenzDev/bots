import {
  EmbedBuilder,
  type MessageCreateOptions,
  type SendableChannels,
} from 'discord.js';

import logger from '../../lib/logger.js';
import { promoDiscordBot } from '../../lib/bots/discord.js';
import { runtimeConfig } from '../../repositories/runtime_config.repository.js';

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

const DISCORD_MESSAGE_LIMIT = 2000;
const DISCORD_EMBED_CHARACTER_LIMIT = 6000;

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

function getRoleNamesForUpdate(input: ForwardTimetableUpdateInput): string[] {
  const isWholeSection = input.groupsUpdates.some((updates) =>
    updates.some((update) => update.isWholeSection),
  );
  const roleNames = new Set<string>();

  if (isWholeSection) {
    const groupSources = [
      input.sectionDisplayShort,
      ...input.groupsUpdates.flat().map((update) => update.group),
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
  }

  for (const update of input.groupsUpdates.flat()) {
    if (update.isWholeSection) {
      continue;
    }

    const roleName = getGroupRoleName(update.group);

    if (roleName) {
      roleNames.add(roleName);
    }
  }

  return [...roleNames];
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
      `➡️ **__${escapeDiscordMarkdown(to)}__**`,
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

function splitEmbedDescription(updates: TimetableGroupUpdate[]): string[] {
  const descriptions: string[] = [];
  let current = '';

  for (const update of updates) {
    const text = formatSessionUpdate(update);

    if (current && current.length + text.length + 2 > 4096) {
      descriptions.push(current);
      current = '';
    }

    if (text.length > 4096) {
      const parts = splitMessage(text, 4096);
      if (current) {
        descriptions.push(current);
        current = '';
      }
      descriptions.push(...parts);
      continue;
    }

    current = current ? `${current}\n\n${text}` : text;
  }

  if (current) {
    descriptions.push(current);
  }

  return descriptions;
}

function createTimetableEmbeds(
  input: ForwardTimetableUpdateInput,
  sourceUrl?: string,
): EmbedBuilder[] {
  const embeds: EmbedBuilder[] = [];

  for (const updates of input.groupsUpdates) {
    if (updates.length === 0) {
      continue;
    }

    const title = `Timetable update — ${formatGroupLabel(
      updates[0],
      input.sectionDisplayShort,
    )}`;
    const descriptions = splitEmbedDescription(updates);

    descriptions.forEach((description, index) => {
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle((index === 0 ? title : `${title} (continued)`).slice(0, 256))
        .setDescription(description);

      if (sourceUrl) {
        embed.setURL(sourceUrl);
      }

      embeds.push(embed);
    });
  }

  return embeds;
}

function batchEmbeds(embeds: EmbedBuilder[]): EmbedBuilder[][] {
  const batches: EmbedBuilder[][] = [];
  let batch: EmbedBuilder[] = [];
  let characterCount = 0;

  for (const embed of embeds) {
    const embedCharacterCount =
      (embed.data.title?.length ?? 0) + (embed.data.description?.length ?? 0);

    if (
      batch.length === 10 ||
      (batch.length > 0 &&
        characterCount + embedCharacterCount > DISCORD_EMBED_CHARACTER_LIMIT)
    ) {
      batches.push(batch);
      batch = [];
      characterCount = 0;
    }

    batch.push(embed);
    characterCount += embedCharacterCount;
  }

  if (batch.length > 0 || batches.length === 0) {
    batches.push(batch);
  }

  return batches;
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
  const roleIds = roleNames
    .map((roleName) => roleIdByName.get(roleName))
    .filter((roleId): roleId is string => roleId !== undefined);
  const sourceUrl = getSourceUrl(input.text);
  const embedBatches = batchEmbeds(createTimetableEmbeds(input, sourceUrl));
  const content = [
    roleIds.map((id) => `<@&${id}>`).join(' '),
    `🚨 Timetable was updated 🚨!`,
    ` `,
    sourceUrl ? `🔗source: ${sourceUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  for (const [index, embedBatch] of embedBatches.entries()) {
    const payload: MessageCreateOptions = {
      content: index === 0 ? content : undefined,
      embeds: embedBatch,
      allowedMentions: { parse: [], roles: index === 0 ? roleIds : [] },
    };

    await channel.send(payload);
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
