import { FACILITY_BY_ID } from "./data.ts";
import {
  buildChoices,
  influenceTargets,
  permitsInfluenceSite,
} from "./engine.ts";
import { facilityEffects } from "./fan/index.ts";
import type { GameState, PlayerView, RegionStanding } from "./types.ts";

type Position = GameState | PlayerView;
type Hit = { remove: number; replace?: boolean; move?: boolean };

// Only unconditional public entries and explicit legal alternatives. A
// removal still happens when the following replacement cannot be filled.
function entry(id: string): Hit | undefined {
  const effect = FACILITY_BY_ID[id]?.effect;
  if (effect === "replace-or-place") return { remove: 1, replace: true };
  if (effect === "remove-move-explore") return { remove: 1, move: true };
  const remove = facilityEffects(id)?.reduce(
    (n, e) =>
      e.kind === "remove" &&
      e.who !== "self" &&
      Number.isSafeInteger(e.count) &&
      e.count > 0
        ? n + e.count
        : n,
    0,
  );
  if (remove) return { remove };
}

// Ask the engine for ordinary build offers, including the builder's visible
// lasting cards, discounts, unique buildings and available cells. Only the
// public candidates are in supply. No action or draw is performed.
function offers(s: Position, id: string, market: string[]) {
  const players = s.players.map((p) => ({
    ...p,
    hand: [],
    selected: null,
    coveredFlows: [],
    privateRemoved: [],
    lab: 0,
    oripathy: p.oripathy ? { ...p.oripathy, blueprint: [] } : undefined,
    persistent: p.persistent.map((e) => ({ ...e, stash: [] })),
  }));
  const board: GameState = {
    ...s,
    players,
    active: players.findIndex((p) => p.id === id),
    market,
    parallel: null,
    decision: null,
    queue: [],
    scheduled: [],
    log: [],
    rollback: undefined,
    facilityDeck: [],
    enterpriseDeck: [],
    operativeDeck: [],
    companyDecks: undefined,
    eventDecks: {},
    randomState: 0,
  };
  return buildChoices(board, id);
}

function adjacent(a: string, b: string) {
  const x = Number(a),
    y = Number(b);
  return (
    Math.abs(Math.floor(x / 3) - Math.floor(y / 3)) +
      Math.abs((x % 3) - (y % 3)) ===
    1
  );
}

/** One independent forecast per public position, never per candidate cell.
 * A 1/2 exposure is a paid way to tie. Actually taking the lead is worse,
 * but the offer can still be bought or removed before the builder acts. */
export function facilityThreat(s: Position, me: string) {
  if (s.script || s.pieceKinds?.length || !s.market.length) return;
  const direct = new Map<string, Hit>();
  const copies = new Set<string>();
  for (const card of s.market) {
    const id = card.split("@")[0];
    if (FACILITY_BY_ID[id]?.effect === "copy-entry") copies.add(card);
    else {
      const hit = entry(id);
      if (hit) direct.set(card, hit);
    }
  }
  if (!direct.size && !copies.size) return;
  const threats: (Hit & {
    id: string;
    held: string[];
    canReplace: (site: string) => boolean;
  })[] = [];
  for (const p of s.players) {
    if (p.id === me) continue;
    const sources = new Map<string, Hit>();
    if (copies.size)
      for (const [key, b] of Object.entries(p.built)) {
        const card = FACILITY_BY_ID[b.cardId];
        if (!card || (!card.special && card.color === "wild")) continue;
        const hit = entry(b.cardId);
        if (hit) sources.set(key, hit);
      }
    if (!direct.size && !sources.size) continue;
    let remove = 0,
      replace = false,
      move = false;
    const market = [...direct.keys(), ...(sources.size ? copies : [])];
    const seen = new Set<string>();
    for (const a of offers(s, p.id, market)) {
      const [instance, cell] = a.id.split(":");
      if (seen.has(instance + ":" + cell)) continue;
      seen.add(instance + ":" + cell);
      const hit = direct.get(instance);
      for (const effect of hit
        ? [hit]
        : [...sources].filter(([k]) => adjacent(cell, k)).map(([, e]) => e)) {
        remove = Math.max(remove, effect.remove);
        replace ||= !!effect.replace;
        move ||= !!effect.move;
      }
    }
    if (!remove) continue;
    const held = move
      ? Object.keys(s.sites).filter((site) =>
          s.sites[site].slots.includes(p.id),
        )
      : [];
    const canReplace = (site: string) => {
      if (!permitsInfluenceSite(s, p.id, site)) return false;
      if ("availableMarkers" in p) return p.availableMarkers > 0;
      if ("me" in s) return false;
      // On a full board check supply at the vacated slot, not the original
      // list of empty sites. Removing our piece does not give them stock.
      const old = s.sites[site],
        slots = old.slots.slice(),
        i = slots.indexOf(me);
      if (i < 0) return false;
      slots[i] = null;
      return influenceTargets(
        { ...s, sites: { ...s.sites, [site]: { ...old, slots } } },
        p.id,
        "place",
      ).includes(site + ":" + i);
    };
    threats.push({ id: p.id, remove, move, held, replace, canReplace });
  }
  if (!threats.length) return;
  const forecast = (
    row: RegionStanding,
    change?: { site: string; place: boolean },
  ) => {
    const own = row.players.find((p) => p.playerId === me);
    if (
      !own ||
      own.influence <= 0 ||
      row.winner !== me ||
      row.leaders.length !== 1
    )
      return 0;
    // regionStandings deltas adjust influence, not the underlying slot list.
    const sites = own.detail?.sites.slice() ?? [];
    if (change) {
      if (change.place) sites.push(change.site);
      else {
        const i = sites.indexOf(change.site);
        if (i >= 0) sites.splice(i, 1);
      }
    }
    if (!sites.length || own.detail?.gang.length) return 0;
    const runner = Math.max(
      ...row.players.filter((p) => p !== own).map((p) => p.total),
    );
    let risk = 0;
    for (const t of threats) {
      const lead = own.total - runner;
      const removed = Math.min(sites.length, t.remove);
      if (removed >= lead) risk = Math.max(risk, removed > lead ? 0.75 : 0.5);
      const gap =
        own.total - row.players.find((p) => p.playerId === t.id)!.total;
      if (gap > 2) continue;
      const filled = t.replace && sites.some(t.canReplace);
      const moved =
        t.move &&
        t.held.some((site) => !row.sites.includes(site)) &&
        row.sites.some(
          (site) =>
            permitsInfluenceSite(s, t.id, site, true) &&
            (sites.includes(site) ||
              s.sites[site].slots.some(
                (owner, i) =>
                  !owner && !s.oripathy?.security.includes(site + ":" + i),
              )),
        );
      if (filled || moved) risk = Math.max(risk, gap < 2 ? 0.75 : 0.5);
    }
    return risk;
  };
  // Multiple available offers still consume the same main action. A
  // multi-removal entry can threaten more than one distinct region.
  return Object.assign(forecast, {
    capacity: Math.max(...threats.map((t) => t.remove)),
  });
}
