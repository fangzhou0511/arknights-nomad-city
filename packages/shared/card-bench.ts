/** Local trial tables, always centered on one card, optionally with other modules. */
import { arrangeTrial, layoutFields, type LayoutEdit } from "./bench-layout.ts";
import { strategyChoice, type StrategyBook } from "../rules/src/mods/strategy.ts";
import { chooseBotCommand, planBotTurn } from "../rules/src/bot.ts";
import type { BotMemory, BotDifficulty } from "../rules/src/bot-personas.ts";
import {
  FACILITIES,
  PATTERN_BY_ID,
  RESOURCES,
  RESOURCE_NAMES,
  ROLE_BY_ID,
} from "../rules/src/data.ts";
import {
  applyCommand,
  createGame,
  getLegalActions,
  patternMatches,
  projectView,
} from "../rules/src/engine.ts";
import { seatsOf } from "../rules/src/scenario.ts";
import { fanMode, fanSelection } from "./fan-cards.ts";
import type {
  Command,
  GameState,
  Resource,
  SeatCount,
} from "../rules/src/types.ts";
import { packTrouble, type ModuleDef } from "../rules/src/mods/compile.ts";
import { moduleId } from "../rules/src/mods/register.ts";

export const ME = "bench-1";
const NAMES = ["你", "对手甲", "对手乙", "对手丙", "对手丁", "对手戊"];
export type TrialScope = {
  /** Local ids follow edits of this draft, external modules stay pinned. */
  cards: string[];
  outside: string[];
};
export type Setup = {
  /** Explicit local playtest opt-in, never affects a live table. */
  strategy?: boolean;
  scope?: TrialScope;
  phase?: "select" | "actions" | "harvest" | "cleanup";
  layout?: LayoutEdit[];
  players: SeatCount;
  round: number;
  seed: number;
  /** Plenty of everything, so that no price stands in the way. */
  rich: boolean;
  /** Cooperation level with the tested company. */
  level: number;
  /** The role card in hand, when the tested card has several. */
  role?: string;
  /** Puts the facilities of the tested pattern into the city. */
  city: boolean;
  /** The sides an entrepreneur under test takes, such as `AABB`. */
  sides?: string;
  /** Bots go out of their way to do what the card has not shown yet. */
  curious?: boolean;
  /** Only used by automatic trials. A fixed seat is zero-based. */
  trialSeat?: number;
  through?: number;
  difficulty?: BotDifficulty;
};
export const START: Setup = {
  players: 3,
  round: 1,
  seed: 1,
  rich: true,
  level: 1,
  city: true,
};
export const gameId = (hash: string, name: string) => `fan-m${hash}-${name}`;

export function legalSeat(g: GameState) {
  return g.players.find((p) => getLegalActions(g, p.id).length)?.id;
}
/** One move of a bot; `null` when nobody can do anything. */
export function botMove(g: GameState, id = legalSeat(g)): Command | null {
  return id ? chooseBotCommand(projectView(g, id)) : null;
}
/** Whether an effect or a question is still under way. */
export const settled = (g: GameState) =>
  !g.decision && !g.parallel && !g.queue.length;

const cellAt = (r: number, c: number) =>
  r >= 0 && r < 4 && c >= 0 && c < 3 ? String(r * 3 + c) : null;
