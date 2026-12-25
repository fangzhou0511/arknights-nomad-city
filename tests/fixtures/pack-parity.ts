import { setImmediate } from "node:timers/promises";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../../packages/rules/src/engine.ts";
import {
  addFanModules,
  FAN_MODULES,
} from "../../packages/rules/src/fan/index.ts";
import { syncFanCards } from "../../packages/rules/src/data.ts";
import { compile } from "../../packages/rules/src/mods/compile.ts";
import { EXAMPLES } from "../../packages/rules/src/mods/examples.ts";
import type { GameState } from "../../packages/rules/src/types.ts";

/**
 * Bookkeeping that only one of the two versions keeps: the code cards have
 * fields of their own for it, the pack cards use their zones. What a player
 * can do and what happens is compared in full.
 */
const PRIVATE = new Set([
  "instructions",
  "partnership",
  "exclusiveCompany",
  "convertedSpecial",
  "freezeRound",
  "harvestTrack",
  "disabledTactics",
  "prediction",
  "revelation",
  "fanState",
  "preview",
]);
type Options = {
  seeds: number[];
  /** Entrepreneurs need the infected expansion and its expert rules. */
  expert?: boolean;
  /** Moves the card is about are picked more often. */
  wish?: RegExp;
};
const seen = (g: GameState) =>
  JSON.stringify(
    g.players.map((p) => projectView(g, p.id)),
    (key, v) =>
      PRIVATE.has(key)
        ? undefined
        : v === "fan-fan-caster-agent"
          ? "hat"
          : v?.kind === "fan-adjust" && v.options
            ? {
                ...v,
                options: v.options.map((o: { label: string }) => o.label),
              }
            : v?.command && /标记供应堆|启示供应堆/.test(v.label ?? "")
              ? v.label
              : v,
  );
/** Whole games of random legal moves; what every player sees after each. */
async function play(ids: string[], seed: number, { expert, wish }: Options) {
  const mods = FAN_MODULES.filter((m) => ids.includes(m.id));
  const roles = mods.flatMap((m) =>
    [
      ...(m.roles ?? []),
      ...Object.values(m.company?.decks ?? {}).flatMap((d) => d.roles),
    ].map((r) => r.card.id),
  );
  const patterns = mods.flatMap((m) =>
    (m.patterns ?? []).map((p) => p.card.id),
  );
  const tiles = mods.flatMap((m) => (m.facilities ?? []).map((f) => f.card.id));
  let g = createGame(
    ["a", "b", "c"].map((id) => ({ id, name: id })),
    {
      seed,
      oripathy: !!expert || seed % 2 === 0,
      expansion: true,
      expert: !!expert,
      fanCards: ids,
    },
  );
  let r = seed * 7919 + 1;
  const random = () => (r = (r * 48271) % 2147483647) / 2147483647;
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  const trail: string[] = [];
  let dealt = 0;
  while (g.phase !== "finished" && trail.length < 5000) {
    if (g.phase === "actions" && dealt < g.round && !g.decision) {
      // The cards under test turn up in every round, with something to spend.
      dealt = g.round;
      g = structuredClone(g);
      const built = new Set(
        g.players.flatMap((p) => Object.values(p.built).map((b) => b.cardId)),
      );
      g.players.forEach((p, i) => {
        const card = roles[(seed * 5 + g.round * 3 + i) % roles.length];
        if (
          card &&
          p.selected &&
          !g.players.some(
            (q) =>
              q.selected === card ||
              q.persistent.some((e) => e.roleId === card) ||
              [q.hand, q.discard, q.removed].some((v) => v.includes(card)),
          )
        ) {
          p.hand.push(p.selected);
          p.selected = card;
        }
        for (const k of ["rock", "ore", "iron"] as const) p.wallet[k] += 2;
        p.wallet.cash += 11;
        if (g.round % 3 === 0) p.wallet.prime += 1;
        const pattern = patterns[(seed + g.round + i) % patterns.length];
        if (pattern)
          p.claims.push({
            patternId: pattern,
            cooldown: 0,
            uses: -1,
            cells: [],
          });
      });
      tiles
        .filter((f) => !built.has(f))
        .slice(0, 3)
        .forEach((f, i) => {
          if (g.market[i]) g.market[i] = f + "@0";
        });
    }
    const id = g.players
      .map((p) => p.id)
      .find((v) => getLegalActions(g, v).length);
    if (!id) throw new Error(`第 ${seed} 局走到 ${trail.length} 步时没人能动`);
    const all = getLegalActions(g, id);
    const matching = (at: RegExp) =>
      all.filter((a) => at.test(a.label + JSON.stringify(a.command)));
    const wanted = wish ? matching(wish) : [];
    const likely = matching(/role|build|special|声|宣告|特殊/);
    let action =
      wanted.length && random() < 0.85
        ? pick(wanted)
        : likely.length && random() < 0.6
          ? pick(likely)
          : pick(all);
    if (action.command.type === "end" && all.length > 1 && random() < 0.6)
      action = pick(all);
    g = applyCommand(g, id, action.command);
    trail.push(seen(g));
    // Lets the test runner report in between.
    if (trail.length % 50 === 0) await setImmediate();
  }
  return { end: g.phase, trail };
}
/** The first step at which the pack version differs from the code, if any. */
export async function compareWithCode(ids: string[], options: Options) {
  const code = [];
  for (const seed of options.seeds) code.push(await play(ids, seed, options));
  const before = [...FAN_MODULES];
  try {
    for (const id of ids)
      FAN_MODULES[FAN_MODULES.findIndex((m) => m.id === id)] = compile(
        EXAMPLES[id],
        { module: id, id: (name) => "fan-" + name },
      );
    addFanModules([]);
    syncFanCards();
    const results = [];
    for (const [i, seed] of options.seeds.entries()) {
      const pack = await play(ids, seed, options);
      const at = code[i].trail.findIndex((v, n) => v !== pack.trail[n]);
      results.push({
        seed,
        end: pack.end,
        steps: pack.trail.length === code[i].trail.length,
        differsAt: at < 0 ? null : at,
      });
    }
    return results;
  } finally {
    FAN_MODULES.splice(0, FAN_MODULES.length, ...before);
    addFanModules([]);
    syncFanCards();
  }
}
export const same = (seeds: number[]) =>
  seeds.map((seed) => ({
    seed,
    end: "finished",
    steps: true,
    differsAt: null,
  }));
