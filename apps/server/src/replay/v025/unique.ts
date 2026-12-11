import { FACILITY_BY_ID } from "./data.ts";
import type { Built } from "./types.ts";

/**
 * A unique facility (唯一) may stand only once in a city, by name and in any
 * colour, buried layers included (base rulebook p.7). The built facility that
 * blocks the card, if any.
 */
export function uniqueConflict(
  built: Record<string, Built>,
  cardId: string,
): string | null {
  const card = FACILITY_BY_ID[cardId];
  if (!card?.unique) return null;
  for (const b of Object.values(built))
    for (const v of [b, ...(b.layers ?? [])])
      if (FACILITY_BY_ID[v.cardId].name === card.name) return v.cardId;
  return null;
}