function buildShape(
  g: GameState,
  me: GameState["players"][number],
  id: string,
) {
  if (patternMatches(me, id).length) return;
  const { shape } = PATTERN_BY_ID[id];
  for (let turn = 0; turn < 4; turn++) {
    const turned = shape.map(([r, c, color]) => {
      for (let i = 0; i < turn; i++) [r, c] = [c, -r];
      return [r, c, color] as const;
    });
    for (let row = -3; row <= 6; row++)
      for (let col = -3; col <= 5; col++) {
        const cells = turned.map(([r, c]) => cellAt(r + row, c + col));
        if (cells.some((v) => v === null || me.built[v])) continue;
        turned.forEach(([, , color], i) => {
          const colors = color.split("|");
          const card = FACILITIES.find(
            (f) =>
              colors.includes(f.color) &&
              !f.special &&
              !f.id.startsWith("fan-") &&
              !f.id.startsWith("extension-") &&
              !f.id.startsWith("o-"),
          );
          if (card) me.built[cells[i]!] = { cardId: card.id, used: false };
        });
        return;
      }
  }
}
/** Hands the tested card to a player who is about to act. */
function deal(
  g: GameState,
  def: ModuleDef,
  hash: string,
  setup: Setup,
  seat = 0,
) {
  const me = g.players[seat];
  if (setup.rich) {
    for (const r of ["rock", "ore", "iron"] as Resource[])
      me.wallet[r] = Math.max(me.wallet[r], 10);
    me.wallet.cash = Math.max(me.wallet.cash, 40);
    me.wallet.prime = Math.max(me.wallet.prime, 3);
  }
  const wanted =
    setup.role ?? (def.kind === "role" ? def.roles![0].id : undefined);
  if (wanted) {
    const id = gameId(hash, wanted);
    const elsewhere = g.players.some(
      (p) =>
        p !== me &&
        !p.hand.includes(id) &&
        (p.selected === id || p.persistent.some((v) => v.roleId === id)),
    );
    const gone = me.persistent.some((v) => v.roleId === id);
    if (
      me.selected !== id &&
      !gone &&
      !(elsewhere && ROLE_BY_ID[id].operative)
    ) {
      for (const list of [me.hand, me.discard, me.removed, g.operativeDeck])
        if (list.includes(id)) list.splice(list.indexOf(id), 1);
      if (me.selected) me.hand.push(me.selected);
      me.selected = id;
    }
  }
  def.facilities?.slice(0, 3).forEach((f, i) => {
    if (f.special) return;
    const id = gameId(hash, f.id);
    const copy = `${id}@0`;
    if (g.market.some((v) => v.startsWith(`${id}@`))) return;
    g.facilityDeck = g.facilityDeck.filter((v) => v !== copy);
    if (
      g.players.some((p) => Object.values(p.built).some((b) => b.cardId === id))
    )
      return;
    if (g.market[i]) g.facilityDeck.push(g.market[i]);
    g.market[i] = copy;
  });
  def.patterns?.forEach((p) => {
    const id = gameId(hash, p.id);
    if (!g.patterns.includes(id)) {
      const at = g.patterns.findIndex(
        (v) => PATTERN_BY_ID[v].level === p.level,
      );
      if (at >= 0) g.patterns[at] = id;
      else g.patterns.push(id);
    }
    if (setup.city && !me.claims.some((v) => v.patternId === id))
      buildShape(g, me, id);
  });
  // The author's own events come up first, to be seen without a long game.
  for (const e of def.scenario?.events?.cards ?? []) {
    const id = gameId(hash, e.id);
    const deck = g.eventDecks[e.tier];
    if (deck.includes(id)) {
      deck.splice(deck.indexOf(id), 1);
      deck.unshift(id);
    }
  }
  if (def.company) {
    const id = gameId(hash, def.company.id);
    if (!g.activeEnterprises.includes(id)) {
      const at = g.activeEnterprises.findIndex((v) => v !== "rhine");
      const [old] = g.activeEnterprises.splice(at < 0 ? 0 : at, 1, id);
      for (const p of g.players) {
        delete p.enterprise[old];
        p.enterprise[id] ??= 0;
      }
      g.enterpriseDeck = g.enterpriseDeck.filter((v) => v !== id).concat(old);
    }
    me.enterprise[id] = Math.max(me.enterprise[id] ?? 0, setup.level);
  }
}
export function trialIds(def: ModuleDef, hash: string, scope?: TrialScope) {
  if (!scope) return [moduleId(hash, def.id)];
  if (
    !Array.isArray(scope.cards) ||
    !scope.cards.includes(def.id) ||
    !Array.isArray(scope.outside)
  )
    throw Error("试玩选卡记录不完整");
  const ids = [
    ...new Set([
      ...scope.cards.map((id) => moduleId(hash, id)),
      ...scope.outside,
    ]),
  ];
  if (fanSelection(ids).length !== ids.length)
    throw Error("缺少联动卡、外部版本不匹配或同时选择了多个剧本");
  return ids;
}
/** Play up to a real decision in the requested phase, never forge a phase or pending action. */
export function createBench(def: ModuleDef, hash: string, setup: Setup) {
  const ids = trialIds(def, hash, setup.scope);
  const mode = fanMode(ids, {
    expansion: true,
    oripathy: false,
    expert: false,
  });
  const expert = def.expert && gameId(hash, def.expert.id);
  // A map may only be for so many players.
  const seats = seatsOf(ids);
  const count = seats.includes(setup.players) ? setup.players : seats[0];
  if (!count) throw Error("这些卡没有共同支持的人数");
  if (setup.layout?.length && count !== setup.players)
    throw Error("已保存布局的人数与剧本不符，请重新摆局");
  if (setup.role && !def.roles?.some((r) => r.id === setup.role))
    throw Error("指定的开局角色已不存在，请重新摆局");
  const phase = setup.phase ?? "actions";
  const people = NAMES.slice(0, count).map((name, i) => ({
    id: `bench-${i + 1}`,
    name,
  }));
  const target = setup.trialSeat;
  if (
    target !== undefined &&
    (!Number.isInteger(target) || target < 0 || target >= count)
  )
    throw Error("测试座位超出人数");
  let g = createGame(people, { ...mode, seed: setup.seed, fanCards: ids });
  for (let n = 0; n < 6000; n++) {
    if (g.phase === "finished") break;
    if (g.round > setup.round) break;
    if (
      g.phase === phase &&
      g.round >= setup.round &&
      (phase !== "actions" || settled(g))
    )
      break;
    if (g.round < setup.round) g.firstOverride = 0;
    const id = legalSeat(g);
    if (!id) throw new Error("场面摆不出来，请换一个随机种子");
    let command = botMove(g, id);
    if (expert && g.phase === "setup") {
      const choices = getLegalActions(g, id);
      const mine = choices.filter((a) =>
        JSON.stringify(a.command).includes(expert),
      );
      // Keep the tested entrepreneur for the requested seat.
      if (mine.length)
        command =
          id === (target === undefined ? ME : people[target].id)
            ? mine[0].command
            : (choices.find((a) => !mine.includes(a))?.command ?? command);
    }
    g = applyCommand(g, id, command!);
  }
  if (
    (setup.phase || setup.layout?.length) &&
    (g.round !== setup.round || g.phase !== phase)
  )
    throw Error(
      "指定阶段没有停下供玩家操作的步骤，或已提前结束。请换一个阶段或回合",
    );
  g = structuredClone(g);
  if (phase === "actions") deal(g, def, hash, setup, target ?? g.active);
  delete g.rollback;
  if (setup.layout?.length) arrangeTrial(g, ids, hash, setup.layout);
  return g;
}

