import {
  standings,
  type BotDifficulty,
  type BotPersona,
} from "./bot-personas.ts";
import type { LegalAction, PlayerView, Resource } from "./types.ts";

/**
 * Small traits that make each bot seat feel like a different commander: a
 * hidden quirk, grudges against players who knock out its influence, a
 * spending budget per persona, short public remarks and human-looking
 * mistakes. All of it reads only this seat's view and its own memory.
 */
export const BOT_QUIRKS = ["grudge", "hoarder", "patron", "hunter"] as const;
export type BotQuirk = (typeof BOT_QUIRKS)[number];
export const QUIRK_INFO: Record<BotQuirk, { name: string; motto: string }> = {
  grudge: { name: "记仇", motto: "谁动了它的影响力，它就盯上谁" },
  hoarder: { name: "囤积癖", motto: "舍不得卖掉或花掉资源" },
  patron: { name: "企业偏爱", motto: "认准一家企业持续合作" },
  hunter: { name: "盯紧领先者", motto: "优先压制分数领先的玩家" },
};

/** Per-seat state kept in the bot's memory; absent in rooms saved before it existed. */
export type FlavorState = {
  quirk: BotQuirk;
  /** Times each opponent removed or replaced this seat's influence. */
  grudges: Record<string, number>;
  /** Slots this seat held at its previous decision, as "site:index". */
  slots: string[];
  /** Last log entry already read. */
  logSeq: number;
  /** Company favoured by a "patron" seat, fixed once enterprises are drafted. */
  patron?: string;
  /** Rounds in which this seat already made a public remark. */
  spoke: number[];
};

