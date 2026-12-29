import { defaultValues } from "./bot-enterprise.ts";
import { entrepreneurPlan } from "./bot-advantage.ts";
import { compareExtraActions } from "./bot-extra-action.ts";
import { returnCost } from "./bot-recruit.ts";
import { determinize } from "./bot-lookahead.ts";
import { dilemmaSlot, roundsLeft } from "./bot-pace.ts";
import { applyCommand, projectView, scoreGame } from "./engine.ts";
import { fanExpert, workshopExpert } from "./fan/index.ts";
import { nativeTable } from "./bot-native-ability.ts";
import { synergyPlan, synergyTrial } from "./bot-synergy.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

type Row = { action: LegalAction; score: number; index: number };
type Choose = (follow: PlayerView) => LegalAction | null;
const same = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

// A native hook can convert an ordinary reward into tokens or affect another
// seat's final score. Let the scoring rules count it once in its actual form.
function margin(s: GameState, id: string) {
  const rows = scoreGame(s);
  return (
    rows.find((r) => r.playerId === id)!.total -
    Math.max(...rows.filter((r) => r.playerId !== id).map((r) => r.total))
  );
}

// A paid cover and a right to veto a guest are opportunities. If the same
// counters also determine final points, price both routes in victory points.
// Never combine a retained stack with the benefits of spending it.
function counterRoutes(
  start: GameState,
  view: PlayerView,
  ranked: Row[],
  choose: Choose,
) {
  const me = start.players.find((p) => p.id === view.me);
  if (!me?.oripathy || !me.revelation || me.oripathy.turnBlocked) return false;
  const plan = entrepreneurPlan(view);
  if (!plan?.minimum || !fanExpert(plan.owner)?.score) return false;
  const slot = dilemmaSlot(view);
  const faces = plan.faces.filter((f) => f.slot === slot);
  if (!faces.some((f) => f.coverCost) || !faces.some((f) => f.waivesPermission))
    return false;
  const held = me.revelation.count;
  const left = roundsLeft(view);
  const active = plan.faces.filter((f) =>
    me.oripathy!.dilemmas.some((d) => d.round === f.slot && d.side === f.side),
  );
  const recycle = active.some((f) => f.recycle);
  const funded = (n: number, cards: number) =>
    recycle && !view.roleBlocked
      ? Math.min(left, cards, Math.floor(n / plan.minimum))
      : 0;
  const reserved = funded(held, me.hand.length + me.discard.length);
  // A rival just below the fee can become eligible next round. Count at
  // most one visible issue per round. Do not assume a hidden card or that
  // a newly funded rival still has a turn in the issuing round.
  const issue = active.find((f) => f.issue)?.issue ?? 0;
  const grants =
    issue && !view.roleBlocked
      ? Math.min(
          left - 1,
          me.hand.length,
          Math.floor((me.revelation.supply ?? 0) / issue),
        )
      : 0;
  const exposure = Math.max(
    0,
    ...view.players.map((p) => {
      if (
        p.id === me.id ||
        p.oripathy?.turnBlocked ||
        !(p.handCount || p.discard.length || p.persistent.length)
      )
        return 0;
      const missing = plan.minimum - (p.revelation?.count ?? 0);
      if (missing <= 0) return 1;
      if (!grants || missing > grants * issue) return 0;
      return (left - Math.ceil(missing / issue)) / left;
    }),
  );
  // Without an available exchange, leave private follow-ups to the prior.
  if (!held && !exposure && !view.players.some((p) => p.revelation?.count))
    return false;
  const options = ranked.map(({ action }) => {
    const side = action.command.optionId;
    const face = faces.find((f) => f.side === side);
    if (!face || (side !== "A" && side !== "B")) return;
    // Project the immediate play before pricing later uses. An unresolved
    // reveal does not earn an assumed point or reveal a sampled card.
    let now: ReturnType<typeof trial>;
    try {
      now = trial(start, view, action, choose, true);
    } catch {
      // A failed private prerequisite must not erase the public comparison.
      now = undefined;
    }
    const state = now?.state ?? start;
    const seat = state.players.find((p) => p.id === me.id)!;
    const available = seat.revelation!.count;
    const cards = seat.hand.length + seat.discard.length;
    const cost = face.coverCost ?? 0;
    const cap =
      cost && !state.roleBlocked
        ? Math.min(left, cards, Math.floor(available / cost))
        : 0;
    const score = (paid: number) => {
      const stock = available - cost * paid;
      const p = {
        ...seat,
        oripathy: now
          ? seat.oripathy
          : {
              ...me.oripathy!,
              dilemmas: [
                ...me.oripathy!.dilemmas,
                { round: slot, side, marker: true, used: false } as const,
              ],
            },
        revelation: { ...seat.revelation!, count: stock },
      };
      const board = {
        ...state,
        players: state.players.map((v) => (v === seat ? p : v)),
      };
      const direct = margin(board, me.id);
      const displaced = Math.max(0, reserved - funded(stock, cards));
      return (
        direct +
        (now?.adjustment ?? -face.cost) +
        paid -
        displaced -
        (face.waivesPermission ? exposure : 0)
      );
    };
    const hold = score(0);
    let best = hold;
    for (let paid = 1; paid <= cap; paid++) best = Math.max(best, score(paid));
    return { best, hold };
  });
  const [a, b] = options;
  if (!a || !b || !Number.isFinite(a.best - b.best)) return false;
  // Prefer the same value available without paying. Replace the earlier
  // mixed-unit estimate, including its cover and permission terms, once.
  const gap = a.best - b.best || Math.sign(a.hold - b.hold);
  if (!gap) return false;
  const mid = (ranked[0].score + ranked[1].score) / 2;
  const half = (gap * defaultValues().score) / 2;
  ranked[0].score = mid + half;
  ranked[1].score = mid - half;
  ranked.sort((x, y) => y.score - x.score);
  return true;
}

