import { blockEffects, type DeferredBlocks } from "./bot-effect-blocks.ts";
import { dilemmaSlot, roundsLeft } from "./bot-pace.ts";
import { resourceValues } from "./bot-resources.ts";
import { RESOURCES } from "./data.ts";
import { workshopExpert, workshopRole } from "./fan/index.ts";
import type { Block } from "./mods/blocks.ts";
import type { ActionDef, ExpertDef } from "./mods/compile.ts";
import type { LegalAction, PlayerView, Wallet } from "./types.ts";

type Seat = PlayerView["players"][number];
type Path = { seat: Seat; later: DeferredBlocks[] };
const withSeat = (v: PlayerView, seat: Seat): PlayerView => ({
  ...v,
  players: v.players.map((p) => (p.id === seat.id ? seat : p)),
});
// Keep the public projection intact, including the private fields we never read.
const patch = (p: Seat, fields: Partial<Seat>): Seat =>
  Object.create(p, Object.getOwnPropertyDescriptors(fields));

function follow(
  v: PlayerView,
  path: Path,
  blocks: readonly Block[],
  context: Parameters<typeof blockEffects>[2] = {},
): Path | undefined {
  const forecast: { after?: Seat; later: DeferredBlocks[] } = {
    later: [...path.later],
  };
  blockEffects(withSeat(v, path.seat), blocks, { ...context, forecast });
  if (forecast.after) return { seat: forecast.after, later: forecast.later };
}

function change(v: PlayerView, before: Seat, after: Seat, value: Wallet) {
  if (RESOURCES.every((r) => before.wallet[r] === after.wallet[r])) return 0;
  const { price } = resourceValues(withSeat(v, before), value);
  return RESOURCES.reduce(
    (n, r) => n + price(r, after.wallet[r] - before.wallet[r]),
    0,
  );
}

function spent(p: Seat, action: ActionDef) {
  const o = p.oripathy;
  if (!o || action.own || action.again || !action.uses) return p;
  return patch(p, {
    oripathy: {
      ...o,
      dilemmas: o.dilemmas.map((d) =>
        d.round === action.uses ? { ...d, used: true } : d,
      ),
    },
  });
}

function settle(v: PlayerView, path: Path): Path | undefined {
  let current: Path = { seat: path.seat, later: [] };
  for (const { body, saved, role } of path.later) {
    const next = follow(v, current, body, { saved, role });
    if (!next) return;
    current = next;
  }
  return current;
}

type Recurring = {
  role?: string;
  cleanup?: Block[];
  actions?: ActionDef[];
  scores?: ExpertDef["scores"];
};

/** Project the cash flows we can already fund. No conjectured harvest,
 * draws or opponents' moves. A cleanup queued during cleanup waits a round. */
function future(
  view: PlayerView,
  start: Path,
  value: Wallet,
  source: Recurring,
) {
  const { role, cleanup, actions, scores } = source;
  if (
    !start.later.length &&
    !actions?.length &&
    !scores?.length &&
    (!cleanup?.length ||
      (role && !start.seat.persistent.some((p) => p.roleId === role)))
  )
    return 0;
  const once = new Set<ActionDef>();
  let path = start;
  let total = 0;
  const left = roundsLeft(view);
  if (left > 12 || (actions?.length ?? 0) > 6) return;
  for (let i = Number(view.phase === "cleanup"); i < left; i++) {
    const round = view.round + i;
    const v = { ...view, round };
    if (i && path.seat.oripathy) {
      const o = path.seat.oripathy;
      path.seat = patch(path.seat, {
        oripathy: {
          ...o,
          dilemmas: o.dilemmas.map((d) => ({ ...d, used: false })),
        },
      });
    }
    const before = path.seat;
    const passive = settle(v, path);
    if (!passive) return;
    // One newly unlocked action per round at most. Mutually exclusive
    // options compete for the same marker. An ordinary main action is lost.
    let best:
      { action: ActionDef; next: Path; net: number; cost: number } | undefined;
    for (const a of actions ?? []) {
      if (once.has(a) || (i === 0 && view.phase === "harvest")) continue;
      const d = before.oripathy?.dilemmas.find((d) => d.round === a.uses);
      if (!d || (!a.own && (!d.marker || d.used))) continue;
      // Availability tests a fresh marker. The action itself sees it spent.
      if (a.when != null) {
        const eligible = blockEffects(withSeat(v, before), [
          { do: "gain", when: a.when, res: {} },
        ]);
        if (!eligible) return;
        if (!eligible.length) continue;
      }
      const immediate = follow(v, { ...path, seat: spent(before, a) }, a.do);
      const candidate = immediate && settle(v, immediate);
      if (!candidate) return;
      const cost = a.timing === "main" ? value.score : 0;
      const net = change(v, passive.seat, candidate.seat, value) - cost;
      if (net > (best?.net ?? 0))
        best = { action: a, next: candidate, net, cost };
    }
    path = best?.next ?? passive;
    if (best?.action.once) once.add(best.action);
    v.phase = "cleanup";
    const active = !role || path.seat.persistent.some((p) => p.roleId === role);
    if (active && cleanup?.length) {
      const next = follow(v, path, cleanup, { role });
      if (!next) return;
      path = next;
    }
    if (i === left - 1 && scores?.length) {
      if (
        scores.length > 8 ||
        scores.some((s) => s.others) ||
        new Set(scores.map((s) => s.name)).size !== scores.length
      )
        return;
      // Score all lines against the same closing position.
      for (const s of scores) {
        const line = follow(v, path, [
          { do: "gain", when: s.when, res: { score: s.points } },
        ]);
        if (!line) return;
        total +=
          ((line.seat.wallet.score - path.seat.wallet.score) * value.score) /
          Math.sqrt(i + 1);
      }
    }
    total +=
      (change(v, before, path.seat, value) - (best?.cost ?? 0)) /
      Math.sqrt(i + 1);
    if (
      role &&
      !path.later.length &&
      (!cleanup?.length || !path.seat.persistent.some((p) => p.roleId === role))
    )
      break;
  }
  return total;
}

