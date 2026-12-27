import {
  projectView,
  scoreGame,
  simulateBotStep,
  regionStandings,
  resourceScoring,
} from "./engine.ts";
import { fanModule } from "./fan/index.ts";
import { scriptOf, teamOf, teamsOf, teamStandings } from "./fan/script.ts";
import { goodsPoints } from "./bot-goods.ts";
import { rulesFor } from "./scenario.ts";
import { roundsLeft } from "./bot-pace.ts";
import { objective } from "./bot-goals.ts";
import type { TableTeams } from "./fan/types.ts";
import type {
  GameState,
  LegalAction,
  PlayerView,
  RegionStanding,
  ScoreLine,
} from "./types.ts";

type Totals = Pick<ScoreLine, "playerId" | "total">[];

/** The built-in sampler redraws role cards, not private pack variables
 * or company reward decks. Check public module declarations only, never
 * the value (or presence) of an individual secret. */
export function teamSimulationAllowed(state: GameState) {
  if (!state.script) return true;
  const script = scriptOf(state);
  // Even a solo scenario can read private data in a custom scoring formula.
  if (!script?.publicFinish || state.companyDecks) return false;
  const privateModule = (id: string) =>
    Object.values(fanModule(id)?.zones ?? {}).some(
      (zone) => zone.see === "self",
    );
  return (
    !privateModule(state.script!) &&
    !state.players.some((p) =>
      Object.keys(p.fanState ?? {}).some(privateModule),
    )
  );
}

/** Keep a whole cooperative table moving, especially its lowest-scoring
 * members. A teammate never counts as the opponent to beat. */
function cooperation(totals: Totals, goal?: TableTeams["goal"]) {
  const scores = totals.map((p) => p.total);
  if (goal?.minimumTotal !== undefined || goal?.combinedTotal !== undefined) {
    // Filling a shortfall also advances the team total. Count that point once.
    const personal = goal.minimumTotal;
    const individual =
      personal === undefined
        ? 0
        : scores.reduce((net, n) => net + Math.max(0, personal - n), 0);
    const combined =
      goal.combinedTotal === undefined
        ? 0
        : goal.combinedTotal - scores.reduce((a, b) => a + b, 0);
    return 0 - Math.max(individual, combined);
  }
  return (
    Math.min(...scores) + scores.reduce((a, b) => a + b, 0) / scores.length
  );
}

/** Use the engine's team aggregation (sum or lowest) for the sampled
 * position. Never ask an arbitrary scenario goal to inspect private cards. */
export function teamLead(
  state: GameState | PlayerView,
  me: string,
  totals: Totals,
  banked?: Totals,
) {
  const teams = teamsOf(state);
  if (!teams) return;
  if (teams.count === 1) {
    const projected = cooperation(totals, teams.goal);
    if (!banked || !teams.goal) return projected;
    // Progress may close most of a gap but cannot turn it into a win.
    // Keep at least half of the final missing point until it is secured.
    const actual = cooperation(banked, teams.goal);
    return actual < 0 ? Math.min(projected, Math.max(actual / 2, -1)) : actual;
  }
  const id = teamOf(state, me);
  const ranks = teamStandings(state, totals);
  return (
    ranks.find((t) => t.team === id)!.total -
    ranks.find((t) => t.team !== id)!.total
  );
}

export function teammate(view: PlayerView, id: string) {
  if (!view.script || view.me === id) return false;
  const team = teamOf(view, view.me);
  return team !== undefined && teamOf(view, id) === team;
}

function award(r: RegionStanding, id: string) {
  return r.winner === id || r.shared?.includes(id) ? r.points : 0;
}

export function publicTotals(view: PlayerView, project = false) {
  const regions = view.regionStandings ?? regionStandings(view);
  return view.players.map((p) => {
    const { earned, potential } = objective(view, p.wallet);
    return {
      playerId: p.id,
      total:
        p.wallet.score +
        earned +
        (project ? potential : 0) +
        goodsPoints(view, p.goods) +
        regions.reduce((s, r) => s + award(r, p.id), 0) +
        resourceScoring(p, view.players.length, view.rules).reduce(
          (s, r) => s + r.points,
          0,
        ),
    };
  });
}

/** A gift, a payment and a change of control may all be part of one
 * script. Compare the whole team's position once, at both endpoints. */
export function teamEffect(before: PlayerView, after: PlayerView) {
  if (!before.script || !teamsOf(before)) return;
  const value = (v: PlayerView) =>
    teamLead(
      v,
      before.me,
      publicTotals(v, true),
      scriptOf(v)?.publicBonuses ? publicTotals(v) : undefined,
    )!;
  return value(after) - value(before);
}

