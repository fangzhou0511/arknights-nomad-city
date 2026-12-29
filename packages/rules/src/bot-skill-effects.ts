import { blockEffects } from "./bot-effect-blocks.ts";
import { dilemmaSlot } from "./bot-pace.ts";
import { DEFAULT_WEIGHTS } from "./bot-weights.ts";
import {
  BASIC,
  FACILITY_BY_ID,
  RESOURCES,
  RESOURCE_NAMES,
  ROLE_BY_ID,
} from "./data.ts";
import {
  facilityEffects,
  fanExpert,
  fanRoleLasting,
  isFanId,
  workshopExpert,
  workshopFacility,
  workshopRole,
} from "./fan/index.ts";
import type { FacilityEffect } from "./fan/types.ts";
import type { LegalAction, PlayerView } from "./types.ts";

type Seat = PlayerView["players"][number];
const me = (v: PlayerView) => v.players.find((p) => p.id === v.me)!;
function withSeat(v: PlayerView, patch: Partial<Seat>): PlayerView {
  return {
    ...v,
    players: v.players.map((p) => (p.id === v.me ? { ...p, ...patch } : p)),
  };
}

function roleMove(v: PlayerView, action: LegalAction) {
  const { mode, type, optionId } = action.command;
  if (type === "role" && mode) {
    if (mode.startsWith("flow|")) {
      const [, role, play] = mode.split("|");
      if (me(v).coveredFlows?.includes(role)) return { role, play };
      return;
    }
    const role = me(v).selected;
    if (role) return { role, play: mode };
  }
  if (
    optionId &&
    ["select-role", "operative-draw", "operative-retire", "trim"].includes(
      v.decision?.kind ?? "",
    )
  )
    return { role: optionId, play: "select" };
}

/** Opaque hand-written plugins can still be tried by the engine. An ordinary
 * printed entry already handled by facilityEffects needs no extra trial. */
export function isSkillCandidate(
  view: PlayerView,
  action: LegalAction,
): boolean {
  const kind = view.decision?.kind;
  if (kind === "build") {
    const card = action.id.split("@")[0];
    const f = FACILITY_BY_ID[card];
    return (
      isFanId(card) && !!f && f.effect !== "none" && !facilityEffects(card)
    );
  }
  const move = roleMove(view, action);
  if (move) return isFanId(move.role) && !!ROLE_BY_ID[move.role];
  if (kind === "o:dilemma" || action.id.startsWith("expert:")) {
    const guest = /^expert:guest:(\d+)/.exec(action.id);
    const owner = guest
      ? view.players.find((v) => v.seat === Number(guest[1]))
      : me(view);
    return !!fanExpert(owner?.oripathy?.entrepreneur);
  }
  return false;
}

// Construction pays first, then changes the city and grants the printed
// points. Return only the entry effects: the build scorer prices the rest.
function entry(view: PlayerView, p: Seat, action: LegalAction) {
  const [instance, cell, mode] = action.id.split(":");
  const id = instance.split("@")[0];
  const f = workshopFacility(id);
  if (
    !f?.entry ||
    f.entry === "original" ||
    !/^(?:[0-9]|1[01])$/.test(cell) ||
    p.built[cell]
  )
    return;
  if (f.points && fanExpert(p.oripathy?.entrepreneur)?.scoreOverride) return;
  const wallet = { ...p.wallet };
  const price = action.label.split(" · ").at(-1)!;
  if (price !== "免费") {
    if (
      !["cash", "resources"].includes(mode) ||
      view.players.some((v) => {
        const e = fanExpert(v.oripathy?.entrepreneur);
        return (
          e?.swaps ||
          (mode === "resources" &&
            v !== p &&
            (e?.subsidy ||
              (v.oripathy?.entrepreneur === "martin" &&
                v.oripathy.dilemmas.some((d) => d.round === 5))))
        );
      })
    )
      return;
    for (const part of price.split("、")) {
      const match = /^(\d{1,6}) (\S+)$/.exec(part);
      const r = match && RESOURCES.find((r) => RESOURCE_NAMES[r] === match[2]);
      if (
        !match ||
        !r ||
        (BASIC.includes(r) &&
          p.persistent.some(
            (x) =>
              x.markers > 0 &&
              (x.roleId === "passenger" ||
                fanRoleLasting(x.roleId)?.paysBasics),
          ))
      )
        return;
      wallet[r] -= Number(match[1]);
      if (r !== "score" && wallet[r] < 0) return;
    }
  }
  wallet.score += f.points;
  const built = { ...p.built, [cell]: { cardId: id, used: false } };
  return blockEffects(withSeat(view, { wallet, built }), f.entry, { cell });
}

