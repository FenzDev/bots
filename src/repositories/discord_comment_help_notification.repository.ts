import { MongoServerError, type Collection } from "mongodb";

import { db } from "../lib/mongodb.js";

type CommentHelpNotification = {
  guildId: string;
  userId: string;
  status: "pending" | "sent";
  claimedAt: Date;
  sentAt?: Date;
};

const collection: Collection<CommentHelpNotification> =
  db.collection<CommentHelpNotification>("discord_comment_help_notifications");

const CLAIM_TIMEOUT_MS = 5 * 60 * 1000;

async function ensureIndexes() {
  await collection.createIndex(
    { guildId: 1, userId: 1 },
    { unique: true },
  );
}

async function claim(guildId: string, userId: string): Promise<Date | null> {
  const claimedAt = new Date();
  const staleBefore = new Date(claimedAt.getTime() - CLAIM_TIMEOUT_MS);

  try {
    await collection.insertOne({
      guildId,
      userId,
      status: "pending",
      claimedAt,
    });
    return claimedAt;
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) {
      throw error;
    }

    const reclaimed = await collection.updateOne(
      {
        guildId,
        userId,
        status: "pending",
        claimedAt: { $lt: staleBefore },
      },
      { $set: { claimedAt } },
    );

    return reclaimed.modifiedCount === 1 ? claimedAt : null;
  }
}

async function markSent(guildId: string, userId: string, claimedAt: Date) {
  const result = await collection.updateOne(
    { guildId, userId, status: "pending", claimedAt },
    { $set: { status: "sent", sentAt: new Date() } },
  );

  if (result.matchedCount !== 1) {
    throw new Error("Discord comment guidance claim was lost before completion.");
  }
}

async function release(guildId: string, userId: string, claimedAt: Date) {
  await collection.deleteOne({
    guildId,
    userId,
    status: "pending",
    claimedAt,
  });
}

export const discordCommentHelpNotifications = {
  ensureIndexes,
  claim,
  markSent,
  release,
};