export type Trouble = { text: string; count: number };
/** Collects what the rules had to skip while `run` was going. */
export function listening<T>(run: () => T, found: Map<string, number>): T {
  const tell = (_: string, message: string) =>
    void found.set(message, (found.get(message) ?? 0) + 1);
  packTrouble.add(tell);
  try {
    return run();
  } finally {
    packTrouble.delete(tell);
  }
}
export type Use = {
  label: string;
  count: number;
  /** Of these, how many the balance was compared for. */
  measured: number;
  /** Balance change of the player over all uses. */
  sum: Record<Resource, number>;
  influence: number;
  /** What the journal said the first time. */
  example?: string[];
};
export type Report = {
  games: number;
  finished: number;
  steps: number;
  stuck: string[];
  troubles: Map<string, number>;
  uses: Map<string, Use>;
};
export const newReport = (): Report => ({
  games: 0,
  finished: 0,
  steps: 0,
  stuck: [],
  troubles: new Map(),
  uses: new Map(),
});
function useIn(report: Report, label: string): Use {
  const found = report.uses.get(label) ?? {
    label,
    count: 0,
    measured: 0,
    sum: { rock: 0, ore: 0, iron: 0, prime: 0, cash: 0, score: 0 },
    influence: 0,
  };
  report.uses.set(label, found);
  return found;
}
const influence = (g: GameState, id: string) => {
  const p = g.players.find((v) => v.id === id)!;
  return Object.values(g.sites).reduce(
    (n, site) => n + site.slots.filter((v) => v === p.id).length,
    0,
  );
};
/** What a command does with the tested card, if anything. */
function useOf(
  g: GameState,
  id: string,
  c: Command,
  def: ModuleDef,
  hash: string,
): string | undefined {
  const p = g.players.find((v) => v.id === id)!;
  const mine = (v: unknown) =>
    typeof v === "string" &&
    [...(def.roles ?? []), ...(def.patterns ?? [])].some(
      (x) => gameId(hash, x.id) === v,
    );
  if (def.scenario) {
    if (!c.action?.startsWith("table:")) return undefined;
    return getLegalActions(g, id).find((a) => a.command.action === c.action)
      ?.label;
  }
  const nameOf = (v: string) =>
    [...(def.roles ?? []), ...(def.patterns ?? [])].find(
      (x) => gameId(hash, x.id) === v,
    )?.name ?? def.name;
  if (c.type === "role" && mine(p.selected))
    return `${nameOf(p.selected!)} · ${
      { strategy: "策略", tactic: "计谋" }[c.mode ?? ""] ??
      (c.mode?.startsWith("strategy") ? "策略后计谋" : "计谋后策略")
    }`;
  if (c.type === "special" && mine(c.patternId))
    return `${nameOf(c.patternId!)} · 特殊行动`;
  if (c.type === "declare" && mine(c.patternId))
    return `${nameOf(c.patternId!)} · 宣告`;
  if (
    def.expert?.actions?.length &&
    p.oripathy?.entrepreneur === gameId(hash, def.expert.id)
  ) {
    const text = JSON.stringify(c);
    const { label } =
      getLegalActions(g, id).find((a) => JSON.stringify(a.command) === text) ??
      {};
    return def.expert.actions.find((a) => label?.includes(a.label))?.label;
  }
  return undefined;
}
/** Things of the tested card a player has: seen to grow, it was gained. */
function gained(
  before: GameState,
  after: GameState,
  def: ModuleDef,
  hash: string,
) {
  const out: { label: string; from: number }[] = [];
  const add = (label: string, from = before.log.length) =>
    out.push({ label, from });
  const cards = (g: GameState) =>
    g.players.flatMap((p) => Object.values(p.built).map((b) => b.cardId));
  for (const f of def.facilities ?? []) {
    const id = gameId(hash, f.id);
    const count = (g: GameState) => cards(g).filter((v) => v === id).length;
    if (count(after) > count(before)) add(`${f.name} · 建成`);
  }
  if (def.scenario) {
    const titles = (g: GameState) => g.decision?.title ?? "";
    for (const e of def.scenario.events?.cards ?? [])
      if (
        titles(after).startsWith(`${e.name} ·`) &&
        titles(before) !== titles(after)
      )
        add(`事件 · ${e.name}`);
    for (const m of def.scenario.moments ?? [])
      for (let i = before.log.length; i < after.log.length; i++)
        if (after.log[i].text === `剧本 · ${m.name}`)
          add(`时机 · ${m.name}`, i);
    for (const v of def.scenario.phases ?? [])
      for (let i = before.log.length; i < after.log.length; i++)
        if (after.log[i].text.startsWith(`进入「${v.name}」`))
          add(`阶段 · ${v.name}`, i);
    for (const a of def.scenario.awards?.cards ?? []) {
      const taken = (g: GameState) =>
        !!g.oripathy?.awardsTaken?.[gameId(hash, a.id)];
      if (taken(after) && !taken(before)) add(`授勋 · ${a.name}`);
    }
  }
  if (def.company) {
    const id = gameId(hash, def.company.id);
    after.players.forEach((p, i) => {
      const level = p.enterprise[id] ?? 0;
      if (level > (before.players[i].enterprise[id] ?? 0))
        add(`${def.name} · 升到 ${level} 级`);
    });
    for (let i = before.log.length; i < after.log.length; i++) {
      const { text } = after.log[i];
      const at = text.indexOf(`特效 → ${def.name} · `);
      const level = at >= 0 && /· (\d) 级：/.exec(text.slice(at))?.[1];
      if (level) add(`${def.name} · 触发 ${level} 级特效`, i);
    }
  }
  return out;
}
/** What there is to see of a card; the names are those in a report. */
export function everyUse(def: ModuleDef): string[] {
  const { scenario: s, expert } = def;
  return [
    ...(def.kind === "role" ? (def.roles ?? []) : []).flatMap((r) =>
      ["策略", "计谋"].map((side) => `${r.name} · ${side}`),
    ),
    ...(def.facilities ?? [])
      .filter((f) => !f.special)
      .map((f) => `${f.name} · 建成`),
    ...(def.patterns ?? []).flatMap((p) => [
      `${p.name} · 宣告`,
      ...(p.special?.length ? [`${p.name} · 特殊行动`] : []),
    ]),
    ...(def.company
      ? [
          // The bench starts at the first level.
          ...[2, 3, 4, 5].map((n) => `${def.name} · 升到 ${n} 级`),
          ...Object.keys(def.company.effects ?? {}).map(
            (n) => `${def.name} · 触发 ${n} 级特效`,
          ),
        ]
      : []),
    ...(expert?.actions ?? []).map((a) => a.label),
    ...(s?.actions ?? []).map((a) => a.label),
    ...(s?.phases ?? []).map((v) => `阶段 · ${v.name}`),
    ...(s?.moments ?? []).map((m) => `时机 · ${m.name}`),
    ...(s?.events?.cards ?? []).map((e) => `事件 · ${e.name}`),
    ...(s?.awards?.cards ?? []).map((a) => `授勋 · ${a.name}`),
  ];
}
/** Those a report has nothing about; both sides in one go count for both. */
export function unseen(def: ModuleDef, report: Report): string[] {
  const seen = [...report.uses.keys()];
  return everyUse(def).filter((label) => {
    const [name, side] = label.split(/ · (?=策略$|计谋$)/);
    return side
      ? !seen.some((v) => v.startsWith(`${name} · `) && v.includes(side))
      : !seen.includes(label);
  });
}
/**
 * One whole game, a slice at a time. Now and then a bot does something at
 * random, so that rarely chosen sides of the card are tried as well.
 */
