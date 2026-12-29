import { expect, it } from "vitest";
import {
  createGame,
  applyCommand,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { adjustRegions } from "../packages/rules/src/bot-region-opportunity.ts";
import { defaultValues } from "../packages/rules/src/bot-enterprise.ts";
import { rankBotActions } from "../packages/rules/src/bot.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";

function table() {
  const s = createGame(
    ["a", "b", "c"].map((id) => ({ id, name: id })),
    {
      seed: 52,
      oripathy: true,
      expert: true,
      fanCards: ["entrepreneur-ivan"],
    },
  );
  s.phase = "actions";
  s.round = 8;
  s.active = 0;
  s.mainDone = false;
  s.mainRemaining = 1;
  s.parallel = null;
  s.queue = [];
  s.decision = null;
  for (const p of s.players) {
    p.city = null;
    p.wallet = { cash: 0, rock: 0, ore: 0, iron: 0, prime: 0, score: 0 };
  }
  s.players[0].oripathy!.entrepreneur = "fan-ivan";
  s.players[1].wallet.score = 20;
  for (const [id, site] of Object.entries(s.sites)) {
    site.slots.fill(null);
    site.publicRoad = s.board.roads.some((r) => r.id === id);
    site.resource = null;
  }
  for (const id of ["A-01", "A-02", "B-01", "C-01"]) {
    s.sites[id].resource = "cash";
    s.sites[id].amount = 1;
  }
  s.sites["A-01"].slots = ["a"];
  s.sites["A-02"].slots = ["a"];
  s.sites["B-01"].slots = ["b", null];
  s.sites["C-01"].slots = ["c", null];
  return s;
}
function ranks(v: PlayerView) {
  const base = v.actions.map((a) =>
    a.command.action === "shift" ? 20 : a.command.action === "deploy" ? 30 : 0,
  );
  const clone = structuredClone(v);
  adjustRegions(v, base, defaultValues());
  expect(v).toEqual(clone);
  return v.actions
    .map((a, i) => ({
      id: a.command.optionId ?? a.command.action,
      score: base[i],
    }))
    .sort((x, y) => y.score - x.score);
}
const choose = (s: GameState, id: string) =>
  applyCommand(s, "a", { type: "choose", optionId: id });
function play(s: GameState) {
  const top = ranks(projectView(s, "a"))[0];
  return choose(s, top.id!);
}
it("部署可以阻止领先者独占，优先处理实际争胜对手", () => {
  const s = table();
  const before = scoreGame(s);
  const list = ranks(projectView(s, "a"));
  expect(list.find((a) => a.id === "deploy")!.score).toBeGreaterThan(30);
  expect(list.find((a) => a.id === "shift")!.score).toBe(20);
  const place = applyCommand(s, "a", { type: "main", action: "deploy" });
  expect(ranks(projectView(place, "a"))[0].id).toBe("B-01:1");
  const after = scoreGame(play(place));
  expect(after[1].total).toBeLessThan(before[1].total);
  expect(after[0].total).toBe(before[0].total);
});
it("移出有余量的区后真实第二次重新估值，不让掉原区或来回移动", () => {
  const s = table();
  const before = scoreGame(s);
  const from = applyCommand(s, "a", { type: "main", action: "shift" });
  const to = play(from);
  expect(ranks(projectView(to, "a"))[0].id).toBe("B-01:1");
  const second = play(to);
  expect(scoreGame(second)[0].total).toBe(before[0].total);
  expect(scoreGame(second)[1].total).toBeLessThan(before[1].total);
  expect(ranks(projectView(second, "a"))[0].id).toBe("skip");
  for (const difficulty of ["normal", "hard"] as const) {
    const best = (g: GameState) =>
      rankBotActions(projectView(g, "a"), {
        difficulty,
        persona: "balanced",
        insight: true,
      })[0].action.command.optionId;
    expect(best(to)).toBe("B-01:1");
    expect(best(second)).toBe("skip");
  }
});
it("没有部署标记时可提升调度的主行动价值，白白让区时不花主行动", () => {
  const s = table();
  s.players[0].tokenLimit = 2;
  const score = () =>
    ranks(projectView(s, "a")).find((a) => a.id === "shift")!.score;
  expect(score()).toBeGreaterThan(32);
  s.sites["A-02"].slots = [];
  s.players[0].tokenLimit = 1;
  expect(score()).toBeLessThanOrEqual(0);
  const from = applyCommand(s, "a", { type: "main", action: "shift" });
  expect(ranks(projectView(from, "a"))[0].id).toBe("skip");
});
it("探索也能争到同一个区时不再把整块收益加给部署", () => {
  const s = table();
  const v = projectView(s, "a");
  if (!v.actions.some((a) => a.command.action === "explore"))
    v.actions.push({
      id: "explore",
      group: "main",
      label: "探索",
      command: { type: "main", action: "explore" },
    });
  const node = v.board.nodes.find(
    (n) => n.region === "B" && !v.sites[n.id].resource,
  )!;
  v.sites[node.id].slots = [null];
  v.explorationTargets = [
    { target: node.id, optionId: node.id, label: "探索" },
  ];
  const deploy = () => ranks(v).find((a) => a.id === "deploy")!.score;
  expect(deploy()).toBe(30);
  v.explorationTargets = [];
  expect(deploy()).toBeGreaterThan(30);
});
it("同人角色以外、剧本与早期的原排序保持不变", () => {
  const s = table();
  const v = projectView(s, "a");
  const ordinary = projectView(s, "a");
  ordinary.players[0].oripathy!.entrepreneur = null;
  for (const other of [
    ordinary,
    { ...v, script: "custom" },
    { ...v, round: 2 },
  ]) {
    const list = ranks(other);
    expect(list.find((a) => a.id === "deploy")!.score).toBe(30);
    expect(list.find((a) => a.id === "shift")!.score).toBe(20);
  }
});
