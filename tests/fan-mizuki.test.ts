import { describe, it, expect } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
  scoreGame,
  regionStandings,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import { PATTERN_BY_ID } from "../packages/rules/src/data.ts";
import {
  blocksCity,
  fanExpert,
  fanPatternNotes,
} from "../packages/rules/src/fan/index.ts";
import type {
  GameState,
  Command,
  Instruction,
} from "../packages/rules/src/types.ts";

const prefix = "fan:entrepreneur-mizuki:";
const start = (n = 3) =>
  createGame(
    ["a", "b", "c", "d"].slice(0, n).map((id) => ({ name: id, id })),
    {
      oripathy: true,
      expert: true,
      seed: 42,
      fanCards: ["entrepreneur-mizuki", "entrepreneur-caster-agent"],
    },
  );
const ids = (s: GameState) => s.decision?.options.map((o) => o.id) ?? [];
function pick(s: GameState, optionId: string) {
  expect(ids(s), s.decision?.title).toContain(optionId);
  return applyCommand(s, s.decision!.playerId, { type: "choose", optionId });
}
function run(s: GameState, kind: string, data = {}, actor = "c") {
  expect(s.queue).toHaveLength(0);
  s.decision = {
    playerId: actor,
    title: "test",
    kind: "test",
    options: [{ id: "go", label: "go", steps: [{ kind, actor, data }] }],
  };
  return pick(s, "go");
}
function table(sides = "ABBA") {
  let s = pick(start(), "fan-mizuki");
  while (s.decision) s = pick(s, ids(s)[0]);
  s.first = s.active = 2;
  s.round = 7;
  const p = s.players[2];
  p.wallet = { rock: 20, ore: 20, iron: 20, cash: 100, score: 5, prime: 2 };
  p.oripathy!.dilemmas = [1, 3, 5, 7].map((round, i) => ({
    round,
    side: sides[i] as "A" | "B",
    marker: round === 7 || (round < 5 && sides[i] === "A"),
    used: false,
  }));
  p.instructions = Object.fromEntries(
    [1, 3, 5, 7].map((n) => [
      n,
      {
        owners: [],
        roles: [],
        facilities: [],
        spent: [],
        resources: [],
      } satisfies Instruction,
    ]),
  );
  p.harvestTrack = { round: 7, totals: {}, previous: [], placed: [] };
  return s;
}
const card = (s: GameState, n: number) => s.players[2].instructions![n];
const use = (s: GameState, n: number) =>
  applyCommand(s, "c", { type: "ability", action: "dilemma:" + n + ":quick" });
const legal = (s: GameState, id = "c") =>
  getLegalActions(s, id).map((a) => a.id);
