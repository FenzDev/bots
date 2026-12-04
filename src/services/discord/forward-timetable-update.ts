import {
  AttachmentBuilder,
  type MessageCreateOptions,
  type SendableChannels,
} from "discord.js";
import type { Bot } from "grammy";

import logger from "../../lib/logger.js";
import { promoDiscordBot } from "../../lib/bots/discord.js";
import { runtimeConfig } from "../../repositories/runtime_config.repository.js";

type TimetableGroupUpdate = {
  group: string;
  isWholeSection: boolean;
};

type TimetablePdf = {
  fileId: string;
  fileName: string;
};

type ForwardTimetableUpdateInput = {
  text: string;
  groupsUpdates: TimetableGroupUpdate[][];
  sectionDisplayShort: string;
  pdf?: TimetablePdf;
};

const TELEGRAM_BOT_FILE_DOWNLOAD_LIMIT = 20 * 1024 * 1024;
const DISCORD_MESSAGE_LIMIT = 2000;

function getGroupRoleName(group: string): string | null {
  const normalized = group
    .trim()
    .replace(/^#/, "")
    .toUpperCase()
    .replace(/[_-]+/g, " ");
  const match = /^(ISIL|SIQ)\s+([1-4])$/.exec(normalized);

  return match ? `${match[1]} ${match[2]}` : null;
}

function escapeTelegramMarkdownV2(value: string): string {
  const specialCharacters = new Set([
    "_",
    "*",
    "[",
    "]",
    "(",
    ")",
    "~",
    "`",
    ">",
    "#",
    "+",
    "-",
    "=",
    "|",
    "{",
    "}",
    ".",
    "!",
    "\\",
  ]);

  return [...value]
    .map((character) =>
      specialCharacters.has(character) ? `\\${character}` : character,
    )
    .join("");
}

function unescapeTelegramMarkdownV2(value: string): string {
  let result = "";

  for (let index = 0; index < value.length; index++) {
    if (value[index] === "\\" && index + 1 < value.length) {
      result += value[++index];
    } else {
      result += value[index];
    }
  }

  return result;
}

function formatTelegramMarkdownForDiscord(text: string): string {
  const links: string[] = [];
  const protectedText = text.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_match, label: string, url: string) => {
      const index = links.push(
        `${unescapeTelegramMarkdownV2(label)}: ${unescapeTelegramMarkdownV2(url)}`,
      ) - 1;

      return `\u0000${index}\u0000`;
    },
  );
  let formattedText = "";

  for (let index = 0; index < protectedText.length; index++) {
    const character = protectedText[index];

    if (character === "\\" && index + 1 < protectedText.length) {
      formattedText += `${character}${protectedText[++index]}`;
    } else if (character === "*" || character === "~") {
      formattedText += `${character}${character}`;
    } else {
      formattedText += character;
    }
  }

  return formattedText.replace(/\u0000(\d+)\u0000/g, (_match, index: string) =>
    links[Number(index)] ?? "",
  );
}

function getRoleNamesForUpdate(
  input: ForwardTimetableUpdateInput,
): Map<string, string[]> {
  const isWholeSection = input.groupsUpdates.some((updates) =>
    updates.some((update) => update.isWholeSection),
  );
  const tags = new Map<string, string[]>();

  if (isWholeSection) {
    const groupSources = [
      input.sectionDisplayShort,
      ...input.groupsUpdates.flat().map((update) => update.group),
    ].map((value) => value.toUpperCase());
    const families = ["ISIL", "SIQ"].filter((family) =>
      groupSources.some((value) => value.includes(family)),
    );
    const wholeSectionRoleNames = families.flatMap((family) =>
      [1, 2, 3, 4].map((number) => `${family} ${number}`),
    );

    if (wholeSectionRoleNames.length === 0) {
      logger.warn(
        { sectionDisplayShort: input.sectionDisplayShort },
        "Could not determine timetable group roles for a whole-section update.",
      );
    } else {
      const sectionTag = `#${input.sectionDisplayShort
        .trim()
        .toLowerCase()
        .replaceAll(" ", "_")}`;
      tags.set(sectionTag, wholeSectionRoleNames);
    }
  }

  for (const update of input.groupsUpdates.flat()) {
    if (update.isWholeSection) {
      continue;
    }

    const roleName = getGroupRoleName(update.group);

    if (roleName) {
      tags.set(`#${update.group}`, [roleName]);
    }
  }

  return tags;
}

function splitMessage(text: string, limit: number): string[] {
  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > limit) {
    let splitAt = remaining.lastIndexOf("\n", limit - 1);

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

function getDiscordErrorCode(error: unknown): number | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }

  const data = error as {
    code?: unknown;
    rawError?: { code?: unknown };
  };
  const code = data.code ?? data.rawError?.code;
  const parsedCode = Number(code);

  return Number.isFinite(parsedCode) ? parsedCode : undefined;
}

function isAttachmentLimitError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const data = error as {
    status?: unknown;
    message?: unknown;
  };
  const message = typeof data.message === "string" ? data.message : "";

  return (
    getDiscordErrorCode(error) === 40005 ||
    Number(data.status) === 413 ||
    /file.{0,30}(too large|exceed|limit)|request entity too large|maximum file size/i.test(
      message,
    )
  );
}

