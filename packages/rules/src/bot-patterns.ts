import { FACILITY_BY_ID, PATTERN_BY_ID } from "./data.ts";
import type { Built, PlayerView } from "./types.ts";

/**
 * Which city patterns a build completes, among those actually on the table
 * this game. Patterns are drawn at random, so a bot that values a facility only by
 * its own points plays the same way whatever is out; this reads the patterns
 * in play and favours the facility and cell that complete one.
 *
 * The city panel is 3 columns by 4 rows; cell n sits at row n / 3, column n % 3.
 * Shapes may be rotated (not mirrored), as in the rules.
 */
const coords = (cell: number) => [Math.floor(cell / 3), cell % 3] as const;

type Grid = Map<string, { color: string; used: boolean }>;

function grid(built: Record<string, Built>): Grid {
  const g: Grid = new Map();
  for (const [cell, b] of Object.entries(built)) {
    const card = FACILITY_BY_ID[b.cardId];
    if (!card) continue;
    const [r, c] = coords(Number(cell));
    g.set(`${r},${c}`, { color: card.color, used: b.used });
  }
  return g;
}

/**
 * Best partial fit of a pattern on the panel: the most shape cells already
 * filled with a matching, unused facility, over every rotation and position
 * whose remaining cells are still empty and on the panel.
 */
function bestFit(g: Grid, shape: [number, number, string][]) {
  let best = 0;
  for (let rotation = 0; rotation < 4; rotation++) {
    const cells = shape.map(([r, c, color]) => {
      for (let i = 0; i < rotation; i++) [r, c] = [c, -r];
      return [r, c, color] as const;
    });
    for (let row = -3; row <= 6; row++)
      for (let col = -3; col <= 5; col++) {
        let filled = 0;
        let possible = true;
        for (const [r, c, color] of cells) {
          const rr = r + row;
          const cc = c + col;
          if (rr < 0 || rr > 3 || cc < 0 || cc > 2) {
            possible = false;
            break;
          }
          const at = g.get(`${rr},${cc}`);
          if (!at) continue;
          if (
            at.used ||
            (at.color !== "wild" && !color.split("|").includes(at.color))
          ) {
            possible = false;
            break;
          }
          filled++;
        }
        if (possible) best = Math.max(best, filled);
      }
  }
  return best;
}

/**
 * Pattern points a facility at a cell makes declarable: the score of every
 * pattern in play that this build completes on fresh (unused) facilities.
 * Patterns may be declared again on other facilities, so claims do not count
 * against it. Partial progress is left out: self-play over 648 held-out games
 * ranked 0.430 with completions only against 0.470 with half credit per
 * matching cell (0.5 is the old build valuation).
 */
export function patternProgress(
  view: PlayerView,
  cardId: string,
  cell: number,
  playerId = view.me,
): number {
  const player = view.players.find((p) => p.id === playerId);
  const card = FACILITY_BY_ID[cardId];
  if (!player || !card) return 0;
  const before = grid(player.built);
  const after = new Map(before);
  const [r, c] = coords(cell);
  after.set(`${r},${c}`, { color: card.color, used: false });
  let total = 0;
  for (const id of view.patterns) {
    const pattern = PATTERN_BY_ID[id];
    if (!pattern) continue;
    const size = pattern.shape.length;
    if (
      bestFit(after, pattern.shape) === size &&
      bestFit(before, pattern.shape) < size
    )
      total += pattern.score;
  }
  return total;
}

/** Patterns in play that this build completes on fresh facilities. */
export function completedPatterns(
  view: PlayerView,
  cardId: string,
  cell: number,
): string[] {
  const player = view.players.find((p) => p.id === view.me);
  const card = FACILITY_BY_ID[cardId];
  if (!player || !card) return [];
  const before = grid(player.built);
  const after = new Map(before);
  const [r, c] = coords(cell);
  after.set(`${r},${c}`, { color: card.color, used: false });
  return view.patterns.filter((id) => {
    const pattern = PATTERN_BY_ID[id];
    if (!pattern) return false;
    const size = pattern.shape.length;
    return (
      bestFit(after, pattern.shape) === size &&
      bestFit(before, pattern.shape) < size
    );
  });
}

/**
 * Whether a facility of this colour at this cell keeps the seat's patterns
 * within reach: the summed best partial fit of the patterns in play does not
 * drop. A wrong colour in the middle of a half-built pattern fails this.
 */
