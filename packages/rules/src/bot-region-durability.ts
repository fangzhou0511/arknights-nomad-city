import {
  influenceTargets,
  permitsInfluenceSite,
  regionStandings,
} from "./engine.ts";
import { roundsLeft, shortDuel } from "./bot-pace.ts";
import { facilityThreat } from "./bot-facility-threat.ts";
import { instantReply } from "./bot-placement-reply.ts";
import { DEFAULT_WEIGHTS } from "./bot-weights.ts";
import { rulesFor } from "./scenario.ts";
import type { GameState, PlayerView, RegionStanding } from "./types.ts";

// A temporary lock expires before its owner next acts. Never give the
// opponent credit for a future discovery or an unannounced city move.
function unlocked<T extends GameState | PlayerView>(s: T): T {
  return s.oripathy?.lock
    ? { ...s, oripathy: { ...s.oripathy, lock: null } }
    : s;
}

function openings(v: PlayerView, id: string) {
  const security = new Set(v.oripathy?.security);
  const free = new Set<string>();
  const board = unlocked(v);
  for (const [site, data] of Object.entries(v.sites)) {
    if (!permitsInfluenceSite(board, id, site)) continue;
    data.slots.forEach((owner, i) => {
      if (!owner && !security.has(site + ":" + i)) free.add(site + ":" + i);
    });
  }
  return free;
}

// Read only our own mandatory steps. The rival's hand is unknown: test
// both single and double deployments, never assume they have a specific
// role. Equivalent slots in a region share a value, but not a capacity.
export function placementPlan(v: PlayerView, s: GameState, open: Set<string>) {
  const d = s.decision;
  if (
    !shortDuel(v) ||
    v.round !== 1 ||
    v.active !== v.first ||
    s.parallel ||
    s.revision !== v.revision ||
    d?.kind !== "place" ||
    d.playerId !== v.me ||
    v.players.some((p) => p.oripathy) ||
    v.oripathy ||
    (v.rules?.ties ?? "none") !== "none" ||
    !d.options.length
  )
    return;
  const again = d.options[0].steps[1];
  const count = again ? 2 : 1;
  if (
    v.players[v.active].availableMarkers < count ||
    !d.options.every((o) => {
      const [first, second] = o.steps;
      return (
        first?.kind === "place-at" &&
        first.actor === v.me &&
        !first.data?.piece &&
        o.steps.length === count &&
        (!second ||
          (second.kind === "place" &&
            second.actor === v.me &&
            second.data?.count === 1 &&
            !second.data.targets &&
            !second.data.piece))
      );
    })
  )
    return;
  const pending = [
    ...s.scheduled,
    ...s.queue
      .filter((t) => t.kind === "schedule" && t.actor === v.me && t.data?.step)
      .map((t) => t.data as GameState["scheduled"][number]),
  ];
  const due = pending.filter((x) => x.step?.actor === v.me);
  if (
    due.length !== 1 ||
    due[0].at !== "cleanup" ||
    due[0].step.kind !== "remove" ||
    due[0].step.data?.who !== "self" ||
    due[0].step.data.count !== 1 ||
    due[0].step.data.targets
  )
    return;
  const rows = v.regionStandings ?? regionStandings(v);
  if (rows.length > 10) return;
  const slots = v.actions.map((a) =>
    rows.findIndex((r) => !!a.target && r.sites.includes(a.target)),
  );
  if (slots.includes(-1)) return;
  const rival = v.players[1 - v.active];
  const capacity = rows.map((r) =>
    r.sites.reduce(
      (n, k) =>
        n + v.sites[k].slots.filter((_, i) => open.has(k + ":" + i)).length,
      0,
    ),
  );
  const own = rows.map((r) => r.players.find((p) => p.playerId === v.me)!);
  const diff = rows.map(
    (r, i) =>
      own[i].total - r.players.find((p) => p.playerId === rival.id)!.total,
  );
  const groups = new Map<number, number[]>();
  for (const [i, r] of slots.entries()) {
    const id = v.actions[i].command.optionId;
    if (!id) return;
    const key = r + (open.has(id) ? rows.length : 0);
    const group = groups.get(key) ?? [];
    group.push(i);
    groups.set(key, group);
  }
  const result = slots.map(() => -Infinity);
  for (const [a, indices] of groups) {
    const first = indices[0];
    for (const b of count === 2 ? groups.keys() : [-1]) {
      const second = b < 0 ? -1 : groups.get(b)!.find((i) => i !== first);
      if (second === undefined) continue;
      const added = rows.map(
        (_, k) => Number(k === a % rows.length) + Number(k === b % rows.length),
      );
      const room = capacity.map(
        (n, k) =>
          n - Number(a === k + rows.length) - Number(b === k + rows.length),
      );
      const margin = diff.map((n, k) => n + added[k]);
      const settle = () => {
        let total = 0,
          loss = Infinity;
        for (const [k, r] of rows.entries()) {
          total += r.points * Math.sign(margin[k]);
          if (own[k].influence + added[k] > 0)
            loss = Math.min(
              loss,
              r.points * (Math.sign(margin[k]) - Math.sign(margin[k] - 1)),
            );
        }
        return total - loss;
      };
      let one = settle(),
        two = one;
      for (let j = 0; j < rows.length; j++)
        if (room[j] > 0) {
          margin[j]--;
          one = Math.min(one, settle());
          if (rival.availableMarkers >= 2)
            for (let k = j; k < rows.length; k++)
              if (room[k] > Number(k === j)) {
                margin[k]--;
                two = Math.min(two, settle());
                margin[k]++;
              }
          margin[j]++;
        }
      const value = (one + Math.min(one, two)) / 2;
      for (const i of indices) result[i] = Math.max(result[i], value);
    }
  }
  if (result.every(Number.isFinite)) return result;
}