describe("水月", () => {
  it("同回合两轮共用四色额度，连续倒置和反序移出都不恢复额度", () => {
    let s = table();
    for (const id of [
      "quarry-yellow",
      "refinery-blue",
      "refinery-yellow",
      "smelter-blue",
      "quarry-red",
    ]) {
      const instance = id + "@0";
      s.market = [instance];
      s = pick(run(s, "build"), instance + ":instruction:cash");
    }
    expect(s.players[2].wallet.rock).toBe(34);
    expect(s.players[2].wallet.ore).toBe(32);
    expect(
      Object.values(s.players[2].built).some(
        (b) => b.cardId === "quarry-yellow",
      ),
    ).toBe(false);
    const score = s.players[2].wallet.score;
    s = pick(use(s, 3), "0");
    expect(ids(use(s, 3))).toEqual(["0", "1", "3", "4"]);
    s = pick(use(s, 3), "1");
    expect(card(s, 3).spent).toEqual(["yellow", "blue"]);
    expect(s.players[2].wallet.score).toBe(score + 2);
    expect(ids(use(s, 3))).toEqual(["0", "1", "4"]);
    s.lap = 2;
    s = pick(use(s, 3), "1");
    s = pick(use(s, 3), "0");
    expect(s.players[2].wallet.rock).toBe(37);
    expect(s.players[2].wallet.ore).toBe(34);
    expect(ids(use(s, 3))).toEqual(["2"]);
    expect(card(s, 3).facilities).toHaveLength(3);
    s.players[2].wallet.iron = 1;
    s = pick(use(s, 3), "2");
    expect(legal(s)).not.toContain("expert:dilemma:3:quick");
    s.players[2].wallet.iron = 12;
    s.market = ["administration@0"];
    s = pick(
      run(s, "build", { free: true }),
      "administration@0:instruction:free",
    );
    s = pick(use(s, 3), "3");
    expect(ids(use(s, 3))).toEqual(["2", "3"]);
    s = pick(use(s, 3), "2");
    s = pick(use(s, 3), "2");
    expect(card(s, 3).spent).toEqual(["yellow", "blue", "red", "wild"]);
    expect(card(s, 3).facilities.map((f) => f.cardId)).toEqual([
      "refinery-yellow",
      "smelter-blue",
    ]);
    expect(legal(s)).not.toContain("expert:dilemma:3:quick");
  });
  it("新回合只恢复颜色，旧倒置可与同色新倒置共存并分别移出", () => {
    let s = table();
    card(s, 3).facilities = [
      "quarry-yellow",
      "refinery-yellow",
      "excavator",
    ].map((cardId) => ({
      cardId,
      color: "yellow",
      inverted: false,
    }));
    s = pick(use(s, 3), "0");
    expect(ids(use(s, 3))).toEqual(["0"]);
    s.round = 8;
    s = run(s, prefix + "round");
    expect(card(s, 3).spent).toEqual([]);
    expect(ids(use(s, 3))).toEqual(["0", "1", "2"]);
    s = pick(use(s, 3), "1");
    expect(ids(use(s, 3))).toEqual(["0", "1"]);
    s = pick(use(s, 3), "0");
    expect(ids(use(s, 3))).toEqual(["0"]);
    s = pick(use(s, 3), "0");
    expect(card(s, 3).spent).toEqual(["yellow"]);
    expect(s.players[2].wallet).toMatchObject({
      rock: 23,
      ore: 22,
      iron: 14,
      score: 7,
    });
    expect(legal(s)).not.toContain("expert:dilemma:3:quick");
  });
  it("进食计分上下限与人之光辉分开结算，冻结期间不失分且不超库存", () => {
    let s = table();
    expect(scoreGame(s)[2].expert?.["指令卡进食"]).toBe(-4);
    card(s, 1).resources.push("iron");
    card(s, 3).facilities.push({
      cardId: "quarry-red",
      color: "red",
      inverted: false,
    });
    card(s, 5).pattern = "military";
    s.players[2].tokenLimit -=
      projectView(s, "c").players[2].availableMarkers - 6;
    s = use(s, 7);
    s = run(s, "pay", { cost: { score: 2 } });
    s = run(s, "gain", { reward: { score: 9, cash: 4 } });
    expect(s.players[2].wallet.score).toBe(5);
    expect(card(s, 7).owners).toHaveLength(6);
    expect(projectView(s, "c").players[2].availableMarkers).toBe(0);
    expect(scoreGame(s)[2].expert).toMatchObject({
      指令卡进食: 3,
      人之光辉: 8,
    });
  });
  it("犹疑只累计采集，限区付费，前一回合种类不可重复", () => {
    let s = table();
    const city = s.players[2].city!;
    const region = s.board.nodes.find((n) => n.id === city)!.region;
    s.sites[city].resource = "rock";
    s.sites[city].amount = 3;
    s = run(s, "gain", { reward: { rock: 5 } });
    expect(card(s, 1).resources).toEqual([]);
    s = pick(use(s, 1), region);
    expect(s.players[2].wallet.cash).toBe(86);
    s = pick(pick(s, city), "done");
    s = pick(pick(run(s, "harvest"), city), "done");
    expect(card(s, 1).resources).toEqual(["rock"]);
    s.round = 8;
    s = run(s, prefix + "round");
    s = pick(pick(run(s, "harvest"), city), "done");
    expect(card(s, 1).resources).toEqual(["rock"]);
    s = pick(run(s, "o:entrepreneur-cleanup"), "rock");
    expect(card(s, 1).resources).toEqual([]);
  });
  it("深蓝之籽按所有者占库存，自己不限两个，改公路不给分", () => {
    let s = table("BBBA");
    const road = s.board.roads[0].id;
    for (const owner of ["a", "a", "a", "c", "c", "c"]) {
      s.sites[road].slots[0] = owner;
      s = run(s, "remove-at", { slot: road + ":0" });
      if (s.decision) s = pick(s, "keep");
    }
    expect(card(s, 1).owners).toEqual(["a", "a", "c", "c", "c"]);
    s.sites[road].slots[0] = "a";
    const score = s.players[0].wallet.score;
    s = run(s, "o:entrepreneur-cleanup");
    for (const id of ["road", "c", "c", "c", road]) s = pick(s, id);
    expect(s.sites[road].publicRoad).toBe(true);
    expect(s.players[0].wallet.score).toBe(score);
  });
  it("深蓝之籽移除保罗的帮派影响力：帮派归还，可另收普通标记", () => {
    let s = table("BBBA");
    s.players[0].oripathy!.entrepreneur = "paul";
    const road = s.board.roads[0].id;
    for (let i = 0; i < 3; i++) {
      s.sites[road].slots[0] = "a";
      s.players[0].oripathy!.gangSlots = [road + ":0"];
      s = run(s, "remove-at", { slot: road + ":0" });
      expect(s.players[0].oripathy!.gangSlots).toEqual([]);
      if (i < 2) {
        expect(s.decision?.title).toContain("帮派影响力归还");
        s = pick(s, "keep");
      } else expect(s.decision).toBeNull();
    }
    expect(card(s, 1).owners).toEqual(["a", "a"]);
  });
  it("深蓝之籽：对手普通标记用完时，移除帮派影响力不能收存", () => {
    let s = table("BBBA");
    const paul = s.players[0];
    paul.oripathy!.entrepreneur = "paul";
    const road = s.board.roads[0].id;
    s.sites[road].slots[0] = "a";
    paul.oripathy!.gangSlots = [road + ":0"];
    paul.tokenLimit = 0;
    s = run(s, "remove-at", { slot: road + ":0" });
    expect(s.decision).toBeNull();
    expect(card(s, 1).owners).toEqual([]);
  });
  it("观望隐藏角色，只禁用用过的一次性计谋", () => {
    let s = table("AABA");
    s.players[2].hand = ["kaltsit"];
    s.players[2].discard = [];
    s = pick(run(s, prefix + "store"), "kaltsit");
    expect(projectView(s, "a").players[2].instructions![3].roles).toEqual([
      "hidden",
    ]);
    s = pick(use(s, 3), "kaltsit:tactic");
    for (let i = 0; s.decision && i < 50; i++) s = pick(s, ids(s)[0]);
    expect(s.players[2].discard).toContain("kaltsit");
    expect(s.players[2].removed).not.toContain("kaltsit");
    expect(card(s, 3).owners).toEqual(["c"]);
    s.players[2].selected = "kaltsit";
    expect(legal(s).filter((a) => a.startsWith("role:"))).toEqual([
      "role:strategy",
    ]);
  });
  it("决心保留五级企业，对手全满时由对手自选触发等级", () => {
    let s = table("ABAA");
    const company = s.activeEnterprises[0];
    s.players.forEach((p) => (p.enterprise[company] = 5));
    s = pick(run(s, prefix + "company"), company);
    s = pick(pick(run(s, "o:entrepreneur-cleanup"), "help"), "a");
    expect(s.decision?.playerId).toBe("a");
    expect(ids(s).every((id) => id.startsWith(company + ":"))).toBe(true);
  });
  it("进食样式继承旧标记，其他同级宣告额外给 8 金券并叠加军工化区域", () => {
    let s = table();
    s.patterns = ["military", "mobilize"];
    for (const p of s.players)
      p.claims = [{ patternId: "military", uses: -1, cooldown: 0 }];
    s = pick(run(s, prefix + "pattern"), "military");
    const { cash, score } = s.players[0].wallet;
    s = run(s, "pattern-declare-at", { pattern: "military", cells: [] }, "a");
    expect(s.decision).toBeNull();
    s = pick(
      run(s, "pattern-declare-at", { pattern: "mobilize", cells: [] }, "a"),
      "extra",
    );
    expect(s.players[0].wallet.cash).toBe(cash + 8);
    expect(s.players[0].wallet.score).toBe(
      score + PATTERN_BY_ID.military.score + PATTERN_BY_ID.mobilize.score,
    );
    s = run(s, "special", { pattern: "military" }, "a");
    expect(s.decision?.title).toContain("3");
  });
  it("进食样式可移除不同持有者标记，再分别选择指令卡", () => {
    let s = table("BABA");
    card(s, 5).pattern = "military";
    for (const v of s.players)
      v.claims = [{ patternId: "military", uses: -1, cooldown: 0 }];
    s = run(s, "pattern-declare-at", { pattern: "mobilize", cells: [] });
    for (const id of ["remove:a", "3", "remove:c", "7"]) s = pick(s, id);
    expect(card(s, 3).owners).toEqual(["c"]);
    expect(card(s, 7).owners).toEqual(["c"]);
    expect(s.players[0].claims).toEqual([]);
  });
  it("离图失去采集、探索和城市加成，最多影响力区限制所有玩家但可重新停靠", () => {
    let s = table("ABBB");
    const p = s.players[2];
    p.city = null;
    card(s, 7).city = true;
    for (const site of Object.values(s.sites)) site.slots.fill(null);
    const nodes = s.board.nodes.filter(
      (n) => !s.players.some((v) => v.city === n.id),
    );
    const dest = nodes[0];
    const same = [...s.board.nodes, ...s.board.roads].filter(
      (n) => n.region === dest.region,
    );
    for (const n of same.slice(0, 2)) s.sites[n.id].slots[0] = "c";
    s.sites[dest.id].resource = "ore";
    expect(blocksCity(s, dest.id)).toBe(true);
    expect(legal(s)).not.toContain("explore");
    expect(legal(s)).not.toContain("city");
    expect(legal(s)).toContain("build");
    expect(run(structuredClone(s), "harvest").decision).toBeNull();
    expect(regionStandings(s).every((r) => r.players[2].city === 0)).toBe(true);
    s = pick(use(s, 7), dest.region);
    for (let i = 0; i < 2; i++) s = pick(s, ids(s)[0]);
    s = pick(s, dest.id);
    expect(s.players[2].city).toBe(dest.id);
    expect(card(s, 7).city).toBeUndefined();
  });
  it.each([2, 3, 4])(
    "%i 人专家局双同人企业家整局回放",
    (n) => {
      let s = start(n);
      const history: { id: string; command: Command }[] = [];
      const owner = s.decision!.playerId;
      while (s.phase !== "finished") {
        if (history.length > 4000) throw Error("loop");
        const id = s.decision?.playerId ?? s.players[s.active].id;
        const command: Command =
          history.length < 2
            ? {
                type: "choose",
                optionId: history.length ? "fan-caster-agent" : "fan-mizuki",
              }
            : s.decision?.kind === "o:dilemma" && owner === id
              ? { type: "choose", optionId: n === 2 ? "A" : "B" }
              : chooseBotCommand(projectView(s, id))!;
        history.push({ id, command });
        s = applyCommand(s, id, command);
      }
      let replay = start(n);
      for (const { id, command } of history)
        replay = applyCommand(replay, id, command);
      expect(replay).toEqual(s);
    },
    90000,
  );
});

it("展示只跟随已选身份，空指令不进食，其他身份不显示样式提示", () => {
  const g = table();
  const key = g.patterns[0];
  const actor = g.players[2];
  const view = projectView(g, actor.id);
  const p = view.players[2];
  const dossier = fanExpert(p.oripathy!.entrepreneur)!.presentation!.dossier!;
  expect(dossier.slot(p, 5, view.round)?.status).toBe("未进食");
  p.instructions![5].pattern = key;
  expect(dossier.slot(p, 5, view.round)?.status).toBe("进食");
  expect(fanPatternNotes(view.players, key).map((v) => v.note.label)).toEqual([
    "进食样式",
  ]);
  expect(fanPatternNotes(view.players, g.patterns[1])).toEqual([]);
  p.oripathy!.entrepreneur = "martin";
  expect(fanPatternNotes(view.players, key)).toEqual([]);
  expect(fanExpert("martin")).toBeUndefined();
});
