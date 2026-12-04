import type { PollData } from "discord.js";
import type { Message } from "grammy/types";

const DEFAULT_POLL_DURATION_HOURS = 168;
const MIN_POLL_DURATION_HOURS = 1;
const MAX_POLL_DURATION_HOURS = 168;
const MAX_POLL_ANSWERS = 10;
const MAX_POLL_ANSWER_LENGTH = 55;

function getPollDurationHours(message: Message): number | null {
  if (!("poll" in message) || !message.poll) {
    return null;
  }

  const poll = message.poll;
  const closesAt =
    poll.close_date ??
    (poll.open_period !== undefined
      ? (message.forward_origin?.date ?? message.date) + poll.open_period
      : undefined);

  if (closesAt === undefined) {
    return DEFAULT_POLL_DURATION_HOURS;
  }

  const remainingSeconds = closesAt - Date.now() / 1000;

  if (remainingSeconds <= 0) {
    return null;
  }

  return Math.min(
    MAX_POLL_DURATION_HOURS,
    Math.max(
      MIN_POLL_DURATION_HOURS,
      Math.ceil(remainingSeconds / 3600),
    ),
  );
}

export function createDiscordPollData(message: Message): PollData | null {
  if (!("poll" in message) || !message.poll || message.poll.is_closed) {
    return null;
  }

  const { poll } = message;
  const duration = getPollDurationHours(message);

  if (
    duration === null ||
    poll.options.length < 2 ||
    poll.options.length > MAX_POLL_ANSWERS ||
    poll.options.some((option) => option.text.length > MAX_POLL_ANSWER_LENGTH)
  ) {
    return null;
  }

  return {
    question: { text: poll.question },
    answers: poll.options.map((option) => ({ text: option.text })),
    duration,
    allowMultiselect: poll.allows_multiple_answers,
  };
}
