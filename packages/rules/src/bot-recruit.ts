import { ROLE_BY_ID } from "./data.ts";
import { applyCommand, projectView, scoreGame } from "./engine.ts";
import { determinize, evaluate } from "./bot-lookahead.ts";
import { effectRollout } from "./bot-effect-rollout.ts";
import { nativeBonus, nativeTable } from "./bot-native-ability.ts";
import { roundsLeft } from "./bot-pace.ts";
import { defaultValues } from "./bot-enterprise.ts";
import {
  attachedExpert,
  canRetire,
  fanExpert,
  isExtraRole,
} from "./fan/index.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

type Choose = (v: PlayerView) => LegalAction | null;
type Row = { action: LegalAction; score: number; index: number };

// A placement that has to come off at cleanup may not hold its region.
// Settle only this role's own mandatory returns, without advancing the round.
export function returnCost(
  s: GameState,
  me: string,
  choose: Choose,
  evaluateScore = evaluate,
) {
  if (!s.scheduled.length) return 0;
  if (
    !s.scheduled.every(
      ({ at, step }) =>
        at === "cleanup" &&
        step.actor === me &&
        step.kind === "remove" &&
        step.data?.who === "self",
    )
  )
    return;
  let next = applyCommand(
    {
      ...s,
      scheduled: [],
      decision: {
        kind: "forecast",
        title: "",
        playerId: me,
        options: [
          { id: "return", label: "", steps: s.scheduled.map((x) => x.step) },
        ],
      },
    },
    me,
    { type: "choose", optionId: "return" },
  );
  for (let i = 0; i < 6 && next.decision; i++) {
    if (next.decision.playerId !== me || next.decision.private || next.parallel)
      return;
    const a = choose(projectView(next, me));
    if (!a || a.command.type !== "choose") return;
    next = applyCommand(next, me, a.command);
  }
  if (
    next.decision ||
    next.queue.length ||
    next.scheduled.length ||
    next.randomState !== s.randomState ||
    next.phase !== s.phase
  )
    return;
  return evaluateScore(next, me) - evaluateScore(s, me);
}

// Compare a single legal face on a redrawn board. The trial only asks
// what the recruit could do in one action window on the current map.
// It cannot inspect the order of a deck, the next event, or a rival's hand.
function preview(root: GameState, me: string, id: string, choose: Choose) {
  const index = root.players.findIndex((p) => p.id === me);
  const p = root.players[index];
  if (
    !ROLE_BY_ID[id] ||
    attachedExpert(id) ||
    isExtraRole(id) ||
    p.coveredFlows?.includes(id)
  )
    return;
  const seat = {
    ...p,
    hand: p.hand.filter((r) => r !== id),
    discard: p.discard.filter((r) => r !== id),
    coveredFlows: [...(p.coveredFlows ?? []), id],
    singleCovered: [...(p.singleCovered ?? []), id],
  };
  const trial = {
    ...root,
    players: root.players.map((x, i) => (i === index ? seat : x)),
  };
  const v = projectView(trial, me);
  const modes = v.actions.filter(
    (a) =>
      a.command.type === "role" &&
      a.command.mode?.startsWith("flow|" + id + "|"),
  );
  const discount = 1 - 1 / Math.max(1, roundsLeft(v));
  const position = (s: GameState) => {
    const scores = scoreGame(s);
    const control = (p: (typeof scores)[number]) =>
      Object.values(p.regions).reduce((a, b) => a + b, 0);
    const own = scores.find((p) => p.playerId === me)!;
    const best = Math.max(
      ...scores
        .filter((p) => p !== own)
        .map((p) => p.total - control(p) * discount),
    );
    return best + control(own) * discount;
  };
  const prior = position(trial);
  let best: number | undefined;
  for (const mode of modes) {
    const result = effectRollout(
      trial,
      v,
      mode,
      choose,
      (before, after, net) => {
        const bonus = nativeBonus(before, after, me),
          cost = returnCost(after, me, choose);
        if (bonus === undefined || cost === undefined) return;
        // A recruit may not be played on this map. Value paid income
        // immediately, but discount a lead that needs to survive every
        // remaining round. Mandatory returns settle before this discount.
        const gain =
          net + bonus + prior - position(after) + cost * (1 - discount);
        // Retiring a one-use face ends its value as a repeatable card.
        return after.players[index].removed.includes(id) &&
          roundsLeft(v) > 1 &&
          gain > 0
          ? gain / 2
          : gain;
      },
    );
    if (result !== undefined) best = Math.max(best ?? -Infinity, result);
  }
  return best;
}

