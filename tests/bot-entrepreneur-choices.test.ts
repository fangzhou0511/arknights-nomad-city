import { describe, expect, it } from "vitest";
import { scoreChoice } from "../packages/rules/src/bot-choices.ts";
import { FACILITIES } from "../packages/rules/src/data.ts";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import type {
  GameState,
  LegalAction,
  PlayerView,
  Resource,
} from "../packages/rules/src/types.ts";

const value: Record<Resource, number> = {
  rock: 1.1,
  ore: 1.5,
  iron: 1.7,
  cash: 0.4,
  prime: 6,
  score: 7,
};
function game(entrepreneur: string): GameState {
  const state = createGame(
    Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `人机 ${i}` })),
    { seed: 5, expansion: true, oripathy: true, expert: true },
  );
  state.players[0].oripathy = {
    entrepreneur,
    dilemmas: [{ round: 1, side: "A", used: false, marker: true }],
    markers: 3,
    gangSlots: [],
    awards: [],
    blueprint: [],
  };
  return state;
}
const score = (
  view: PlayerView,
  kind: string,
  id: string,
  difficulty = "normal",
) =>
  scoreChoice({
    view,
    action: { id, label: id, command: { optionId: id } } as LegalAction,
    kind,
    id,
    value,
    siteValue: () => 0,
    difficulty,
  })!;

describe("企业家专属选择的估值", () => {
  it("拓荒企业家收尾：普通档还有地方放时，3 标记放影响力胜过换至纯源石；困难档不变", () => {
    const state = game("pioneer");
    const view = projectView(state, "p0");
    const cleanup = "o:entrepreneur-cleanup";
    expect(score(view, cleanup, "place")).toBeGreaterThan(
      score(view, cleanup, "prime"),
    );
    expect(score(view, cleanup, "place", "hard")).toBe(
      score(view, cleanup, "prime", "hard"),
    );
    view.players[0].availableMarkers = 0;
    expect(score(view, cleanup, "place")).toBeLessThan(
      score(view, cleanup, "prime"),
    );
  });

  it("保罗帮派收获：同样的产出，优先选没有对手分走的资源点", () => {
    const state = game("paul");
    const [alone, shared] = state.board.nodes.slice(0, 2).map((n) => n.id);
    for (const node of [alone, shared]) {
      state.sites[node].resource = "iron";
      state.sites[node].amount = 2;
      state.sites[node].slots.fill(null);
      state.sites[node].slots[0] = "p0";
    }
    state.sites[shared].slots[1] = "p1";
    state.players[0].oripathy!.gangSlots = [`${alone}:0`, `${shared}:0`];
    const view = projectView(state, "p0");
    expect(score(view, "o:gang-harvest", `${alone}:0`)).toBeGreaterThan(
      score(view, "o:gang-harvest", `${shared}:0`),
    );
  });

  it("马丁叠放图纸：交出自己最不需要的那张", () => {
    const state = game("martin");
    // Two facilities of one colour, the weakest and the strongest.
    const worth = (f: (typeof FACILITIES)[number]) =>
      f.points + (f.effect === "none" ? 0 : 1);
    const red = FACILITIES.filter((f) => f.color === "red").sort(
      (a, b) => worth(a) - worth(b),
    );
    const [low, high] = [red[0], red.at(-1)!];
    expect(worth(high)).toBeGreaterThan(worth(low));
    const market = `${FACILITIES.find((f) => f.color === "red")!.id}@m`;
    const view = projectView(state, "p0");
    const stack = (card: string) =>
      score(view, "o:blueprint-stack", `${market}|${card}@b`);
    expect(stack(low.id)).toBeGreaterThan(stack(high.id));
  });
});
