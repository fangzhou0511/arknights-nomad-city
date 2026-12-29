import { applyCommand, projectView, scoreGame } from "./engine.ts";
import { determinize } from "./bot-lookahead.ts";
import { nativeTable } from "./bot-native-ability.ts";
import { pace, roundsLeft } from "./bot-pace.ts";
import { openingExchange } from "./bot-opening-reply.ts";
import { rulesFor } from "./scenario.ts";
import { defaultValues } from "./bot-enterprise.ts";
import type { BotMemory } from "./bot-personas.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

// A rejected request consumes neither money nor an action. Do not ask
// again during the same lap, even if no other choice has changed.
export function remainingRequests(v: PlayerView, m: BotMemory): PlayerView {
  const q = m.requests;
  if (!q || v.decision || q.round !== v.round || q.lap !== v.lap) return v;
  const actions = v.actions.filter((a) => !q.ids.includes(a.id));
  return actions.length && actions.length !== v.actions.length
    ? { ...v, actions }
    : v;
}
export function rememberRequest(
  v: PlayerView,
  m: BotMemory,
  a?: LegalAction | null,
) {
  if (
    !a ||
    a.command.type !== "ability" ||
    !/^guest:\d+$/.test(a.command.action ?? "")
  )
    return;
  const q = m.requests;
  const previous = q?.round === v.round && q.lap === v.lap ? q.ids : [];
  m.requests = {
    round: v.round,
    lap: v.lap,
    ids: [...new Set([...previous, a.id])],
  };
}

// A borrower can catch up without immediately becoming the leader. Keep
// both margins so a different rival's lead cannot hide that gain.
function margins(s: GameState, me: string, guest: string) {
  const scores = scoreGame(s);
  const row = scores.find((x) => x.playerId === me)!;
  const us = row.total;
  // Control can change every remaining round. Unlike a paid point, a
  // provisional region is worth its full final value only in the last one.
  const projected = (x: typeof row) =>
    x.total -
    Object.values(x.regions).reduce((a, b) => a + b, 0) *
      (1 - 1 / roundsLeft(s));
  const projectedUs = projected(row);
  const borrower = scores.find((x) => x.playerId === guest)!;
  const others = scores.filter((x) => x.playerId !== me);
  return {
    regions: row.regions,
    borrowed: borrower.regions,
    pieces: Object.values(s.sites).reduce(
      (n, site) => n + site.slots.filter((x) => x === guest).length,
      0,
    ),
    wallet: s.players.find((p) => p.id === guest)!.wallet,
    hand: s.players.find((p) => p.id === guest)!.hand.length,
    paid: s.players.find((p) => p.id === me)!.wallet.score,
    us,
    direct: us - borrower.total,
    lead: us - Math.max(...others.map((x) => x.total)),
    projectedDirect: projectedUs - projected(borrower),
    projectedLead: projectedUs - Math.max(...others.map(projected)),
  };
}
type Margin = ReturnType<typeof margins>;
const change = (after: Margin, before: Margin) =>
  Math.min(after.direct - before.direct, after.lead - before.lead);
type Choose = (v: PlayerView) => LegalAction | null;

// One ordinary deployment can at best contest one newly occupied region.
// Price the actions needed to undo the swing, not all its provisional
// points. The borrower's actual payment can offset this early advantage.
function exposure(after: Margin, before: Margin) {
  const value = defaultValues();
  const goods = (["rock", "ore", "iron", "prime"] as const).reduce(
    (n, k) => n + (after.wallet[k] - before.wallet[k]) * value[k],
    0,
  );
  const cash = (after.wallet.cash - before.wallet.cash) * value.cash;
  // Losing a card also narrows the next role choice. Only charge the
  // public fraction of the hand actually spent, never an assumed role.
  const cards =
    Math.max(0, before.hand - after.hand) / Math.max(2, before.hand);
  const spent = Math.max(0, -(goods + cash) / value.score) + cards;
  let recover = 0,
    swing = 0;
  for (const [id, points] of Object.entries(after.borrowed)) {
    const gained = points - (before.borrowed[id] ?? 0);
    if (gained > 0) {
      swing += gained;
      recover++;
    }
  }
  for (const [id, points] of Object.entries(before.regions)) {
    const lost = points - (after.regions[id] ?? 0);
    if (lost > 0) {
      swing += lost;
      recover++;
    }
  }
  // Winning a region we held takes two deployments to undo: tie, then
  // lead. The score projection already prices part of that swing.
  // Multiple placements in the same area can consolidate the lead.
  const pressure = Math.max(
    0,
    Math.min(swing, Math.max(recover, after.pieces - before.pieces)) - spent,
  );
  return { goods, pressure, swing };
}

/** An opponent asks for an extra action. Compare a grant and a refusal
 * on the same redraw, through at most one further main action. */
