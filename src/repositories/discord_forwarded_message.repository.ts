import { MongoServerError, type Collection } from "mongodb";

import { db } from "../lib/mongodb.js";

type ForwardedMessageKey = {
  toChannelId: string;
  identityKeys: string[];
};

type ForwardedMessage = ForwardedMessageKey & {
  status: "sending" | "sent";
  reservedAt: Date;
  sentAt?: Date;
  discordMessageId?: string;
  sourceChatId?: number;
  mentionIds?: string[];
  isManual?: boolean;
  mediaGroupId?: string;
};

type ForwardedMessageDetails = {
  sourceChatId: number;
  mentionIds: string[];
  isManual: boolean;
  mediaGroupId?: string;
};

function identityFilter(key: ForwardedMessageKey) {
  return {
    toChannelId: key.toChannelId,
    identityKeys: { $in: key.identityKeys },
  };
}

const collection: Collection<ForwardedMessage> =
  db.collection<ForwardedMessage>("discord_forwarded_messages");

const RESERVATION_TIMEOUT_MS = 10 * 60 * 1000;

async function ensureIndexes() {
  await collection.createIndex(
    {
      toChannelId: 1,
      identityKeys: 1,
    },
    {
      unique: true,
    },
  );
  await collection.createIndex({
    toChannelId: 1,
    discordMessageId: 1,
    status: 1,
  });
}

async function claim(key: ForwardedMessageKey): Promise<Date | null> {
  const reservedAt = new Date();
  const staleBefore = new Date(
    reservedAt.getTime() - RESERVATION_TIMEOUT_MS,
  );

  const reclaimed = await collection.updateOne(
    {
      ...identityFilter(key),
      status: "sending",
      reservedAt: { $lt: staleBefore },
    },
    {
      $set: { reservedAt },
    },
  );

  if (reclaimed.modifiedCount === 1) {
    return reservedAt;
  }

  try {
    await collection.insertOne({
      ...key,
      status: "sending",
      reservedAt,
    });
    return reservedAt;
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) {
      throw error;
    }

    const reclaimed = await collection.updateOne(
      {
        ...identityFilter(key),
        status: "sending",
        reservedAt: { $lt: staleBefore },
      },
      {
        $set: { reservedAt },
      },
    );

    return reclaimed.modifiedCount === 1 ? reservedAt : null;
  }
}

async function markSent(
  key: ForwardedMessageKey,
  reservedAt: Date,
  discordMessageId: string,
  details: ForwardedMessageDetails,
) {
  const result = await collection.updateOne(
    {
      ...identityFilter(key),
      status: "sending",
      reservedAt,
    },
    {
      $set: {
        status: "sent",
        sentAt: new Date(),
        discordMessageId,
        ...details,
      },
      $unset: {
        reservedAt: "",
      },
    },
  );

  if (result.matchedCount !== 1) {
    throw new Error("Discord forward reservation was lost before completion.");
  }
}

async function findSent(identityKeys: string[]) {
  return collection
    .find({
      identityKeys: { $in: identityKeys },
      status: "sent",
      discordMessageId: { $exists: true },
    })
    .toArray();
}

async function findSentDiscordMessage(
  toChannelId: string,
  discordMessageId: string,
) {
  return collection.findOne({
    toChannelId,
    discordMessageId,
    status: "sent",
  });
}

async function deleteSentByDiscordMessageIds(
  toChannelId: string,
  discordMessageIds: string[],
) {
  if (discordMessageIds.length === 0) {
    return 0;
  }

  const result = await collection.deleteMany({
    toChannelId,
    discordMessageId: { $in: discordMessageIds },
    status: "sent",
  });

  return result.deletedCount;
}

async function release(key: ForwardedMessageKey, reservedAt: Date) {
  await collection.deleteOne({
    ...identityFilter(key),
    status: "sending",
    reservedAt,
  });
}

export const discordForwardedMessages = {
  ensureIndexes,
  claim,
  markSent,
  findSent,
  findSentDiscordMessage,
  deleteSentByDiscordMessageIds,
  release,
};