export function teamRegionDelta(
  view: PlayerView,
  before: RegionStanding,
  after: RegionStanding,
) {
  const teams = teamsOf(view);
  if (!teams) return;
  const scores = publicTotals(view);
  const changed = scores.map(({ playerId, total }) => ({
    playerId,
    total: total + award(after, playerId) - award(before, playerId),
  }));
  if (teams.count === 1)
    return cooperation(changed, teams.goal) - cooperation(scores, teams.goal);
  const own = teamOf(view, view.me);
  const old = teamStandings(view, scores);
  return teamStandings(view, changed).reduce((net, t) => {
    const gain = t.total - old.find((prev) => prev.team === t.team)!.total;
    return net + (t.team === own ? gain : -gain / (teams.count - 1));
  }, 0);
}

export function teamChoice(view: PlayerView, kind: string, id: string) {
  if (
    !["toll", "o:swire-start", "o:ceobe-give", "o:lin-cleanup"].includes(
      kind,
    ) ||
    !teamsOf(view)
  )
    return;
  if (kind === "o:lin-cleanup" && id === "skip") return 0;
  if (kind === "o:lin-cleanup" && id === "discard") return -2;
  const recipient = publicTotals(view).find((p) => p.playerId === id);
  if (!recipient) return;
  const ally = teammate(view, id);
  if (kind === "o:lin-cleanup") return ally ? -12 : 10 + recipient.total / 10;
  if (id === view.me) return 20;
  return (ally ? 14 : -2) - Math.min(10, recipient.total / 10);
}
/** Preserve an already met public team goal. A friendly tie can cost
 * the lowest seat its last points even when the team has a large surplus.
 * Resolve the actual placement, including any immediate side effects. */
export function protectTeamPlacement(
  state: GameState,
  v: PlayerView,
  pick: LegalAction | null,
  ranked: { action: LegalAction }[],
  sample: () => GameState,
) {
  if (
    !pick ||
    !v.script ||
    v.decision?.kind !== "place" ||
    v.decision.private ||
    v.phase !== "actions" ||
    state.stage ||
    state.parallel ||
    state.pieceKinds?.length ||
    state.revision !== v.revision ||
    state.script !== v.script ||
    state.decision?.playerId !== v.me ||
    roundsLeft(v) !== 1 ||
    !teamSimulationAllowed(state)
  )
    return pick;
  const teams = teamsOf(v);
  const goal = teams?.goal;
  if (teams?.count !== 1 || goal?.minimumTotal === undefined) return pick;
  const world = sample();
  const before = scoreGame(world);
  if (cooperation(before, goal) < 0) return pick;
  const judge = (a: LegalAction) => {
    const next = simulateBotStep(world, v.me, () => a.command);
    if (
      !next ||
      next.stage ||
      next.parallel ||
      next.round !== v.round ||
      next.phase !== "actions" ||
      next.decision?.private ||
      (next.decision &&
        (next.decision.playerId !== v.me || next.decision.kind !== "place"))
    )
      return;
    return scoreGame(next);
  };
  const loss = judge(pick);
  if (
    !loss ||
    !loss.some((p) => p.playerId !== v.me && p.total < goal.minimumTotal!)
  )
    return pick;
  // Same remaining obligations only. Never change a skip or payment.
  if (!pick.target) return pick;
  const seen = new Set([pick.target]);
  for (const { action } of ranked) {
    if (!action.target || seen.has(action.target)) continue;
    seen.add(action.target);
    const safe = judge(action);
    if (safe && cooperation(safe, goal) >= 0) return action;
    if (seen.size >= 12) break;
  }
  return pick;
}

/** Save the final flexible grant until a public threshold can be
 * completed, or release it in the last lap. Never hide the only move. */
export function reserveGrant(s: GameState, v: PlayerView) {
  if (
    !v.script ||
    v.decision ||
    v.phase !== "actions" ||
    s.stage ||
    s.parallel ||
    s.script !== v.script ||
    s.revision !== v.revision ||
    !v.actions.some((a) => a.command.type === "end" || a.group === "main")
  )
    return v;
  const script = scriptOf(v);
  if (
    script?.teams?.count !== 1 ||
    !script.publicBonuses?.length ||
    !script.teams.goal ||
    (script.publicEnd && !("round" in script.publicEnd)) ||
    (roundsLeft(v) <= 1 && v.lap >= rulesFor(v.rules, v.players.length).laps) ||
    !teamSimulationAllowed(s)
  )
    return v;
  const me = v.players.find((p) => p.id === v.me);
  // The view omits counters. Read only the active seat's own public uses.
  const actor = s.players[s.active];
  const used = actor?.scriptUses?.game;
  if (!me || actor?.id !== v.me || !used) return v;
  const actions = v.actions.filter((a) => {
    if (a.command.type !== "ability" || a.group !== "quick") return true;
    const menu = script.actions.find(
      (m) => "table:" + m.id === a.command.action,
    );
    if (!menu?.grants || used[menu.id] !== menu.limit - 1) return true;
    return menu.grants.some(({ mate, cash, gain }) => {
      if (me.wallet.cash < cash) return false;
      const paid = { cash: -cash };
      const loss =
        objective(v, me.wallet).earned - objective(v, me.wallet, paid).earned;
      return v.players.some((p) => {
        if ((p.id !== v.me) !== mate) return false;
        const net = mate ? gain : { ...gain, cash: (gain.cash ?? 0) - cash };
        return (
          objective(v, p.wallet, net).earned - objective(v, p.wallet).earned >
          (mate ? loss : 0)
        );
      });
    });
  });
  return actions.length === v.actions.length ? v : { ...v, actions };
}

