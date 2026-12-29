import { BASIC, RESOURCES } from "./data.ts";
import { fanExpert, fanRoleLasting } from "./fan/index.ts";
import type { FacilityEffect } from "./fan/types.ts";
import type { Block } from "./mods/blocks.ts";
import { evaluate, formula, walk, type Library } from "./mods/formula.ts";
import { library, type Env } from "./mods/library.ts";
import type { PlayerView, Resource, Reward } from "./types.ts";

type Seat = PlayerView["players"][number];
export type DeferredBlocks = {
  body: readonly Block[];
  saved: Record<string, unknown>;
  role?: string;
};
type Context = {
  cell?: string;
  role?: string;
  company?: string;
  side?: "A" | "B";
  round?: number;
  saved?: Record<string, unknown>;
  // Only the separate long-term forecast can carry persistent state.
  forecast?: { after?: Seat; later: DeferredBlocks[] };
};

// Only built-ins which need public table fields, never the pack's formulas,
// zones, hidden decks, or a hook into the game engine.
const names = new Set([
  "me",
  "others",
  "players",
  "turnOrder",
  "fromMe",
  "self",
  "round",
  "totalRounds",
  "playerCount",
  "activePlayer",
  "startPlayer",
  "expansion",
  "infected",
  "roleBlocked",
  "basics",
  "nodes",
  "roads",
  "sites",
  "companies",
  "market",
  "patterns",
]);
const properties = new Set([
  ...RESOURCES,
  "basicTotal",
  "name",
  "total",
  "city",
  "discard",
  "field",
  "cells",
  "facilities",
  "stacks",
  "claims",
  "roleUsed",
  "expertMarks",
  "count",
  "length",
  "resource",
  "amount",
  "region",
  "isRoad",
]);
const functions = new Set([
  "count",
  "any",
  "all",
  "filter",
  "map",
  "sum",
  "unique",
  "without",
  "tally",
  "first",
  "at",
  "range",
  "min",
  "max",
  "some",
  "height",
  "level",
  "marks",
  "inPlay",
  "usedThisRound",
  "facilityAt",
  "side",
  "ready",
]);
const blank = (v: unknown) => v == null || v === "";
const unknown = (): never => {
  throw new Error("Opaque workshop effect");
};

/** Predict one deterministic path through a pack effect. A failed payment
 * stops the path like the pack runner. An unknown outcome invalidates the
 * entire estimate, even when an earlier block was profitable. */