export type BenchProbe = {
  /** A local author scenario may resume at a configured phase instead of round one. */
  scenario?: { maxSteps: number };
  run: (work: () => GameState, id?: string, command?: Command) => GameState;
  dealt: (g: GameState) => void;
  stopped?: () => void;
};
/** Reproduce the automatic table's between-round deal in a local replay. */
export function redeal(
  g: GameState,
  def: ModuleDef,
  hash: string,
  setup: Setup,
) {
  const roles = (def.roles ?? []).map((r) => r.id);
  const next = structuredClone(g);
  deal(
    next,
    def,
    hash,
    {
      ...setup,
      rich: false,
      role: roles.length ? roles[g.round % roles.length] : undefined,
    },
    setup.trialSeat ?? (def.expert ? 0 : g.round % g.players.length),
  );
  return next;
}
export function* playGame(
  def: ModuleDef,
  hash: string,
  setup: Setup,
  report: Report,
  probe?: BenchProbe,
): Generator<void> {
  let roll = setup.seed * 7919 + 1;
  const random = () => (roll = (roll * 48271) % 2147483647) / 2147483647;
  report.games++;
  let g: GameState;
  try {
    g = listening(
      () =>
        probe
          ? probe.run(() => createBench(def, hash, probe.scenario ? setup : { ...setup, round: 1 }))
          : createBench(def, hash, { ...setup, round: 1 }),
      report.troubles,
    );
  } catch (e) {
    report.stuck.push(
      `种子 ${setup.seed}：${e instanceof Error ? e.message : e}`,
    );
    return;
  }
  probe?.dealt(g);
  yield;
  const memories = new Map<string, BotMemory>();
  const strategyBook: StrategyBook = new Map();
  let dealt = probe?.scenario ? g.round : 1;
  let open: { label: string; id: string; before: GameState } | null = null;
  /** Uses whose lines in the journal are still being written. */
  let telling: { label: string; from: number }[] = [];
  for (let n = 0; g.phase !== "finished"; n++) {
    if (probe?.scenario && n >= Math.min(6000, probe.scenario.maxSteps) &&
        !(setup.through && g.round > setup.through)) {
      report.stuck.push(`种子 ${setup.seed}：达到 ${n} 步预算`);
      return;
    }
    if (n > 6000) {
      report.stuck.push(`种子 ${setup.seed}：走了 6000 步还没有结束`);
      return;
    }
    if (telling.length && settled(g)) {
      for (const { label, from } of telling)
        useIn(report, label).example ??= g.log
          .slice(from)
          .slice(0, 12)
          .map((line) => {
            const name = g.players.find((p) => p.id === line.actor)?.name;
            return name ? `${name}：${line.text}` : line.text;
          });
      telling = [];
    }
    if (open && settled(g)) {
      const { label, id, before } = open;
      const was = before.players.find((p) => p.id === id)!.wallet;
      const now = g.players.find((p) => p.id === id)!.wallet;
      const use = useIn(report, label);
      use.count++;
      use.measured++;
      for (const r of RESOURCES) use.sum[r] += now[r] - was[r];
      use.influence += influence(g, id) - influence(before, id);
      open = null;
    }
    if (setup.through && g.round > setup.through) {
      probe?.stopped?.();
      report.finished++;
      return;
    }
    if (g.phase === "actions" && settled(g) && dealt < g.round) {
      dealt = g.round;
      g = redeal(g, def, hash, setup);
      probe?.dealt(g);
    }
    const id = legalSeat(g);
    if (!id) {
      report.stuck.push(`种子 ${setup.seed}：第 ${g.round} 回合没有人能行动`);
      return;
    }
    let command: Command | null = null;
    if (setup.strategy && def.strategy) {
      try {
        command = strategyChoice(
          projectView(g, id), def.strategy, setup.seed, strategyBook, moduleId(hash, def.id),
        )?.command ?? null;
      } catch (e) {
        report.stuck.push(`种子 ${setup.seed}，第 ${g.round} 回合：人机无法决策 · ${e instanceof Error ? e.message : e}`);
        return;
      }
    }
    if (!command && !setup.difficulty && (random() < 0.25 || open)) {
      const actions = getLegalActions(g, id).filter(
        (a) => a.command.type !== "undo",
      );
      if (actions.length)
        command = actions[Math.floor(random() * actions.length)].command;
    }
    if (setup.curious && !open && settled(g) && !(setup.strategy && def.strategy && command)) {
      const fresh = getLegalActions(g, id).find((a) => {
        if (!["ability", "special", "declare"].includes(a.command.type))
          return false;
        const label = useOf(g, id, a.command, def, hash);
        return !!label && !report.uses.has(label);
      });
      if (fresh) command = fresh.command;
    }
    if (
      setup.sides &&
      id ===
        (setup.trialSeat === undefined ? ME : g.players[setup.trialSeat].id) &&
      g.decision?.kind === "o:dilemma"
    ) {
      const side = setup.sides[(g.round - 1) / 2];
      command =
        getLegalActions(g, id).find((a) => a.command.optionId === side)
          ?.command ?? command;
    }
    try {
      if (setup.difficulty && !command) {
        // Seat view only. Avoid a wall-clock search budget changing the result of paired trials.
        const move = planBotTurn(
          projectView(g, id),
          { difficulty: setup.difficulty, persona: "balanced" },
          memories.get(id),
          String(setup.seed),
        );
        memories.set(id, move.memory);
        command = move.action?.command ?? null;
      }
      command ??= botMove(g, id);
      if (!command) {
        report.stuck.push(`种子 ${setup.seed}，第 ${g.round} 回合：人机无法决策`);
        return;
      }
      const label: string | undefined = open
        ? undefined
        : useOf(g, id, command!, def, hash);
      if (label) open = { label, id, before: g };
      if (label) telling.push({ label, from: g.log.length });
      const before: GameState = g;
      g = listening(
        () =>
          probe
            ? probe.run(() => applyCommand(g, id, command!), id, command!)
            : applyCommand(g, id, command!),
        report.troubles,
      );
      for (const { label, from } of gained(before, g, def, hash)) {
        useIn(report, label).count++;
        telling.push({ label, from });
      }
    } catch (e) {
      report.stuck.push(
        `种子 ${setup.seed}，第 ${g.round} 回合：${e instanceof Error ? e.message : e}`,
      );
      return;
    }
    report.steps++;
    if (n % 4 === 3) yield;
  }
  report.finished++;
}