export function colourFits(view: PlayerView, cardId: string, cell: number) {
  const player = view.players.find((p) => p.id === view.me);
  const card = FACILITY_BY_ID[cardId];
  if (!player || !card) return false;
  const before = grid(player.built);
  const after = new Map(before);
  const [r, c] = coords(cell);
  after.set(`${r},${c}`, { color: card.color, used: false });
  let drop = 0;
  for (const id of view.patterns) {
    const pattern = PATTERN_BY_ID[id];
    if (pattern)
      drop += bestFit(before, pattern.shape) - bestFit(after, pattern.shape);
  }
  return drop <= 0;
}

/**
 * What a market facility is worth to a player, in facility points: its own
 * points, one for an effect, and the most pattern points it completes for
 * that player on any free cell. Used to judge rivals' key cards.
 */
export function facilityAppeal(
  view: PlayerView,
  cardId: string,
  playerId: string,
): number {
  const card = FACILITY_BY_ID[cardId];
  const player = view.players.find((p) => p.id === playerId);
  if (!card || !player) return 0;
  let pattern = 0;
  for (let cell = 0; cell < 12; cell++)
    if (!player.built[String(cell)])
      pattern = Math.max(
        pattern,
        patternProgress(view, cardId, cell, playerId),
      );
  return card.points + (card.effect === "none" ? 0 : 1) + pattern;
}

/**
 * Burying a market card (流形乙) denies it to everyone, this seat included, and
 * a random card replaces it. Worth it when the card is clearly worth more to
 * the rival who wants it most than to this seat; the margin covers the chance
 * the replacement is just as good for them.
 */
export function buryValue(view: PlayerView, instance: string): number {
  const cardId = instance.split("@")[0];
  const rival = Math.max(
    0,
    ...view.players
      .filter((p) => p.id !== view.me)
      .map((p) => facilityAppeal(view, cardId, p.id)),
  );
  return rival - facilityAppeal(view, cardId, view.me) - 2;
}

/**
 * A seat's route through the city patterns: the level II pattern it lays
 * part of its panel out for from the start, and the round from which it stops
 * spending those cells on smaller patterns. Seats without one simply declare
 * whatever completes, which in practice means repeating the two-cell
 * patterns.
 */
export type PatternPlan = {
  target: string;
  holdFrom: number;
  /** Round from which right-coloured builds on the layout earn credit. */
  fillFrom: number;
};

/** Round from which a seat on the later route starts filling its layout. */
export const LATE_FILL = 3;

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/**
 * The cells (and colours) set aside for the target: the placement on the
 * panel that already holds the most matching fresh facilities and whose other
 * cells are still empty, ties broken by the seat's seed so seats differ.
 * Undefined once the target is declared or no longer fits.
 */
export function reservedLayout(
  view: PlayerView,
  target: string,
  seed: string,
): Map<string, string> | undefined {
  const player = view.players.find((p) => p.id === view.me);
  const pattern = PATTERN_BY_ID[target];
  if (!player || !pattern) return undefined;
  if (player.claims.some((c) => c.patternId === target)) return undefined;
  let best: Map<string, string> | undefined;
  let bestScore = -1;
  for (let rotation = 0; rotation < 4; rotation++) {
    const cells = pattern.shape.map(([r, c, color]) => {
      for (let i = 0; i < rotation; i++) [r, c] = [c, -r];
      return [r, c, color] as const;
    });
    for (let row = -3; row <= 6; row++)
      for (let col = -3; col <= 5; col++) {
        const layout = new Map<string, string>();
        let filled = 0;
        for (const [r, c, color] of cells) {
          const rr = r + row;
          const cc = c + col;
          if (rr < 0 || rr > 3 || cc < 0 || cc > 2) break;
          const cell = String(rr * 3 + cc);
          const built = player.built[cell];
          if (built) {
            const card = FACILITY_BY_ID[built.cardId];
            if (
              !card ||
              built.used ||
              (card.color !== "wild" && !color.split("|").includes(card.color))
            )
              break;
            filled++;
          }
          layout.set(cell, color);
        }
        if (layout.size !== cells.length) continue;
        const key = [...layout.keys()].sort().join(",");
        const score = filled + hash(`${seed}:${view.me}:${key}`) / 2;
        if (score > bestScore) {
          bestScore = score;
          best = layout;
        }
      }
  }
  return best;
}

/**
 * Value of building a card on a cell of the reserved layout: a share of the
 * target's score for the right colour, the same share lost for a facility
 * that would block it. Zero outside the layout.
 */
export function layoutFit(
  layout: Map<string, string>,
  target: string,
  cardId: string,
  cell: number,
) {
  const color = layout.get(String(cell));
  const card = FACILITY_BY_ID[cardId];
  const pattern = PATTERN_BY_ID[target];
  if (!color || !card || !pattern) return 0;
  const share = pattern.score / pattern.shape.length;
  return card.color === "wild" || color.split("|").includes(card.color)
    ? share
    : -share;
}

