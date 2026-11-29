import { Bot } from "grammy";
import logger from "../../lib/logger.js";

export default async (bot: Bot) => {
  
  const commands = 
    [
      {
        command: "res",
        description: "Browse resources of SIQ L3.",
        is_ephemeral: true,
      },
    ];

  Promise.all(
    [
      bot.api.setMyCommands(
        commands,
        { scope: { type: `all_group_chats` } },
      ),
      bot.api.setMyCommands(
        commands,
        { scope: { type: `all_private_chats` } },
      ),
    ]
  ).catch((_)=>{});

};
