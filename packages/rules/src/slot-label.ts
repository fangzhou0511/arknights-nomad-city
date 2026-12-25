import { neutralAt, pieceAt } from "./fan/pieces.ts";
import type { GameState } from "./types.ts";

/**
 * "D-03 · 格 0": a map influence slot. The index stays zero-based like the
 * place labels; the table shows it as 「第 1 格」.
 */
export function slotText(slot: string) {
  const i = slot.lastIndexOf(":");
  return `${slot.slice(0, i)} · 格 ${slot.slice(i + 1)}`;
}

/** Whose influence fills a slot: a player's name, their gang, or the security. */
export function slotOwnerText(s: GameState, slot: string) {
  const i = slot.lastIndexOf(":");
  const owner = s.sites[slot.slice(0, i)]?.slots[Number(slot.slice(i + 1))];
  if (s.oripathy?.security.includes(slot)) return "岩蹄安保";
  const special = pieceAt(s, slot);
  if (special?.piece.neutral) return special.piece.label;
  if (!owner) return "空位";
  const p = s.players.find((v) => v.id === owner);
  const name = p?.name ?? owner;
  if (special) return `${name} 的${special.piece.label}`;
  return p?.oripathy?.gangSlots.includes(slot) ? `${name} 的帮派` : name;
}

/** "fang 的影响力 · D-03 · 格 1", for options that pick a filled slot. */
export function ownedSlotText(s: GameState, slot: string) {
  const owner = slotOwnerText(s, slot);
  const who =
    owner === "岩蹄安保" ||
    owner.endsWith("帮派") ||
    neutralAt(s, slot) ||
    pieceAt(s, slot)
      ? owner
      : `${owner} 的影响力`;
  return `${who} · ${slotText(slot)}`;
}