function fnv(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function mySlots(view: PlayerView) {
  return Object.entries(view.sites).flatMap(([site, s]) =>
    s.slots.flatMap((owner, i) => (owner === view.me ? [`${site}:${i}`] : [])),
  );
}

export function startFlavor(view: PlayerView, seed: string): FlavorState {
  return {
    quirk: BOT_QUIRKS[Math.floor(fnv(`${seed}:${view.me}:quirk`) * 4)],
    grudges: {},
    slots: mySlots(view),
    logSeq: view.log.at(-1)?.seq ?? 0,
    spoke: [],
  };
}

/**
 * Reads what happened since this seat last decided: which of its influence
 * was replaced or removed and by whom. Returns the new state and, at most
 * once per round, a remark for the public log.
 */
export function observe(
  view: PlayerView,
  state: FlavorState,
): { state: FlavorState; remark?: string } {
  const now = mySlots(view);
  const lost = state.slots.filter((slot) => !now.includes(slot));
  const events = view.log.filter((e) => e.seq > state.logSeq);
  const grudges = { ...state.grudges };
  let offender: string | undefined;
  for (const slot of lost) {
    const [site, index] = [
      slot.slice(0, slot.lastIndexOf(":")),
      Number(slot.slice(slot.lastIndexOf(":") + 1)),
    ];
    const occupant = view.sites[site]?.slots[index];
    const remover = events.find(
      (e) =>
        e.actor &&
        e.actor !== view.me &&
        e.text.includes(`移除 ${site} 的影响力`),
    )?.actor;
    const who = occupant && occupant !== view.me ? occupant : remover;
    if (who && view.players.some((p) => p.id === who)) {
      grudges[who] = (grudges[who] ?? 0) + 1;
      offender = who;
    }
  }
  let patron = state.patron;
  if (state.quirk === "patron" && !patron && view.activeEnterprises.length)
    patron =
      view.activeEnterprises[
        Math.floor(fnv(`${view.me}:patron`) * view.activeEnterprises.length)
      ];
  const next: FlavorState = {
    ...state,
    grudges,
    slots: now,
    logSeq: view.log.at(-1)?.seq ?? state.logSeq,
    patron,
  };
  if (!offender || state.spoke.includes(view.round)) return { state: next };
  const name = view.players.find((p) => p.id === offender)?.name ?? "对手";
  const angry = state.quirk === "grudge" || grudges[offender] >= 2;
  return {
    state: { ...next, spoke: [...state.spoke, view.round] },
    remark: angry
      ? `记下了，${name}。这笔账迟早要算`
      : `据点被 ${name} 拆了，下回合见`,
  };
}

/** Public leader by visible standing, when it is someone else. */
function leader(view: PlayerView) {
  const standing = standings(view);
  const top = [...standing].sort((a, b) => b[1] - a[1])[0];
  return top && top[0] !== view.me && top[1] > (standing.get(view.me) ?? 0)
    ? top[0]
    : undefined;
}

const TARGET_KINDS = [
  "remove",
  "replace",
  "opponent",
  "forced-loss",
  "forced-take",
];
const ENTERPRISE_KINDS = [
  "enterprise",
  "upgrade",
  "upgrade-trigger",
  "trigger",
  "trigger-all-company",
  "o:low-trigger",
];

/** Extra score from grudges and quirks, added like a persona bonus. */
export function flavorBonus(
  state: FlavorState | undefined,
  view: PlayerView,
  action: LegalAction,
  kind: string,
  id: string,
): number {
  if (!state) return 0;
  let bonus = 0;
  if (TARGET_KINDS.includes(kind) && action.target) {
    const owner =
      view.sites[action.target]?.slots[Number(id.split(":").at(-1))];
    if (owner && owner !== view.me) {
      const grudge = Math.min(state.grudges[owner] ?? 0, 3);
      bonus += grudge * (state.quirk === "grudge" ? 3 : 1.5);
      if (state.quirk === "hunter" && owner === leader(view)) bonus += 4;
    }
  }
  if (state.quirk === "patron" && state.patron) {
    if (ENTERPRISE_KINDS.includes(kind) && id.split(":")[0] === state.patron)
      bonus += 5;
    if (kind === "company-draft" && id === state.patron) bonus += 4;
  }
  if (state.quirk === "hoarder" && kind === "sell")
    bonus += ["done", "skip", "no"].includes(id) ? 3 : 0;
  return bonus;
}

/**
 * Spending budget: how much a persona or quirk holds on to each resource.
 * Conservative seats are stingy with coupons, aggressive ones pay tolls
 * freely (only with the expansion: in the base game it cost the aggressive
 * seat 0.07 in finishing place), hoarders keep raw materials.
 */
export function budgetScale(
  persona: BotPersona,
  quirk?: BotQuirk,
  expansion = true,
): Partial<Record<Resource, number>> {
  const scale: Partial<Record<Resource, number>> = {};
  if (persona === "conservative") scale.cash = 1.3;
  // The company seat keeps what its enterprises bring in.
  if (persona === "company") {
    scale.rock = 1.1;
    scale.ore = 1.1;
    scale.iron = 1.1;
  }
  if (persona === "aggressive" && expansion) scale.cash = 0.8;
  if (quirk === "hoarder") {
    scale.rock = 1.15;
    scale.ore = 1.15;
    scale.iron = 1.15;
    scale.prime = 1.2;
  }
  return scale;
}

/** Opening line once a chosen persona sits down; random personas stay quiet. */
export function openingRemark(persona: BotPersona) {
  return {
    balanced: "按部就班，看局面行事",
    aggressive: "这片荒野的每个区块，都要插上我的旗",
    conservative: "稳扎稳打，先把仓库填满",
    builder: "城市要一层一层盖起来",
    company: "企业的门路，就是我的门路",
  }[persona];
}

type Ranked = { action: LegalAction; score: number };

/**
 * A human-looking slip instead of a random second choice: easy seats may
 * forget a special action, grab the most immediate income or take a close
 * runner-up; normal seats only err between near-equal options.
 */
export function humanSlip(
  ranked: Ranked[],
  difficulty: BotDifficulty,
  roll: (salt: string) => number,
  /** Overrides the tier's chance of a slip. */
  slip?: number,
): Ranked | undefined {
  const best = ranked[0];
  const sensible = ranked.filter((r) => r.score > -50);
  if (!best || sensible.length < 2) return best;
  if (difficulty === "hard") return best;
  const chance =
    slip ??
    (difficulty === "beginner" ? 0.45 : difficulty === "easy" ? 0.3 : 0.12);
  if (roll("slip") >= chance) return best;
  // A beginner seat simply picks among its first few sensible options.
  if (difficulty === "beginner") {
    const options = sensible.slice(0, 4);
    return options[Math.floor(roll("pick") * options.length)];
  }
  const close =
    sensible[1].score >= best.score - Math.max(2, Math.abs(best.score) * 0.1);
  if (difficulty === "normal") return close ? sensible[1] : best;
  const kind = roll("kind");
  if (kind < 0.35) {
    // Forgets the special, declaration or ability it could have used.
    const fancy = ["special", "declare", "ability"];
    if (fancy.includes(best.action.command.type)) {
      const plain = sensible.find(
        (r) => !fancy.includes(r.action.command.type),
      );
      if (plain) return plain;
    }
  } else if (kind < 0.65) {
    // Grabs whatever pays out right now among its top options.
    const gain = (r: Ranked) =>
      [...r.action.label.matchAll(/获得\s*(\d+)/g)].reduce(
        (n, m) => n + Number(m[1]),
        0,
      );
    const greedy = sensible.slice(0, 4).sort((a, b) => gain(b) - gain(a))[0];
    if (gain(greedy) > 0) return greedy;
  }
  const options = sensible.slice(1, 3);
  return options[Math.floor(roll("pick") * options.length)];
}
