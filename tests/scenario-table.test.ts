import { describe, expect, it } from "vitest";
import {
  applyCommand,
  getLegalActions,
  projectView,
  regionStandings,
  routeTo,
} from "../packages/rules/src/engine.ts";
import { teamStandings } from "../packages/rules/src/fan/script.ts";
import type { ScenarioDef } from "../packages/rules/src/mods/compile.ts";
import { SCENARIO_EXAMPLES } from "../packages/rules/src/mods/examples-scenario.ts";
import {
  inspect,
  packHash,
  readPack,
} from "../packages/rules/src/mods/pack.ts";
import { moduleId, registerPack } from "../packages/rules/src/mods/register.ts";
import { seatsOf, seatTrouble } from "../packages/rules/src/scenario.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import {
  botGame,
  install,
  logs,
  move,
  pack,
  random,
  start,
  trouble,
  until,
} from "./fixtures/scenario-pack.ts";
import { MODES } from "./fixtures/table-rules.ts";

const once = (doing: NonNullable<ScenarioDef["moments"]>[number]["do"]) => ({
  moments: [
    {
      name: "测试",
      at: "round" as const,
      once: true,
      when: "round == 2",
      text: "测试",
      do: doing,
    },
  ],
});
const cash = (g: GameState) =>
  Object.fromEntries(g.players.map((p) => [p.id, p.wallet.cash]));
const pick = (g: GameState, id: string, label: string | RegExp) => {
  const found = getLegalActions(g, id).find((a) =>
    typeof label === "string" ? a.label === label : label.test(a.label),
  );
  if (!found)
    throw new Error(
      `没有「${label}」：${getLegalActions(g, id).map((a) => a.label)}`,
    );
  return applyCommand(g, id, found.command);
};
/** Saved to disk and read back, like a restarted server. */
const reload = (g: GameState): GameState => JSON.parse(JSON.stringify(g));
const together = (g: GameState) => g.parallel?.kind === "together";
const order = (g: GameState) =>
  g.players.map((_, i) => g.players[(g.first + i) % g.players.length].id);

describe("同时选择", () => {
  const cards = install(
    once([
      {
        do: "together",
        title: "表决",
        options: [
          { label: "甲" },
          { label: "乙" },
          { label: "丙", when: "me.cash < 0" },
        ],
        as: "votes",
      },
      { do: "log", text: "乙有 {count(chose(votes, '乙'))} 票" },
      { do: "gain", res: { cash: 2 }, who: "chose(votes, '乙')" },
    ]),
  );
  it("各选各的，选完才公开，存档重启后接着来", () => {
    let g = until(start(3, cards), together);
    const [a, b, c] = order(g);
    const before = cash(g);
    const other = pick(reload(g), b, "甲");
    g = pick(reload(g), b, "乙");
    for (const id of [a, c]) {
      const view = projectView(g, id);
      expect(view.parallel?.title).toBe("表决");
      expect(view.parallel?.ready).toEqual([b]);
      expect(view.decision?.options.map((o) => o.label)).toEqual(["甲", "乙"]);
      // Whatever was chosen, the others see exactly the same.
      expect(view).toEqual(projectView(other, id));
      expect(view.log.some((e) => e.text.includes("表决 →"))).toBe(false);
    }
    expect(getLegalActions(g, b)).toEqual([]);
    g = pick(reload(g), a, "甲");
    g = pick(reload(g), c, "乙");
    expect(together(g)).toBe(false);
    expect(logs(g)).toEqual(
      expect.arrayContaining(["表决 → 甲", "表决 → 乙", "乙有 2 票"]),
    );
    expect(cash(g)).toEqual({
      [a]: before[a],
      [b]: before[b] + 2,
      [c]: before[c] + 2,
    });
    expect(trouble).toEqual([]);
  });
});

