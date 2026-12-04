import { Bot } from "grammy";

import { TELEGRAM_SUPERADMIN_ID } from "../../../../config/env.js";
import {
  discordForwardInputSchema,
  discordForwardTracks,
} from "../../../../repositories/discord_forward.repository.js";
import { parseKeyValueInput } from "../../../../utils/parse_key_value.js";
import { replyToMessage } from "../../../../helpers/reply-to-message.js";

const SET_FORWARD_FIELDS_HELP = [
  "`fromChatId` — Telegram chat ID to listen to",
  "`fromThreadId` — Telegram topic ID, or `null` for messages outside topics",
  "`mentions` — Optional Discord user or role IDs in brackets, e.g. `[123...,456...]`",
  "`includeBareText` — `false` skips plain text without links; defaults to `true`",
  "`toChannelId` — Discord channel ID",
].join("\n");

export default async (bot: Bot) => {
  bot
    .filter((ctx) => ctx.from?.id === TELEGRAM_SUPERADMIN_ID)
    .command("setforward", async (ctx, next) => {
      const { result, error } = parseKeyValueInput(
        ctx.match,
        discordForwardInputSchema,
      );

      if (!result) {
        await replyToMessage(
          ctx,
          `${error}\nUsage: /setforward fromChatId=-1001234567890 fromThreadId=null mentions=[] includeBareText=false toChannelId=12345678901234567\n${SET_FORWARD_FIELDS_HELP}`,
          { parse_mode: "Markdown" },
        );
        return next();
      }

      await discordForwardTracks.set(result);

      await replyToMessage(
        ctx,
        `Discord forward track saved.\n\`\`\`json\n${JSON.stringify(result)}\`\`\``,
        { parse_mode: "Markdown" },
      );

      return next();
    });
};