function trial(
  start: GameState,
  view: PlayerView,
  action: LegalAction,
  choose: Choose,
  immediate = false,
) {
  let s = start;
  let next: LegalAction | null = action;
  const id = view.me;
  const max = immediate ? 20 : 7;
  let played = false;
  for (let n = 0; n < max; n++) {
    if (!next || next.command.type !== "choose" || s.queue.length > 24) return;
    const option = s.decision?.options.find(
      (o) => o.id === next!.command.optionId,
    );
    if (!option || option.steps.length + s.queue.length > 24) return;
    s = applyCommand(s, id, next.command);
    if (
      s.parallel ||
      s.round !== start.round ||
      s.phase !== start.phase ||
      s.active !== start.active ||
      s.randomState !== start.randomState ||
      (!immediate && s.scheduled.length) ||
      !same(start.enterpriseDeck, s.enterpriseDeck) ||
      !same(start.operativeDeck, s.operativeDeck) ||
      Object.keys(start.eventDecks).some(
        (k) => !same(start.eventDecks[k], s.eventDecks[k]),
      )
    )
      return;
    // An automatic market refill is harmless. Do not choose a sampled
    // replacement or score a draw that was claimed instead of displayed.
    const filled = start.facilityDeck.length - s.facilityDeck.length;
    if (
      filled &&
      (filled !== 1 ||
        !s.market.includes(start.facilityDeck[0]) ||
        !same(start.facilityDeck.slice(1), s.facilityDeck) ||
        s.decision?.kind === "build")
    )
      return;
    if (
      s.players.some((p, i) => {
        const old = start.players[i];
        return (
          p.id !== id &&
          (p.selected !== old.selected ||
            p.revealed !== old.revealed ||
            !same(old.hand, p.hand) ||
            !same(old.coveredFlows ?? [], p.coveredFlows ?? []))
        );
      })
    )
      return;
    if (!s.decision) {
      if (s.queue.length || (immediate && !played)) return;
      const p = s.players.find((p) => p.id === id);
      const d = p?.oripathy?.dilemmas.find(
        (d) => d.round === dilemmaSlot(view),
      );
      if (!d || d.side !== action.command.optionId) return;
      const adjustment = s.scheduled.length ? returnCost(s, id, choose) : 0;
      if (adjustment === undefined) return;
      return { state: s, adjustment };
    }
    if (
      s.decision.playerId !== id ||
      s.decision.kind === "o:dilemma" ||
      n + 1 === max
    )
      return;
    const fee = s.decision.kind === "fan-sermon";
    const role = s.decision.kind === "fan-sermon-role";
    if (immediate && !n && !fee) return;
    if (s.decision.private && !(immediate && role)) return;
    if (immediate && role) {
      // The only private prompt we can project selects from this seat's
      // own known cards, never a search, reveal or another seat's hand.
      const p = start.players.find((v) => v.id === id)!;
      if (
        !s.decision.options.every((o) => {
          const data = o.steps[0]?.data;
          return (
            data?.actor === id &&
            typeof data.role === "string" &&
            (p.hand.includes(data.role) ||
              p.discard.includes(data.role) ||
              p.persistent.some((v) => v.roleId === data.role))
          );
        })
      )
        return;
      played = true;
    }
    const v = projectView(s, id);
    next = choose(v);
    if (immediate && next && (fee || role)) {
      const rows = v.actions
        .map((action, index) => ({
          action,
          index,
          score: Number(action.id === next!.id),
        }))
        .sort((a, b) => b.score - a.score);
      compareExtraActions(s, v, rows, choose);
      next = rows[0]?.action;
    }
  }
}

