import { type Collection } from "mongodb";

import { db } from "../lib/mongodb.js";

export type DiscordForwardWebhook = {
  fromChatId: number;
  toChannelId: string;
  webhookId: string;
  encryptedToken: string;
  createdAt: Date;
};

const collection: Collection<DiscordForwardWebhook> =
  db.collection<DiscordForwardWebhook>("discord_forward_webhooks");

async function ensureIndexes() {
  await collection.createIndex(
    {
      fromChatId: 1,
      toChannelId: 1,
    },
    {
      unique: true,
    },
  );
}

async function find(fromChatId: number, toChannelId: string) {
  return collection.findOne({ fromChatId, toChannelId });
}

async function add(webhook: DiscordForwardWebhook) {
  return collection.insertOne(webhook);
}

export const discordForwardWebhooks = {
  ensureIndexes,
  find,
  add,
};