/** What can the next seat still gain with ONE marker? Compare the
 * strongest legal reply anywhere, including an uncontested region.
 * Only the difference between replies adjusts the existing site score. */
export function openingDenial(
  v: PlayerView,
  scores: number[],
  unit: number,
  state?: GameState,
) {
  if (
    v.phase !== "actions" ||
    v.round !== 1 ||
    v.parallel ||
    v.active !== v.first ||
    v.players[v.active]?.id !== v.me ||
    v.decision?.kind !== "place" ||
    v.decision.playerId !== v.me ||
    v.actions.length < 2 ||
    !shortDuel(v) ||
    v.oripathy?.lock
  )
    return;
  const rival = v.players[1 - v.active];
  if (!rival.availableMarkers) return;
  const open = openings(v, rival.id);
  const plan = state && placementPlan(v, state, open);
  if (plan) {
    const best = Math.max(...plan);
    plan.forEach((value, i) => {
      scores[i] += ((value - best) * unit) / 2;
    });
    return;
  }
  const rows = v.regionStandings ?? regionStandings(v);
  const margin = (r: RegionStanding) =>
    !r.winner ? 0 : r.winner === rival.id ? r.points : -r.points;
  const risk = rows.map((row) => {
    const slots = new Set(
      row.sites.flatMap((site) =>
        v.sites[site].slots
          .map((_, i) => site + ":" + i)
          .filter((x) => open.has(x)),
      ),
    );
    const swing = (placed: boolean) => {
      const delta = placed
        ? [{ region: row.region, playerId: v.me, count: 1 }]
        : [];
      const before = placed
        ? regionStandings(v, delta).find((r) => r.region === row.region)!
        : row;
      const after = regionStandings(v, [
        ...delta,
        { region: row.region, playerId: rival.id, count: 1 },
      ]).find((r) => r.region === row.region)!;
      return Math.max(0, margin(after) - margin(before));
    };
    return {
      row,
      slots,
      now: slots.size ? swing(false) : 0,
      after: slots.size ? swing(true) : 0,
    };
  });
  const worst = Math.max(0, ...risk.map((x) => x.now));
  // Stay with a contest already in progress. When a multi-placement
  // action can first tie and then take a region, a single reply model
  // would break the sequence before the next marker is committed.
  if (
    risk.some(
      (x) =>
        x.row.winner === rival.id &&
        x.row.players.find((p) => p.playerId === rival.id)!.total -
          x.row.players.find((p) => p.playerId === v.me)!.total ===
          1 &&
        v.actions.some((a) => a.target && x.row.sites.includes(a.target)) &&
        x.row.points >= worst,
    )
  )
    return;
  for (const [i, a] of v.actions.entries()) {
    const id = a.command.optionId;
    if (!a.target || !id?.startsWith(a.target + ":")) continue;
    const next = Math.max(
      0,
      ...risk.map((x) =>
        !x.row.sites.includes(a.target!)
          ? x.now
          : x.slots.size === 1 && x.slots.has(id)
            ? 0
            : x.after,
      ),
    );
    scores[i] += ((worst - next) * unit) / 2;
  }
}

