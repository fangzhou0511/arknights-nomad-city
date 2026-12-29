import type { PlayerView } from "./types.ts";

/** The supply changes only after the whole payment. Earlier picks in this
 * same payment are public, and the count in each option already excludes
 * them. Never count a pick from the preceding cleanup action. */
function pendingOwn(view: PlayerView, name: string, remaining: number) {
  const question = view.decision!.title.replace(/剩 \d+ 个$/, "剩 ");
  for (let n = remaining + 1; n <= 3; n++) {
    const log = view.log.at(remaining - n);
    const prefix = question + n + " 个 → ";
    if (
      !log ||
      log.actor !== view.me ||
      log.round !== view.round ||
      !log.text.startsWith(prefix)
    )
      break;
    const answer = log.text.slice(prefix.length).replace(/ · \d+ 个$/, "");
    if (
      answer === name &&
      view.players.filter((p) => p.name === name).length === 1
    )
      return true;
  }
  return false;
}

/** The owner chooses from a multiset of physical player markers. A returned
 * rival marker cannot fund our placement. Release one of our own first
 * when needed, then make space under the two-per-opponent storage limit. */
export function adjustMarkerStock(view: PlayerView, base: number[]) {
  const d = view.decision;
  if (
    !d ||
    (d.kind !== "fan-return" && d.kind !== "fan-keep") ||
    d.playerId !== view.me ||
    view.script ||
    view.parallel
  )
    return;
  const me = view.players.find((p) => p.id === view.me);
  if (!me || view.actions.length < 2) return;
  if (d.kind === "fan-return") {
    const left = Number(/选择归还的标记，剩 (\d+) 个$/.exec(d.title)?.[1]);
    if (!(left >= 1 && left <= 3)) return;
    const menu = view.actions.map((a) => {
      const p = view.players.find((p) => p.id === a.command.optionId);
      const count = Number(/ · (\d+) 个$/.exec(a.label)?.[1]);
      if (!p || !(count > 0) || a.label !== p.name + " · " + count + " 个")
        return;
      return { p, count };
    });
    if (menu.some((m) => !m)) return;
    const need = me.availableMarkers <= 0 && !pendingOwn(view, me.name, left);
    for (const [i, m] of menu.entries()) {
      if (!m) continue;
      // Once funded, spread the returns before paying the same rival twice.
      // Keep a final own marker banked for the next two-marker placement.
      base[i] =
        m.p.id === view.me
          ? need
            ? 24
            : m.count > 1
              ? 8
              : 0
          : (m.count >= 2 ? 16 : 4) + (m.p.availableMarkers > 0 ? 1 : 0);
    }
    return;
  }
  const keep = view.actions.findIndex((a) => a.command.optionId === "keep");
  const skip = view.actions.findIndex((a) => a.command.optionId === "skip");
  if (keep < 0 || skip < 0 || view.actions.length !== 2) return;
  const owners = view.players.filter(
    (p) =>
      d.title.endsWith("收存" + p.name + "被移除的标记？") ||
      d.title.endsWith("归还" + p.name + "，收存其 1 个普通标记？"),
  );
  if (owners.length !== 1) return;
  // The legal offer proves the owner has stock and has not hit the cap.
  // A replacement removes first, then places. Capturing the only returned
  // self marker between these steps would strand the placement.
  const move = view.log.at(-2);
  const reserve =
    owners[0].id === view.me &&
    me.availableMarkers === 1 &&
    move?.actor === view.me &&
    move.round === view.round &&
    move.text.startsWith("选择要替换的影响力 → ");
  base[keep] = reserve ? -12 : 12;
  base[skip] = 0;
}
