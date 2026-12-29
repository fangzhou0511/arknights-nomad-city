/**
 * Entries for a scenario: a card pack module that changes the table instead
 * of adding a card. A game without one never gets past the first line here.
 */
import { EVENT_BY_ID, EVENTS } from "../data.ts";
import { currency, produce } from "../mods/economy.ts";
import type {
  GameState,
  LegalAction,
  Option,
  Player,
  Reward,
  ScoreLine,
  Step,
} from "../types.ts";
import { context, fanApiFor, fanModule } from "./index.ts";
import type {
  FanApi,
  FanContext,
  FanScenario,
  TableAward,
  TableEvent,
  TableGood,
  TableMoment,
  TableTeams,
} from "./types.ts";

type Table = Pick<GameState, "script" | "economies">;
export const OFFICIAL_AWARDS = ["1184", "1185", "1186", "1187"];
/** The scenario among a table's chosen cards; there is at most one. */
export const scenarioIds = (chosen: readonly string[] = []) =>
  chosen.filter((id) => fanModule(id)?.scenario);
export const scriptOf = (s: Table): FanScenario | undefined =>
  s.script ? fanModule(s.script)?.scenario : undefined;
const about = (s: GameState, id: string, api = fanApiFor(s)): FanContext =>
  context(fanModule(s.script!)!, s, id, api);

type Seated = Table & { players: readonly { id: string }[] };
export const teamsOf = (s: Table): TableTeams | undefined => scriptOf(s)?.teams;
/** The number of a player's team, from 0; none at an ordinary table. */
export function teamOf(s: Seated, id: string): number | undefined {
  const teams = teamsOf(s);
  const seat = teams ? s.players.findIndex((v) => v.id === id) : -1;
  return seat < 0 ? undefined : seat % teams!.count;
}
export const teamName = (s: Table, team: number) =>
  teamsOf(s)?.names[team] || `${"甲乙丙"[team]}队`;
/** The others of a player's team. */
export function partners(s: Seated, id: string): string[] {
  const team = teamOf(s, id);
  return team === undefined
    ? []
    : s.players
        .filter((p) => p.id !== id && teamOf(s, p.id) === team)
        .map((p) => p.id);
}
/** Whose roads are as good as one's own, and whose influence is safe. */
export const sharesRoads = (s: Seated, id: string) =>
  teamsOf(s)?.roads ? partners(s, id) : [];
export const spares = (s: Seated, id: string) =>
  teamsOf(s)?.safe ? partners(s, id) : [];
export type TeamStanding = { team: number; members: string[]; total: number };
/** Every team with its points, the best first. */
export function teamStandings(
  s: Seated,
  lines: readonly Pick<ScoreLine, "playerId" | "total">[],
): TeamStanding[] {
  const teams = teamsOf(s);
  if (!teams || !lines.length) return [];
  return Array.from({ length: teams.count }, (_, team) => {
    const own = lines.filter((v) => teamOf(s, v.playerId) === team);
    const totals = own.map((v) => v.total);
    return {
      team,
      members: own.map((v) => v.playerId),
      total:
        teams.score === "lowest"
          ? Math.min(...totals)
          : totals.reduce((a, b) => a + b, 0),
    };
  }).sort((a, b) => b.total - a.total);
}
/** Whether everybody together has done what the scenario asked. */
export function reachedGoal(s: GameState) {
  const goal = teamsOf(s)?.goal;
  return goal && { won: goal.won(about(s, s.players[0].id)), text: goal.text };
}

export const goodsOf = (s: Table): TableGood[] => {
  const base = scriptOf(s)?.goods ?? [];
  if (!s.economies?.length) return base;
  return [
    ...base,
    ...s.economies.flatMap((row) =>
      row.economy.goods.map((g) => ({
        id: g.id,
        name: g.name,
        color: g.color ?? "#c98f4a",
        icon: g.icon,
        start: g.start,
        max: g.max,
        rate: g.rate ?? 0,
      })),
    ),
  ];
};
export const goodOf = (s: Table, id: string) =>
  goodsOf(s).find((v) => v.id === id);