export function blockEffects(
  view: PlayerView,
  blocks: readonly Block[],
  context: Context = {},
): FacilityEffect[] | undefined {
  const seat = view.players.find((p) => p.id === view.me);
  if (!seat) return;
  // Shadow only the wallet. Spreading the whole seat would read its hand.
  const me: Seat = Object.create(seat, {
    wallet: { value: { ...seat.wallet } },
  });
  const forecast = context.forecast;
  if (forecast) {
    Object.defineProperties(me, {
      persistent: { value: seat.persistent.map((v) => ({ ...v })) },
      availableMarkers: { value: seat.availableMarkers, writable: true },
      discard: { value: [...seat.discard] },
    });
  }
  const effects: FacilityEffect[] = [];
  const vars: Record<string, unknown> = Object.create(null);
  if (context.saved) Object.assign(vars, context.saved);
  for (const key of ["side", "round", "cell", "company"] as const)
    if (context[key] !== undefined) vars[key] = context[key];
  // The shared library also serves the full game runner. The subset above
  // needs only the projection and the local copy of this player's wallet.
  const env = {
    s: view,
    id: me.id,
    me,
    self: context.role,
    fuel: { left: 512 },
  } as unknown as Env;
  let steps = 64;
  let mapChanged = false;
  let upgraded = false;
  const payable = (
    cost: Reward,
    who = me.id,
    spending = false,
    plain = false,
  ) => {
    const p = who === me.id ? me : view.players.find((v) => v.id === who);
    if (!p || upgraded) return unknown();
    if (p.wallet.cash < (cost.cash ?? 0) || p.wallet.prime < (cost.prime ?? 0))
      return false;
    const short = BASIC.reduce(
      (n, r) => n + Math.max(0, (cost[r] ?? 0) - p.wallet[r]),
      0,
    );
    const payer = p.persistent.find(
      (v) => v.roleId === "passenger" || fanRoleLasting(v.roleId)?.paysBasics,
    );
    const tokens = payer
      ? Math.min(payer.markers, fanRoleLasting(payer.roleId)?.paysBasics ?? 2)
      : 0;
    if (short > tokens) return false;
    if (
      spending &&
      tokens &&
      (plain ? short : BASIC.some((r) => (cost[r] ?? 0) > 0))
    )
      return unknown();
    return true;
  };
  const safe: Library<Env> = {
    value(e, key) {
      // A build can replenish the market before this entry resolves.
      if (key === "market" && context.cell !== undefined) return unknown();
      return names.has(key) ? library.value(e, key) : unknown();
    },
    get(e, target, key) {
      if (key === "stock" && !mapChanged && !upgraded)
        return target === me.id
          ? me.availableMarkers
          : (view.players.find((p) => p.id === target)?.availableMarkers ??
              unknown());
      if (
        !properties.has(key) ||
        (upgraded &&
          (RESOURCES.includes(key as Resource) ||
            key === "basicTotal" ||
            key === "total"))
      )
        return unknown();
      return library.get(e, target, key);
    },
    call(e, key, args) {
      if (key === "canPay") return payable(reward(args[0]), args[1] ?? me.id);
      if (!functions.has(key) || (key === "level" && upgraded))
        return unknown();
      if (key === "range" && args[1] - args[0] >= 32) return unknown();
      return library.call(e, key, args);
    },
  };
  function value(v: unknown): any {
    if (typeof v === "number" || typeof v === "boolean" || v == null) return v;
    if (typeof v !== "string" || v.length > 256) return unknown();
    const ast = formula(v);
    let maps = 0;
    walk(ast, (node, params) => {
      if (--env.fuel.left < 0 || (node[0] === "fn" && params.length)) unknown();
      // Repeated mappings could duplicate every element on every pass.
      if (node[0] === "call" && node[1] === "map" && ++maps > 1) unknown();
    });
    return evaluate(ast, vars, env, safe);
  }
  const yes = (v: unknown) => blank(v) || !!value(v);
  const number = (v: unknown, fallback = 0) => {
    const n = blank(v) ? fallback : Math.floor(Number(value(v)));
    return Number.isSafeInteger(n) && Math.abs(n) <= 10000 ? n : unknown();
  };
  function reward(input: unknown, fields = false): Reward {
    if (!input || typeof input !== "object" || Array.isArray(input))
      return unknown();
    const out: Reward = {};
    for (const [k, v] of Object.entries(input)) {
      const r = k as Resource;
      if (!RESOURCES.includes(r)) return unknown();
      const n = fields ? number(v) : Number(v);
      if (!Number.isSafeInteger(n) || Math.abs(n) > 10000) return unknown();
      if (n) out[r] = n;
    }
    return out;
  }
  function remember(name: string, v: unknown) {
    if (
      typeof name !== "string" ||
      name.length > 64 ||
      !(
        typeof v === "boolean" ||
        (typeof v === "string" && v.length <= 128) ||
        (typeof v === "number" && Number.isFinite(v)) ||
        v === null
      )
    )
      unknown();
    vars[name] = v;
  }
  function run(list: readonly Block[], depth: number): "break" | "stop" | void {
    if (!Array.isArray(list) || depth > 8 || list.length > 64) return unknown();
    for (const b of list) {
      if (--steps < 0) return unknown();
      if (!yes(b.when)) continue;
      if (b.do === "stop" || b.do === "break") return b.do;
      if (b.do === "log" || b.do === "sound") continue;
      if (forecast && b.do === "later") {
        if (forecast.later.length >= 4 || !Array.isArray(b.body))
          return unknown();
        forecast.later.push({
          body: b.body,
          saved: { ...vars },
          role: context.role,
        });
        continue;
      }
      if (
        forecast &&
        context.role &&
        ["stay", "marks", "endStay", "oncePerRound"].includes(b.do)
      ) {
        const role = context.role;
        if (!blank(b.role) && value(b.role) !== role) return unknown();
        const card = me.persistent.find((p) => p.roleId === role);
        const lasting = fanRoleLasting(role);
        if (b.do === "stay") {
          const markers = number(b.marks);
          // An optional token allocation opens another choice.
          if (
            card ||
            markers < 0 ||
            markers > me.availableMarkers ||
            (markers && !b.fixed)
          )
            return unknown();
          me.persistent.push({ roleId: role, markers, stash: [] });
          me.availableMarkers -= markers;
        } else if (card) {
          if (b.do === "oncePerRound") card.usedRound = view.round;
          if (b.do === "marks") {
            const add = number(b.add);
            const cap = lasting?.cap || Infinity;
            const change = Math.max(
              -card.markers,
              Math.min(
                add,
                me.availableMarkers,
                Math.max(0, cap - card.markers),
              ),
            );
            card.markers += change;
            me.availableMarkers -= change;
            if (add >= 0 || card.markers || !lasting?.discardAtZero) continue;
          }
          if (b.do !== "oncePerRound") {
            me.persistent.splice(me.persistent.indexOf(card), 1);
            me.availableMarkers += card.markers;
            if (b.to !== "hand") me.discard.push(role);
          }
        }
        continue;
      }
      if (b.do === "set") {
        remember(b.name, value(b.to));
        continue;
      }
      if (b.do === "if") {
        const hit = yes(b.if);
        if (hit && number(b.every, 1) > 1) return unknown();
        const result = run((hit ? b.then : b.else) ?? [], depth + 1);
        if (result) return result;
        continue;
      }
      if (b.do === "repeat" || b.do === "each" || b.do === "while") {
        const items = b.do === "each" ? value(b.in) : undefined;
        if (b.do === "each" && !Array.isArray(items)) return unknown();
        const size = b.do === "repeat" ? number(b.times) : items?.length;
        if (size > 32) return unknown();
        for (let i = 0; b.do === "while" ? yes(b.while) : i < size; i++) {
          if (--steps < 0 || i >= 32) return unknown();
          if (b.do !== "while") {
            const name = b.as || "time";
            remember(name, items ? items[i] : i + 1);
            remember(name + "No", i);
          }
          const result = run(b.body, depth + 1);
          if (result === "stop") return result;
          if (result === "break") break;
        }
        continue;
      }
      if (!blank(b.who) && value(b.who) !== me.id) return unknown();
      if (b.do === "gain" || b.do === "pay") {
        if (b.harvest) return unknown();
        const delta =
          typeof b.res === "string"
            ? reward(value(b.res))
            : reward(b.res, true);
        if (delta.score && fanExpert(me.oripathy?.entrepreneur)?.scoreOverride)
          return unknown();
        if (b.do === "pay" && !payable(delta, me.id, true, b.plain))
          return "stop";
        for (const r of RESOURCES) {
          if (!delta[r]) continue;
          if (b.do === "pay") delta[r] = -delta[r]!;
          me.wallet[r] += delta[r]!;
        }
        effects.push({ kind: "gain", reward: delta });
        continue;
      }
      // A future placement, removal or upgrade has no known target yet.
      if (forecast) return unknown();
      const count = number(b.count, 1);
      if (count < 0 || count > 32 || !blank(b.at)) return unknown();
      if (b.do === "place" && !b.ordinary) {
        effects.push({ kind: "place", count });
        mapChanged = true;
      } else if (b.do === "remove") {
        const who = blank(b.whose) ? "any" : b.whose;
        if (!["any", "self", "opponent"].includes(who)) return unknown();
        effects.push({ kind: "remove", count, who });
        mapChanged = true;
      } else if (b.do === "upgrade" && !b.all && blank(b.except)) {
        effects.push({ kind: "upgrade", count });
        upgraded = true;
      } else return unknown();
    }
  }
  try {
    run(blocks, 0);
    if (forecast) forecast.after = me;
    return effects;
  } catch {
    return undefined;
  }
}
