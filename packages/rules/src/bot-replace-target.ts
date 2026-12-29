import { permitsInfluenceSite } from "./engine.ts";
import { placementRoom } from "./bot-patterns.ts";
import { teammate } from "./bot-teams.ts";
import type { LegalAction, PlayerView } from "./types.ts";

/** Removing an opposing piece frees its slot, not a marker of our own.
 * Special pieces can have independent supplies, but cannot bypass the
 * same terrain restriction as an ordinary placement. */
export function canRefill(view: PlayerView, site: string): boolean {
  if (!permitsInfluenceSite(view, view.me, site)) return false;
  if (view.pieceKinds?.length) return true;
  const me = view.players.find((p) => p.id === view.me);
  return (
    !!me && (me.availableMarkers > 0 || placementRoom(view, [site], true) > 0)
  );
}

/** Only demote incomplete replacements when a different legal target
 * actually trades an opponent's piece for ours. Replacing our own piece
 * or a partner's is not a substitute for removing an opposing marker. */
export function replacementTargets(view: PlayerView) {
  if (view.decision?.kind !== "replace") return;
  const blocked = new Set<LegalAction>();
  let alternative = false;
  for (const a of view.actions) {
    const site = a.target,
      slot = a.command.optionId;
    if (!site || !slot || a.command.type !== "choose") continue;
    const index = Number(slot.slice(slot.lastIndexOf(":") + 1));
    if (slot !== site + ":" + index) continue;
    const owner = view.sites[site]?.slots[index];
    if (!owner || owner === view.me || teammate(view, owner)) continue;
    if (canRefill(view, site)) alternative = true;
    else blocked.add(a);
  }
  return { blocked, alternative };
}
