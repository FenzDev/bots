import {
  AttachmentBuilder,
  type SendableChannels,
  type WebhookMessageEditOptions,
  type WebhookMessageCreateOptions,
} from "discord.js";
import type { Bot } from "grammy";
import type { Message } from "grammy/types";

import { NODE_ENV } from "../../config/env.js";
import logger from "../../lib/logger.js";
import { promoDiscordBot } from "../../lib/bots/discord.js";
import { discordForwardTracks } from "../../repositories/discord_forward.repository.js";
import { discordForwardedMessages } from "../../repositories/discord_forwarded_message.repository.js";
import { discordForwardWebhooks } from "../../repositories/discord_forward_webhook.repository.js";
import { getTelegramOriginalMessageKeys } from "./telegram-message-identity.js";
import { isBareTextTelegramMessage } from "./telegram-message-filter.js";
import { formatDiscordMentions } from "./format-mentions.js";
import { createTelegramPollEmbed } from "./telegram-poll-embed.js";
import { createDiscordPollData } from "./telegram-discord-poll.js";
import { getTelegramMessageLink } from "./telegram-message-link.js";
import {
  getExistingTelegramForwardWebhook,
  getTelegramForwardWebhook,
  isForwardWebhookChannel,
} from "./forward-webhook.js";

type TelegramMedia = {
  fileId: string;
  fileName: string;
};

const TELEGRAM_BOT_FILE_DOWNLOAD_LIMIT = 20 * 1024 * 1024;

export type ManualDiscordForwardTarget = {
  asChatId: number;
  mentions: string[];
  includeBareText: boolean;
  toChannelId: string;
};

type PreparedTelegramMessage = {
  media: TelegramMedia | null;
  mediaBuffer?: Buffer;
  mediaDownloadFailed: boolean;
  pollEmbed: ReturnType<typeof createTelegramPollEmbed>;
  discordPoll: ReturnType<typeof createDiscordPollData>;
  messageText: string;
  mediaDescription: string;
  telegramMessageLink: string | null;
};

type BuiltForwardPayload = {
  payload: WebhookMessageCreateOptions;
  mentionText: string;
  messageText: string;
};

function getTelegramMedia(message: Message): TelegramMedia | null {
  if ("photo" in message && message.photo) {
    const photo = message.photo.at(-1);
    return photo
      ? { fileId: photo.file_id, fileName: `photo-${message.message_id}.jpg` }
      : null;
  }
  if ("animation" in message && message.animation) {
    return {
      fileId: message.animation.file_id,
      fileName: `animation-${message.message_id}.mp4`,
    };
  }
  if ("audio" in message && message.audio) {
    return {
      fileId: message.audio.file_id,
      fileName: message.audio.file_name ?? `audio-${message.message_id}.mp3`,
    };
  }
  if ("document" in message && message.document) {
    return {
      fileId: message.document.file_id,
      fileName:
        message.document.file_name ?? `document-${message.message_id}`,
    };
  }
  if ("video" in message && message.video) {
    return {
      fileId: message.video.file_id,
      fileName: message.video.file_name ?? `video-${message.message_id}.mp4`,
    };
  }
  if ("video_note" in message && message.video_note) {
    return {
      fileId: message.video_note.file_id,
      fileName: `video-note-${message.message_id}.mp4`,
    };
  }
  if ("voice" in message && message.voice) {
    return {
      fileId: message.voice.file_id,
      fileName: `voice-${message.message_id}.ogg`,
    };
  }
  if ("sticker" in message && message.sticker) {
    return {
      fileId: message.sticker.file_id,
      fileName: `sticker-${message.message_id}.webp`,
    };
  }

  return null;
}

function getMessageText(message: Message): string {
  if ("text" in message && message.text) {
    return message.text;
  }
  if ("caption" in message) {
    return message.caption ?? "";
  }
  if ("poll" in message && message.poll) {
    return [
      `Telegram poll: ${message.poll.question}`,
      ...message.poll.options.map((option) => `- ${option.text}`),
      "(A direct Telegram link is unavailable for this chat.)",
    ].join("\n");
  }
  if ("location" in message && message.location) {
    return `Location: ${message.location.latitude}, ${message.location.longitude}`;
  }
  if ("venue" in message && message.venue) {
    return `Venue: ${message.venue.title}\n${message.venue.address}`;
  }
  if ("contact" in message && message.contact) {
    return `Contact: ${message.contact.first_name} ${message.contact.phone_number}`;
  }

  return "";
}