describe("拍卖", () => {
  const sale = (more: object) =>
    install(
      once([
        {
          do: "auction",
          title: "灯塔",
          style: "sealed",
          coin: "cash",
          min: 2,
          winner: "winner",
          price: "price",
          won: [
            { do: "log", text: "{winner.name} 花了 {price}" },
            { do: "gain", res: { score: 3 }, who: "winner" },
          ],
          none: [{ do: "log", text: "流拍" }],
          ...more,
        },
        { do: "log", text: "拍完了" },
      ]),
    );
  it("暗拍：别人看不到出价，最高的付钱，平手看顺位", () => {
    let g = until(start(3, sale({})), together);
    const [a, b, c] = order(g);
    const before = cash(g);
    const other = pick(g, c, "不出价");
    g = pick(g, c, "出 4 金券");
    expect(projectView(g, a)).toEqual(projectView(other, a));
    g = pick(reload(g), b, "出 4 金券");
    g = pick(g, a, "不出价");
    expect(cash(g)[b]).toBe(before[b] - 4);
    expect(cash(g)[c]).toBe(before[c]);
    const name = g.players.find((p) => p.id === b)!.name;
    expect(logs(g)).toEqual(
      expect.arrayContaining([`${name} 花了 4`, "拍完了", "灯塔 · 没有出价"]),
    );
    expect(logs(g).filter((t) => t === "拍完了")).toHaveLength(1);
  });
  it("没人出价走流拍；人人付价也行", () => {
    let g = until(start(2, sale({})), together);
    for (const id of order(g)) g = pick(g, id, "不出价");
    expect(logs(g)).toEqual(expect.arrayContaining(["流拍", "拍完了"]));
    g = until(start(2, sale({ pays: "all" })), together);
    const before = cash(g);
    const [a, b] = order(g);
    g = pick(pick(g, a, "出 3 金券"), b, "出 2 金券");
    expect([cash(g)[a], cash(g)[b]]).toEqual([before[a] - 3, before[b] - 2]);
  });
  it("明拍：轮流加价，放弃就退出，中途存档接着拍", () => {
    let g = until(
      start(3, sale({ style: "open", step: 2 })),
      (s) => s.decision?.kind === "auction",
    );
    const [a, b, c] = order(g);
    const before = cash(g);
    g = pick(reload(g), a, "出 2 金券");
    expect(g.decision!.playerId).toBe(b);
    expect(getLegalActions(g, b).some((v) => v.label === "出 3 金券")).toBe(
      false,
    );
    g = pick(reload(g), b, "出 4 金券");
    g = pick(reload(g), c, "放弃");
    g = pick(reload(g), a, "放弃");
    expect(cash(g)).toEqual({ ...before, [b]: before[b] - 4 });
    expect(logs(g)).toContain("拍完了");
    expect(trouble).toEqual([]);
  });
});

describe("自定资源", () => {
  const cards = install({
    goods: [{ id: "grain", name: "粮食", start: 2, max: 5, rate: 2 }],
    ...once([
      { do: "gainGood", good: "grain", count: 9, who: "me" },
      { do: "payGood", good: "grain", count: 1 },
      { do: "log", text: "我有 {goods('grain')} 粮食" },
      { do: "payGood", good: "grain", count: 7 },
      { do: "log", text: "不该到这里" },
    ]),
    events: {
      cards: (["green", "yellow", "red"] as const).map((tier) => ({
        id: `farm-${tier}`,
        name: "农场",
        tier,
        resource: "rock" as const,
        amount: 1,
        goods: { grain: 1 },
        copies: 8,
        options: [{ label: "好", gain: { cash: 1 } }],
      })),
    },
  });
  it("开局、上限、支付、不够时停下、终局计分", () => {
    let g = start(2, cards);
    expect(g.players.map((p) => p.goods)).toEqual([{ grain: 2 }, { grain: 2 }]);
    const roll = random(4);
    for (let i = 0; g.phase !== "finished" && i < 6000; i++)
      g = applyCommand(g, ...move(g, roll));
    expect(logs(g)).toEqual(
      expect.arrayContaining(["我有 4 粮食", "粮食不足，效果没有继续"]),
    );
    expect(logs(g)).not.toContain("不该到这里");
    for (const line of g.finalScores) {
      const p = g.players.find((v) => v.id === line.playerId)!;
      expect(line.script?.["粮食"]).toBe(Math.floor(p.goods!.grain / 2));
      expect(p.goods!.grain).toBeLessThanOrEqual(5);
    }
    // Explored places carry it, and a harvest brings it in.
    expect(Object.values(g.sites).some((v) => v.goods?.grain === 1)).toBe(true);
    expect(logs(g)).toContain("获得 1 粮食");
    expect(trouble).toEqual([]);
  });
});

