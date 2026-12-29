import { shortDuel } from "./bot-pace.ts";
import { rulesFor } from "./scenario.ts";
import { regionStandings } from "./engine.ts";
import type { PlayerView } from "./types.ts";

/** Compare the first city before any discovery. Only legal green starts
 * are alternatives for the second city. A tie under the public rules
 * can erase an apparent lead even before the first action. */
export function startingControl(v: PlayerView, scores: number[], unit: number) {
  if (
    v.decision?.kind !== "initial-node" ||
    v.players.length !== 2 ||
    v.players.some((p) => p.city) ||
    (v.script && !shortDuel(v)) ||
    v.pieceKinds?.length ||
    v.actions.length < 2 ||
    !v.players.some((p) => p.id === v.me)
  )
    return;
  const targets = v.actions.map((a) =>
    v.board.nodes.find((node) => node.id === a.target),
  );
  if (targets.some((n) => !n)) return;
  for (const [i, node] of targets.entries()) {
    if (!node) continue;
    const position = {
      ...v,
      players: v.players.map((p) =>
        p.id === v.me ? { ...p, city: node.id } : p,
      ),
    };
    const value = (s: typeof position) => {
      const row = regionStandings(s).find((r) => r.region === node.region);
      return row?.winner === v.me || row?.shared?.includes(v.me)
        ? row.points
        : 0;
    };
    const now = value(position);
    const withRival = (id: string) => ({
      ...position,
      players: position.players.map((p) =>
        p.id === v.me ? p : { ...p, city: id },
      ),
    });
    const rival = targets.find((n) => n !== node && n?.region === node.region);
    const held = rival ? value(withRival(rival.id)) : now;
    const neighbours = new Set(
      v.board.roads
        .filter((road) => road.nodes.includes(node.id))
        .flatMap((road) => road.nodes.filter((n) => n !== node.id)),
    );
    let control = (now + held) / 2;
    if (shortDuel(v) && now > 0) {
      // Contesting our region may also vacate theirs. Charge only a
      // positive swing, once per outside start, on the public board.
      const rules = rulesFor(v.rules, 2);
      const margin = (id: string) =>
        regionStandings(withRival(id)).reduce(
          (sum, r) =>
            sum + (r.winner ? (r.winner === v.me ? r.points : -r.points) : 0),
          0,
        );
      const risk = new Map<string, number>();
      for (const dest of v.board.nodes) {
        if (
          dest.id === node.id ||
          dest.region !== node.region ||
          (dest.tier === "red" && rules.redZone > 2)
        )
          continue;
        const routes = v.board.roads.filter((road) =>
          road.nodes.includes(dest.id),
        );
        const after = margin(dest.id);
        for (const start of targets) {
          if (
            !start ||
            start.region === node.region ||
            !routes.some((r) => r.nodes.includes(start.id))
          )
            continue;
          risk.set(
            start.id,
            Math.max(risk.get(start.id) ?? 0, margin(start.id) - after),
          );
        }
      }
      control -=
        [...risk.values()].reduce((a, b) => a + b, 0) /
        (2 * (targets.length - 1));
    }
    scores[i] +=
      unit * (control + neighbours.size / (v.board.nodes.length + 1));
  }
}