/** After the rival's sampled turn, price just their strongest ordinary
 * deployment before we act again. If we can still restore control in
 * the same region, the exposure lasts only until our next action. */
export function nextRoundExposure(s: GameState, me: string) {
  if (
    s.players.length !== 2 ||
    s.phase !== "actions" ||
    s.parallel ||
    s.decision ||
    s.queue.length ||
    s.lap !== rulesFor(s.rules, 2).laps ||
    s.players[s.first].id !== me ||
    s.active === s.first ||
    (s.firstOverride ?? 1 - s.first) !== s.active ||
    s.pieceKinds?.length ||
    s.companyDecks ||
    (s.rules?.ties ?? "none") !== "none" ||
    roundsLeft(s) <= 1
  )
    return 0;
  const rival = s.players[s.active].id;
  const board = unlocked(s);
  const attack = new Set(influenceTargets(board, rival, "place"));
  if (!attack.size) return 0;
  const defend = new Set(influenceTargets(board, me, "place"));
  let worst = 0;
  for (const row of regionStandings(board)) {
    if (
      row.winner !== me ||
      row.points <= worst ||
      row.players[s.first].total - row.players[s.active].total !== 1
    )
      continue;
    let open = false,
      shared = false,
      recoveries = 0;
    for (const site of row.sites) {
      s.sites[site].slots.forEach((_, index) => {
        const id = site + ":" + index;
        if (attack.has(id)) open = true;
        if (defend.has(id)) {
          recoveries++;
          if (attack.has(id)) shared = true;
        }
      });
    }
    // The rival can occupy our sole shared recovery slot.
    if (open)
      worst = Math.max(
        worst,
        recoveries > Number(shared) ? row.points / 2 : row.points,
      );
  }
  return worst;
}

/** Exposed points before the next round ends. A paid construction only
 * adds risk when a regular deployment would not already deny the lead. */
export function exposedControl(s: GameState | PlayerView, me: string) {
  if (
    s.script ||
    s.pieceKinds?.length ||
    (s.rules?.ties ?? "none") !== "none" ||
    roundsLeft(s) <= 1
  )
    return 0;
  const rows =
    ("me" in s ? s.regionStandings : undefined) ?? regionStandings(s);
  const replies = new Map<string, Set<string>>();
  let build: ReturnType<typeof facilityThreat> | null = null;
  const entries: number[] = [];
  let total = 0;
  for (const row of rows) {
    if (row.winner !== me || row.leaders.length !== 1 || row.points <= 0)
      continue;
    const lead = row.players.find((p) => p.playerId === me)!.total;
    let contested = false;
    for (const { playerId: id, total: count } of row.players) {
      if (id === me || lead - count !== 1) continue;
      let open = replies.get(id);
      if (!open) {
        const slots =
          "me" in s
            ? s.players.find((p) => p.id === id)!.availableMarkers > 0
              ? openings(s, id)
              : []
            : influenceTargets(unlocked(s), id, "place");
        open = new Set(
          Array.from(slots, (slot) => slot.slice(0, slot.lastIndexOf(":"))),
        );
        replies.set(id, open);
      }
      if (row.sites.some((site) => open.has(site))) {
        contested = true;
        break;
      }
    }
    if (contested) total += row.points;
    else {
      if (build === null) build = facilityThreat(s, me);
      const cost = build?.(row) ?? 0;
      if (cost) entries.push(row.points * cost);
    }
  }
  // Opening forecasts describe the strongest available counter-build.
  // Choosing one target leaves other viable leads intact.
  if (build && entries.length) {
    entries.sort((a, b) => b - a);
    const limit = s.round <= 3 ? build.capacity : entries.length;
    for (const amount of entries.slice(0, limit)) total += amount;
  }
  return total;
}

// How many opposing turns precede our next one? The first player rotates
// at the round boundary (unless already overridden). A locked area remains
// safe until the locking seat actually gets its turn.
function firstReplies(v: PlayerView) {
  const n = v.players.length;
  const me = v.players.findIndex((p) => p.id === v.me);
  const next = v.firstOverride ?? (v.first + 1) % n;
  const closing = v.phase === "cleanup" || v.lap >= rulesFor(v.rules, n).laps;
  const seats: number[] = [];
  if (v.phase === "actions") {
    for (let i = 1; i < n; i++) {
      const j = (v.active + i) % n;
      if (closing && j === v.first) break;
      seats.push(j);
    }
  }
  if (closing) for (let i = next; i !== me; i = (i + 1) % n) seats.push(i);
  return seats.map((i) => v.players[i].id);
}

