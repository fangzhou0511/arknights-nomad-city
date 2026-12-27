import {
  applyCommand,
  createGame,
  projectView,
  rankedScores,
} from "../../../../packages/rules/src/engine.ts";
import {
  lastRound,
  RULES_VERSION,
} from "../../../../packages/rules/src/data.ts";
import { ORIPATHY_RULES_VERSION } from "../../../../packages/rules/src/oripathy-data.ts";
import { planBotTurn } from "../../../../packages/rules/src/bot.ts";
import type {
  BotMemory,
  BotProfile,
} from "../../../../packages/rules/src/bot-personas.ts";
import type {
  Command,
  GameState,
} from "../../../../packages/rules/src/types.ts";
import {
  seatsOf,
  tableShortages,
  tidyRules,
  type Scenario,
} from "../../../../packages/rules/src/scenario.ts";
import {
  fanMode,
  fanSelection,
} from "../../../../packages/shared/fan-cards.ts";
import {
  capacity,
  type PlayerCount,
} from "../../../../packages/shared/lobby.ts";
import type { RoomView, SaveSummary } from "../network.ts";
import type { OwnGame } from "../components/MyGames.tsx";

export type Setup = {
  name: string;
  expansion: boolean;
  oripathy: boolean;
  expert: boolean;
  fanCards: string[];
  scenario: Scenario | null;
  targetPlayers: PlayerCount;
};

type Snapshot = { game: GameState; memory: Record<string, BotMemory> };
export type Table = Omit<RoomView, "phase" | "game" | "saves"> & {
  updatedAt: string;
  game: GameState | null;
  memory: Snapshot["memory"];
  saves: (Snapshot & { info: SaveSummary })[];
};

const random = () => crypto.getRandomValues(new Uint32Array(1))[0];
const me = "owner";
const now = () => new Date().toISOString();

export function createTable(input: Setup): Table {
  const name = input.name.trim();
  if (!name) throw Error("请填写企业家昵称");
  const { targetPlayers, scenario } = input;
  const fanCards = fanSelection(input.fanCards);
  if (fanCards.length !== input.fanCards.length)
    throw Error("请先恢复所选模组");
  const mode = fanMode(fanCards, {
    expansion: input.expansion,
    oripathy: input.oripathy,
    expert: input.oripathy && input.expert,
  });
  const rules = scenario && tidyRules(scenario.rules);
  const [problem] = tableShortages(
    rules || undefined,
    { ...mode, fanCards },
    targetPlayers,
  );
  if (problem) throw Error(problem);
  const table: Table = {
    id: random().toString(16).padStart(8, "0").slice(0, 6).toUpperCase(),
    hostId: me,
    me,
    revision: 0,
    ...mode,
    fanCards,
    targetPlayers,
    scenario: rules && scenario ? { name: scenario.name, rules } : null,
    rulesVersion: mode.oripathy ? ORIPATHY_RULES_VERSION : RULES_VERSION,
    seats: [{ id: me, name, ready: false, connected: true }],
    updatedAt: now(),
    game: null,
    memory: {},
    saves: [],
  };
  const count = targetPlayers ?? Math.min(...seatsOf(fanCards));
  if (!seatsOf(fanCards).some((n) => n === count))
    throw Error("该地图不支持此人数");
  while (table.seats.length < count)
    addBot(table, { persona: "random", difficulty: "normal" });
  return table;
}

function addBot(table: Table, profile: BotProfile) {
  if (table.seats.length >= capacity(table)) throw Error("房间已经满员");
  let n = 1;
  while (
    table.seats.some((s) => s.id === "bot" + n || s.name === "人机企业家 " + n)
  )
    n++;
  table.seats.push({
    id: "bot" + n,
    name: "人机企业家 " + n,
    bot: true,
    ready: true,
    connected: true,
    botProfile: profile,
    botStyle: profile,
  });
}

export function view(table: Table): RoomView {
  const { memory, game, saves, ...room } = table;
  return {
    ...room,
    phase: game?.phase ?? "lobby",
    round: game?.round,
    saves: saves.map((s) => s.info),
    game: game ? projectView(game, me) : null,
    seats: table.seats.map((seat) => {
      const plan = memory[seat.id];
      return plan && game?.phase === "finished"
        ? {
            ...seat,
            botStyle: { persona: plan.persona, difficulty: plan.difficulty },
          }
        : seat;
    }),
  };
}