/** Reserved cells among those a declaration would use. */
export function layoutOverlap(layout: Map<string, string>, cells: string[]) {
  return cells.filter((cell) => layout.has(cell)).length;
}

/** Whether every placement of a smaller pattern would eat reserved cells. */
export function blocksLayout(
  view: PlayerView,
  patternId: string,
  layout: Map<string, string>,
) {
  const options = matches(view, patternId);
  return (
    options.length > 0 &&
    options.every((cells) => layoutOverlap(layout, cells) > 0)
  );
}

/** Every placement of a pattern on fresh facilities, as cell lists. */
function matches(view: PlayerView, patternId: string): string[][] {
  const player = view.players.find((p) => p.id === view.me);
  const pattern = PATTERN_BY_ID[patternId];
  if (!player || !pattern) return [];
  const found: string[][] = [];
  for (let rotation = 0; rotation < 4; rotation++) {
    const cells = pattern.shape.map(([r, c, color]) => {
      for (let i = 0; i < rotation; i++) [r, c] = [c, -r];
      return [r, c, color] as const;
    });
    for (let row = -3; row <= 6; row++)
      for (let col = -3; col <= 5; col++) {
        const picked: string[] = [];
        for (const [r, c, color] of cells) {
          const rr = r + row;
          const cc = c + col;
          if (rr < 0 || rr > 3 || cc < 0 || cc > 2) break;
          const built = player.built[String(rr * 3 + cc)];
          const card = built && FACILITY_BY_ID[built.cardId];
          if (
            !card ||
            built.used ||
            (card.color !== "wild" && !color.split("|").includes(card.color))
          )
            break;
          picked.push(String(rr * 3 + cc));
        }
        if (picked.length === cells.length) found.push(picked);
      }
  }
  return found;
}

/**
 * Pattern route drawn from the seat's seed: no target (repeat the small
 * patterns), a level II pattern finished after early small ones, or one built
 * from the start. `mix` gives the chances of the last two routes.
 */
export function drawPatternPlan(
  view: PlayerView,
  seed: string,
  mix: { late: number; early: number },
): PatternPlan | undefined {
  const open = view.patterns.filter((id) => PATTERN_BY_ID[id]?.level === 2);
  if (!open.length) return undefined;
  const roll = hash(`${seed}:${view.me}:pattern-route`);
  if (roll >= mix.late + mix.early) return undefined;
  const target =
    open[Math.floor(hash(`${seed}:${view.me}:pattern-target`) * open.length)];
  return roll < mix.early
    ? { target, holdFrom: 1, fillFrom: 1 }
    : { target, holdFrom: 1, fillFrom: LATE_FILL };
}

type Seat = PlayerView["players"][number];

/** 保罗's gang markers still in hand (four in all, not player markers). */
function gangInHand(player: Seat) {
  return Math.max(0, 4 - (player.oripathy?.gangSlots.length ?? 4));
}

/**
 * Markers this seat can still put on the map. Once 保罗 holds his round 3
 * card he may place only gang influence, so his normal stock stops counting:
 * counted, it made him value placing specials and the deploy main action as
 * if a full stock were left, and about one placement a game was lost.
 */
export function placeableMarkers(player: Seat) {
  if (player.oripathy?.entrepreneur !== "paul") return player.availableMarkers;
  const gang = gangInHand(player);
  return player.oripathy.dilemmas.some((d) => d.round === 3)
    ? gang
    : player.availableMarkers + gang;
}

/**
 * 保罗's own choices that only lose (measured in 270 hard games, about one
 * placement a game): a score that overrides the usual one, or undefined.
 * - Which own influence his round 1 B quick action replaces: a gang marker
 *   comes back to hand and pays a normal influence at his city first; a
 *   normal one is only swapped, and once he must place gang influence with
 *   none in hand it is lost. With none in hand all four gang markers are on
 *   the map, so one is always there to pick.
 * - Which influence his round 5 quick action removes at his city: only his
 *   own can be there, and a gang marker comes back to hand while his round 1
 *   effect puts a normal influence in its place; a normal one is just lost.
 * - His round 3 A quick action (two resources) with nowhere to place: below
 *   the end of turn (-100), so it is left unused.
 */
