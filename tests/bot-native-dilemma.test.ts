import { expect, it } from "vitest";
import { compareDilemmas } from "../packages/rules/src/bot-native-dilemma.ts";
import {
  applyCommand,
  createGame,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { FACILITY_BY_ID } from "../packages/rules/src/data.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";

function table(who = "emma", round = 7) {
  const s = createGame(
    ["a", "b", "c"].map((id) => ({ id, name: id })),
    {
      seed: 42,
      oripathy: true,
      expert: true,
      fanCards: ["ivan", "emma", "mizuki", "caster-agent"].map(
        (x) => "entrepreneur-" + x,
      ),
    },
  );
  s.phase = "select";
  s.round = round;
  s.parallel = null;
  s.queue = [];
  s.activeEnterprises = ["bank", "heide"];
  const p = s.players[0];
  p.oripathy!.entrepreneur = "fan-" + who;
  p.enterprise = { bank: 4, heide: 0 };
  p.exclusiveCompany = "heide";
  s.decision = {
    kind: "test",
    title: "抉择",
    playerId: "a",
    options: [
      {
        id: "go",
        label: "开始",
        steps: [
          { kind: "o:dilemma", actor: "a" },
          { kind: "parallel-roles", actor: "a" },
        ],
      },
    ],
  };
  return applyCommand(s, "a", { type: "choose", optionId: "go" });
}
function ranked(v: PlayerView) {
  return v.actions
    .map((action, index) => ({
      action,
      index,
      score: action.command.optionId === "B" ? 1 : 0,
    }))
    .sort((a, b) => b.score - a.score);
}
const choose = (v: PlayerView) =>
  v.actions.find((a) => a.command.optionId === "bank") ?? v.actions[0] ?? null;
function run(s: GameState) {
  const v = projectView(s, "a");
  const rows = ranked(v);
  compareDilemmas(s, v, rows, choose);
  return rows;
}
it("实际结算升级、授予标记与终局分，不提前运行并行盖牌", () => {
  const s = table();
  const before = structuredClone(s);
  const rows = run(s);
  expect(rows[0].action.command.optionId).toBe("A");
  expect(s).toEqual(before);
  function result(optionId: string) {
    let b = applyCommand(s, "a", { type: "choose", optionId });
    while (b.decision && !b.parallel)
      b = applyCommand(b, "a", choose(projectView(b, "a"))!.command);
    expect(b.parallel?.kind).toBe("select-role");
    return scoreGame(b)[0].total;
  }
  expect(result("A")).toBeGreaterThan(result("B"));
});
it("已建唯一设施可让另一面反超，并非固定追求升级", () => {
  const s = table();
  const cards = Object.values(FACILITY_BY_ID)
    .filter((f) => f.unique)
    .slice(0, 7);
  expect(cards.length).toBeGreaterThan(5);
  cards.forEach(
    (f, i) => (s.players[0].built[i] = { cardId: f.id, used: false }),
  );
  const rows = run(s);
  expect(rows[0].action.command.optionId).toBe("B");
  expect(rows[0].score).toBeGreaterThan(1);
});
it("改变对手暗牌的排列和牌堆次序不影响结果", () => {
  const s = table();
  const rows = run(s);
  s.players[1].hand.reverse();
  s.facilityDeck.reverse();
  s.operativeDeck.reverse();
  s.randomState++;
  expect(run(s)).toEqual(rows);
});
it("一支未完成时不比较，不读取对方的秘密展示", () => {
  const s = table();
  const v = projectView(s, "a"),
    rows = ranked(v);
  compareDilemmas(s, v, rows, () => null);
  expect(rows).toEqual(ranked(v));
  const privateTable = table("ivan");
  expect(run(privateTable)).toEqual(ranked(projectView(privateTable, "a")));
});
it("早期长期效果、无即时差异、过期视图和非原生剧本回退", () => {
  for (const s of [table("emma", 3), table("caster-agent"), table("mizuki")]) {
    expect(run(s)).toEqual(ranked(projectView(s, "a")));
  }
  const s = table(),
    v = projectView(s, "a");
  for (const blocked of [
    { ...s, revision: s.revision + 1 },
    { ...s, script: "mod-unknown" },
  ]) {
    const rows = ranked(v);
    compareDilemmas(blocked, v, rows, choose);
    expect(rows).toEqual(ranked(v));
  }
});