export function compareRecruits(
  s: GameState,
  v: PlayerView,
  rows: Row[],
  choose: Choose,
) {
  const kind = v.decision?.kind;
  const cover =
    kind === "fan-role-pick" && /额外盖[放牌]/.test(v.decision!.title);
  const recruit = kind === "operative-draw",
    retire = kind === "operative-retire";
  if (
    !(recruit || retire || cover) ||
    v.phase !== "select" ||
    s.phase !== v.phase ||
    s.parallel ||
    v.parallel ||
    s.decision?.kind !== kind ||
    s.decision?.playerId !== v.me ||
    v.decision?.playerId !== v.me ||
    s.revision !== v.revision ||
    s.round !== v.round ||
    s.roleBlocked ||
    !nativeTable(s) ||
    rows.length < 2 ||
    rows.length > 24 ||
    rows.length !== v.actions.length
  )
    return;
  const me = v.players.find((p) => p.id === v.me);
  const expert = fanExpert(me?.oripathy?.entrepreneur);
  if (
    !me ||
    me.oripathy?.turnBlocked ||
    !expert ||
    !me.oripathy?.dilemmas.some((d) =>
      /额外盖[放牌]|发动一个角色技能|每发动.{0,6}角色技能|(?:手牌|弃牌|留场角色).{0,12}发动/.test(
        expert.describe(d.round, d.side),
      ),
    )
  )
    return;
  try {
    let seed = 1;
    const root = determinize(
      {
        ...s,
        phase: "actions",
        active: s.players.findIndex((p) => p.id === v.me),
        lap: 1,
        mainDone: false,
        mainRemaining: 1,
        decision: null,
        scheduled: [],
        queue: [],
        log: [],
        rollback: undefined,
      },
      v.me,
      () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    );
    const values = new Map<string, number>();
    const ids = rows.map((r) => r.action.command.optionId!);
    const old = recruit ? [...me.hand, ...me.discard].filter(canRetire) : [];
    if (new Set([...ids, ...old]).size > 32) return;
    for (const id of new Set([...ids, ...old])) {
      if (!id || !ROLE_BY_ID[id]) continue;
      const price = preview(root, v.me, id, choose);
      if (price !== undefined) values.set(id, price);
    }
    // Keep the existing priors for unresolvable, random and delayed faces.
    // Price an upgrade over the least valuable card we can actually retire.
    if (!values.size) return;
    const replaced = old
      .map((id) => values.get(id))
      .filter((n): n is number => n !== undefined);
    const baseline =
      recruit && replaced.length ? Math.max(0, Math.min(...replaced)) : 0;
    // Recruitment priors are card ratings. A map preview should break
    // close ties, not erase a reusable card's ordinary value.
    const unit = defaultValues().score / Math.max(1, roundsLeft(v));
    for (const r of rows) {
      const gain = values.get(r.action.command.optionId!);
      if (gain === undefined || r.score <= -50) continue;
      const improvement = Math.min(3, Math.max(-1, gain - baseline));
      r.score += ((retire ? -1 : 1) * improvement * unit) / 2;
    }
    rows.sort((a, b) => b.score - a.score || a.index - b.index);
  } catch {
    // An unsupported hypothetical role leaves the entire original order intact.
  }
}
