import {
  ChannelType,
  WebhookClient,
  type NewsChannel,
  type TextChannel,
} from 'discord.js';
import type { Bot } from 'grammy';
import type { Chat, ChatFullInfo, Message } from 'grammy/types';
import { MongoServerError } from 'mongodb';

import logger from '../../lib/logger.js';
import { discordForwardWebhooks } from '../../repositories/discord_forward_webhook.repository.js';
import { encryptWebhookToken, decryptWebhookToken } from './webhook-token.js';
import { getErrorLogDetails } from './error-log-details.js';

type ForwardableChannel = TextChannel | NewsChannel;

type TelegramChatProfile = {
  displayName: string;
  avatar?: Buffer;
};

const TELEGRAM_AVATAR_MAX_BYTES = 1024 * 1024;
const pendingWebhooks = new Map<string, Promise<WebhookClient>>();

function getDisplayName(chat: Chat | ChatFullInfo): string {
  if ('title' in chat && chat.title) {
    return chat.title;
  }

  if ('first_name' in chat) {
    return [chat.first_name, chat.last_name].filter(Boolean).join(' ');
  }

  if ('username' in chat && chat.username) {
    return chat.username;
  }

  return `Telegram chat ${chat.id}`;
}

async function downloadTelegramAvatar(
  bot: Bot,
  fileId: string,
): Promise<Buffer> {
  const file = await bot.api.getFile(fileId);

  if (
    file.file_size !== undefined &&
    file.file_size > TELEGRAM_AVATAR_MAX_BYTES
  ) {
    throw new Error('Telegram chat avatar exceeds the 1 MiB upload limit.');
  }

  if (!file.file_path) {
    throw new Error(
      'Telegram did not provide a file path for the chat avatar.',
    );
  }

  const response = await fetch(
    `https://api.telegram.org/file/bot${bot.token}/${file.file_path}`,
  );

  if (!response.ok) {
    throw new Error(
      `Telegram avatar download failed with status ${response.status}.`,
    );
  }

  const avatar = Buffer.from(await response.arrayBuffer());

  if (avatar.length > TELEGRAM_AVATAR_MAX_BYTES) {
    throw new Error('Telegram chat avatar exceeds the 1 MiB upload limit.');
  }

  return avatar;
}

async function getTelegramChatProfile(
  bot: Bot,
  chat: Message['chat'],
  sourceChatId: number,
): Promise<TelegramChatProfile> {
  let displayName =
    sourceChatId === chat.id
      ? getDisplayName(chat)
      : `Telegram chat ${sourceChatId}`;
  let avatar: Buffer | undefined;

  try {
    const fullChat = await bot.api.getChat(sourceChatId);
    displayName = getDisplayName(fullChat);

    if (fullChat.photo?.small_file_id) {
      try {
        avatar = await downloadTelegramAvatar(
          bot,
          fullChat.photo.small_file_id,
        );
      } catch (err) {
        logger.warn(
          { error: getErrorLogDetails(err), chatId: sourceChatId },
          'Could not load Telegram chat avatar; creating webhook without one.',
        );
      }
    }
  } catch (err) {
    logger.warn(
      { error: getErrorLogDetails(err), chatId: sourceChatId },
      'Could not load Telegram chat profile; using the chat ID as its display name.',
    );
  }

  return {
    displayName: displayName.slice(0, 60),
    avatar,
  };
}

function createWebhookClient(webhookId: string, encryptedToken: string) {
  return new WebhookClient({
    id: webhookId,
    token: decryptWebhookToken(encryptedToken),
  });
}

async function createForwardWebhook(
  bot: Bot,
  channel: ForwardableChannel,
  sourceChat: Message['chat'],
  sourceChatId: number,
): Promise<WebhookClient> {
  const existing = await discordForwardWebhooks.find(sourceChatId, channel.id);

  if (existing) {
    return createWebhookClient(existing.webhookId, existing.encryptedToken);
  }

  const profile = await getTelegramChatProfile(bot, sourceChat, sourceChatId);
  const webhook = await channel.createWebhook({
    name: `${profile.displayName} [Forwarded]`.slice(0, 80),
    ...(profile.avatar ? { avatar: profile.avatar } : {}),
    reason: 'Forward Telegram chat messages',
  });

  if (!webhook.token) {
    await webhook.delete('Webhook token was not returned at creation.');
    throw new Error(
      'Discord did not return a token for the forwarding webhook.',
    );
  }

  const record = {
    fromChatId: sourceChatId,
    toChannelId: channel.id,
    webhookId: webhook.id,
    encryptedToken: encryptWebhookToken(webhook.token),
    createdAt: new Date(),
  };

  try {
    await discordForwardWebhooks.add(record);
    return new WebhookClient({ id: webhook.id, token: webhook.token });
  } catch (err) {
    try {
      await webhook.delete(
        'Forwarding webhook credentials could not be stored.',
      );
    } catch (deleteError) {
      logger.warn(
        {
          error: getErrorLogDetails(deleteError),
          webhookId: webhook.id,
        },
        'Could not remove an unused forwarding webhook.',
      );
    }

    if (!(err instanceof MongoServerError) || err.code !== 11000) {
      throw err;
    }

    const winner = await discordForwardWebhooks.find(sourceChatId, channel.id);

    if (!winner) {
      throw err;
    }

    return createWebhookClient(winner.webhookId, winner.encryptedToken);
  }
}

export async function getTelegramForwardWebhook(
  bot: Bot,
  channel: ForwardableChannel,
  sourceChat: Message['chat'],
  sourceChatId = sourceChat.id,
): Promise<WebhookClient> {
  const key = `${sourceChatId}:${channel.id}`;
  const pending = pendingWebhooks.get(key);

  if (pending) {
    return pending;
  }

  const creation = createForwardWebhook(bot, channel, sourceChat, sourceChatId);
  pendingWebhooks.set(key, creation);

  try {
    return await creation;
  } finally {
    pendingWebhooks.delete(key);
  }
}

export async function getExistingTelegramForwardWebhook(
  sourceChatId: number,
  toChannelId: string,
): Promise<WebhookClient | null> {
  const record = await discordForwardWebhooks.find(sourceChatId, toChannelId);

  return record
    ? createWebhookClient(record.webhookId, record.encryptedToken)
    : null;
}

export function isForwardWebhookChannel(channel: {
  type: ChannelType;
}): channel is ForwardableChannel {
  return (
    channel.type === ChannelType.GuildText ||
    channel.type === ChannelType.GuildAnnouncement
  );
}
