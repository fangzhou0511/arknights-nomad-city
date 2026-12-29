import { permitsInfluenceSite, regionStandings } from "./engine.ts";
import { roundsLeft } from "./bot-pace.ts";
import { adjustDurability } from "./bot-region-durability.ts";
import { canRefill } from "./bot-replace-target.ts";
import { rulesFor } from "./scenario.ts";
import type { PlayerView, RegionStanding } from "./types.ts";

const award = (r: RegionStanding, id: string) =>
  r.winner === id || r.shared?.includes(id) ? r.points : 0;

/** Only price exposure to a public, one-marker deployment before the
 * next turn. The current score swing and harvest already have priors.
 * Do not assume a hidden role, a future recruit or a new round's stock. */
export function adjustHold(
  view: PlayerView,
  base: number[],
  point: number,
  pricedControl = true,
) {
  if (point > 0 && adjustDurability(view, base, pricedControl)) return;
  const kind = view.decision?.kind;
  const placing = kind === "place" || kind === "o:normal-place";
  if (
    (!placing && kind !== "replace" && kind !== "remove") ||
    view.phase !== "actions" ||
    view.parallel ||
    view.script ||
    view.pieceKinds?.length ||
    view.companyStocks ||
    view.actions.length < 2 ||
    view.decision?.playerId !== view.me ||
    view.players[view.active]?.id !== view.me ||
    !(point > 0)
  )
    return;
  const n = view.players.length;
  const laps = rulesFor(view.rules, n).laps;
  const left = roundsLeft(view);
  // Never subtract point-valued counterplay from a site-only prior.
  // We can still distinguish openings within the same region.
  const siteOnly = placing && (left > 3 || !pricedControl);
  // The existing midgame place forecast already compares entire regions.
  // A site's accessibility can still differ inside a region at our city.
  const city = view.players[view.active].city;
  if (siteOnly && !city) return;
  const rivals = [];
  let board = view;
  for (let i = 1; i < n; i++) {
    const seat = (view.active + i) % n;
    if (seat === view.first && view.lap >= laps) break;
    const p = view.players[seat];
    // A lock expires immediately before its owner acts.
    if (board.oripathy?.lock?.owner === p.id)
      board = { ...view, oripathy: { ...view.oripathy!, lock: null } };
    rivals.push({ p, board });
  }
  if (!rivals.length) return;
  const rows = view.regionStandings ?? regionStandings(view);
  const region = new Map(
    rows.flatMap((r, i) => r.sites.map((s) => [s, i] as const)),
  );
  const home = city ? region.get(city) : undefined;
  const secured = new Set(view.oripathy?.security);
  const openings = new Map<string, number>();
  const changed = new Map<string, RegionStanding[]>();
  // One engine call per distinct change covers all sites and regions,
  // preserving public tie rules, city weights and regional bonuses.
  function position(owner: string | null, place: boolean, reply?: string) {
    const key = JSON.stringify([owner, place, reply]);
    let next = changed.get(key);
    if (!next) {
      next = regionStandings(
        view,
        rows.flatMap(({ region }) => [
          ...(owner ? [{ region, playerId: owner, count: -1 }] : []),
          ...(place ? [{ region, playerId: view.me, count: 1 }] : []),
          ...(reply ? [{ region, playerId: reply, count: 1 }] : []),
        ]),
      );
      changed.set(key, next);
    }
    return next;
  }
  const discount = point / (2 * Math.sqrt(Math.max(1, left)));
  const penalties: { i: number; loss: number }[] = [];
  for (const [i, a] of view.actions.entries()) {
    const site = a.target,
      slot = a.command.optionId;
    if (
      !site ||
      !slot ||
      base[i] <= -50 ||
      !region.has(site) ||
      (siteOnly && region.get(site) !== home) ||
      secured.has(slot)
    )
      continue;
    const k = Number(slot.slice(slot.lastIndexOf(":") + 1));
    if (slot !== site + ":" + k) continue;
    const owner = view.sites[site]?.slots[k];
    if (
      owner === undefined ||
      placing !== (owner === null) ||
      (owner && view.players.some((p) => p.oripathy?.gangSlots.includes(slot)))
    )
      continue;
    if (kind === "replace" && owner === view.me) continue;
    const fills = placing || (kind === "replace" && canRefill(view, site));
    const r = region.get(site)!;
    const old = rows[r];
    const after = position(owner, fills)[r];
    let loss = 0,
      exposed = 0,
      remaining = 0;
    for (const { p, board } of rivals) {
      const returned = Number(owner === p.id);
      if (p.availableMarkers + returned <= 0) continue;
      const key = p.id + "/" + r;
      if (!openings.has(key)) {
        let count = 0;
        for (const id of old.sites) {
          if (!permitsInfluenceSite(board, p.id, id)) continue;
          count += view.sites[id].slots.filter(
            (v, j) => v === null && !secured.has(id + ":" + j),
          ).length;
        }
        openings.set(key, count);
      }
      const open = openings.get(key)!;
      const room =
        open +
        (permitsInfluenceSite(board, p.id, site)
          ? Number(!fills) - Number(placing)
          : 0);
      const margin = (row: RegionStanding) =>
        award(row, view.me) - award(row, p.id);
      const before = margin(old),
        now = margin(after);
      const risk =
        room > 0
          ? Math.max(0, now - margin(position(owner, fills, p.id)[r]))
          : 0;
      if (now > before) loss = Math.max(loss, Math.min(now - before, risk));
      else if (now === before) {
        const prior =
          open > 0 && p.availableMarkers > 0
            ? Math.max(0, before - margin(position(null, false, p.id)[r]))
            : 0;
        loss = Math.max(loss, risk - prior);
        exposed = Math.max(exposed, prior);
        remaining = Math.max(remaining, risk);
      }
    }
    penalties.push({ i, loss: loss || Math.min(0, remaining - exposed) });
  }
  // Compare only equivalent home-region sites in this case. Do not change
  // any other region or repeat the existing multi-round forecast.
  const common = siteOnly ? Math.min(...penalties.map((x) => x.loss)) : 0;
  for (const { i, loss } of penalties) base[i] -= discount * (loss - common);
}
