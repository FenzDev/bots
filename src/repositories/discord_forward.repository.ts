import { ObjectId, type Collection } from "mongodb";
import { z } from "zod";

import { db } from "../lib/mongodb.js";

export const discordIdSchema = z.string().regex(/^\d{17,20}$/);

export const discordForwardMentionsSchema = z
  .string()
  .regex(/^\[(?:(?:\d{17,20}|@everyone)(?:,(?:\d{17,20}|@everyone))*)?\]$/i)
  .default("[]")
  .transform((value) =>
    [
      ...new Set(
        value
          .slice(1, -1)
          .split(",")
          .filter(Boolean)
          .map((mention) =>
            mention.toLowerCase() === "@everyone" ? "@everyone" : mention,
          ),
      ),
    ],
  )
  .pipe(z.array(z.union([discordIdSchema, z.literal("@everyone")])).max(50));

export const discordForwardInputSchema = z
  .object({
    fromChatId: z.coerce.number().int().safe(),
    fromThreadId: z
      .union([
        z.literal("null").transform(() => null),
        z.coerce.number().int().nonnegative().transform((id) => id || null),
      ]),
    mentions: discordForwardMentionsSchema,
    includeBareText: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),
    toChannelId: discordIdSchema,
  })
  .strict();

export type DiscordForwardInput = z.infer<typeof discordForwardInputSchema>;

export type DiscordForwardTrack = Omit<
  DiscordForwardInput,
  "includeBareText"
> & {
  includeBareText?: boolean;
  _id: ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

const collection: Collection<DiscordForwardTrack> =
  db.collection<DiscordForwardTrack>("discord_forward_tracks");

async function ensureIndexes() {
  await collection.createIndex(
    {
      fromChatId: 1,
      fromThreadId: 1,
      toChannelId: 1,
    },
    {
      unique: true,
    },
  );
}

async function set(input: DiscordForwardInput) {
  const now = new Date();

  return collection.updateOne(
    {
      fromChatId: input.fromChatId,
      fromThreadId: input.fromThreadId,
      toChannelId: input.toChannelId,
    },
    {
      $set: {
        mentions: input.mentions,
        includeBareText: input.includeBareText,
        updatedAt: now,
      },
      $setOnInsert: {
        _id: new ObjectId(),
        fromChatId: input.fromChatId,
        fromThreadId: input.fromThreadId,
        toChannelId: input.toChannelId,
        createdAt: now,
      },
    },
    {
      upsert: true,
    },
  );
}

async function findBySource(chatId: number, threadId: number | null) {
  return collection
    .find({
      fromChatId: chatId,
      fromThreadId: threadId,
    })
    .toArray();
}

export const discordForwardTracks = {
  ensureIndexes,
  set,
  findBySource,
};