/** Adds to a player's own resource or takes away; false when there is too little. */
export function changeGood(
  s: GameState,
  p: Player,
  id: string,
  n: number,
): boolean {
  const own = currency(s, id);
  if (own) return produce(p, own, n);
  const good = goodOf(s, id);
  if (!good) return n >= 0;
  const have = p.goods?.[id] ?? 0;
  if (have + n < 0) return false;
  (p.goods ??= {})[id] = Math.min(good.max, have + n);
  return true;
}
export const goodsText = (s: Table, goods: Record<string, number>) =>
  goodsOf(s)
    .filter((v) => goods[v.id])
    .map((v) => `${goods[v.id]} ${v.name}`)
    .join("、");

export function scriptMoment(s: GameState, id: string, moment: TableMoment) {
  return scriptOf(s)?.at(about(s, id), moment) ?? [];
}
/** How often a player gathers this round, when the scenario says so. */
export const scriptHarvests = (s: GameState, id: string) =>
  scriptOf(s)?.harvests?.(about(s, id));
export const scriptEnds = (s: GameState) =>
  scriptOf(s)?.ends?.(about(s, s.players[s.first].id));

/** Forgets uses and notes that only count until now. */
export function scriptOver(s: GameState, p: Player, what: "turn" | "round") {
  if (!s.script && !s.commandSources) return;
  if (p.scriptUses) {
    delete p.scriptUses[what];
    if (what === "round") delete p.scriptUses.turn;
  }
  if (!s.script || what !== "round") return;
  const kept = p.fanState?.[s.script];
  for (const [name, zone] of Object.entries(fanModule(s.script)?.zones ?? {}))
    if (zone.round && kept) delete kept[name];
}

const ACTION = "table:";
export const isScriptAction = (action?: string) => !!action?.startsWith(ACTION);
/** The scenario's actions this player may take now, and their usable awards. */
export function scriptActions(s: GameState, p: Player): LegalAction[] {
  const script = scriptOf(s);
  if (!script) return [];
  const ctx = about(s, p.id);
  return [
    ...script.actions.flatMap((a): LegalAction[] =>
      (a.timing === "main" && (s.mainDone || s.extraOnly)) ||
      (p.scriptUses?.[a.per]?.[a.id] ?? 0) >= a.limit ||
      !a.open(ctx)
        ? []
        : [
            {
              id: ACTION + a.id,
              label: a.label(ctx),
              group: a.timing,
              command: { type: "ability", action: ACTION + a.id },
            },
          ],
    ),
    ...(p.oripathy?.awards ?? []).flatMap((id): LegalAction[] => {
      const use = script.awards?.cards.find((v) => v.id === id)?.use;
      return use?.open(ctx)
        ? [
            {
              id: `${ACTION}award:${id}`,
              label: `授勋 · ${use.label}`,
              group: "quick",
              command: { type: "ability", action: `${ACTION}award:${id}` },
            },
          ]
        : [];
    }),
  ];
}
/** Notes the use and gives the steps; `main` when it is a main action. */
export function scriptAct(
  s: GameState,
  p: Player,
  action: string,
): { main: boolean; steps: Step[] } {
  const script = scriptOf(s)!;
  const ctx = about(s, p.id);
  const name = action.slice(ACTION.length);
  if (name.startsWith("award:")) {
    const id = name.slice("award:".length);
    p.oripathy!.awards = p.oripathy!.awards.filter((v) => v !== id);
    return {
      main: false,
      steps: script.awards!.cards.find((v) => v.id === id)!.use!.run(ctx),
    };
  }
  const found = script.actions.find((a) => a.id === name)!;
  const uses = ((p.scriptUses ??= {})[found.per] ??= {});
  uses[found.id] = (uses[found.id] ?? 0) + 1;
  return { main: found.timing === "main", steps: found.run(ctx) };
}

export function scriptScores(s: GameState, p: Player): Record<string, number> {
  const script = scriptOf(s);
  const economyPoints = Object.fromEntries(
    (s.economies ?? []).flatMap(({ economy }) =>
      economy.goods
        .filter((g) => g.rate)
        .map((g) => [
          "经济 · " + g.name + " (" + g.id + ")",
          Math.floor(
            ((p.goods?.[g.id] ?? 0) - (p.economyDebt?.[g.id] ?? 0)) / g.rate!,
          ),
        ]),
    ),
  );
  if (!script) return economyPoints;
  const ctx = about(s, p.id);
  return {
    ...script.scores(ctx),
    ...economyPoints,
    ...Object.fromEntries(
      (script.goods ?? [])
        .filter((v) => v.rate)
        .map((v) => [v.name, Math.floor((p.goods?.[v.id] ?? 0) / v.rate)]),
    ),
    ...Object.fromEntries(
      (p.oripathy?.awards ?? []).flatMap((id) => {
        const award = script.awards?.cards.find((v) => v.id === id);
        return award?.points
          ? [[`授勋 · ${award.name}`, award.points(ctx)]]
          : [];
      }),
    ),
  };
}