describe("组队和合作", () => {
  const teams = (more: object = {}) =>
    install({ teams: { count: 2, ...more } } as ScenarioDef);
  const first = (g: GameState) =>
    until(g, (s) => s.phase === "actions" && !s.decision && !s.parallel);
  it("人数要能平分", () => {
    expect(seatsOf(teams())).toEqual([4]);
    expect(() => start(3, teams())).toThrow(/分队/);
    expect(seatTrouble(3, teams())).toMatch(/分队/);
    expect(seatTrouble(5, undefined)).toMatch(/地图/);
    expect(seatTrouble(4, teams())).toBeUndefined();
  });
  it("队友的航道、影响力和区块按开关来", () => {
    const g = structuredClone(first(start(4, teams({ roads: true }))));
    const plain = { ...structuredClone(g), script: teams()[0] };
    const [me, , mate] = g.players;
    const road = g.board.roads.find((r) =>
      r.nodes.includes(me.city as string),
    )!;
    const target = road.nodes.find((n) => n !== me.city)!;
    for (const s of [g, plain]) {
      s.sites[road.id].slots.fill(mate.id);
      s.sites[road.id].publicRoad = false;
    }
    const cost = (s: GameState) => routeTo(s, me.id, target)?.cost;
    expect(cost(g)).toBe(0);
    expect(cost(plain)).toBeGreaterThan(0);

    const s = { ...structuredClone(g), script: teams({ regions: true })[0] };
    const [node] = s.board.nodes;
    for (const site of Object.values(s.sites)) site.slots.fill(null);
    for (const p of s.players) p.city = null;
    const inRegion = s.board.nodes.filter((n) => n.region === node.region);
    const other = s.players[1];
    s.sites[inRegion[0].id].slots = [me.id, mate.id];
    s.sites[inRegion[1].id].slots = [me.id, other.id];
    const owner = (x: GameState) =>
      regionStandings(x).find((r) => r.region === node.region)!.leaders;
    expect(owner(s)).toEqual([me.id]);
    s.sites[inRegion[0].id].slots = [other.id, mate.id];
    // 2 : 2 between the teams, but 2 : 1 : 1 between the players.
    expect(owner(s)).toHaveLength(2);
    expect(owner({ ...s, script: teams()[0] })).toEqual([other.id]);
  });
  it("分数相加的一队获胜，两名队员都算赢", () => {
    const { duel } = SCENARIO_EXAMPLES;
    const id = moduleId(registerPack(pack(duel)), duel.id);
    for (const seed of [1, 2, 3]) {
      const g = botGame(4, [id], MODES.企业, seed);
      const [best, next] = teamStandings(g, g.finalScores);
      expect(best.total).toBeGreaterThanOrEqual(next.total);
      if (best.total > next.total)
        expect([...g.winners].sort()).toEqual([...best.members].sort());
      expect(logs(g).at(-1)).toMatch(/^拓荒结束：(铁锚|长风)/);
    }
    expect(trouble).toEqual([]);
  }, 60000);
  it("全员合作按目标定输赢", () => {
    const end = (when: string) =>
      botGame(
        2,
        install({
          rules: { rounds: 4 },
          teams: { count: 1, goal: { when, text: "目标" } },
        }),
        MODES.基础,
        2,
      );
    const won = end("all(players, p => p.total >= 0)");
    expect(won.outcome).toEqual({ won: true, text: "目标" });
    expect(won.winners).toHaveLength(2);
    const lost = end("all(players, p => p.total >= 999)");
    expect([lost.outcome?.won, lost.winners]).toEqual([false, []]);
    expect(logs(lost).at(-1)).toContain("合作失败");
  }, 60000);
});