/** Replace just the vulnerable part of a site prior. Avoid adding another
 * contest forecast on top of adjustRegions. During forced self-removal,
 * a loss already counted by removalSwing is less costly in a loose region. */
export function adjustDurability(
  v: PlayerView,
  base: number[],
  pricedControl: boolean,
) {
  const kind = v.decision?.kind;
  const place = kind === "place" || kind === "o:normal-place";
  if (!place && kind !== "remove") return false;
  const left = roundsLeft(v);
  if (
    left <= 1 ||
    (place && v.phase !== "actions") ||
    (v.rules?.ties ?? "none") !== "none" ||
    (v.phase !== "actions" && v.phase !== "cleanup") ||
    (v.phase === "actions" && v.players[v.active]?.id !== v.me) ||
    v.parallel ||
    v.script ||
    v.pieceKinds?.length ||
    v.companyStocks ||
    v.actions.length < 2 ||
    v.decision?.playerId !== v.me
  )
    return false;
  const me = v.players.find((p) => p.id === v.me);
  if (!me) return false;
  if (place && instantReply(v, base)) return true;
  const priced = place && (pricedControl || left <= 3);
  const build = facilityThreat(v, v.me);
  if (priced && !build) return false;
  const slots = v.actions.map((a) => {
    const id = a.command.optionId,
      site = a.target;
    if (!id || !site || !id.startsWith(site + ":")) return;
    const owner = v.sites[site]?.slots[Number(id.slice(site.length + 1))];
    if (owner !== (place ? null : v.me) || me.oripathy?.gangSlots.includes(id))
      return;
    return { id, site };
  });
  if (!place && slots.some((a) => !a)) return false;
  const replies = firstReplies(v);
  const lock = v.oripathy?.lock;
  const expiry = lock ? replies.indexOf(lock.owner) : -1;
  const rivals = v.players.filter(
    (p) => p.id !== v.me && p.availableMarkers > 0,
  );
  if (!rivals.length && !build) return false;
  const rows = v.regionStandings ?? regionStandings(v);
  const bySite = new Map(
    rows.flatMap((r, i) => r.sites.map((s) => [s, i] as const)),
  );
  const next = regionStandings(
    v,
    rows.map(({ region }) => ({
      region,
      playerId: v.me,
      count: place ? 1 : -1,
    })),
  );
  const board = unlocked(v);
  const free = rivals.map((p) => openings(v, p.id));
  const counts = rows.map((row) =>
    free.map((open) =>
      row.sites.reduce(
        (n, site) =>
          n +
          v.sites[site].slots.filter((_, i) => open.has(site + ":" + i)).length,
        0,
      ),
    ),
  );
  function risk(row: RegionStanding, index: number, site?: string) {
    if (row.winner !== v.me || row.leaders.length !== 1) return 0;
    const mine = row.players.find((p) => p.playerId === v.me)!.total;
    let danger = 0;
    for (const [i, p] of rivals.entries()) {
      const rival = row.players.find((r) => r.playerId === p.id)!;
      if (mine - rival.total !== 1) continue;
      const room =
        counts[index][i] +
        (site && permitsInfluenceSite(board, p.id, site)
          ? place
            ? -1
            : 1
          : 0);
      if (room <= 0) continue;
      const now = replies.some(
        (id, j) =>
          id === p.id &&
          (row.region !== lock?.region || (expiry >= 0 && j >= expiry)),
      );
      // A player acting first can shore up an open lead before the reply.
      danger = Math.max(danger, now ? 1 - 1 / left : 0.5);
    }
    const removal = build?.(row, site ? { site, place } : undefined) ?? 0;
    // Forecasts already priced by the caller only need the uncovered
    // difference. The opponent cannot deploy and build in one main action.
    return row.points * (Math.max(removal, danger) - (priced ? danger : 0));
  }
  const prior = rows.map((r, i) => risk(r, i));
  const scale = place
    ? DEFAULT_WEIGHTS.site_region_gain
    : DEFAULT_WEIGHTS.remove_swing / 2;
  for (const [i, slot] of slots.entries()) {
    if (!slot || base[i] <= -50) continue;
    const j = bySite.get(slot.site);
    if (j === undefined) continue;
    base[i] += scale * (prior[j] - risk(next[j], j, slot.site));
  }
  return !priced;
}
