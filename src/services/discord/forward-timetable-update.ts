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
  groupsUpdates: TimetableGroupUpdate[][],
): Promise<string[]> {
  if (channel.isDMBased()) {
    return [];
  }

  const roleNames = new Set(
    groupsUpdates
      .flat()
      .map((update) => getGroupRoleName(update.group))
      .filter((name): name is string => name !== null),
  );

  if (roleNames.size === 0) {
    return [];
  }

  try {
    const roles = await channel.guild.roles.fetch();
    const roleIds: string[] = [];

    for (const roleName of roleNames) {
      const role = roles.find((item) => item.name === roleName);

      if (role) {
        roleIds.push(role.id);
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
    return [];
  }
}

async function sendTimetableUpdate(
  bot: Bot,
  channel: SendableChannels,
  input: ForwardTimetableUpdateInput,
): Promise<void> {
  const isWholeSection = input.groupsUpdates.some((updates) =>
    updates.some((update) => update.isWholeSection),
  );
  const roleIds = isWholeSection
    ? []
    : await resolveGroupRoleIds(channel, input.groupsUpdates);
  const mentionText = isWholeSection
    ? "@everyone"
    : roleIds.map((id) => `<@&${id}>`).join(" ");
  const firstTextLimit =
    DISCORD_MESSAGE_LIMIT -
    mentionText.length -
    (mentionText ? 1 : 0);
  const chunks = splitMessage(input.text, firstTextLimit);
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

  const allowedMentions: MessageCreateOptions["allowedMentions"] = {
    parse: isWholeSection ? ["everyone"] : [],
    roles: roleIds,
  };
  const firstMessage: MessageCreateOptions = {
    content: [mentionText, chunks[0]].filter(Boolean).join("\n"),
    allowedMentions,
    files: pdfBuffer && input.pdf
      ? [
          new AttachmentBuilder(pdfBuffer, {
            name: input.pdf.fileName.replace(/[\\/\r\n]/g, "_"),
          }),
        ]
      : [],
  };

  try {
    await channel.send(firstMessage);
  } catch (err) {
    if (!pdfBuffer || !isAttachmentLimitError(err)) {
      throw err;
    }

    logger.warn(
      { err, fileName: input.pdf?.fileName, channelId: channel.id },
      "Discord rejected the timetable PDF size; retrying the message without the file.",
    );
    await channel.send({ ...firstMessage, files: [] });
  }

  for (const chunk of chunks.slice(1)) {
    await channel.send({
      content: chunk,
      allowedMentions: { parse: [] },
    });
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