async function downloadTimetablePdf(
  bot: Bot,
  fileId: string,
): Promise<Buffer> {
  const file = await bot.api.getFile(fileId);

  if (
    file.file_size !== undefined &&
    file.file_size > TELEGRAM_BOT_FILE_DOWNLOAD_LIMIT
  ) {
    throw new Error(
      `Telegram Bot API download limit exceeded (${file.file_size} bytes).`,
    );
  }

  if (!file.file_path) {
    throw new Error("Telegram did not provide a file path for the timetable PDF.");
  }

  const response = await fetch(
    `https://api.telegram.org/file/bot${bot.token}/${file.file_path}`,
  );

  if (!response.ok) {
    throw new Error(
      `Telegram timetable PDF download failed with status ${response.status}.`,
    );
  }

  const buffer = Buffer.from(await response.arrayBuffer());

  if (buffer.length > TELEGRAM_BOT_FILE_DOWNLOAD_LIMIT) {
    throw new Error(
      `Telegram timetable PDF exceeds the ${TELEGRAM_BOT_FILE_DOWNLOAD_LIMIT} byte download limit.`,
    );
  }

  return buffer;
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
          "Could not find a Discord role for a timetable group.",
        );
      }
    }

    return roleIds;
  } catch (err) {
    logger.warn(
      { err, channelId: channel.id },
      "Could not load Discord roles for timetable mentions.",
    );
    return new Map();
  }
}

async function sendTimetableUpdate(
  bot: Bot,
  channel: SendableChannels,
  input: ForwardTimetableUpdateInput,
): Promise<void> {
  const tags = getRoleNamesForUpdate(input);
  const requestedRoleNames = new Set([...tags.values()].flat());
  const roleIdByName = await resolveGroupRoleIds(channel, requestedRoleNames);
  let discordText = input.text;
  const roleIds = new Set<string>();

  for (const [tag, roleNames] of tags) {
    const resolvedIds = roleNames
      .map((roleName) => roleIdByName.get(roleName))
      .filter((roleId): roleId is string => roleId !== undefined);

    if (resolvedIds.length === 0) {
      continue;
    }

    resolvedIds.forEach((roleId) => roleIds.add(roleId));
    discordText = discordText.replaceAll(
      escapeTelegramMarkdownV2(tag),
      resolvedIds.map((roleId) => `<@&${roleId}>`).join(" "),
    );
  }

  discordText = formatTelegramMarkdownForDiscord(discordText);
  const chunks = splitMessage(discordText, DISCORD_MESSAGE_LIMIT);
  let pdfBuffer: Buffer | undefined;

  if (input.pdf) {
    try {
      pdfBuffer = await downloadTimetablePdf(bot, input.pdf.fileId);
    } catch (err) {
      logger.warn(
        { err, fileName: input.pdf.fileName },
        "Could not download timetable PDF for Discord; forwarding the text only.",
      );
    }
  }

  const alreadyMentioned = new Set<string>();

  for (const [index, chunk] of chunks.entries()) {
    const allowedRoleIds = [...roleIds].filter((roleId) => {
      if (!chunk.includes(`<@&${roleId}>`) || alreadyMentioned.has(roleId)) {
        return false;
      }

      alreadyMentioned.add(roleId);
      return true;
    });
    const payload: MessageCreateOptions = {
      content: chunk,
      allowedMentions: { parse: [], roles: allowedRoleIds },
      files:
        index === 0 && pdfBuffer && input.pdf
          ? [
              new AttachmentBuilder(pdfBuffer, {
                name: input.pdf.fileName.replace(/[\\/\r\n]/g, "_"),
              }),
            ]
          : [],
    };

    try {
      await channel.send(payload);
    } catch (err) {
      if (
        index !== 0 ||
        !pdfBuffer ||
        !isAttachmentLimitError(err)
      ) {
        throw err;
      }

      logger.warn(
        { err, fileName: input.pdf?.fileName, channelId: channel.id },
        "Discord rejected the timetable PDF size; retrying the message without the file.",
      );
      await channel.send({ ...payload, files: [] });
    }
  }
}

export async function forwardTimetableUpdateToDiscord(
  bot: Bot,
  input: ForwardTimetableUpdateInput,
): Promise<void> {
  let channelId: string | undefined;

  try {
    channelId = (await runtimeConfig.get()).discordEdtChannelId;

    if (!channelId) {
      logger.info(
        "Skipping Discord timetable forwarding because no target channel is configured.",
      );
      return;
    }

    if (!promoDiscordBot.isReady()) {
      logger.warn(
        { channelId },
        "Skipping Discord timetable forwarding because the Discord bot is not ready.",
      );
      return;
    }

    const channel = await promoDiscordBot.channels.fetch(channelId);

    if (!channel?.isSendable() || channel.isDMBased()) {
      throw new Error(
        `Discord timetable target ${channelId} is unavailable or not a guild text channel.`,
      );
    }

    await sendTimetableUpdate(bot, channel, input);
  } catch (err) {
    logger.error(
      {
        err,
        channelId,
      },
      "Failed to forward timetable update to Discord.",
    );
  }
}
