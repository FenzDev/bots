import { Events, type Client } from "discord.js";

import { discordCommentHelpNotifications } from "../../repositories/discord_comment_help_notification.repository.js";
import { discordForwardedMessages } from "../../repositories/discord_forwarded_message.repository.js";
import { getErrorLogDetails } from "../../services/discord/error-log-details.js";
import logger from "../../lib/logger.js";

const COMMENT_GUIDANCE = [
  "Want to comment on this forwarded message? Create a thread:",
  "1. Hover over the message (or right-click it).",
  "2. Choose **Create Thread**.",
  "3. Enter a thread name and choose **Create Thread**.",
  "4. Write your comment in the thread.",
  "",
  "Vous souhaitez commenter ce message transféré ? Créez un fil :",
  "1. Survolez le message (ou faites un clic droit dessus).",
  "2. Choisissez **Créer un fil**.",
  "3. Saisissez un nom, puis choisissez **Créer un fil**.",
  "4. Écrivez votre commentaire dans le fil.",
].join("\n");

export default (client: Client) => {
  client.on(Events.MessageReactionAdd, async (reaction, user) => {
    if (user.bot) {
      return;
    }

    const { guildId, channelId, id: discordMessageId } = reaction.message;

    if (!guildId || !channelId) {
      return;
    }

    let claimedAt: Date | null = null;

    try {
      const forwardedMessage =
        await discordForwardedMessages.findSentDiscordMessage(
          channelId,
          discordMessageId,
        );

      if (!forwardedMessage) {
        return;
      }

      claimedAt = await discordCommentHelpNotifications.claim(
        guildId,
        user.id,
      );

      if (!claimedAt) {
        return;
      }

      try {
        await user.send({
          content: COMMENT_GUIDANCE,
          allowedMentions: { parse: [] },
        });
      } catch (error) {
        try {
          await discordCommentHelpNotifications.release(
            guildId,
            user.id,
            claimedAt,
          );
        } catch (releaseError) {
          logger.error(
            {
              error: getErrorLogDetails(releaseError),
              guildId,
              userId: user.id,
            },
            "Failed to release the thread-guidance notification claim.",
          );
        }
        claimedAt = null;
        logger.warn(
          {
            error: getErrorLogDetails(error),
            guildId,
            userId: user.id,
          },
          "Could not DM thread guidance to a member; their DMs may be closed.",
        );
        return;
      }

      await discordCommentHelpNotifications.markSent(
        guildId,
        user.id,
        claimedAt,
      );
    } catch (error) {
      if (claimedAt) {
        try {
          await discordCommentHelpNotifications.release(
            guildId,
            user.id,
            claimedAt,
          );
        } catch (releaseError) {
          logger.error(
            {
              error: getErrorLogDetails(releaseError),
              guildId,
              userId: user.id,
            },
            "Failed to release the thread-guidance notification claim.",
          );
        }
      }

      logger.error(
        {
          error: getErrorLogDetails(error),
          guildId,
          userId: user.id,
          discordMessageId,
        },
        "Failed to send one-time thread guidance after a reaction.",
      );
    }
  });
};