async function downloadTelegramMedia(
  bot: Bot,
  media: TelegramMedia,
): Promise<Buffer> {
  const file = await bot.api.getFile(media.fileId);

  if (
    file.file_size !== undefined &&
    file.file_size > TELEGRAM_BOT_FILE_DOWNLOAD_LIMIT
  ) {
    throw new Error(
      `Telegram Bot API download limit exceeded (${file.file_size} bytes).`,
    );
  }

  if (!file.file_path) {
    throw new Error("Telegram did not provide a file path for the message.");
  }

  const response = await fetch(
    `https://api.telegram.org/file/bot${bot.token}/${file.file_path}`,
  );

  if (!response.ok) {
    throw new Error(
      `Telegram file download failed with status ${response.status}.`,
    );
  }

  return Buffer.from(await response.arrayBuffer());
}

function isDiscordAttachmentSizeError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const errorData = error as {
    code?: unknown;
    status?: unknown;
    rawError?: { code?: unknown };
    message?: unknown;
  };
  const errorCode = errorData.code ?? errorData.rawError?.code;
  const message =
    typeof errorData.message === "string" ? errorData.message : "";

  return (
    Number(errorCode) === 40005 ||
    Number(errorData.status) === 413 ||
    /file.{0,30}(too large|exceed|limit)|request entity too large|maximum file size/i.test(
      message,
    )
  );
}

function createAttachmentFallbackContent(
  mentionText: string,
  messageText: string,
  messageLink: string | null,
  mediaDescription: string,
): string {
  const fileNotice = messageLink
    ? `[${mediaDescription} could not be attached; open it in Telegram.](${messageLink})`
    : `${mediaDescription} could not be attached, and no direct Telegram message link is available.`;
  const fixedContent = [mentionText, fileNotice].filter(Boolean).join("\n");
  const availableTextLength = Math.max(
    0,
    2000 - fixedContent.length - (messageText ? 1 : 0),
  );
  const visibleMessageText =
    messageText.length > availableTextLength && availableTextLength > 3
      ? `${messageText.slice(0, availableTextLength - 3)}...`
      : messageText.slice(0, availableTextLength);

  return [mentionText, visibleMessageText, fileNotice]
    .filter(Boolean)
    .join("\n");
}