/** Price a public bonus only after the entire purchase and entry effects.
 * A remaining quick action must really be legal and affordable. No guessed
 * teammate gift, future draw or unfinished payment counts as recovery. */
export function compareTeamSpend(
  s: GameState,
  v: PlayerView,
  ranked: { action: LegalAction; score: number }[],
  sample: () => GameState,
  choose: (follow: PlayerView) => LegalAction | null,
) {
  if (
    !v.script ||
    v.decision ||
    v.phase !== "actions" ||
    s.stage ||
    s.parallel ||
    s.revision !== v.revision ||
    s.script !== v.script ||
    s.players[s.active]?.id !== v.me ||
    ranked[0]?.action.group !== "main" ||
    v.mainRemaining !== 1 ||
    roundsLeft(v) !== 1
  )
    return;
  const script = scriptOf(v);
  if (
    script?.teams?.count !== 1 ||
    !script.teams.goal ||
    !script.publicBonuses?.length ||
    (script.publicEnd && !("round" in script.publicEnd)) ||
    !teamSimulationAllowed(s)
  )
    return;
  const wallet = v.players.find((p) => p.id === v.me)?.wallet;
  if (!wallet) return;
  const earned = objective(v, wallet).earned;
  if (!earned) return;
  const rows = ranked
    .filter((r) => r.action.group === "main" && r.score > -50)
    .slice(0, 5);
  if (rows.length < 2 || rows[0] !== ranked[0]) return;
  const world = sample();
  function outcome(a: LegalAction) {
    let next = simulateBotStep(world, v.me, () => a.command);
    for (let step = 0; next && step < 16; step++) {
      if (
        next.stage ||
        next.parallel ||
        next.round !== v.round ||
        next.phase !== "actions" ||
        next.players[next.active].id !== v.me ||
        next.lap !== v.lap
      )
        return;
      if (next.decision) {
        if (next.decision.playerId !== v.me || next.decision.private) return;
        next = simulateBotStep(next, v.me, (f) => choose(f)?.command);
        continue;
      }
      const after = projectView(next, v.me);
      const paid = after.players.find((p) => p.id === v.me)!.wallet;
      const loss = earned - objective(after, paid).earned;
      const used = next.players[next.active].scriptUses?.game;
      if (
        loss > 0 &&
        after.actions.some((option) => {
          if (option.group !== "quick" || option.command.type !== "ability")
            return false;
          const menu = script?.actions.find(
            (m) => "table:" + m.id === option.command.action,
          );
          if (!menu?.grants) return false;
          const left = menu.limit - (used?.[menu.id] ?? 0);
          return menu.grants.some(({ mate, cash, gain }) => {
            if (mate) return false;
            // Only repeat a fixed, publicly priced self grant. Cap the
            // projection for unusual packs with a large use limit.
            const restored = { ...paid };
            for (
              let i = 0;
              i < Math.min(left, 4) && restored.cash >= cash;
              i++
            ) {
              restored.cash -= cash;
              for (const k of Object.keys(gain) as (keyof typeof gain)[])
                restored[k] += gain[k] ?? 0;
              if (objective(after, restored).earned >= earned) return true;
            }
            return false;
          });
        })
      )
        return;
      const totals = publicTotals(after);
      return {
        loss,
        lead: teamLead(after, v.me, totals)!,
        sum: totals.reduce((n, p) => n + p.total, 0),
      };
    }
  }
  const first = outcome(rows[0].action);
  if (!first || first.loss <= 0 || first.lead >= 0) return;
  for (const row of rows.slice(1)) {
    const alt = outcome(row.action);
    if (
      !alt ||
      alt.loss > 0 ||
      alt.lead <= first.lead ||
      (alt.lead < 0 && alt.sum <= first.sum)
    )
      continue;
    // Keep all moves legal. Hard search can still prefer the purchase.
    row.score = rows[0].score;
    ranked.unshift(...ranked.splice(ranked.indexOf(row), 1));
    return;
  }
}