/** Moves played at the bench, kept to see whether a change alters them. */
export type SavedTest = {
  name: string;
  card: string;
  hash: string;
  setup: Setup;
  moves: { id: string; command: Command }[];
  expect: string[];
  more?: string[];
};
/** New recordings also compare custom counters. Never include private state. */
export function trialValues(
  g: GameState,
  def: ModuleDef,
  hash: string,
  setup: Setup,
) {
  const fields = layoutFields(g, trialIds(def, hash, setup.scope), hash);
  return fields
    .filter(
      (f) =>
        f.id.includes(',"good",') || (f.group === "变量与状态" && !f.private),
    )
    .map(
      (f) => g.players[f.seat].name + " · " + f.label + " = " + String(f.value),
    )
    .sort();
}
/** The outcome in words, one line for each player. */
export const outcome = (g: GameState) =>
  g.players.map(
    (p) =>
      `${p.name}：${RESOURCES.map((r) => `${RESOURCE_NAMES[r]} ${p.wallet[r]}`).join("，")}，影响力 ${influence(g, p.id)}，手牌 ${p.hand.length}，弃牌 ${p.discard.length}，留场 ${p.persistent.length}，设施 ${Object.keys(p.built).length}`,
  );
/** Plays a kept test again; the lines that came out differently. */
export function runTest(def: ModuleDef, hash: string, test: SavedTest) {
  // A changed pack has new ids, so the old ones in the moves are renamed.
  const moves = JSON.parse(
    JSON.stringify(test.moves).replaceAll(test.hash, hash),
  ) as SavedTest["moves"];
  const troubles = new Map<string, number>();
  try {
    let g = createBench(def, hash, test.setup);
    moves.forEach(({ id, command }, i) => {
      try {
        g = listening(() => applyCommand(g, id, command), troubles);
      } catch (e) {
        throw new Error(
          `第 ${i + 1} 步做不了了：${e instanceof Error ? e.message : e}`,
        );
      }
    });
    const now = outcome(g);
    const extra = test.more ? trialValues(g, def, hash, test.setup) : [];
    return [
      ...(test.more && JSON.stringify(extra) !== JSON.stringify(test.more)
        ? [
            "自定资源或公开变量发生变化",
            ...test.more
              .filter((v) => !extra.includes(v))
              .map((v) => "原来 " + v),
            ...extra
              .filter((v) => !test.more?.includes(v))
              .map((v) => "现在 " + v),
          ]
        : []),
      ...troubles.keys(),
      ...now.flatMap((line, i) =>
        line === test.expect[i]
          ? []
          : [`原来 ${test.expect[i]}`, `现在 ${line}`],
      ),
    ];
  } catch (e) {
    return [e instanceof Error ? e.message : String(e)];
  }
}
