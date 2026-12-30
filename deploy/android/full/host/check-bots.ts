// 「查人机」：把一局从头重放，每到人机走的时候照原样再想一遍，看它当时走的是不是同一步。
// 普通、简单、新手的走法是固定的，能逐步核对。困难按时间推演，只能数它有多少步在拿第一个选项。
import { applyCommand, projectView } from "@pkg/packages/rules/src/engine.ts";
import { planBotTurn } from "@pkg/packages/rules/src/bot.ts";
import type {
  Command,
  GameEvent,
  GameState,
} from "@pkg/packages/rules/src/types.ts";
import { registerPack } from "@pkg/packages/rules/src/mods/register.ts";
import { syncPackCards } from "@pkg/packages/shared/fan-cards.ts";

/** 这一局用到的创作台卡包，重放之前先认识。 */
export function usePacks(bodies: string[]) {
  for (const body of bodies) registerPack(JSON.parse(body));
  syncPackCards();
}

// 规则改过几次，旧步要按当时的规则核对。每一档比上一档多几处老规则，标记的先后见 apps/server/src/history.ts。
const bSettle: Partial<GameState> = { legacySettle: true }; // 被移除的标记还没选去处，就能先拿去当指令
const b0332: Partial<GameState> = {
  ...bSettle,
  legacySecondSeat: true,
  legacyCards032: true,
  settled032: "silverash",
}; // 库主 v0.33.2 改的几张牌、后手补偿可以跳过
const bFan: Partial<GameState> = { ...b0332, legacyFan: true }; // 赫德雷和伊万各有一处算错
const bCards: Partial<GameState> = {
  ...bFan,
  settled032: "pioneer",
  legacyCards: true,
}; // 四张牌的效果和牌面不一样
const bCleanup: Partial<GameState> = { ...bCards, listIdleCleanup: true }; // 收尾会列出没用的效果
const RULES: Record<string, Partial<GameState>> = {
  "v0.34-settle": {},
  "v0.33.2-fan": bSettle,
  "v0.33-fan": b0332,
  "v0.33-cards": bFan,
  "v0.32.1-cleanup": bCards,
};

export type BotCheck = {
  /** 核对过的步数，和电脑重想的不一样的步数，其中拿了第一个选项的步数。 */
  steps: number;
  wrong: number;
  first: number;
  /** 哪几回合走错过。 */
  rounds: number[];
  /** 前 200 个走错的步，给 测试工具/record.mjs 看。 */
  list: {
    seq: number;
    round: number;
    who: string;
    did: string;
    should: string;
  }[];
  /** 没有核对完的原因。 */
  stopped?: string;
};

export function checkBots(
  id: string,
  room: { seats: any[] },
  rows: { seq?: number; kind: string; body: string }[],
  progress: (share: number) => void,
  /** 所有步都走完以后的局面，record.mjs 拿它和存档比。 */
  ended?: (state: GameState | null) => void,
): BotCheck {
  const seats = new Map<string, any>(
    room.seats.filter((s: any) => s.bot).map((s: any) => [s.id, s.botProfile]),
  );
  const memory = new Map<string, any>();
  const out: BotCheck = { steps: 0, wrong: 0, first: 0, rounds: [], list: [] };
  let state: GameState | null = null;
  // v0.34.0 起翻开盖牌后不能再「返回」。之前的局后面有「返回」时，照当时的规则走。
  const undone = rows.findLastIndex(
    (row) => row.kind === "command" && row.body.includes('"type":"undo"'),
  );
  for (const [at, row] of rows.entries()) {
    if (at % 25 === 0) progress(at / rows.length);
    if (row.kind === "checkpoint") continue;
    if (row.kind !== "command") {
      state = JSON.parse(row.body);
      // 读档以后人机记着什么没有存下来，对不准了。
      if (row.kind === "load") {
        out.stopped = "中途读过档，只核对了读档之前";
        break;
      }
      continue;
    }
    if (!state) continue;
    const { playerId, command, notes, engine, phoneEffects } = JSON.parse(row.body) as {
      playerId: string;
      command: Command;
      notes?: GameEvent[];
      engine?: string;
      phoneEffects?: true | 2;
    };
    const old: Partial<GameState> = {
      ...(phoneEffects !== 2 ? { legacyPhonePlacement: true } : {}),
      ...(!phoneEffects ? { legacyPhoneEffects: true } : {}),
      ...(RULES[engine ?? ""] ?? bCleanup),
      ...(at <= undone ? { legacyReveal: true } : {}),
    };
    const then: GameState = { ...state, ...old };
    const profile = seats.get(playerId);
    if (profile) {
      const view = projectView(then, playerId);
      const plan = planBotTurn(
        view,
        profile,
        memory.get(playerId),
        id,
        profile.difficulty === "hard" ? undefined : then,
      );
      memory.set(playerId, plan.memory);
      if (view.actions.length > 1) {
        const did = JSON.stringify(command);
        const first = did === JSON.stringify(view.actions[0].command);
        const wrong =
          profile.difficulty === "hard"
            ? false
            : did !== JSON.stringify(plan.action?.command);
        out.steps++;
        if (wrong) {
          out.wrong++;
          if (first) out.first++;
          const named = (c: unknown) =>
            view.actions.find(
              (a) => JSON.stringify(a.command) === JSON.stringify(c),
            )?.label ?? "没有这个选项";
          if (out.list.length < 200)
            out.list.push({
              seq: row.seq ?? at + 1,
              round: state.round,
              who: playerId,
              did: named(command),
              should: named(plan.action?.command),
            });
          if (!out.rounds.includes(state.round)) out.rounds.push(state.round);
        }
      }
    }
    try {
      state = { ...applyCommand(then, playerId, command) };
      for (const flag of Object.keys(old) as (keyof GameState)[])
        delete state[flag];
    } catch (error) {
      out.stopped = "第 " + state.round + " 回合起规则有变，没法继续核对";
      break;
    }
    if (notes) state = { ...state, log: [...state.log, ...notes] };
  }
  if (!out.stopped) ended?.(state);
  return out;
}
