import z from "zod";
import logger from "../lib/logger.js";
import { configDotenv } from "dotenv";
import { cronSchema, telegramTargetSchema } from "./schemas.js";

configDotenv({ quiet: true });

const emptyEnvValueToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]),

  PORT: z.coerce.number().default(3000),
  WEB_URL: z.url(),

  TELEGRAM_CHILLBOT_TOKEN: z.string().nonempty(),
  TELEGRAM_GUARDBOT_TOKEN: z.string().nonempty(),
  TELEGRAM_RESOURCESBOT_TOKEN: z.string().nonempty(),
  TELEGRAM_TIMETABLEBOT_TOKEN: z.string().nonempty(),
  DISCORD_PROMO_BOT_TOKEN: z.preprocess(
    emptyEnvValueToUndefined,
    z.string().trim().min(1).optional(),
  ),
  DISCORD_WEBHOOK_ENCRYPTION_KEY: z.preprocess(
    emptyEnvValueToUndefined,
    z.string().regex(/^[\da-fA-F]{64}$/).optional(),
  ),
  DISCORD_PROMO_GUILD_ID: z.preprocess(
    emptyEnvValueToUndefined,
    z.string().regex(/^\d{17,20}$/).optional(),
  ),
  TELEGRAM_CHILLBOT_USERNAME: z.string().nonempty(),
  TELEGRAM_GUARDBOT_USERNAME: z.string().nonempty(),
  TELEGRAM_RESOURCESBOT_USERNAME: z.string().nonempty(),
  TELEGRAM_TIMETABLEBOT_USERNAME: z.string().nonempty(),
  TELEGRAM_WEBHOOK_SECRET: z.string().nonempty(),
  TELEGRAM_SUPERADMIN_ID: z.coerce.number(),
  TELEGRAM_SUPERADMIN_USERNAME: z.string(),
  GDRIVE_BASE_ID: z.string().nonempty(),
  GOOGLE_APPS_SCRIPT_URL: z.string().nonempty(),
  GOOGLE_APPS_SCRIPT_SECRET: z.string().nonempty(),
  MONGODB_URI: z.string().nonempty(),
  DB_MAX_HISTORY_MESSAGES: z.coerce.number(),
  GOOGLE_AI_API_KEY: z.string().nonempty(),
  TIMETABLE_CHECK_SCHEDULE: cronSchema,
  TIMETABLE_CHECK_SETTLEMENT_DELAY: z.coerce.number(),
}).superRefine((env, context) => {
  if (env.NODE_ENV === "production" && !env.DISCORD_PROMO_BOT_TOKEN) {
    context.addIssue({
      code: "custom",
      path: ["DISCORD_PROMO_BOT_TOKEN"],
      message: "Required when NODE_ENV is production.",
    });
  }
  if (
    env.DISCORD_PROMO_BOT_TOKEN &&
    !env.DISCORD_WEBHOOK_ENCRYPTION_KEY
  ) {
    context.addIssue({
      code: "custom",
      path: ["DISCORD_WEBHOOK_ENCRYPTION_KEY"],
      message: "Required when Discord webhook forwarding is enabled.",
    });
  }
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  logger.error(result.error.message);
  process.exit(1);
}

const env = result.data;

// Destructure for easier auto-completion
export const {
  NODE_ENV,
  PORT,
  WEB_URL,

  TELEGRAM_CHILLBOT_TOKEN,
  TELEGRAM_GUARDBOT_TOKEN,
  TELEGRAM_TIMETABLEBOT_TOKEN,
  TELEGRAM_RESOURCESBOT_TOKEN,
  DISCORD_PROMO_BOT_TOKEN,
  DISCORD_WEBHOOK_ENCRYPTION_KEY,
  DISCORD_PROMO_GUILD_ID,
  TELEGRAM_CHILLBOT_USERNAME,
  TELEGRAM_GUARDBOT_USERNAME,
  TELEGRAM_TIMETABLEBOT_USERNAME,
  TELEGRAM_RESOURCESBOT_USERNAME,
  TELEGRAM_WEBHOOK_SECRET,
  TELEGRAM_SUPERADMIN_ID,
  TELEGRAM_SUPERADMIN_USERNAME,

  GDRIVE_BASE_ID,
  GOOGLE_APPS_SCRIPT_SECRET,
  GOOGLE_APPS_SCRIPT_URL,

  DB_MAX_HISTORY_MESSAGES,

  TIMETABLE_CHECK_SCHEDULE,
  TIMETABLE_CHECK_SETTLEMENT_DELAY,

  MONGODB_URI,
  GOOGLE_AI_API_KEY,
} = env;
