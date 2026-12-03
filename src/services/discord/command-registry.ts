import type {
  ChatInputCommandInteraction,
  SlashCommandOptionsOnlyBuilder,
  SlashCommandBuilder,
  SlashCommandSubcommandsOnlyBuilder,
} from "discord.js";

export type PromoDiscordCommand = {
  data:
    | SlashCommandBuilder
    | SlashCommandOptionsOnlyBuilder
    | Omit<SlashCommandBuilder, "addSubcommand" | "addSubcommandGroup">
    | SlashCommandSubcommandsOnlyBuilder;
  execute: (
    interaction: ChatInputCommandInteraction,
  ) => Promise<void> | void;
};

const commands = new Map<string, PromoDiscordCommand>();

function register(command: PromoDiscordCommand) {
  const commandName = command.data.toJSON().name;

  if (commands.has(commandName)) {
    throw new Error(`Discord command "${commandName}" is already registered.`);
  }

  commands.set(commandName, command);
}

function find(commandName: string) {
  return commands.get(commandName);
}

function getAll() {
  return [...commands.values()];
}

export const promoDiscordCommands = {
  register,
  find,
  getAll,
};