describe("音效", () => {
  const sounds = {
    铃声: `data:audio/wav;base64,${Buffer.from("RIFF0000WAVEfmt ").toString("base64")}`,
  };
  it("随卡包走，对局记录里带上名字", () => {
    const def = {
      id: "ring",
      kind: "scenario" as const,
      name: "铃声",
      scenario: once([{ do: "sound", name: "铃声", text: "铃响了" }]),
    };
    const made = { ...pack(def), sounds };
    expect(inspect(made)).toEqual([]);
    const again = readPack(JSON.stringify(made));
    expect(packHash(again)).toBe(packHash(made));
    expect(packHash(made)).not.toBe(packHash(pack(def)));
    const hash = registerPack(made);
    const g = until(start(2, [moduleId(hash, "ring")]), (s) => s.round === 2);
    const heard = (s: { log: GameState["log"] }) =>
      s.log.filter((e) => e.sound).map((e) => [e.text, e.sound]);
    const after = until(g, (s) => !!s.log.find((e) => e.sound));
    expect(heard(after)).toEqual([["铃响了", `${hash}/铃声`]]);
    expect(heard(projectView(after, after.players[1].id))).toHaveLength(1);
  });
  it("用了没有的音效、太大的、不是音频的都不收", () => {
    const def = {
      id: "ring",
      kind: "scenario" as const,
      name: "铃声",
      scenario: once([{ do: "sound", name: "鼓声" }]),
    };
    expect(inspect({ ...pack(def), sounds })).not.toEqual([]);
    const plain = { ...pack(SCENARIO_EXAMPLES.race) };
    for (const bad of [
      { a: "https://example.com/a.mp3" },
      { a: "data:text/html;base64,AAAA" },
      { a: `data:audio/wav;base64,${"A".repeat(600 * 1024)}` },
      { "坏 名字/": sounds.铃声 },
    ])
      expect(
        inspect({ ...plain, sounds: bad }),
        JSON.stringify(bad).slice(0, 60),
      ).not.toEqual([]);
  });
});

describe("5 到 6 人", () => {
  const { plains } = SCENARIO_EXAMPLES;
  const id = moduleId(registerPack(pack(plains)), plains.id);
  it("只有自带大地图的剧本能开", () => {
    expect(seatsOf([id])).toEqual([5, 6]);
    expect(() => start(5, undefined)).toThrow();
    expect(() => start(4, [id])).toThrow();
    const g = start(6, [id]);
    expect(new Set(g.players.map((p) => p.seat)).size).toBe(6);
  });
  it.each([
    ["基础", 5],
    ["企业", 6],
    ["感染者", 6],
    ["企业家", 5],
  ] as const)(
    "%s 玩法 %i 人能打完",
    (mode, players) => {
      const g = botGame(players, [id], MODES[mode], 2);
      expect(g.phase).toBe("finished");
      expect(g.finalScores).toHaveLength(players);
      expect(trouble).toEqual([]);
    },
    60000,
  );
  it("企业家不够分时说明白", () => {
    // Only five are printed, and everybody needs one of their own.
    expect(() => start(6, [id], MODES.企业家)).toThrow(
      /企业家只剩 5 位.*减少人数/,
    );
  });
});

describe("新示例", () => {
  it("都通过检查，人机能打完", () => {
    for (const name of ["guild", "duel", "storm", "plains"])
      expect(inspect(pack(SCENARIO_EXAMPLES[name])), name).toEqual([]);
    for (const name of ["guild", "storm"]) {
      const def = SCENARIO_EXAMPLES[name];
      const cards = [moduleId(registerPack(pack(def)), def.id)];
      for (let seed = 1; seed <= 3; seed++)
        expect(botGame(1 + seed, cards, MODES.企业, seed).phase).toBe(
          "finished",
        );
    }
    expect(trouble).toEqual([]);
  }, 120000);
  it("旧卡包自己起的式子名字还能用", () => {
    const old = {
      ...SCENARIO_EXAMPLES.race,
      formulas: { teammates: "others", goods: "me.cash" },
    };
    expect(inspect(pack(old))).toEqual([]);
  });
});
