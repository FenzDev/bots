import { z } from "zod";
import type { Bot } from "grammy";
import type { Message } from "grammy/types";

import { TELEGRAM_SUPERADMIN_ID } from "../../config/env.js";
import { replyToMessage } from "../../helpers/reply-to-message.js";
import {
  discordForwardMentionsSchema,
  discordIdSchema,
} from "../../repositories/discord_forward.repository.js";
import logger from "../../lib/logger.js";
import { isBareTextTelegramMessage } from "./telegram-message-filter.js";
import {
  forwardTelegramMediaGroupToDiscord,
  forwardTelegramMessageToDiscord,
} from "./forward-telegram-message.js";

export const manualForwardInputSchema = z
  .object({
    asChatId: z.coerce.number().int().safe(),
    mentions: discordForwardMentionsSchema,
    includeBareText: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),
    toChannelId: discordIdSchema,
  })
  .strict();

export type ManualForwardInput = z.infer<typeof manualForwardInputSchema>;

export const MAX_MANUAL_FORWARD_MESSAGES = 2000;

type ManualForwardSession = {
  adminId: number;
  chatId: number;
  config: ManualForwardInput;
  messages: Message[];
  limitNotified: boolean;
};

let activeSession: ManualForwardSession | null = null;
let isProcessing = false;

export function startManualForwardSession(
  adminId: number,
  chatId: number,
  config: ManualForwardInput,
): "started" | "reset" | "processing" {
  if (isProcessing) {
    return "processing";
  }

  const result = activeSession ? "reset" : "started";
  activeSession = {
    adminId,
    chatId,
    config,
    messages: [],
    limitNotified: false,
  };

  return result;
}

export function captureManualForwardMessage(message: Message): {
  active: boolean;
  notifyLimit: boolean;
} {
  if (
    !activeSession ||
    message.from?.id !== activeSession.adminId ||
    message.chat.id !== activeSession.chatId
  ) {
    return { active: false, notifyLimit: false };
  }

  const isCommand = message.entities?.some(
    (entity) => entity.offset === 0 && entity.type === "bot_command",
  );

  if (isCommand) {
    return { active: true, notifyLimit: false };
  }

  if (
    !activeSession.config.includeBareText &&
    isBareTextTelegramMessage(message)
  ) {
    return { active: true, notifyLimit: false };
  }

  if (activeSession.messages.length >= MAX_MANUAL_FORWARD_MESSAGES) {
    const notifyLimit = !activeSession.limitNotified;
    activeSession.limitNotified = true;
    return { active: true, notifyLimit };
  }

  activeSession.messages.push(message);
  return { active: true, notifyLimit: false };
}

export function registerManualForwardHandlers(bot: Bot) {
  bot
    .filter((ctx) => ctx.from?.id === TELEGRAM_SUPERADMIN_ID)
    .command("endmanualforward", async (ctx) => {
      if (ctx.chat.type !== "private") {
        await replyToMessage(
          ctx,
          "End manual forwarding in the same private chat where it was started.",
        );
        return;
      }

      if (!ctx.from) {
        return;
      }

      const session = takeManualForwardSession(ctx.from.id, ctx.chat.id);

      if (!session) {
        await replyToMessage(
          ctx,
          "No active manual-forward collection was found in this private chat.",
        );
        return;
      }

      try {
        await replyToMessage(
          ctx,
          `Processing ${session.messages.length} messages sequentially. You can continue using ChillBot; I will send a summary when finished.`,
        );
      } finally {
        void processManualForwardSession(bot, session);
      }
    });

  bot.on("message", async (ctx, next) => {
    const hasCommandEntity = ctx.message.entities?.some(
      (entity) => entity.offset === 0 && entity.type === "bot_command",
    );
    const hasCommandText =
      typeof ctx.message.text === "string" &&
      /^\/[a-zA-Z0-9_]+(?:@[a-zA-Z0-9_]+)?(?:\s|$)/.test(ctx.message.text);

    if (hasCommandEntity || hasCommandText) {
      return next();
    }

    const capture = captureManualForwardMessage(ctx.message);

    if (!capture.active) {
      return next();
    }

    if (capture.notifyLimit) {
      await bot.api.sendMessage(
        ctx.chat.id,
        `Manual-forward buffer is full at ${MAX_MANUAL_FORWARD_MESSAGES} messages. End this batch and start another for the rest.`,
      );
    }
  });
}

export function takeManualForwardSession(
  adminId: number,
  chatId: number,
): ManualForwardSession | null {
  if (
    isProcessing ||
    !activeSession ||
    activeSession.adminId !== adminId ||
    activeSession.chatId !== chatId
  ) {
    return null;
  }

  const session = activeSession;
  activeSession = null;
  isProcessing = true;
  return session;
}

export async function processManualForwardSession(
  bot: Bot,
  session: ManualForwardSession,
) {
  let forwarded = 0;
  let failed = 0;
  let skipped = 0;

  try {
    const processedMediaGroups = new Set<string>();

    for (const message of session.messages) {
      const mediaGroupId = message.media_group_id;

      if (mediaGroupId && processedMediaGroups.has(mediaGroupId)) {
        continue;
      }

      const groupMessages = mediaGroupId
        ? session.messages.filter(
            (item) => item.media_group_id === mediaGroupId,
          )
        : [message];

      if (mediaGroupId) {
        processedMediaGroups.add(mediaGroupId);
      }

      try {
        const wasForwarded = mediaGroupId
          ? await forwardTelegramMediaGroupToDiscord(
              bot,
              groupMessages,
              session.config,
            )
          : await forwardTelegramMessageToDiscord(
              bot,
              message,
              session.config,
            );

        if (wasForwarded) {
          forwarded += groupMessages.length;
        } else {
          skipped += groupMessages.length;
        }
      } catch (err) {
        failed += groupMessages.length;
        logger.error(
          {
            err,
            asChatId: session.config.asChatId,
            messageId: message.message_id,
            toChannelId: session.config.toChannelId,
          },
          "Manual Telegram-to-Discord forward failed.",
        );
      }
    }

    await bot.api.sendMessage(
      session.chatId,
      [
        "Manual forwarding finished.",
        `Forwarded: ${forwarded}`,
        `Skipped: ${skipped}`,
        `Failed: ${failed}`,
      ].join("\n"),
    );
  } catch (err) {
    logger.error(
      {
        err,
        asChatId: session.config.asChatId,
        toChannelId: session.config.toChannelId,
      },
      "Manual forwarding session could not be completed.",
    );
  } finally {
    isProcessing = false;
  }
}
