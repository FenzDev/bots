import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

import { DISCORD_WEBHOOK_ENCRYPTION_KEY } from "../../config/env.js";

const ALGORITHM = "aes-256-gcm";

function getEncryptionKey() {
  if (!DISCORD_WEBHOOK_ENCRYPTION_KEY) {
    throw new Error(
      "DISCORD_WEBHOOK_ENCRYPTION_KEY is required to store Discord webhooks.",
    );
  }

  return Buffer.from(DISCORD_WEBHOOK_ENCRYPTION_KEY, "hex");
}

export function encryptWebhookToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, getEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return [iv, authTag, encrypted]
    .map((part) => part.toString("base64url"))
    .join(".");
}

export function decryptWebhookToken(encryptedToken: string): string {
  const [iv, authTag, encrypted] = encryptedToken
    .split(".")
    .map((part) => Buffer.from(part, "base64url"));

  if (
    !iv ||
    !authTag ||
    !encrypted ||
    iv.length !== 12 ||
    authTag.length !== 16
  ) {
    throw new Error("Stored Discord webhook token has an invalid format.");
  }

  const decipher = createDecipheriv(ALGORITHM, getEncryptionKey(), iv);
  decipher.setAuthTag(authTag);

  return Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]).toString("utf8");
}