// Covering a role grants a choice of sides later, not both rewards.
function sideValue(effects: FacilityEffect[]) {
  let total = 0;
  for (const e of effects) {
    if (e.kind === "gain") {
      for (const r of RESOURCES)
        total += DEFAULT_WEIGHTS[`res_${r}`] * (e.reward[r] ?? 0);
    } else
      total +=
        e.count *
        DEFAULT_WEIGHTS.res_score *
        (e.kind === "remove" && e.who === "self" ? -1 : 1);
  }
  return total;
}

function roleEffects(view: PlayerView, role: string, play: string) {
  const r = workshopRole(role);
  if (!r) return;
  const side = (k: "strategy" | "tactic") => {
    const steps = r[k];
    if (steps === "original") return;
    // An actual play has passed the engine's availability checks. At
    // selection, the requirements on both possible sides still matter.
    const gate = k === "strategy" ? r.canStrategy : r.canTactic;
    if (play === "select" && gate != null && gate !== "")
      return [{ do: "if", if: gate, then: steps }];
    return steps;
  };
  if (play === "select") {
    const a = side("strategy"),
      b = side("tactic");
    if (!a || !b) return;
    const first = blockEffects(view, a, { role });
    const second = blockEffects(view, b, { role });
    if (!first || !second) return;
    return sideValue(first) >= sideValue(second) ? first : second;
  }
  // The two sides have independent local variables and stop instructions.
  // A gain on the first side can fund the second.
  let next = withSeat(view, { roleUsedThisTurn: true });
  const effects: FacilityEffect[] = [];
  for (const k of play.split("-")) {
    if (k !== "strategy" && k !== "tactic") return;
    const list = side(k);
    if (!list) return;
    if (effects.length) {
      const wallet = { ...me(view).wallet };
      for (const e of effects) {
        if (e.kind !== "gain") return;
        for (const r of RESOURCES) wallet[r] += e.reward[r] ?? 0;
      }
      next = withSeat(next, { wallet });
    }
    const part = blockEffects(next, list, { role });
    if (!part) return;
    effects.push(...part);
  }
  return effects;
}

/** Read only the public steps associated with the actual legal action.
 * Unknown code, ambiguous costs and original-card delegates use the fallback. */
export function skillEffects(
  view: PlayerView,
  action: LegalAction,
): FacilityEffect[] | undefined {
  const p = me(view);
  const kind = view.decision?.kind;
  if (kind === "build") return entry(view, p, action);
  const move = roleMove(view, action);
  if (move) return roleEffects(view, move.role, move.play);
  if (kind !== "o:dilemma" && !action.id.startsWith("expert:")) return;
  const e = workshopExpert(p.oripathy?.entrepreneur ?? "");
  if (!e) return;
  if (kind === "o:dilemma") {
    const side = action.command.optionId;
    if ((side !== "A" && side !== "B") || !e.on?.dilemma?.length) return;
    const round = dilemmaSlot(view);
    const marker = !!e.dilemmas[(round - 1) / 2]?.marked?.includes(side);
    const stamps =
      e.actions?.filter(
        (a) =>
          a.uses === round &&
          a.own &&
          a.stamp &&
          !a.again &&
          (!a.side || a.side === side),
      ).length ?? 0;
    const availableMarkers = p.availableMarkers - Number(marker) - stamps;
    if (availableMarkers < 0) return;
    const oripathy: Seat["oripathy"] = {
      ...p.oripathy!,
      dilemmas: [...p.oripathy!.dilemmas, { round, side, used: false, marker }],
    };
    return blockEffects(
      withSeat(view, { oripathy, availableMarkers }),
      e.on.dilemma,
      { side, round },
    );
  }
  const main = kind === "o:extra-action";
  const key = main ? action.id.slice("expert:".length) : action.command.action;
  if (
    !key ||
    key.startsWith("guest:") ||
    (!main && action.command.type !== "ability")
  )
    return;
  const actions = e.actions?.filter(
    (a) =>
      a.id === key &&
      a.who !== "opponent" &&
      (!a.uses ||
        p.oripathy?.dilemmas.some(
          (d) =>
            d.round === a.uses &&
            (!a.side || a.side === d.side) &&
            (a.again || a.own || (d.marker && !d.used)),
        )),
  );
  if (actions?.length !== 1) return;
  const a = actions[0];
  // The legal action already includes any timing change from a.turns.
  if (!a.turns?.length && a.timing !== (main ? "main" : action.group)) return;
  if (!view.actions.some((v) => v.id === action.id && v.group === action.group))
    return;
  if (a.uses && !a.again && !a.own) {
    const oripathy = {
      ...p.oripathy!,
      dilemmas: p.oripathy!.dilemmas.map((d) =>
        d.round === a.uses ? { ...d, used: true } : d,
      ),
    };
    return blockEffects(withSeat(view, { oripathy }), a.do);
  }
  return blockEffects(view, a.do);
}
