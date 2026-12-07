import type { PlayerView } from "../../../packages/rules/src/types.ts";

type Seat = PlayerView["players"][number];

/** What each 感染者 entrepreneur's own counter stands for. */
export const ENTREPRENEUR_MARKER_NAMES: Record<string, string> = {
  thiago: "声望",
  agnes: "指令",
  pioneer: "收集标记",
};
/** Paul's gang influence: four markers, placed ones sit on the map. */
export const GANG_MARKERS = 4;

/**
 * The special markers a seat holds, as short counts for the table: the
 * entrepreneur's own counter, and the gang influence still in Paul's hand.
 */
export function specialMarkers(p: Seat): { label: string; value: string }[] {
  const e = p.oripathy;
  if (!e?.entrepreneur) return [];
  const out: { label: string; value: string }[] = [];
  const name = ENTREPRENEUR_MARKER_NAMES[e.entrepreneur];
  if (name) out.push({ label: name, value: String(e.markers) });
  if (e.entrepreneur === "paul")
    out.push({
      label: "帮派影响力",
      value: `剩 ${GANG_MARKERS - e.gangSlots.length}/${GANG_MARKERS}`,
    });
  return out;
}