export function assessRequest(
  s: GameState,
  v: PlayerView,
  choose: (v: PlayerView) => LegalAction | null,
) {
  const d = s.decision;
  if (
    v.decision?.kind !== "fan-permission" ||
    d?.kind !== v.decision.kind ||
    d.private ||
    d.playerId !== v.me ||
    v.decision.playerId !== v.me ||
    s.round !== v.round ||
    s.phase !== v.phase ||
    s.active !== v.active ||
    v.parallel ||
    s.phase !== "actions" ||
    s.parallel ||
    s.revision !== v.revision ||
    s.queue.length ||
    !nativeTable(s) ||
    v.actions.length !== 2 ||
    v.players.some((p) => Object.keys(p.fanState ?? {}).length)
  )
    return;
  const guest = s.players[s.active].id;
  const accept = v.actions.find((a) => a.command.optionId === "yes"),
    refuse = v.actions.find((a) => a.command.optionId === "no");
  if (
    guest === v.me ||
    !accept ||
    !refuse ||
    d.options.find((o) => o.id === "no")?.steps.length !== 0
  )
    return;
  const result = exchange(s, v, choose, guest, accept, refuse);
  if (result) return result.net < 0 ? refuse : accept;
}

/** Some quick actions let their owner require another seat to use a
 * skill. Evaluate the actual target menu, never a private hand. */
export function assessGrant(
  s: GameState,
  v: PlayerView,
  choose: Choose,
  avoid?: (unsafe: LegalAction) => void,
) {
  const force = v.decision?.kind === "fan-force";
  const trigger = !v.decision
    ? v.actions.find(
        (a) =>
          a.group === "quick" &&
          a.command.type === "ability" &&
          /强制(?:一名)?(?:对手|其他玩家)(?:支付并)?发动/.test(a.label),
      )
    : undefined;
  if (
    (!trigger && !force) ||
    s.phase !== "actions" ||
    s.parallel ||
    s.queue.length ||
    s.round !== v.round ||
    s.phase !== v.phase ||
    s.active !== v.active ||
    v.parallel ||
    s.revision !== v.revision ||
    s.players[s.active].id !== v.me ||
    s.decision?.private ||
    s.decision?.kind !== v.decision?.kind ||
    !nativeTable(s) ||
    v.players.some((p) => Object.keys(p.fanState ?? {}).length)
  )
    return;
  try {
    let menu = v;
    if (trigger) {
      let seed = 1;
      const sample = determinize(
        { ...s, log: [], rollback: undefined },
        v.me,
        () => (seed = (seed * 16807) % 2147483647) / 2147483647,
      );
      const opened = applyCommand(sample, v.me, trigger.command);
      if (
        opened.decision?.kind !== "fan-force" ||
        opened.decision.private ||
        opened.decision.playerId !== v.me
      )
        return;
      menu = projectView(opened, v.me);
    }
    if (menu.decision?.playerId !== v.me || menu.actions.length > 5) return;
    let best: { action: LegalAction; net: number; reward: boolean } | undefined;
    for (const action of menu.actions) {
      const guest = action.command.optionId;
      if (!guest || guest === v.me || !v.players.some((p) => p.id === guest))
        return;
      const result = exchange(s, v, choose, guest, action, undefined, trigger);
      if (!result) {
        // An unresolved optional grant on the final round can irreversibly
        // move scoring markers. Keep checking other recipients, but never
        // treat the unknown branch as an assured reward.
        if (roundsLeft(v) === 1) continue;
        return;
      }
      if (!best || result.net > best.net) best = { action, ...result };
    }
    if (!best) {
      if (trigger && menu.actions.length && roundsLeft(v) === 1)
        avoid?.(trigger);
      return;
    }
    if (force) return best.action;
    if (best.reward && best.net >= 0) return trigger;
    if (best.net < 0) avoid?.(trigger!);
  } catch {
    // The public action may no longer be available in a sampled deal.
  }
}