function getMediaFallbackDescription(message: Message): string {
  if ("document" in message && message.document?.file_name) {
    const safeFileName = message.document.file_name
      .replace(/[\r\n]/g, " ")
      .replace(/[`\\]/g, "\\$&")
      .slice(0, 100);

    return `Document \`${safeFileName}\``;
  }

  return "The file";
}

async function prepareTelegramMessage(
  bot: Bot,
  message: Message,
): Promise<PreparedTelegramMessage> {
  const media = getTelegramMedia(message);
  let mediaBuffer: Buffer | undefined;
  let mediaDownloadFailed = false;

  if (media) {
    try {
      mediaBuffer = await downloadTelegramMedia(bot, media);
    } catch (err) {
      mediaDownloadFailed = true;
      logger.warn(
        { err, chatId: message.chat.id, messageId: message.message_id },
        "Could not download Telegram media; forwarding a Telegram link when available.",
      );
    }
  }

  return {
    media,
    mediaBuffer,
    mediaDownloadFailed,
    pollEmbed: createTelegramPollEmbed(message),
    discordPoll: createDiscordPollData(message),
    messageText: getMessageText(message),
    mediaDescription: getMediaFallbackDescription(message),
    telegramMessageLink: mediaDownloadFailed
      ? getTelegramMessageLink(message)
      : null,
  };
}

function createForwardPayload(
  message: Message,
  channel: SendableChannels,
  mentionIds: string[],
  prepared: PreparedTelegramMessage,
  isManual: boolean,
): BuiltForwardPayload {
  const guildRoleIds = channel.isDMBased()
    ? new Set<string>()
    : new Set(channel.guild.roles.cache.keys());
  const mentions = formatDiscordMentions(mentionIds, guildRoleIds);
  const mentionText = mentions.text;
  const files: AttachmentBuilder[] = [];
  const mediaFallbackText =
    prepared.media && prepared.mediaDownloadFailed
      ? prepared.telegramMessageLink && !isManual
        ? `[${prepared.mediaDescription} could not be attached; open it in Telegram.](${prepared.telegramMessageLink})`
        : `${prepared.mediaDescription} could not be attached, and no direct Telegram message link is available.`
      : "";
  const availableTextLength =
    2000 -
    mentionText.length -
    (mentionText ? 1 : 0) -
    mediaFallbackText.length -
    (mediaFallbackText ? 1 : 0);

  if (prepared.media && prepared.mediaBuffer) {
    files.push(
      new AttachmentBuilder(prepared.mediaBuffer, {
        name: prepared.media.fileName.replace(/[\\/\r\n]/g, "_"),
      }),
    );
  }

  const pollEmbed = isManual ? null : prepared.pollEmbed;
  const messageText =
    pollEmbed || prepared.discordPoll ? "" : prepared.messageText;
  let forwardedText = messageText;

  if (messageText.length > availableTextLength) {
    files.push(
      new AttachmentBuilder(Buffer.from(messageText), {
        name: `telegram-message-${message.message_id}.txt`,
      }),
    );
    forwardedText = "Full Telegram message text is attached.";
  }

  const content = [mentionText, forwardedText, mediaFallbackText]
    .filter(Boolean)
    .join("\n");

  return {
    payload: {
      content: content || undefined,
      embeds: pollEmbed ? [pollEmbed] : [],
      poll: prepared.discordPoll ?? undefined,
      allowedMentions: mentions.allowedMentions,
      files,
    },
    mentionText,
    messageText,
  };
}

function createForwardEditPayload(
  payload: WebhookMessageCreateOptions,
): WebhookMessageEditOptions {
  return {
    content: payload.content ?? null,
    embeds: payload.embeds,
    allowedMentions: payload.allowedMentions,
    files: payload.files,
    attachments: [],
  };
}

function getThreadId(message: Message): number | null {
  return message.is_topic_message
    ? (message.message_thread_id ?? null)
    : null;
}

export async function initializeDiscordForwarding() {
  await Promise.all([
    discordForwardTracks.ensureIndexes(),
    discordForwardedMessages.ensureIndexes(),
    discordForwardWebhooks.ensureIndexes(),
  ]);
}

export async function forwardTelegramMessageToDiscord(
  bot: Bot,
  message: Message,
  manualTarget?: ManualDiscordForwardTarget,
): Promise<boolean> {
  if (!promoDiscordBot.isReady()) {
    if (NODE_ENV === "development") {
      return false;
    }

    throw new Error("Discord promo bot is not ready to forward Telegram messages.");
  }

  if (message.from?.is_bot) {
    return false;
  }

  const matchingTracks = manualTarget
    ? [
        {
          toChannelId: manualTarget.toChannelId,
          mentions: manualTarget.mentions,
          includeBareText: manualTarget.includeBareText,
        },
      ]
    : await discordForwardTracks.findBySource(
        message.chat.id,
        getThreadId(message),
      );

  if (!matchingTracks.length) {
    return false;
  }

  const isBareText = isBareTextTelegramMessage(message);
  const tracks = matchingTracks.filter(
    (track) => track.includeBareText !== false || !isBareText,
  );

  if (!tracks.length) {
    return false;
  }

  const prepared = await prepareTelegramMessage(bot, message);

  if (
    !prepared.messageText &&
    !prepared.media &&
    !prepared.pollEmbed &&
    !prepared.discordPoll
  ) {
    return false;
  }

  const identityKeys = getTelegramOriginalMessageKeys(message);
  const sourceChatId = manualTarget?.asChatId ?? message.chat.id;
  let anySent = false;

  for (const track of tracks) {
    const key = {
      toChannelId: track.toChannelId,
      identityKeys,
    };

    const reservedAt = await discordForwardedMessages.claim(key);

    if (!reservedAt) {
      continue;
    }

    try {
      const channel = await promoDiscordBot.channels.fetch(track.toChannelId);

      if (!channel?.isSendable()) {
        throw new Error(
          `Discord channel ${track.toChannelId} is unavailable or not sendable.`,
        );
      }

      if (!isForwardWebhookChannel(channel)) {
        throw new Error(
          `Discord channel ${track.toChannelId} cannot host forwarding webhooks.`,
        );
      }

      const webhook = await getTelegramForwardWebhook(
        bot,
        channel,
        message.chat,
        sourceChatId,
      );
      const { payload, mentionText, messageText } = createForwardPayload(
        message,
        channel,
        track.mentions,
        prepared,
        manualTarget !== undefined,
      );

      let sentMessage;

      try {
        sentMessage = await webhook.send(payload);
      } catch (err) {
        if (!prepared.mediaBuffer || !isDiscordAttachmentSizeError(err)) {
          throw err;
        }

        logger.warn(
          {
            err,
            chatId: message.chat.id,
            messageId: message.message_id,
            toChannelId: track.toChannelId,
          },
          "Discord rejected the Telegram attachment size; retrying with a Telegram link.",
        );

        const fallbackContent = createAttachmentFallbackContent(
          mentionText,
          messageText,
          manualTarget ? null : getTelegramMessageLink(message),
          prepared.mediaDescription,
        );

        sentMessage = await webhook.send({
          ...payload,
          content: fallbackContent || undefined,
          files: [],
        });
      }

      await discordForwardedMessages.markSent(
        key,
        reservedAt,
        sentMessage.id,
        {
          sourceChatId,
          mentionIds: track.mentions,
          isManual: manualTarget !== undefined,
        },
      );
      anySent = true;
    } catch (err) {
      try {
        await discordForwardedMessages.release(key, reservedAt);
      } catch (releaseError) {
        logger.error(
          { err: releaseError, toChannelId: track.toChannelId },
          "Failed to release Discord forward reservation.",
        );
      }

      logger.error(
        {
          err,
          chatId: message.chat.id,
          messageId: message.message_id,
          toChannelId: track.toChannelId,
        },
        "Failed to forward Telegram message to Discord.",
      );

      if (manualTarget) {
        throw err;
      }
    }
  }

  return anySent;
}

export async function updateForwardedTelegramMessageInDiscord(
  bot: Bot,
  message: Message,
): Promise<boolean> {
  if (!promoDiscordBot.isReady()) {
    if (NODE_ENV === "development") {
      return false;
    }

    throw new Error("Discord promo bot is not ready to update Telegram forwards.");
  }

  if (message.from?.is_bot) {
    return false;
  }

  const identityKeys = getTelegramOriginalMessageKeys(message);
  const forwardedMessages =
    await discordForwardedMessages.findSent(identityKeys);

  if (forwardedMessages.length === 0) {
    return false;
  }

  const tracks = await discordForwardTracks.findBySource(
    message.chat.id,
    getThreadId(message),
  );
  const prepared = await prepareTelegramMessage(bot, message);
  let anyUpdated = false;

  for (const forwarded of forwardedMessages) {
    if (!forwarded.discordMessageId) {
      continue;
    }

    try {
      const channel = await promoDiscordBot.channels.fetch(
        forwarded.toChannelId,
      );

      if (!channel?.isSendable() || !isForwardWebhookChannel(channel)) {
        throw new Error(
          `Discord channel ${forwarded.toChannelId} is unavailable or cannot host forwarding webhooks.`,
        );
      }

      const sourceChatId = forwarded.sourceChatId ?? message.chat.id;
      const webhook = await getExistingTelegramForwardWebhook(
        sourceChatId,
        forwarded.toChannelId,
      );

      if (!webhook) {
        throw new Error(
          `No forwarding webhook is stored for Telegram chat ${sourceChatId} and Discord channel ${forwarded.toChannelId}.`,
        );
      }

      const currentTrack = tracks.find(
        (track) => track.toChannelId === forwarded.toChannelId,
      );
      const mentionIds = forwarded.mentionIds ?? currentTrack?.mentions ?? [];
      const isManual = forwarded.isManual ?? false;
      const { payload, mentionText, messageText } = createForwardPayload(
        message,
        channel,
        mentionIds,
        prepared,
        isManual,
      );
      let editPayload = createForwardEditPayload(payload);

      try {
        await webhook.editMessage(forwarded.discordMessageId, editPayload);
      } catch (err) {
        if (!prepared.mediaBuffer || !isDiscordAttachmentSizeError(err)) {
          throw err;
        }

        logger.warn(
          {
            err,
            chatId: message.chat.id,
            messageId: message.message_id,
            toChannelId: forwarded.toChannelId,
          },
          "Discord rejected the edited Telegram attachment; retrying with a Telegram link.",
        );

        editPayload = {
          ...editPayload,
          content:
            createAttachmentFallbackContent(
              mentionText,
              messageText,
              isManual ? null : getTelegramMessageLink(message),
              prepared.mediaDescription,
            ) || null,
          files: [],
          attachments: [],
        };
        await webhook.editMessage(forwarded.discordMessageId, editPayload);
      }

      if (payload.poll) {
        logger.warn(
          {
            chatId: message.chat.id,
            messageId: message.message_id,
            toChannelId: forwarded.toChannelId,
          },
          "Discord does not support editing an existing poll; only the forwarded message content was updated.",
        );
      }

      anyUpdated = true;
    } catch (err) {
      logger.error(
        {
          err,
          chatId: message.chat.id,
          messageId: message.message_id,
          toChannelId: forwarded.toChannelId,
        },
        "Failed to update edited Telegram message in Discord.",
      );
    }
  }

  return anyUpdated;
}