const TIERS = ["green", "yellow", "red"] as const;
type Tier = (typeof TIERS)[number];
/**
 * The event cards of one colour. The printed four-player ones only come in
 * when the board has more places than the others can fill. With more than
 * four at the table the printed ones may come in twice.
 */
export function eventPool(
  s: Table,
  tier: string,
  players: number,
  places: number,
): string[] {
  const events = scriptOf(s)?.events;
  const all = [
    ...(events?.only
      ? []
      : EVENTS.map((e) => ({ ...e, copies: players > 4 ? 2 : 1 }))),
    ...(events?.cards ?? []),
  ]
    .filter((e) => e.tier === tier)
    .flatMap((e) => Array<typeof e>(e.copies).fill(e));
  const usual = all.filter((e) => players >= 4 || !e.fourOnly);
  return (usual.length < places ? all : usual).map((e) => e.id);
}
const TIER_NAMES: Record<Tier, string> = {
  green: "绿色",
  yellow: "黄色",
  red: "红色",
};
/** What a scenario lacks for this many players, in words. */
export function scriptShortages(
  script: string,
  nodes: { tier: string }[],
  players: number,
): string[] {
  return TIERS.flatMap((tier) => {
    const places = nodes.filter((n) => n.tier === tier).length;
    const cards = eventPool({ script }, tier, players, places).length;
    return cards < places
      ? [`${TIER_NAMES[tier]}探索事件只有 ${cards} 张，地图上要 ${places} 张`]
      : [];
  });
}
export const scriptEvent = (s: Table, id: string): TableEvent | undefined =>
  scriptOf(s)?.events?.cards.find((e) => e.id === id);
export const eventName = (s: Table, id: string) =>
  EVENT_BY_ID[id]?.name ?? scriptEvent(s, id)?.name;
/** The answers of a scenario's event card, each with what it does. */
export function scriptEventOptions(
  s: GameState,
  p: Player,
  event: TableEvent,
  node: string,
  api: FanApi,
): Option[] {
  const ctx = about(s, p.id, api);
  return event.options
    .filter((o) => api.canPay(p, (o.cost ?? {}) as Reward) && o.open(ctx, node))
    .map((o, i) =>
      api.option(
        String(i),
        o.label,
        [
          ...(o.cost ? [api.pay(p.id, o.cost)] : []),
          ...(o.gain ? [api.gain(p.id, o.gain)] : []),
          ...o.then(ctx, node),
        ],
        node,
        event.image,
      ),
    );
}

/** The honours on offer at the start of a game with 感染者之城. */
export function awardPool(s: Table): string[] {
  const awards = scriptOf(s)?.awards;
  return [
    ...(awards?.only ? [] : OFFICIAL_AWARDS),
    ...(awards?.cards ?? []).map((a) => a.id),
  ];
}
export const scriptAward = (s: Table, id: string): TableAward | undefined =>
  scriptOf(s)?.awards?.cards.find((a) => a.id === id);
export function scriptTakeAward(s: GameState, p: Player, id: string): Step[] {
  const award = scriptAward(s, id);
  if (!award || !s.oripathy!.awards.includes(id))
    throw new Error("授勋牌已经被取走");
  s.oripathy!.awards = s.oripathy!.awards.filter((v) => v !== id);
  (s.oripathy!.awardsTaken ??= {})[id] = p.id;
  if (award.kept) p.oripathy!.awards.push(id);
  return award.take(about(s, p.id));
}
/** What a player's honours do in the cleanup. */
export const scriptAwardCleanup = (s: GameState, p: Player): Step[] =>
  scriptOf(s)
    ? (p.oripathy?.awards ?? []).flatMap((id) => {
        const award = scriptAward(s, id);
        return (award?.cleanup?.(about(s, p.id)) ?? []).map((step) => ({
          ...step,
          data: { ...step.data, cleanupText: `授勋：${award!.name}` },
        }));
      })
    : [];
