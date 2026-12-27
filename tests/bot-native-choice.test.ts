import { describe, expect, it, vi } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { compareNativeChoices } from "../packages/rules/src/bot-native-choice.ts";
import {
  chooseBotAction,
  rankBotActions,
  type BotStyle,
} from "../packages/rules/src/bot.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

const style: BotStyle = {
  persona: "balanced",
  insight: true,
  difficulty: "hard",
};
function game(name: string) {
  const g = createGame(seats(2), {
    seed: 14,
    expansion: true,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-" + name],
  });
  Object.assign(g, {
    phase: "cleanup",
    round: 8,
    lap: 2,
    first: 0,
    active: 0,
    mainDone: true,
    mainRemaining: 0,
    queue: [],
    decision: null,
    parallel: null,
  });
  g.players[0].oripathy!.entrepreneur = "fan-" + name;
  g.players[1].oripathy!.entrepreneur = "pioneer";
  return g;
}
function menu(s: GameState, name: string, step: string, data = {}) {
  s.decision = {
    playerId: "a",
    title: "测试",
    kind: "test",
    options: [
      {
        id: "go",
        label: "发动",
        steps: [
          { kind: "fan:entrepreneur-" + name + ":" + step, actor: "a", data },
        ],
      },
    ],
  };
  return applyCommand(s, "a", { type: "choose", optionId: "go" });
}
const follow = (v: PlayerView) => chooseBotAction(v, style);
function compare(s: GameState, choose = follow) {
  const v = projectView(s, "a");
  const rows = rankBotActions(v, style, s);
  const prior = structuredClone(rows);
  compareNativeChoices(s, v, rows, choose);
  return { rows, prior, pick: rows[0].action.id };
}
function offer(full: boolean) {
  const s = game("emma");
  const a = s.players[0];
  a.oripathy!.dilemmas = [{ round: 3, side: "A", used: false, marker: true }];
  a.wallet.rock = 8;
  if (full)
    for (const r of ["A", "B", "C", "D", "E", "F", "R"])
      s.sites[r + "-1"].slots[0] = "a";
  return menu(s, "emma", "offer", { actor: "a" });
}
describe("原生同人企业家的连续选择", () => {
  it("交换时比较双方下次收尾的收入，颠倒选项顺序仍能识别受益方", () => {
    const s = game("ivan");
    s.phase = "actions";
    s.round = 4;
    const [p, q] = s.players;
    p.oripathy!.dilemmas = [{ round: 3, side: "B", marker: true, used: false }];
    p.revelation = { count: 2 };
    q.revelation = { count: 2 };
    const g = menu(s, "ivan", "move", { left: 1, method: "move" });
    const original = structuredClone(g);
    expect(compare(g).pick).toBe("b:a");
    expect(g).toEqual(original);
    g.decision!.options.reverse();
    expect(compare(g).pick).toBe("b:a");
  });
  it("付费放置要看实际区控，空区能争分就放，已全控时跳过", () => {
    const g = offer(true);
    expect(compare(g).prior[0].action.id).toBe("accept");
    expect(compare(g).pick).toBe("skip");
    const free = offer(false);
    const choose = vi.fn(follow);
    expect(compare(free, choose).pick).toBe("accept");
    expect(choose.mock.calls[0][0].decision?.kind).toBe("place");
  });
  it("标记跨过计分门槛时选择有额外分数的指令卡", () => {
    const s = game("mizuki");
    const a = s.players[0];
    a.oripathy!.dilemmas = [
      { round: 7, side: "A", used: false, marker: true },
      { round: 1, side: "B", used: false, marker: true },
    ];
    a.instructions = {
      1: { roles: [], facilities: [], resources: [], spent: [], owners: [] },
      7: {
        roles: [],
        facilities: [],
        resources: [],
        spent: [],
        owners: ["a", "a"],
      },
    };
    const g = menu(s, "mizuki", "transfer");
    const { prior, pick } = compare(g);
    expect(prior[0].action.id).toBe("1");
    expect(pick).toBe("7");
    const score = (id: string) =>
      scoreGame(applyCommand(g, "a", { type: "choose", optionId: id }))[0]
        .total;
    expect(score(pick)).toBeGreaterThan(score("1"));
  });
  it("重开同一标记菜单时只评一次，保留下一次独立选择", () => {
    const s = game("ivan");
    const [a, b] = s.players;
    a.oripathy!.dilemmas = [{ round: 7, side: "A", used: false, marker: true }];
    a.revelation = { count: 1 };
    b.revelation = { count: 3 };
    const g = menu(s, "ivan", "adjust", { left: 3 });
    const choose = vi.fn(follow);
    const { pick } = compare(g, choose);
    expect(pick).toBe("1");
    expect(choose).not.toHaveBeenCalled();
    const next = applyCommand(g, "a", { type: "choose", optionId: pick });
    expect(next.decision?.kind).toBe("fan-adjust");
    expect(next.players[0].revelation?.count).toBe(0);
    expect(scoreGame(next)[0].total - scoreGame(g)[0].total).toBe(2);
  });
  it("对手暗牌、牌库顺序和后续无关收尾均不进入本次选择", () => {
    const g = offer(true);
    g.queue.push({ kind: "place", actor: "b", data: { count: 1 } });
    const before = structuredClone(g);
    const copy = structuredClone(g);
    copy.players[1].hand.reverse();
    copy.facilityDeck.reverse();
    copy.randomState = 17;
    const actor = vi.fn(follow);
    expect(compare(g, actor)).toEqual(compare(copy));
    expect(
      actor.mock.calls.every(
        ([v]) => v.me === "a" && !v.players[1].hand.length,
      ),
    ).toBe(true);
    expect(compare(g).pick).toBe("skip");
    expect(g).toEqual(before);
  });
  it("任一分支缺落点或要求其他座位接手时整组回退，不执行部分收益", () => {
    const g = offer(true);
    const stopped = compare(g, () => null);
    expect(stopped.rows).toEqual(stopped.prior);
    g.decision!.options[0].steps.push({
      kind: "place",
      actor: "b",
      data: { count: 1 },
    });
    const unsafe = compare(g);
    expect(unsafe.rows).toEqual(unsafe.prior);
  });
});