function roleBonus(
  v: PlayerView,
  p: Seat,
  role: string,
  play: string,
  value: Wallet,
) {
  const r = workshopRole(role);
  if (!r || p.persistent.some((e) => e.roleId === role)) return 0;
  const select = play === "select";
  function side(order: string) {
    let path: Path = { seat: patch(p, { roleUsedThisTurn: true }), later: [] };
    for (const key of order.split("-")) {
      if (key !== "strategy" && key !== "tactic") return;
      const steps = r![key];
      if (steps === "original") return;
      const gate = key === "strategy" ? r!.canStrategy : r!.canTactic;
      const next = follow(
        v,
        path,
        select ? [{ do: "if", if: gate, then: steps }] : steps,
        { role },
      );
      if (!next) return;
      path = next;
    }
    const now = change(v, p, path.seat, value);
    const later = future(v, path, value, {
      role,
      cleanup: r!.lasting?.cleanup,
    });
    if (later !== undefined) return { now, later };
  }
  if (!select) return side(play)?.later ?? 0;
  const a = side("strategy"),
    b = side("tactic");
  if (!a || !b) return 0;
  // The base score already values the best immediate side.
  const extra =
    Math.max(a.now + a.later, b.now + b.later, 0) - Math.max(a.now, b.now, 0);
  const discard =
    v.decision?.kind === "trim" || v.decision?.kind === "operative-retire";
  return (discard ? -extra : extra) / 2;
}

function dilemma(
  v: PlayerView,
  p: Seat,
  e: ExpertDef,
  side: string,
  value: Wallet,
) {
  if ((side !== "A" && side !== "B") || !p.oripathy) return 0;
  const round = dilemmaSlot(v);
  if (p.oripathy.dilemmas.some((d) => d.round === round)) return 0;
  const marker = !!e.dilemmas[(round - 1) / 2]?.marked?.includes(side);
  const unlocked =
    e.actions?.filter(
      (a) => a.uses === round && (!a.side || a.side === side),
    ) ?? [];
  const stamps = unlocked.filter((a) => a.own && a.stamp && !a.again).length;
  const availableMarkers = p.availableMarkers - Number(marker) - stamps;
  if (availableMarkers < 0) return 0;
  const oripathy: Seat["oripathy"] = {
    ...p.oripathy,
    dilemmas: [...p.oripathy.dilemmas, { round, side, marker, used: false }],
  };
  const initial = { seat: patch(p, { oripathy, availableMarkers }), later: [] };
  const path = follow(v, initial, e.on?.dilemma ?? [], { round, side });
  if (!path) return 0;
  const source = { cleanup: e.on?.cleanup, scores: e.scores };
  const actions = unlocked.filter(
    (a) => !a.again && !a.who && !a.turns?.length,
  );
  const after = future(v, path, value, { ...source, actions });
  if (after === undefined) return 0;
  // Passive income and scoring which already existed are not a new unlock.
  const before = future(v, { seat: p, later: [] }, value, source);
  return before === undefined ? 0 : after - before;
}

/** Extra value only. The caller scores immediate effects separately. */
export function futureBonus(
  view: PlayerView,
  action: LegalAction,
  value: Wallet,
): number {
  const kind = view.decision?.kind;
  const { type, mode, optionId } = action.command;
  if (view.phase === "finished" || roundsLeft(view) <= 0) return 0;
  const select =
    optionId &&
    ["select-role", "operative-draw", "trim", "operative-retire"].includes(
      kind ?? "",
    );
  if (!select && type !== "role" && type !== "ability" && kind !== "o:dilemma")
    return 0;
  const p = view.players.find((p) => p.id === view.me);
  if (!p) return 0;
  let bonus = 0;
  if (select) {
    // A recruit enters the hand. Today's role has already been covered.
    const later =
      (kind === "operative-draw" || kind === "operative-retire") &&
      ["actions", "harvest", "cleanup"].includes(view.phase);
    if (later && roundsLeft(view) <= 1) return 0;
    const next: PlayerView = later
      ? { ...view, round: view.round + 1, phase: "select" }
      : view;
    bonus = roleBonus(next, p, optionId, "select", value);
  } else if (type === "role" && mode) {
    const [, role, play] = mode.startsWith("flow|")
      ? mode.split("|")
      : ["", p.selected, mode];
    if (role && play) bonus = roleBonus(view, p, role, play, value);
  } else {
    const e = workshopExpert(p.oripathy?.entrepreneur ?? "");
    if (!e) return 0;
    if (kind === "o:dilemma")
      bonus = dilemma(view, p, e, optionId ?? "", value);
    else {
      const matches = e.actions?.filter(
        (a) => a.id === action.command.action && !a.who,
      );
      if (matches?.length !== 1) return 0;
      const path = follow(
        view,
        { seat: spent(p, matches[0]), later: [] },
        matches[0].do,
      );
      if (path?.later.length) bonus = future(view, path, value, {}) ?? 0;
    }
  }
  // Limit the influence of an unverified future line to three points.
  const cap = 3 * value.score;
  return Number.isFinite(bonus) ? Math.max(-cap, Math.min(cap, bonus)) : 0;
}
