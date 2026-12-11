import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import { chooseFor } from "./fixtures/parallel.ts";

/** Four seats at the harvest, p0's city on E-03 holding the given sites. */
function harvest(own: string[]): GameState {
  let s = createGame(
    Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `玩家${i}` })),
    { expansion: true, seed: 42 },
  );
  for (let i = 0; s.phase !== "actions"; i++) {
    expect(i).toBeLessThan(300);
    const d = s.decision!;
    const o =
      d.options.find((v) => ["done", "skip", "no", "keep"].includes(v.id)) ??
      d.options[0];
    s = applyCommand(s, d.playerId, { type: "choose", optionId: o.id });
  }
  for (const site of Object.values(s.sites)) site.slots.fill(null);
  s.players.forEach((p, i) => {
    p.city = ["E-03", "G-01", "C-03", "G-02"][i];
    p.wallet.cash = 20;
  });
  // F-3 is a public road there, as in room 718104.
  s.sites["F-3"].publicRoad = true;
  for (const node of own) {
    s.sites[node].resource = "rock";
    s.sites[node].amount = 1;
    s.sites[node].slots[0] = "p0";
  }
  s.round = 4;
  s.lap = 2;
  s.active = (s.first + 3) % 4;
  s.mainDone = true;
  s.mainRemaining = 0;
  return applyCommand(s, s.players[s.active].id, { type: "end" });
}
const plan = (s: GameState) => projectView(s, "p0").decision!;
const total = (s: GameState) =>
  Number(
    /· (\d+) 金券/.exec(
      plan(s).options.find((o) => o.id === "done")!.label,
    )![1],
  );

describe("采集路线", () => {
  it("后加的资源点让先付的航道变多余时，不再为那条航道付费", () => {
    let s = harvest(["F-01", "F-03", "G-04"]);
    // F-03 alone goes straight along R-6; G-04 then needs F-1, which also
    // reaches F-03, so R-6 is no longer needed (718104, round 7: 10 not 8).
    s = chooseFor(s, "p0", "F-01");
    s = chooseFor(s, "p0", "F-03");
    expect(plan(s).map?.roads).toContain("R-6");
    const g04 = plan(s).options.find((o) => o.id === "G-04")!;
    expect(g04.label).toContain("总路费 4");
    s = chooseFor(s, "p0", "G-04");
    expect(plan(s).map?.roads).not.toContain("R-6");
    expect(total(s)).toBe(4);
    // Every other way offered costs no more than the plan itself.
    for (const o of plan(s).options.filter((o) => o.id.startsWith("route:")))
      expect(Number(/总路费 (\d+)/.exec(o.label)![1])).toBeLessThanOrEqual(4);
  });
});