/** Late printed dilemmas have few rounds in which to change the projected
 * score. Keep the ordinary strategy for long-lived abilities, hidden choices
 * and any pair for which only one branch could be resolved. */
export function compareDilemmas(
  state: GameState,
  view: PlayerView,
  ranked: Row[],
  choose: Choose,
) {
  if (
    view.decision?.kind !== "o:dilemma" ||
    state.decision?.kind !== "o:dilemma" ||
    state.decision.playerId !== view.me ||
    view.decision.playerId !== view.me ||
    state.parallel ||
    view.parallel ||
    state.phase !== "select" ||
    state.phase !== view.phase ||
    state.round !== view.round ||
    state.revision !== view.revision ||
    state.active !== view.active ||
    state.stage ||
    !nativeTable(state) ||
    ranked.length !== 2 ||
    roundsLeft(view) <= 0
  )
    return;
  const id = view.players.find((p) => p.id === view.me)?.oripathy?.entrepreneur;
  if (!id || !fanExpert(id) || workshopExpert(id)) return;
  const plan = synergyPlan(view);
  if (!plan && dilemmaSlot(view) < 5) return;
  if (view.players.some((p) => Object.keys(p.fanState ?? {}).length)) return;
  const sides = ranked.map((r) => r.action.command.optionId);
  if (!sides.includes("A") || !sides.includes("B")) return;
  for (const side of sides) {
    const option = state.decision.options.find((o) => o.id === side);
    const step = option?.steps[0];
    if (
      option?.steps.length !== 1 ||
      step?.kind !== "o:dilemma-at" ||
      step.actor !== view.me ||
      step.data?.round !== dilemmaSlot(view) ||
      step.data?.side !== side
    )
      return;
  }
  try {
    // The pre-existing queue belongs to the remaining seats' dilemmas,
    // round hooks and simultaneous covering. Only steps created by this
    // choice belong in the comparison. Both sides use the same redraw.
    let seed = 1;
    const start = determinize(
      { ...state, queue: [], scheduled: [], log: [], rollback: undefined },
      view.me,
      () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    );
    if (counterRoutes(start, view, ranked, choose)) return;
    const project = (action: LegalAction) => {
      if (plan?.simulate) {
        const s = synergyTrial(start, view.me, action, choose);
        return s && margin(s, view.me);
      }
      const now = trial(start, view, action, choose);
      return now === undefined
        ? undefined
        : margin(now.state, view.me) +
            (plan?.opportunity(action.command.optionId!) ?? 0);
    };
    const a = project(ranked[0].action);
    const b = project(ranked[1].action);
    if (
      a === undefined ||
      b === undefined ||
      !Number.isFinite(a - b) ||
      a === b
    )
      return;
    // Blend the score gap with the prior gap. A persistent effect for
    // which neither side scores yet keeps its original preference.
    const prior = ranked[0].score - ranked[1].score;
    const shift =
      ((a - b) * defaultValues().score - prior) / (2 * roundsLeft(view));
    ranked[0].score += shift;
    ranked[1].score -= shift;
    ranked.sort((x, y) => y.score - x.score || x.index - y.index);
  } catch {
    // A hidden card or a sampled prerequisite can stop a chain.
  }
}
