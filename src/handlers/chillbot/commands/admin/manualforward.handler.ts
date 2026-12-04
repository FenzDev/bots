import { Bot } from "grammy";

import { TELEGRAM_SUPERADMIN_ID } from "../../../../config/env.js";
import { replyToMessage } from "../../../../helpers/reply-to-message.js";
import {
  manualForwardInputSchema,
  MAX_MANUAL_FORWARD_MESSAGES,
  startManualForwardSession,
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
    });
};