function exchange(
  s: GameState,
  v: PlayerView,
  choose: Choose,
  guest: string,
  accept: LegalAction,
  refuse?: LegalAction,
  trigger?: LegalAction,
) {
  let seed = 1,
    net = 0;
  let reward = true;
  const left = roundsLeft(v);
  const hand = v.players.find((p) => p.id === guest)!.handCount;
  const opening =
    (refuse || trigger) &&
    v.players.length === 2 &&
    pace(v) <= 3 &&
    v.players.every((p) => p.city) &&
    !s.companyDecks;
  // A final quick action may be the last chance to avoid a swing before
  // harvest. Draw more possible hands when there is no reply this round.
  const finalWindow =
    opening && v.lap >= rulesFor(v.rules, 2).laps && v.active !== v.first;
  try {
    for (let draw = 0; draw < (finalWindow ? 6 : 3); draw++) {
      const start = determinize(
        { ...s, log: [], rollback: undefined },
        v.me,
        () => (seed = (seed * 16807) % 2147483647) / 2147483647,
      );
      const opened = trigger
        ? applyCommand(start, v.me, trigger.command)
        : start;
      const accepted = applyCommand(opened, v.me, accept.command);
      const denied = refuse ? applyCommand(start, v.me, refuse.command) : start;
      const baseline = margins(denied, v.me, guest);
      // A short payment menu may precede the actual skill choice. Reserve
      // a separate branch for that choice and bound the combined work.
      let budget = opening ? 152 : 84;
      function finish(
        b: GameState,
        depth: number,
        width: number,
        results: GameState[],
      ): boolean {
        if (!b.decision) {
          if (
            b.queue.length ||
            b.parallel ||
            b.round !== s.round ||
            b.phase !== s.phase ||
            b.active !== s.active
          )
            return false;
          results.push(b);
          return true;
        }
        if (depth >= 10 || --budget < 0) return false;
        const actor = b.decision.playerId;
        if (
          b.decision.kind === "fan-permission" ||
          b.parallel ||
          b.round !== s.round ||
          b.queue.length > 32
        )
          return false;
        const menu = projectView(b, actor);
        const a = choose(menu);
        if (!a || a.command.type !== "choose") return false;
        if (!width || menu.actions.length < 2 || actor !== guest)
          return finish(
            applyCommand(b, actor, a.command),
            depth + 1,
            width,
            results,
          );
        const choices = [
          a,
          ...menu.actions.filter((other) => other.id !== a.id),
        ].slice(0, width);
        const more =
          depth === 0 && choices.length <= 2 ? (opening ? 16 : 8) : 0;
        for (const candidate of choices) {
          if (candidate.command.type !== "choose") return false;
          if (
            !finish(
              applyCommand(b, actor, candidate.command),
              depth + 1,
              more,
              results,
            )
          )
            return false;
        }
        return true;
      }
      const results: GameState[] = [];
      if (!finish(accepted, 0, opening ? 16 : 10, results) || !results.length)
        return;
      const outcomes = results.map((state) => {
        const after = margins(state, v.me, guest);
        const paid = after.paid > baseline.paid && after.us > baseline.us;
        const { pressure, swing, goods } = exposure(after, baseline);
        const delta = paid
          ? Math.min(
              after.projectedDirect -
                baseline.projectedDirect -
                Math.max(0, pressure - swing / left),
              after.projectedLead - baseline.projectedLead,
            )
          : change(after, baseline);
        return {
          state,
          paid,
          pressure,
          goods,
          delta,
          raw: change(after, baseline),
          cash: after.wallet.cash,
        };
      });
      // finish visits the neutral policy's own choice first. A possible
      // attack matters, but in early rounds it is not a certain outcome.
      const likely = outcomes[0].delta;
      outcomes.sort((a, b) => a.delta - b.delta);
      const guaranteed = outcomes.every((o) => o.paid);
      reward &&= guaranteed;
      let worst = outcomes[0].delta;
      if (opening && guaranteed) {
        // A complete matched pair replaces, never stacks with, the
        // immediate swing and the shorter follow-up estimate below.
        const paired = openingExchange(
          outcomes[0].state,
          denied,
          v.me,
          choose,
          trigger?.id ?? "",
        );
        if (paired !== undefined) {
          net += paired;
          continue;
        }
      }
      if (guaranteed && left > 2) {
        // A choice among several cards lets the guest hunt for a better
        // deployment. The first neutral pick represents one such card.
        const choices =
          outcomes[0].pressure > 0
            ? Math.max(2, Math.min(outcomes.length, hand))
            : 2;
        worst += (likely - worst) / choices;
      }
      // Price a newly affordable follow-up only against the same seat's
      // alternative after refusal. No second request or full turn search.
      const follow = (b: GameState) => {
        const menu = projectView(b, guest);
        const actions = menu.actions.filter(
          (a) => a.group === "main" && a.command.type !== "end",
        );
        if (!actions.length) return;
        const a = choose({ ...menu, actions });
        if (!a || !actions.includes(a)) return;
        const replies: GameState[] = [];
        if (!finish(applyCommand(b, guest, a.command), 0, 0, replies)) return;
        return replies[0];
      };
      if (refuse && worst >= 0 && !denied.mainDone && budget >= 30) {
        const other = follow(denied);
        if (other) {
          const base = margins(other, v.me, guest);
          const funded = outcomes.reduce((a, b) => (b.cash > a.cash ? b : a));
          const supplied = outcomes.reduce((a, b) =>
            b.goods > a.goods ? b : a,
          );
          const immediate = worst;
          const candidates = new Set([outcomes[0], funded]);
          if (supplied.goods > 0) candidates.add(supplied);
          for (const candidate of candidates) {
            if (budget < 10) break;
            const reply = follow(candidate.state);
            // Charge only the extra damage enabled by this reply. A
            // contested region already priced above is not a second loss.
            if (reply)
              worst = Math.min(
                worst,
                immediate +
                  change(margins(reply, v.me, guest), base) -
                  candidate.raw,
              );
          }
        }
      }
      if (left === 1 && worst < 0) return { net: worst, reward: false };
      net += worst;
    }
    return { net: Math.abs(net) < 1e-9 ? 0 : net, reward };
  } catch {
    // A sampled deal may not offer the requested action.
    return;
  }
}
