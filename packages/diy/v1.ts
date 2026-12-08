// Public entry point for local game variants and bot strategies.
export { createGame, projectView, applyCommand } from "../rules/src/engine.ts";
export { chooseBotCommand, planBotTurn } from "../rules/src/bot.ts";
export {
  BOT_DIFFICULTIES,
  BOT_PERSONAS,
  PERSONA_INFO,
} from "../rules/src/bot-personas.ts";
export type {
  BotDifficulty,
  BotMemory,
  BotPersona,
  BotProfile,
} from "../rules/src/bot-personas.ts";
export type {
  PlayerView,
  Command,
  GameState,
  LegalAction,
} from "../rules/src/types.ts";