export function paulScore(
  view: PlayerView,
  action: { command: { type: string; action?: string } },
  kind: string,
  id: string,
): number | undefined {
  const me = view.players.find((p) => p.id === view.me);
  const paul = me?.oripathy?.entrepreneur === "paul" ? me.oripathy : undefined;
  if (!me || !paul) return undefined;
  if (kind === "o:replace-own") return paul.gangSlots.includes(id) ? 10 : 0;
  // 第 5 回合快速行动在城市点移除两个影响力。移帮派会把帮派收回手里，
  // 第 1 回合的效果还会在原点补一个普通影响力；移普通则是真的少了一个。
  if (kind === "o:local-two-remove")
    return paul.gangSlots.includes(id) &&
      paul.dilemmas.some((d) => d.round === 1) &&
      me.availableMarkers > 0
      ? 10
      : 0;
  if (kind || action.command.type !== "ability") return undefined;
  if (action.command.action === "dilemma:3:quick" && placementRoom(view) === 0)
    return -200;
  return undefined;
}

/**
 * Empty slots this seat could place influence on now, as the rules allow
 * (resource sites without a rival city, outside a locked region and the
 * Stonehoove security), capped by the markers it has left. With `sites`,
 * only those sites count.
 */
export function placementRoom(view: PlayerView, sites?: string[]) {
  const me = view.players.find((p) => p.id === view.me);
  if (!me) return 0;
  const markers = placeableMarkers(me);
  if (markers <= 0) return 0;
  const lock = view.oripathy?.lock?.region;
  const security = view.oripathy?.security ?? [];
  let free = 0;
  for (const [siteId, site] of Object.entries(view.sites)) {
    if (sites && !sites.includes(siteId)) continue;
    const at = [...view.board.nodes, ...view.board.roads].find(
      (n) => n.id === siteId,
    );
    if (lock && at?.region === lock) continue;
    const node = view.board.nodes.find((n) => n.id === siteId);
    if (
      site.publicRoad ||
      (node &&
        (!site.resource ||
          view.players.some((p) => p.id !== view.me && p.city === siteId)))
    )
      continue;
    site.slots.forEach((owner, i) => {
      if (owner === null && !security.includes(`${siteId}:${i}`)) free++;
    });
  }
  return Math.min(free, markers);
}

/**
 * Share of a pattern special action that can still be carried out: the
 * placing ones (military, mobilize, outpost) are worth little on a full map
 * or without markers, outpost keeping part of its worth for its move; the
 * paid ones (industrial core, efficient production, composite power) do
 * nothing at all without the payment.
 */
export function specialYield(view: PlayerView, patternId: string) {
  const me = view.players.find((p) => p.id === view.me);
  const marks = me?.claims.filter((c) => c.patternId === patternId).length ?? 0;
  const effect = PATTERN_BY_ID[patternId]?.effect;
  if (effect === "military") {
    const wanted = Math.min(3, Math.max(1, marks));
    return Math.min(wanted, placementRoom(view)) / wanted;
  }
  if (effect === "mobilize") return Math.min(1, placementRoom(view));
  if (effect === "outpost")
    return (
      0.4 +
      (0.6 * Math.min(2, placementRoom(view, me?.city ? [me.city] : []))) / 2
    );
  const wallet = me?.wallet;
  if (wallet) {
    if (effect === "industrial-core" && wallet.cash < 6) return 0;
    if (effect === "efficient" && wallet.ore < 3) return 0;
    if (
      effect === "composite" &&
      (wallet.ore < 1 || wallet.rock + wallet.iron < 3)
    )
      return 0;
  }
  return 1;
}

/**
 * What a pattern special action brings beyond the flat special-action rank:
 * extra main actions, free city moves, the payment, and whether it shuts
 * this seat's role for the round (level II patterns other than the command
 * centre, while the seat still holds an unused role).
 */
export function specialGains(view: PlayerView, patternId: string) {
  const me = view.players.find((p) => p.id === view.me);
  const pattern = PATTERN_BY_ID[patternId];
  const effect = pattern?.effect;
  const extra =
    effect === "industrial-core"
      ? 2
      : effect === "commercial" || effect === "command-center"
        ? 1
        : 0;
  const moves = effect === "efficient" ? 2 : effect === "composite" ? 1 : 0;
  const cost: Partial<Record<"cash" | "ore" | "rock" | "iron", number>> =
    effect === "industrial-core"
      ? { cash: 6 }
      : effect === "efficient"
        ? { ore: 3 }
        : effect === "composite"
          ? { ore: 1, rock: 3 }
          : {};
  const blocksRole =
    pattern?.level === 2 &&
    effect !== "command-center" &&
    !!me?.selected &&
    !me.roleUsedThisTurn;
  return { extra, moves, cost, blocksRole };
}
