import { Bot } from "grammy";

import { TELEGRAM_SUPERADMIN_ID } from "../../../../config/env.js";
import { replyToMessage } from "../../../../helpers/reply-to-message.js";
import {
  manualForwardInputSchema,
  MAX_MANUAL_FORWARD_MESSAGES,
  processManualForwardSession,
  startManualForwardSession,
  takeManualForwardSession,
} from "../../../../services/discord/manual-forward-session.js";
import { parseKeyValueInput } from "../../../../utils/parse_key_value.js";

const START_MANUAL_FORWARD_USAGE =
  "/startmanualforward asChatId=-1001234567890 mentions=[] includeBareText=false toChannelId=12345678901234567";

export default async (bot: Bot) => {
  bot
    .filter((ctx) => ctx.from?.id === TELEGRAM_SUPERADMIN_ID)
    .command("startmanualforward", async (ctx) => {
      if (ctx.chat.type !== "private") {
        await replyToMessage(
          ctx,
          "Start manual forwarding in a private chat with ChillBot.",
        );
        return;
      }

      if (!ctx.from) {
        return;
      }

      const { result, error } = parseKeyValueInput(
        ctx.match,
        manualForwardInputSchema,
      );

      if (!result) {
        await replyToMessage(
          ctx,
          `${error}\nUsage: ${START_MANUAL_FORWARD_USAGE}`,
        );
        return;
      }

      const status = startManualForwardSession(
        ctx.from.id,
        ctx.chat.id,
        result,
      );

      if (status === "processing") {
        await replyToMessage(
          ctx,
          "A manual forward batch is still processing. Wait for its completion message before starting another.",
        );
        return;
      }

      await replyToMessage(
        ctx,
        [
          status === "reset"
            ? "Previous manual-forward collection reset."
            : "Manual-forward collection started.",
          "Forward the messages to this private chat, then use /endmanualforward.",
          `Only messages from your admin account are collected; up to ${MAX_MANUAL_FORWARD_MESSAGES} messages are kept in memory.`,
        ].join("\n"),
      );
    })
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
};
