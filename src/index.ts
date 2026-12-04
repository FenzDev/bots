import express from "express";
import {
  NODE_ENV,
  PORT,
  TELEGRAM_WEBHOOK_SECRET,
  WEB_URL,
} from "./config/env.js";
import logger from "./lib/logger.js";
import "./utils/error.js";
import { handleBots, forEachBot } from "./lib/bots/index.js";
import { Bot, webhookCallback } from "grammy";
import { connectDatabase } from "./lib/mongodb.js";
import { handleSchedules } from "./lib/cron-schedules.js";
import { verifyWebhookSecret } from "./services/server/verifyWebhookSecret.js";
import { connectPromoDiscordBot } from "./lib/bots/discord.js";
import { initializeDiscordForwarding } from "./services/discord/forward-telegram-message.js";

const ALLOWED_UPDATES = [
  "message",
  "edited_message",
  "message_reaction",
  "poll",
  "poll_answer",
  "chat_member",
  "callback_query",
  "channel_post",
  "edited_channel_post",
] as const;

async function runServer() {
  const app = express();

  app.use(express.json())

  // Healthcheck
  app.get("/", (_, res) => {
    res.send("Bot is alive!");
  });

  // Register webhook routes
  await forEachBot(async (bot, botName) => {
    const webhookPath = `/webhook/${botName}`;

    app.use(
      webhookPath,
      verifyWebhookSecret(),
      webhookCallback(bot, "express"),
    );
  });

  // Start HTTP server first
  const server = app.listen(PORT, () => {
    logger.info(`Server is running on port ${PORT}`);
  });

  // Configure Telegram webhooks after server is listening
  try {
    await forEachBot(async (bot, botName) => {
      const webhookUrl = `${WEB_URL}/webhook/${botName}`;

      await bot.api.setWebhook(webhookUrl, {
        secret_token: TELEGRAM_WEBHOOK_SECRET,
        allowed_updates: ALLOWED_UPDATES,
      });

      // logger.info(
      //   {
      //     botName,
      //     webhookUrl,
      //   },
      //   "Telegram webhook configured",
      // );
    });
  } catch (err) {
    logger.error(err, "Failed to configure Telegram webhooks");
  }

  // Optional self-ping
  setInterval(
    async () => {
      try {
        await fetch(WEB_URL);
      } catch (err) {
        logger.error(err, "Self-Ping failed");
      }
    },
    10 * 60 * 1000,
  );

  return server;
}

async function runLongPolling() {
  logger.info("Starting development bot polling.");

  const uniqueTokens = new Set<string>();
  const starts: Promise<void>[] = [];

  await forEachBot((bot) => {
    if (uniqueTokens.has(bot.token)) {
      return;
    }

    uniqueTokens.add(bot.token);
    starts.push(
      bot.start({
        allowed_updates: ALLOWED_UPDATES,
      }),
    );
  });

  await Promise.all(starts);
}

function handleError(bot: Bot, err: unknown) {
  logger.error({ err, bot }, "Bot error");
}

function handleConfig(bot: Bot) {
  bot.catch((err) => handleError(bot, err));

  bot.api.config.use(async (prev, method, payload, signal) => {
    logger.trace({ method, payload }, "Telegram request");

    const result = await prev(method, payload, signal);

    logger.trace({ method, result }, "Telegram response");

    return result;
  });
}

logger.info("----------------------------");
logger.info("  Fenz Study Helper Bots !  ");
logger.info("----------------------------");
logger.info(`> ${NODE_ENV.toUpperCase()}`);

await connectDatabase();
await initializeDiscordForwarding();
await handleBots(handleConfig);
if (NODE_ENV !== "test") {
  await connectPromoDiscordBot();
}
await handleSchedules();

if (NODE_ENV === "production") {
  await runServer();
} else if (NODE_ENV === "development") {
  await runLongPolling();
} else if (NODE_ENV === "test") {
  process.exit(0);
}
