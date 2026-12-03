import { createHash } from "node:crypto";
import type { Message } from "grammy/types";

function getMediaIdentity(message: Message): string | undefined {
  if ("photo" in message && message.photo) {
    return message.photo.at(-1)?.file_unique_id;
  }
  if ("animation" in message && message.animation) {
    return message.animation.file_unique_id;
  }
  if ("audio" in message && message.audio) {
    return message.audio.file_unique_id;
  }
  if ("document" in message && message.document) {
    return message.document.file_unique_id;
  }
  if ("video" in message && message.video) {
    return message.video.file_unique_id;
  }
  if ("video_note" in message && message.video_note) {
    return message.video_note.file_unique_id;
  }
  if ("voice" in message && message.voice) {
    return message.voice.file_unique_id;
  }
  if ("sticker" in message && message.sticker) {
    return message.sticker.file_unique_id;
  }

  return undefined;
}

function getContentIdentity(message: Message) {
  if ("text" in message && message.text) {
    return message.text;
  }
  if ("caption" in message) {
    return message.caption ?? "";
  }
  if ("poll" in message && message.poll) {
    return JSON.stringify({
      question: message.poll.question,
      options: message.poll.options.map((option) => option.text),
    });
  }
  if ("location" in message && message.location) {
    return `${message.location.latitude},${message.location.longitude}`;
  }

  return "";
}

function getFingerprint(
  message: Message,
  senderIdentity: string,
  date: number,
): string {
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        senderIdentity,
        date,
        content: getContentIdentity(message),
        media: getMediaIdentity(message),
      }),
    )
    .digest("hex");

  return `fingerprint:${fingerprint}`;
}

export function getTelegramOriginalMessageKeys(message: Message): string[] {
  const keys = new Set([
    `message:${message.chat.id}:${message.message_id}`,
  ]);
  const origin = message.forward_origin;

  if (!origin) {
    const senderIdentity = message.sender_chat
      ? `chat:${message.sender_chat.id}`
      : message.from
        ? `user:${message.from.id}`
        : `chat:${message.chat.id}`;

    keys.add(getFingerprint(message, senderIdentity, message.date));
    return [...keys];
  }

  switch (origin.type) {
    case "chat":
      keys.add(
        getFingerprint(message, `chat:${origin.sender_chat.id}`, origin.date),
      );
      break;
    case "user":
      keys.add(
        getFingerprint(message, `user:${origin.sender_user.id}`, origin.date),
      );
      break;
    case "hidden_user":
      keys.add(
        getFingerprint(
          message,
          `hidden:${origin.sender_user_name}`,
          origin.date,
        ),
      );
      break;
    case "channel":
      keys.add(`message:${origin.chat.id}:${origin.message_id}`);
      break;
  }

  return [...keys];
}
