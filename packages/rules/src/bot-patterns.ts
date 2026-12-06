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