export function summary(t: Table): OwnGame {
  const { id, expansion, oripathy, expert, game, ended, updatedAt } = t;
  const name = (id: string) => t.seats.find((s) => s.id === id)?.name ?? "";
  return {
    id,
    expansion,
    oripathy,
    expert,
    ended,
    updatedAt,
    round: game?.round,
    rounds: lastRound(game ?? {}),
    phase: game?.phase ?? "lobby",
    seats: t.seats.map((s) => ({ name: s.name })),
    saves: t.saves.length,
    entrepreneur:
      game?.players.find((p) => p.id === me)?.oripathy?.entrepreneur ?? null,
    scores:
      game?.phase === "finished"
        ? rankedScores(game).map((s) => ({
            name: name(s.playerId),
            mine: s.playerId === me,
            total: s.total,
            rank: s.rank,
          }))
        : [],
  };
}

// Only schedule the next machine when no human decision is outstanding.
export function nextBot(table: Table) {
  const game = table.game;
  if (
    !game ||
    table.ended ||
    game.phase === "finished" ||
    projectView(game, me).actions.length
  )
    return;
  return table.seats.find(
    (s) => s.bot && projectView(game, s.id).actions.length,
  );
}

// The Android shell owns the seats and storage. The shared engine owns every move.
export function advance(
  source: Table,
  type: string,
  extra: Record<string, unknown> = {},
): Table {
  const table: Table = {
    ...source,
    seats: [...source.seats],
    revision: source.revision + 1,
    updatedAt: now(),
  };
  const { game, seats } = table;
  if (!game) {
    switch (type) {
      case "add-bot":
        addBot(table, {
          persona: extra.persona as BotProfile["persona"],
          difficulty: extra.difficulty as BotProfile["difficulty"],
        });
        break;
      case "remove-bot":
        table.seats = seats.filter((s) => !s.bot || s.id !== extra.playerId);
        break;
      case "ready":
        seats[0] = { ...seats[0], ready: extra.ready === true };
        break;
      case "start":
        if (
          !seats.every((s) => s.ready) ||
          !seatsOf(table.fanCards).some((n) => n === seats.length) ||
          (table.targetPlayers && seats.length !== table.targetPlayers)
        )
          throw Error("请补齐席位并准备出发");
        table.game = createGame(seats, {
          expansion: table.expansion,
          oripathy: table.oripathy,
          expert: table.expert,
          fanCards: table.fanCards,
          rules: table.scenario?.rules,
          seed: random(),
          first: random() % seats.length,
        });
        break;
      default:
        throw Error("请先开始游戏");
    }
    return table;
  }
  if (table.ended && type !== "load-save" && type !== "delete-save")
    throw Error("本局已结束");
  switch (type) {
    case "command":
      table.game = applyCommand(game, me, extra.command as Command);
      break;
    case "bot": {
      const bot = nextBot(table);
      if (!bot) throw Error("当前没有人机行动");
      const state = projectView(game, bot.id);
      const plan = planBotTurn(
        state,
        bot.botProfile,
        table.memory[bot.id],
        table.id + bot.id,
        game,
      );
      table.game = applyCommand(
        game,
        bot.id,
        (plan.action ?? state.actions[0]).command,
      );
      table.memory = { ...table.memory, [bot.id]: plan.memory };
      break;
    }
    case "save-game": {
      if (table.saves.length >= 12) throw Error("存档已满，请先删除一个存档");
      const info: SaveSummary = {
        id: crypto.randomUUID(),
        round: game.round,
        phase: game.phase,
        createdAt: table.updatedAt,
        by: seats[0].name,
        bySeat: me,
        scores: game.players.map((p) => ({
          name: p.name,
          score: p.wallet.score,
        })),
      };
      table.saves = [{ info, game, memory: table.memory }, ...table.saves];
      break;
    }
    case "delete-save":
      table.saves = table.saves.filter((s) => s.info.id !== extra.saveId);
      break;
    case "load-save": {
      const slot = table.saves.find((s) => s.info.id === extra.saveId);
      if (!slot) throw Error("没有找到该存档");
      table.game = slot.game;
      table.memory = slot.memory;
      table.ended = null;
      break;
    }
    case "end-game":
      table.ended = { at: table.updatedAt, by: seats[0].name };
      break;
    default:
      throw Error("本地棋桌不支持该操作");
  }
  return table;
}
