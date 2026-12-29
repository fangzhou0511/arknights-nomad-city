import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  patternMatches,
  projectView,
  resourceScoring,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import {
  ENTERPRISE_IMAGES,
  FACILITY_BY_ID,
  ROLE_BY_ID,
  VERIFIED_ENTERPRISES,
} from "../packages/rules/src/data.ts";
import {
  AMIYA,
  FLOW_ROLES,
  ORIPATHY_FACILITIES,
  ORIPATHY_OPERATIVES,
  ORIPATHY_RULES_VERSION,
  ENTREPRENEURS,
  BLUEPRINT_TITLES,
  oripathyEnterpriseImage,
} from "../packages/rules/src/oripathy-data.ts";
import type { GameState, Step } from "../packages/rules/src/types.ts";
import { chooseBotAction } from "../packages/rules/src/bot.ts";
import { dilemmaDescription } from "../packages/rules/src/oripathy-experts.ts";

const players = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `企业家 ${i}` }));
function choose(s: GameState, key?: string): GameState {
  const d = s.decision!;
  expect(d).toBeTruthy();
  const option = key
    ? d.options.find((v) => v.id === key)
    : (d.options.find((v) => ["done", "skip", "no", "keep"].includes(v.id)) ??
      d.options[0]);
  expect(option, `${d.kind} 缺少 ${key ?? "可选项"}`).toBeTruthy();
  return applyCommand(s, d.playerId, { type: "choose", optionId: option!.id });
}
function settle(s: GameState): GameState {
  for (let n = 0; s.decision; n++) {
    expect(n, s.decision.kind).toBeLessThan(300);
    s = choose(s);
  }
  return s;
}
function fixture(n = 3, expert = false): GameState {
  let s = createGame(players(n), { oripathy: true, expert, seed: 42 });
  for (let i = 0; s.phase !== "actions"; i++) {
    expect(i).toBeLessThan(250);
    s = choose(s);
  }
  s.activeEnterprises = [...VERIFIED_ENTERPRISES, "stonehoove", "maylander"];
  s.activeLab = 0;
  for (const p of s.players) {
    p.wallet = {
      rock: 100,
      ore: 100,
      iron: 100,
      prime: 10,
      cash: 100,
      score: 0,
    };
    p.enterprise = Object.fromEntries(s.activeEnterprises.map((v) => [v, 5]));
  }
  for (const n of s.board.nodes) {
    s.sites[n.id].resource ??= "ore";
    s.sites[n.id].amount = 1;
  }
  s.sites["A-1"].slots[0] = "p0";
  s.sites["D-1"].slots = ["p1", "p2"];
  return s;
}
function effect(s: GameState, steps: Step[]): GameState {
  s.parallel = null;
  s.queue = [];
  s.decision = {
    playerId: "p0",
    title: "测试结算",
    kind: "fixture",
    options: [{ id: "go", label: "结算", steps }],
  };
  return choose(s, "go");
}
const step = (kind: string, data: Record<string, unknown> = {}): Step => ({
  kind,
  actor: "p0",
  data,
});

describe("感染者替换的罗德岛企业板", () => {
  it("触发企业特效时罗德岛使用感染者企业板", () => {
    const s = fixture();
    const p0 = s.players.find((p) => p.id === "p0")!;
    s.decision = {
      playerId: "p0",
      title: "测试",
      kind: "effect",
      options: [
        {
          id: "go",
          label: "触发 1–2 级企业特效",
          steps: [{ kind: "o:low-trigger", actor: "p0", data: { count: 1 } }],
        },
      ],
    };
    expect(p0.enterprise.rhodes).toBe(5);
    const asked = applyCommand(s, "p0", { type: "choose", optionId: "go" });
    const rhodes = asked.decision!.options.find((o) =>
      o.id.startsWith("rhodes:"),
    );
    expect(rhodes?.image).toBe(oripathyEnterpriseImage("rhodes"));
    expect(rhodes?.image).not.toBe(ENTERPRISE_IMAGES.rhodes);
  });
});

describe("感染者配置与隐私", () => {
  it.each([2, 3, 4])(
    "%i 人首位选人可选五位，逆序减去已选身份且第五号可选",
    (count) => {
      let s = createGame(players(count), {
        oripathy: true,
        expert: true,
        seed: 42,
      });
      expect(s.decision!.options.map((o) => o.id)).toEqual(
        ENTREPRENEURS.map((e) => e.id),
      );
      for (let i = count - 1; i >= 0; i--) {
        expect(s.decision!.playerId).toBe(`p${i}`);
        expect(s.decision!.options).toHaveLength(5 - (count - 1 - i));
        const who = i === count - 1 ? "pioneer" : s.decision!.options[0].id;
        s = choose(s, who);
        expect(s.players[i].oripathy!.entrepreneur).toBe(who);
      }
      expect(s.players[count - 1].oripathy!.markers).toBe(2);
      expect(new Set(s.players.map((p) => p.oripathy!.entrepreneur)).size).toBe(
        count,
      );
    },
  );
  it("旧规则包的设施、样式、干员池不包含感染者", () => {
    for (const expansion of [false, true]) {
      const s = createGame(players(3), { expansion, seed: 42 });
      expect(
        [
          ...s.market,
          ...s.facilityDeck,
          ...s.operativeDeck,
          ...s.patterns,
        ].some((v) => v.startsWith("o-")),
      ).toBe(false);
      expect(s.oripathy).toBeUndefined();
    }
  });
  it("自动包含企业扩展，加入八位新干员与六张公共设施，并裁剪到五张初始角色", () => {
    const fresh = createGame(players(3), { oripathy: true, seed: 42 });
    expect(fresh.rulesVersion).toBe(ORIPATHY_RULES_VERSION);
    expect(fresh.expansion).toBe(true);
    expect(fresh.operativeDeck).toHaveLength(16);
    expect(
      [...fresh.market, ...fresh.facilityDeck].filter((v) =>
        v.startsWith("o-"),
      ),
    ).toHaveLength(6);
    expect(
      fresh.players.every(
        (p) => p.hand.includes(AMIYA.id) && p.hand.length === 8,
      ),
    ).toBe(true);
    const s = fixture();
    expect(
      s.players.every((p) => p.hand.length + (p.selected ? 1 : 0) === 5),
    ).toBe(true);
  });
  it("专家开局按末位逆序选择企业家，已选择身份不可重复", () => {
    let s = createGame(players(4), { oripathy: true, expert: true, seed: 42 });
    expect(s.decision).toMatchObject({
      playerId: "p3",
      kind: "o:entrepreneur-draft",
    });
    s = choose(s, "martin");
    expect(s.decision!.playerId).toBe("p2");
    expect(s.decision!.options.some((v) => v.id === "martin")).toBe(false);
    expect(s.players[3].oripathy!.blueprint).toHaveLength(9);
  });
  it("额外盖放的流形只向自己展示，刷新存档保持私牌隔离", () => {
    const s = fixture();
    s.players[0].coveredFlows = ["o-flow-a"];
    const restored = JSON.parse(JSON.stringify(s));
    expect(projectView(restored, "p0").players[0].coveredFlows).toEqual([
      "o-flow-a",
    ]);
    expect(projectView(restored, "p1").players[0].coveredFlows).toEqual([]);
    expect(JSON.stringify(projectView(restored, "p1"))).not.toContain(
      '"randomState"',
    );
  });
});

describe("感染者新增角色的两种能力", () => {
  it.each(
    [AMIYA, ...ORIPATHY_OPERATIVES, ...FLOW_ROLES].flatMap((role) =>
      ["strategy", "tactic"].map((mode) => ({ role, mode })),
    ),
  )("$role.name · $mode：效果队列可以完成并保存", ({ role, mode }) => {
    let s = fixture();
    s.players[0].selected = role.id;
    s.players[0].hand = s.players[0].hand.filter((v) => v !== role.id);
    s = applyCommand(s, "p0", { type: "role", mode });
    s = settle(s);
    expect(s.log.some((v) => v.text.includes(`使用 ${role.name}`))).toBe(true);
    expect(() =>
      projectView(JSON.parse(JSON.stringify(s)), "p0"),
    ).not.toThrow();
    expect(
      s.players.every((p) => Object.values(p.wallet).every(Number.isFinite)),
    ).toBe(true);
  });
  it("刻俄柏的骰子使用存档随机状态，完全相同的指令可复现", () => {
    const s = fixture();
    s.players[0].selected = "o-ceobe";
    const a = settle(applyCommand(s, "p0", { type: "role", mode: "tactic" })),
      b = settle(
        applyCommand(JSON.parse(JSON.stringify(s)), "p0", {
          type: "role",
          mode: "tactic",
        }),
      );
    expect(a).toEqual(b);
    expect(a.log.some((v) => v.text.includes("刻俄柏掷出"))).toBe(true);
  });
  it("阿米娅合作协议允许后续非先手连续使用角色，并消耗协议", () => {
    let s = fixture();
    s.active = 1;
    s.players[1].persistent.push({ roleId: "o-amiya", markers: 0, stash: [] });
    s.players[1].selected = "texas";
    const modes = getLegalActions(s, "p1")
      .filter((a) => a.command.type === "role")
      .map((a) => a.command.mode);
    expect(modes).toEqual(["strategy-tactic", "tactic-strategy"]);
    s = settle(
      applyCommand(s, "p1", { type: "role", mode: "strategy-tactic" }),
    );
    expect(s.players[1].persistent.some((v) => v.roleId === "o-amiya")).toBe(
      false,
    );
    expect(s.players[1].discard).toContain("o-amiya");
  });
  it("阿米娅与大总统先手同时可连续使用时，标明各自来源", () => {
    const s = fixture();
    s.active = s.first;
    const me = s.players[s.first];
    me.persistent.push({ roleId: "o-amiya", markers: 0, stash: [] });
    me.selected = "texas";
    const dual = getLegalActions(s, me.id).filter(
      (a) => a.command.type === "role",
    );
    expect(dual.map((a) => a.hint)).toEqual([
      expect.stringMatching(/阿米娅.*用后弃置.*大总统先手.*不消耗/),
      expect.stringMatching(/阿米娅.*用后弃置.*大总统先手.*不消耗/),
    ]);
    // A single source needs no note.
    me.persistent = [];
    expect(
      getLegalActions(s, me.id)
        .filter((a) => a.command.type === "role")
        .every((a) => !a.hint),
    ).toBe(true);
  });
  it("待定裁定：阿米娅合作协议可自选回合使用，只有单独提供连续使用时才消耗", () => {
    let s = fixture();
    s.oripathy!.pendingRulings = true;
    const other = s.players.findIndex((_, i) => i !== s.first);
    s.active = other;
    const me = s.players[other];
    me.persistent.push({ roleId: "o-amiya", markers: 0, stash: [] });
    me.selected = "texas";
    const roleModes = (state: GameState) =>
      getLegalActions(state, me.id)
        .filter((a) => a.command.type === "role")
        .map((a) => a.command.mode);
    expect(roleModes(s)).toEqual([
      "strategy",
      "tactic",
      "strategy-tactic",
      "tactic-strategy",
    ]);
    const dual = getLegalActions(s, me.id).find(
      (a) => a.command.mode === "strategy-tactic",
    )!;
    expect(dual.sources).toEqual([
      { name: "阿米娅 · 合作协议", note: "用后弃置", spent: true },
    ]);
    // One side only: 合作协议 stays.
    const single = settle(
      applyCommand(structuredClone(s), me.id, {
        type: "role",
        mode: "strategy",
      }),
    );
    expect(
      single.players[other].persistent.some((v) => v.roleId === "o-amiya"),
    ).toBe(true);
    // Both sides: it is spent.
    const both = settle(
      applyCommand(structuredClone(s), me.id, {
        type: "role",
        mode: "strategy-tactic",
      }),
    );
    expect(
      both.players[other].persistent.some((v) => v.roleId === "o-amiya"),
    ).toBe(false);
    // As 大总统 the free source is used and 合作协议 is kept.
    const president = structuredClone(s);
    president.active = president.first;
    const lead = president.players[president.first];
    lead.persistent.push({ roleId: "o-amiya", markers: 0, stash: [] });
    lead.selected = "texas";
    expect(
      getLegalActions(president, lead.id).find(
        (a) => a.command.mode === "strategy-tactic",
      )!.hint,
    ).toMatch(/阿米娅.*本次保留.*大总统先手.*不消耗/);
    const kept = settle(
      applyCommand(president, lead.id, {
        type: "role",
        mode: "strategy-tactic",
      }),
    );
    expect(
      kept.players[kept.first].persistent.some((v) => v.roleId === "o-amiya"),
    ).toBe(true);
  });
  it("未开启待定裁定时，阿米娅合作协议在下次使用角色时必须连续使用", () => {
    const s = fixture();
    const other = s.players.findIndex((_, i) => i !== s.first);
    s.active = other;
    const me = s.players[other];
    me.persistent.push({ roleId: "o-amiya", markers: 0, stash: [] });
    me.selected = "texas";
    expect(
      getLegalActions(s, me.id)
        .filter((a) => a.command.type === "role")
        .map((a) => a.command.mode),
    ).toEqual(["strategy-tactic", "tactic-strategy"]);
  });
  it("待定裁定：百炼嘉维尔策略只能沿一条道路移到相邻的已探索资源点", () => {
    const s = fixture();
    const p = s.players[0];
    const reach = (state: GameState) =>
      effect(structuredClone(state), [
        step("o:gavial-city"),
      ]).decision!.options.map((o) => o.target);
    const anywhere = reach(s);
    s.oripathy!.pendingRulings = true;
    const near = reach(s);
    const adjacent = new Set(
      s.board.roads
        .filter((r) => r.nodes.includes(p.city!))
        .flatMap((r) => r.nodes)
        .filter((n) => n !== p.city),
    );
    expect(near.length).toBeGreaterThan(0);
    expect(near.every((n) => adjacent.has(n!))).toBe(true);
    expect(anywhere.length).toBeGreaterThan(new Set(near).size);
  });
  it("淬羽赫默锁定整个城市所在区块，移除仍可执行", () => {
    let s = fixture();
    s.players[0].selected = "o-silence";
    s = settle(applyCommand(s, "p0", { type: "role", mode: "tactic" }));
    const region = s.board.nodes.find(
      (n) => n.id === s.players[0].city,
    )!.region;
    s = effect(s, [step("place")]);
    expect(
      s.decision!.options.every(
        (o) =>
          [...s.board.nodes, ...s.board.roads].find((n) => n.id === o.target)
            ?.region !== region,
      ),
    ).toBe(true);
    s = effect(s, [step("remove")]);
    expect(s.decision!.options.length).toBeGreaterThan(0);
  });
  it("赫拉格重新盖放的角色保留到下一轮，不能被收尾步骤错误弃置", () => {
    let s = fixture();
    s.players[0].selected = "o-hellagur";
    s = applyCommand(s, "p0", { type: "role", mode: "tactic" });
    s = choose(s, "skip");
    const covered = s.decision!.options[0].id;
    s = choose(s, covered);
    expect(s.players[0].selected).toBe(covered);
    expect(
      getLegalActions(s, "p0").some((a) => a.command.type === "role"),
    ).toBe(false);
    expect(s.players[0].discard).toContain("o-hellagur");
  });
  it("流形的一次性计谋放回游戏盒，不进入弃牌区", () => {
    for (const flow of FLOW_ROLES) {
      let s = fixture();
      s.players[0].selected = flow.id;
      s = settle(applyCommand(s, "p0", { type: "role", mode: "tactic" }));
      expect(s.players[0].removed).toContain(flow.id);
      expect(s.players[0].discard).not.toContain(flow.id);
    }
  });
});

describe("新增设施、企业与叠层", () => {
  it.each(ORIPATHY_FACILITIES.filter((f) => !f.id.startsWith("o-urban-")))(
    "$name / $id：收费、入城与补牌一致",
    (card) => {
      let s = fixture();
      s.market = [`${card.id}@0`];
      s = applyCommand(s, "p0", { type: "main", action: "build" });
      s = settle(choose(s, `${card.id}@0:11:cash`));
      expect(s.players[0].built["11"].cardId).toBe(card.id);
      expect(s.players[0].wallet.cash).toBe(100 - card.cashCost);
      expect(s.market).toHaveLength(6);
    },
  );
  it("安保标记独立于玩家供应，不能放在任意城市停泊点", () => {
    let s = fixture();
    const before = projectView(s, "p0").players[0].availableMarkers;
    s = effect(s, [step("o:security-place")]);
    expect(
      s.decision!.options.every(
        (o) => !s.players.some((p) => p.city === o.target),
      ),
    ).toBe(true);
    const chosen = s.decision!.options[0].id;
    s = choose(s, chosen);
    expect(s.oripathy!.security).toEqual([chosen]);
    expect(projectView(s, "p0").players[0].availableMarkers).toBe(before);
    expect(JSON.stringify(projectView(s, "p0").sites)).toContain("@stonehoove");
  });
  it("安保是可替换的对手影响力，但移除不会访问虚构玩家席位", () => {
    let s = fixture();
    s.oripathy!.security = ["A-1:0"];
    s.sites["A-1"].slots[0] = null;
    s = effect(s, [step("replace")]);
    s = choose(s, "A-1:0");
    s = settle(s);
    expect(s.oripathy!.security).toEqual([]);
    expect(s.sites["A-1"].slots[0]).toBe("p0");
  });
  it("终身合约只扩展常规采集，额外采集保持原规则", () => {
    let s = fixture();
    const target = s.board.nodes.find(
      (n) => !s.players.some((p) => p.city === n.id),
    )!.id;
    s.oripathy!.contracts = ["p0"];
    s.oripathy!.security = [`${target}:0`];
    s = effect(s, [step("harvest")]);
    expect(s.decision!.options.some((o) => o.id === target)).toBe(false);
    s.phase = "harvest";
    s = effect(s, [step("harvest")]);
    expect(s.decision!.options.some((o) => o.id === target)).toBe(true);
  });
  it("马丁只能用分数更高的新设施叠建，下层仍用于唯一判断", () => {
    let s = fixture();
    s.players[0].oripathy!.entrepreneur = "martin";
    s.players[0].built["0"] = { cardId: "camp", used: true };
    s.market = ["administration@0"];
    s = applyCommand(s, "p0", { type: "main", action: "build" });
    s = choose(s, "administration@0:0:cash");
    s = settle(s);
    expect(s.players[0].built["0"]).toMatchObject({
      cardId: "administration",
      used: false,
      layers: [{ cardId: "camp", used: true }],
    });
    expect(s.sites["A-1"].slots[0]).toBe(null);
    s.mainDone = false;
    s.mainRemaining = 1;
    s.market = ["camp@1"];
    expect(getLegalActions(s, "p0").some((a) => a.id === "main:build")).toBe(
      false,
    );
    expect(() =>
      applyCommand(s, "p0", { type: "main", action: "build" }),
    ).toThrow();
  });
  it("马丁叠建后不能用被埋的设施宣告样式", () => {
    const s = fixture();
    s.players[0].built = {
      "0": {
        cardId: "administration",
        used: false,
        layers: [{ cardId: "quarry-yellow", used: false }],
      },
    };
    expect(patternMatches(s.players[0], "o-management")).toEqual([]);
  });
  it("马丁减价标识：对手每次建设只能用 1 金券替代 1 个基础资源", () => {
    const setup = (wallet: Partial<Record<string, number>>) => {
      let s = fixture();
      s.players[1].oripathy!.entrepreneur = "martin";
      s.players[1].oripathy!.dilemmas = [
        { round: 5, side: "B", used: false, marker: true },
      ];
      s.players[0].wallet = {
        rock: 0,
        ore: 0,
        iron: 0,
        prime: 0,
        cash: 0,
        score: 0,
        ...wallet,
      };
      s.market = ["administration@0"];
      return s;
    };
    // 城邦行政区 costs 3/3/3: one 异铁 short is covered by 1 金券.
    let s = applyCommand(setup({ rock: 3, ore: 3, iron: 2, cash: 1 }), "p0", {
      type: "main",
      action: "build",
    });
    s = choose(s, "administration@0:0:resources");
    expect(s.decision!.options.map((o) => o.label)).toEqual([
      "1 金券替代 1 异铁：3 源岩、3 源石、2 异铁、1 金券",
    ]);
    s = settle(s);
    expect(s.players[0].wallet).toMatchObject({
      rock: 0,
      ore: 0,
      iron: 0,
      cash: 0,
    });
    expect(s.players[0].built["0"].cardId).toBe("administration");
    // Two short is beyond the one swap.
    const short = setup({ rock: 3, ore: 3, iron: 1, cash: 9 });
    expect(getLegalActions(short, "p0").some((a) => a.id === "build")).toBe(
      false,
    );
  });
});

describe("企业家时机与计分", () => {
  it.each(["A", "B"])(
    "艾格尼丝第 1 回合 %s：先得 2 指令，同一回合盖放阶段再得 1 指令",
    (side) => {
      let s = createGame(players(3), {
        oripathy: true,
        expert: true,
        seed: 42,
      });
      const asked: string[] = [];
      for (let i = 0; s.phase !== "actions"; i++) {
        expect(i).toBeLessThan(250);
        const d = s.decision;
        const agnes = d?.options.find((o) => o.id === "agnes");
        const mine =
          s.players.find((p) => p.id === d?.playerId)?.oripathy
            ?.entrepreneur === "agnes";
        if (d?.title.includes("指令数量")) {
          asked.push(d.options.at(-1)!.id);
          s = choose(s, d.options.at(-1)!.id);
        } else if (agnes) s = choose(s, "agnes");
        else if (mine && d?.kind === "o:dilemma") s = choose(s, side);
        else s = choose(s);
      }
      expect(asked).toEqual(["2", "1"]);
      expect(
        s.players.find((p) => p.oripathy!.entrepreneur === "agnes")!.oripathy!
          .markers,
      ).toBe(3);
    },
  );
  it("艾格尼丝第 3 回合 B 战术：付 2 源石，移除一个影响力后只放置一个", () => {
    let s = fixture(3, true);
    const p = s.players[0];
    p.oripathy!.entrepreneur = "agnes";
    p.oripathy!.dilemmas = [{ round: 3, side: "B", used: false, marker: true }];
    const ore = p.wallet.ore;
    s = effect(s, [step("o:tactical", { round: 3 })]);
    const kinds: string[] = [];
    for (let i = 0; s.decision && i < 20; i++) {
      kinds.push(s.decision.kind);
      s = choose(s, s.decision.kind === "optional" ? "yes" : undefined);
    }
    expect(s.players[0].wallet.ore).toBe(ore - 2);
    expect(kinds.filter((k) => k === "place")).toHaveLength(1);
    expect(kinds.filter((k) => k === "remove")).toHaveLength(1);
  });
  // 每个回合先 A 后 B，1 表示牌底印有本回合使用状态格。
  for (const [who, ids, markers] of [
    ["thiago", [1346, 1347, 1348, 1349], "00000011"],
    ["agnes", [1406, 1400, 1399, 1398], "11110101"],
    ["paul", [1381, 1382, 1383, 1384], "11101100"],
    ["martin", [1386, 1387, 1388, 1389], "11001111"],
    ["pioneer", [1393, 1392, 1391, 1390], "00000000"],
  ] as const) {
    ids.forEach((id, index) => {
      for (const side of ["A", "B"] as const) {
        const round = index * 2 + 1;
        it(`${who} ${round}${side} 牌面、选择和使用标记一致`, () => {
          let s = fixture(3, true);
          s.round = round;
          Object.assign(s.players[0].oripathy!, {
            entrepreneur: who,
            dilemmas: [],
            markers: 0,
          });
          s = effect(s, [step("o:dilemma")]);
          expect(s.decision?.options.find((v) => v.id === side)?.image).toBe(
            `/assets/oripathy/${id}${side === "B" ? "-back" : ""}.webp`,
          );
          s = choose(s, side);
          expect(s.players[0].oripathy!.dilemmas).toEqual([
            {
              round,
              side,
              marker: markers[index * 2 + Number(side === "B")] === "1",
              used: false,
            },
          ]);
        });
      }
    });
  }
  it("旧版收尾停在仅有完成按钮时，续玩补回可用的一指令战术", () => {
    const start = fixture(3, true);
    start.phase = "cleanup";
    Object.assign(start.players[0].oripathy!, {
      entrepreneur: "agnes",
      markers: 1,
      dilemmas: [{ round: 5, side: "B", used: false, marker: true }],
    });
    const { legacyCards032: _, ...saved } = effect(
      { ...start, legacyCards032: true },
      [step("o:entrepreneur-cleanup")],
    );
    expect(saved.decision?.options.map((v) => v.id)).toEqual(["done"]);
    expect(
      applyCommand(saved, "p0", { type: "choose", optionId: "tactical" })
        .decision?.kind,
    ).toBe("o:cleanup-tactical");
    expect(saved.decision?.options).toHaveLength(1);
  });
  it("收尾发动 1B 当场移除，不遗留到下一回合", () => {
    let s = fixture(3, true);
    s.phase = "cleanup";
    Object.assign(s.players[0].oripathy!, {
      entrepreneur: "agnes",
      markers: 1,
      dilemmas: [
        { round: 1, side: "B", used: false, marker: true },
        { round: 5, side: "B", used: false, marker: true },
      ],
    });
    s = choose(
      choose(effect(s, [step("o:entrepreneur-cleanup")]), "tactical"),
      "1",
    );
    for (let i = 0; i < 2; i++) {
      expect(s.decision?.kind).toBe("place");
      s = choose(s);
    }
    expect(s.decision?.kind).toBe("remove");
    expect(
      s.scheduled.some((v) => v.step.data?.source === "第 1 回合战术"),
    ).toBe(false);
  });
  it.each([0, 1, 2])(
    "艾格尼丝 5B 收尾持有 %i 指令时，仅消费一枚且不重复已用战术",
    (markers) => {
      let s = fixture(3, true);
      Object.assign(s.players[0].oripathy!, {
        entrepreneur: "agnes",
        markers,
        dilemmas: [
          { round: 1, side: "A", used: false, marker: true },
          { round: 5, side: "B", used: true, marker: true },
        ],
      });
      s = effect(s, [step("o:entrepreneur-cleanup")]);
      expect(
        s.decision?.options.some((o) => o.id === "tactical") ?? false,
      ).toBe(markers > 0);
      if (!markers) return;
      s = choose(s, "tactical");
      expect(s.decision?.options.map((o) => o.id)).toEqual(["1"]);
      s = choose(s, "1");
      expect(s.players[0].oripathy!.markers).toBe(markers - 1);
      expect(s.decision?.kind).toBe("place");
      s = choose(s);
      s.players[0].oripathy!.markers = 2;
      s = effect(s, [step("o:entrepreneur-cleanup")]);
      expect(
        s.decision?.options.some((o) => o.id === "tactical") ?? false,
      ).toBe(false);
    },
  );
  it.each([
    [1, 1],
    [5, 2],
    [7, 2],
  ])("拓荒企业家 %iB 依图标放置 %i 枚影响力", (round, count) => {
    let s = fixture(3, true);
    Object.assign(s.players[0].oripathy!, {
      entrepreneur: "pioneer",
      dilemmas: [],
    });
    s = effect(s, [step("o:dilemma-at", { round, side: "B" })]);
    let placements = 0;
    for (let i = 0; s.decision && i < 20; i++) {
      if (s.decision.kind === "place") placements++;
      s = choose(s);
    }
    expect(placements).toBe(count);
  });
  it("艾格尼丝第 5 回合 A 方案没有战术：不占标记、不给战术行动，B 方案才有收尾战术", () => {
    const pick = (side: "A" | "B") => {
      let s = fixture(3, true);
      const p = s.players[0];
      p.oripathy!.entrepreneur = "agnes";
      p.oripathy!.dilemmas = [];
      p.oripathy!.markers = 4;
      s.active = s.players.findIndex((v) => v.id === "p0");
      s = effect(s, [step("o:dilemma-at", { round: 5, side })]);
      while (s.decision?.playerId === "p0") s = choose(s);
      return s;
    };
    const tactics = (s: GameState) =>
      getLegalActions(s, "p0")
        .map((a) => a.id)
        .filter((id) => id.startsWith("expert:tactical:5"));
    const a = pick("A");
    expect(a.players[0].oripathy!.dilemmas[0].marker).toBe(false);
    expect(tactics(a)).toEqual([]);
    const b = pick("B");
    expect(b.players[0].oripathy!.dilemmas[0].marker).toBe(true);
    expect(tactics(b).length).toBeGreaterThan(0);
    // Each side names only its own effect.
    expect(dilemmaDescription("agnes", 5, "A")).toBe(
      "A 方案 · 影响力终局奖励与城市移动",
    );
    expect(dilemmaDescription("agnes", 5, "B")).toContain("支付 1 指令");
    expect(dilemmaDescription("agnes", 1, "B")).toBe(
      "B 方案 · 取得指令，解锁部署战术",
    );
    // A save from before the fix, with a marker on 5A, still has no tactic.
    a.players[0].oripathy!.dilemmas[0].marker = true;
    expect(tactics(a)).toEqual([]);
    expect(() =>
      applyCommand(a, "p0", { type: "ability", action: "tactical:5:main" }),
    ).toThrow();
    // Opening that save clears the stray marker: the chip reads as a lasting
    // effect and the influence marker is back in stock.
    const view = projectView(a, "p0");
    const mine = view.players.find((v) => v.id === "p0")!;
    expect(mine.oripathy!.dilemmas[0].marker).toBe(false);
    expect(mine.availableMarkers).toBe(
      projectView(pick("A"), "p0").players.find((v) => v.id === "p0")!
        .availableMarkers,
    );
  });
  it("指令费用在第 3 回合起逐个支付，允许只拿可负担的部分", () => {
    let s = fixture();
    s.players[0].oripathy!.entrepreneur = "agnes";
    s.players[0].oripathy!.dilemmas = [
      { round: 3, side: "B", used: false, marker: true },
    ];
    s.players[0].wallet.cash = 5;
    s = effect(s, [step("o:commands", { count: 4 })]);
    expect(s.decision!.options.map((o) => o.id)).toEqual(["0", "1", "2"]);
    s = choose(s, "2");
    expect(s.players[0].wallet.cash).toBe(1);
    expect(s.players[0].oripathy!.markers).toBe(2);
  });
  it("普通玩家标记不足时，不生成无法支付的指令选项", () => {
    let s = fixture();
    s.players[0].tokenLimit = 1;
    s.players[0].oripathy!.entrepreneur = "agnes";
    s = effect(s, [step("o:commands", { count: 4 })]);
    expect(s.decision!.options.map((o) => o.id)).toEqual(["0"]);
  });
  it("基础基金投资按存档重放，组合费用不足不能拆付获得声望", () => {
    let s = fixture();
    const p = s.players[0];
    p.oripathy!.entrepreneur = "thiago";
    p.oripathy!.dilemmas = [
      { round: 1, side: "B", used: false, marker: false },
      { round: 3, side: "A", used: false, marker: false },
    ];
    p.wallet.cash = 7;
    s = effect(s, [step("o:investment")]);
    expect(s.decision).toBe(null);
    expect(s.players[0].oripathy!.markers).toBe(0);
  });
  it("基金投资没有另一颗可发动的骰子时跳过追加，并在选点数时提前说明", () => {
    const setup = (markers: number) => {
      const s = fixture();
      const p = s.players[0];
      p.oripathy!.entrepreneur = "thiago";
      p.oripathy!.dilemmas = [
        { round: 3, side: "A", used: false, marker: false },
      ];
      p.oripathy!.markers = markers;
      return s;
    };
    // Both dice the same: the second die has nothing to offer.
    let s = effect(setup(4), [step("o:investment-choose", { dice: [3, 3] })]);
    expect(s.decision!.title).toContain("骰子都是 3 点");
    expect(s.decision!.title).toContain("现有 4 声望）");
    s = choose(s, "3");
    expect(s.decision?.title ?? "").not.toContain("另一颗");
    expect(s.log.at(-1)?.text ?? "").not.toBe("");
    expect(s.log.some((e) => e.text.includes("没有点数不同的另一颗骰子"))).toBe(
      true,
    );
    // Not enough prestige: said up front, and skipped.
    let poor = effect(setup(1), [
      step("o:investment-choose", { dice: [2, 5] }),
    ]);
    expect(poor.decision!.title).toContain("声望不足 2");
    poor = choose(poor, "2");
    expect(poor.decision?.title ?? "").not.toContain("另一颗");
    // Different dice and enough prestige: the question is still asked.
    let rich = effect(setup(4), [
      step("o:investment-choose", { dice: [2, 5] }),
    ]);
    // Every investment title ends with the prestige in hand.
    expect(rich.decision!.title).toBe(
      "基金投资：掷出 2、5，选择要发动的点数效果（现有 4 声望）",
    );
    rich = choose(rich, "2");
    expect(rich.decision!.options.map((o) => o.id)).toEqual(["done", "5"]);
    expect(rich.decision!.title).toContain("（现有 4 声望）");
  });
  it("三颗骰子有两颗点数相同时，标题写明掷出结果和合并的点数", () => {
    const s = fixture();
    const p = s.players[0];
    p.oripathy!.entrepreneur = "thiago";
    p.oripathy!.dilemmas = [
      { round: 5, side: "B", used: false, marker: false },
    ];
    p.oripathy!.markers = 1;
    const roll = effect(s, [step("o:investment-roll")]);
    expect(roll.decision!.title).toMatch(/^基金投资：掷出 \d、\d、\d，/);
    const pick = effect(s, [step("o:investment-choose", { dice: [5, 5, 2] })]);
    expect(pick.decision!.options.map((o) => o.id)).toEqual(["5", "2"]);
    expect(pick.decision!.title).toBe(
      "基金投资：掷出 5、5、2，选择要发动的点数效果（2 颗 5 点算一个选项；现有 1 声望）",
    );
  });
  it.each([
    [1, 1],
    [5, 2],
    [7, 2],
  ])("拓荒企业家第 %i 回合 B 按牌面放置 %i 个影响力", (round, count) => {
    let s = fixture();
    s.players[0].oripathy!.entrepreneur = "pioneer";
    const placed = (v: GameState) =>
      Object.values(v.sites)
        .flatMap((site) => site.slots)
        .filter((owner) => owner === "p0").length;
    const before = placed(s);
    s = effect(s, [step("o:dilemma-at", { round, side: "B" })]);
    for (let n = 0; s.decision; n++) {
      expect(n).toBeLessThan(20);
      s =
        s.decision.kind === "place"
          ? choose(s, s.decision.options.find((o) => o.id !== "skip")!.id)
          : choose(s);
    }
    expect(placed(s) - before).toBe(count);
  });
  it("拓荒企业家的标记转化为至纯源石，消耗后归还供应", () => {
    let s = fixture();
    s.players[0].oripathy!.entrepreneur = "pioneer";
    s.players[0].oripathy!.markers = 3;
    s = effect(s, [step("o:entrepreneur-cleanup")]);
    s = choose(s, "prime");
    s = choose(s, "done");
    expect(s.players[0].wallet.prime).toBe(11);
    expect(s.players[0].oripathy!.markers).toBe(0);
  });
  it("保罗资源计分替代本体规则，源石不计分，三人局采用印刷单价", () => {
    const s = fixture();
    const p = s.players[0];
    p.oripathy!.entrepreneur = "paul";
    p.oripathy!.dilemmas = [
      { round: 7, side: "A", used: false, marker: false },
    ];
    p.wallet = { rock: 14, ore: 100, iron: 10, prime: 2, cash: 60, score: 0 };
    expect(scoreGame(s)[0].resources).toEqual({
      rock: 2,
      ore: 0,
      iron: 2,
      prime: 2,
      cash: 2,
    });
  });
  it("资源换分说明与终局计分一致：现得分数与下一分还差多少", () => {
    const s = fixture();
    const p = s.players[0];
    p.wallet = { rock: 19, ore: 19, iron: 26, prime: 12, cash: 60, score: 0 };
    const rates = Object.fromEntries(
      resourceScoring(p, s.players.length).map((r) => [r.resource, r]),
    );
    expect(rates.rock).toMatchObject({ per: 9, points: 2, toNext: 8 });
    expect(rates.ore).toMatchObject({ per: 8, points: 2, toNext: 5 });
    expect(rates.iron).toMatchObject({ per: 6, points: 4, toNext: 4 });
    expect(rates.prime).toMatchObject({ per: 1, points: 12 });
    expect(rates.cash).toMatchObject({ per: null, points: 0, toNext: null });
    // Paul's own scoring: no ore, and cash counts.
    p.oripathy!.entrepreneur = "paul";
    p.oripathy!.dilemmas = [
      { round: 7, side: "A", used: false, marker: false },
    ];
    const paul = Object.fromEntries(
      resourceScoring(p, s.players.length).map((r) => [r.resource, r]),
    );
    expect(paul.ore.per).toBe(null);
    expect(paul.cash.per).toBeGreaterThan(0);
    const line = scoreGame(s)[0].resources;
    for (const r of Object.values(paul))
      if (r.per) expect(line[r.resource]).toBe(r.points);
  });
  it("马丁叠层计分先获得异铁，再换算剩余资源", () => {
    const s = fixture();
    const p = s.players[0];
    p.oripathy!.entrepreneur = "martin";
    p.oripathy!.dilemmas = [
      { round: 3, side: "A", used: false, marker: false },
    ];
    p.wallet.iron = 5;
    p.built["0"] = {
      cardId: "administration",
      used: false,
      layers: [{ cardId: "camp", used: false }],
    };
    expect(scoreGame(s)[0]).toMatchObject({
      expert: { "设施集群（另获同数异铁）": 1 },
      resources: { iron: 1 },
    });
    expect(p.wallet.iron).toBe(5);
  });
});

describe("官方牌面时机、费用与抉择覆盖", () => {
  it.each([
    ["B", "普通", 0],
    ["A", "普通", 0],
    ["B", "帮派", 1],
    ["A", "帮派", 1],
  ] as const)(
    "保罗第一回合 %s：用帮派替换自己的%s影响力后，城市所在资源点补放 %i 个普通影响力（只有帮派被移除或替换才补放）",
    (side, was, expected) => {
      let s = fixture();
      const p = s.players[0];
      const e = p.oripathy!;
      e.entrepreneur = "paul";
      e.dilemmas = [{ round: 1, side, used: false, marker: true }];
      if (was === "帮派") e.gangSlots = ["A-1:0"];
      const city = p.city!;
      s.sites[city].slots = s.sites[city].slots.map(() => null);
      s = effect(s, [step("o:replace-own")]);
      s = choose(s, "A-1:0");
      while (s.decision?.kind === "o:paul-marker") s = choose(s, "gang");
      // 城市所在资源点自动放置，不再弹出选格。
      expect(s.decision?.kind).not.toBe("o:normal-place");
      expect(s.players[0].oripathy!.gangSlots).toEqual(["A-1:0"]);
      expect(s.sites[city].slots.filter((v) => v === "p0")).toHaveLength(
        expected,
      );
    },
  );
  it("保罗的帮派影响力全部在场时，放置选择写明只能放普通影响力", () => {
    let s = fixture();
    const e = s.players[0].oripathy!;
    e.entrepreneur = "paul";
    e.gangSlots = ["A-1:0", "B-1:0", "C-1:0", "E-1:0"];
    const slot = projectView(s, "p0").influencePlacements![0].optionId;
    s = effect(s, [step("place-at", { slot })]);
    expect(s.decision!.kind).toBe("o:paul-marker");
    expect(s.decision!.title).toContain("4 个帮派影响力都已在场上");
    expect(s.decision!.options.map((o) => o.id)).toEqual(["normal"]);
  });
  it("保罗第一回合：城市所在资源点没有空位时不放置，并在日志里提醒", () => {
    let s = fixture();
    const p = s.players[0];
    p.oripathy!.entrepreneur = "paul";
    p.oripathy!.dilemmas = [{ round: 1, side: "B", used: false, marker: true }];
    p.oripathy!.gangSlots = ["A-1:0"];
    const city = p.city!;
    s.sites[city].slots = s.sites[city].slots.map(() => "p1");
    s = effect(s, [step("o:replace-own")]);
    s = choose(s, "A-1:0");
    while (s.decision?.kind === "o:paul-marker") s = choose(s, "gang");
    expect(s.decision?.kind).not.toBe("o:normal-place");
    expect(s.sites[city].slots.every((v) => v === "p1")).toBe(true);
    expect(
      s.log.some((v) => v.text.includes(`城市所在的 ${city} 没有空位`)),
    ).toBe(true);
  });
  it.each(["A", "B"])(
    "保罗第三回合 %s：岩蹄四级替换时仍只用普通影响力",
    (side) => {
      let s = fixture();
      const e = s.players[0].oripathy!;
      e.entrepreneur = "paul";
      e.dilemmas = [
        { round: 3, side: side as "A" | "B", used: false, marker: true },
      ];
      s = effect(s, [step("o:security-fourth")]);
      // Two-arrow icon: an opponent's influence is replaced, not one added.
      expect(s.decision!.kind).toBe("replace");
      const target = s.decision!.options.find((v) => {
        const [site, index] = v.id.split(":");
        return s.sites[site].slots[Number(index)] === "p1";
      })!.id;
      s = choose(s, target);
      expect(s.players[0].oripathy!.gangSlots).toEqual([]);
      const [site, index] = target.split(":");
      expect(s.sites[site].slots[Number(index)]).toBe("p0");
    },
  );
  it("普通标记耗尽时岩蹄四级仍可移动安保，不凭空放置帮派", () => {
    let s = fixture();
    s.players[0].oripathy!.entrepreneur = "paul";
    s.players[0].tokenLimit = 0;
    const site = s.board.roads[0].id;
    s.oripathy!.security = [`${site}:0`];
    s = effect(s, [step("o:security-fourth")]);
    expect(s.decision!.kind).toBe("replace");
    s = choose(s, s.decision!.options.find((o) => o.id !== `${site}:0`)!.id);
    expect(s.decision!.kind).toBe("o:security-shift");
    expect(s.players[0].oripathy!.gangSlots).toEqual([]);
  });
  it("嘉维尔指示物可移动资源点上的安保，保持中立标记身份", () => {
    let s = fixture();
    const node = s.board.nodes.find(
      (n) => !s.players.some((p) => p.city === n.id),
    )!.id;
    s.sites[node].slots[0] = null;
    const from = `${node}:0`;
    s.oripathy!.security = [from];
    s.oripathy!.gavial = { owner: "p0", node: s.players[0].city! };
    s = effect(s, [step("o:gavial-move", { node })]);
    expect(s.decision!.options.map((o) => o.id)).toContain(from);
    s = choose(s, from);
    expect(s.decision!.kind).toBe("o:security-destination");
    const to = s.decision!.options[0].id;
    s = choose(s, to);
    expect(s.oripathy!.security).toEqual([to]);
    const [site, index] = to.split(":");
    expect(s.sites[site].slots[Number(index)]).toBeNull();
  });
  it("无可退役手牌或弃牌时特派只能选得分，抽取的干员全部归还", () => {
    let s = fixture();
    s.players[0].hand = [];
    s.players[0].discard = [];
    const deck = [...s.operativeDeck];
    s = effect(s, [step("operative-draw")]);
    expect(s.decision!.options.map((o) => o.id)).toEqual(["score"]);
    s = choose(s, "score");
    expect([...s.operativeDeck].sort()).toEqual(deck.sort());
    expect(s.players[0].wallet.score).toBe(1);
  });
  it.each(["1184", "1185", "1186", "1187"])(
    "授勋 %s：奖励、保留与消耗遵循原牌",
    (award) => {
      let s = fixture();
      s = effect(s, [step("o:award-at", { award })]);
      if (award === "1184") {
        expect(s.players[0].oripathy!.awards).toContain(award);
        s = effect(s, [step("o:award-use")]);
        s = choose(s, "bank:1");
        expect(s.players[0].wallet.cash).toBe(108);
        expect(s.players[0].oripathy!.awards).not.toContain(award);
      } else if (award === "1185") expect(s.players[0].wallet.score).toBe(1);
      else if (award === "1186") {
        s = settle(s);
        expect(s.players[0].wallet.cash).toBe(120);
        expect(
          Object.values(s.sites).filter((site) => site.publicRoad),
        ).toHaveLength(2);
        expect(s.players[1].wallet.score).toBe(0);
      } else {
        expect(s.players[0].oripathy!.awards).toContain(award);
        s = settle(effect(s, [step("o:award-cleanup")]));
        expect(s.players[0].wallet.cash).toBe(103);
        expect(
          s.players[0].wallet.rock +
            s.players[0].wallet.ore +
            s.players[0].wallet.iron,
        ).toBe(301);
      }
      expect(s.oripathy!.awards).not.toContain(award);
      // Recorded for the board, also once a card is spent or never kept.
      expect(s.oripathy!.awardsTaken).toEqual({ [award]: s.players[0].id });
    },
  );
  it("岩蹄与梅兰德只触发已解锁特效；三级奖励不会作为岩蹄特效", () => {
    for (const [company, expected] of [
      ["stonehoove", [1, 2, 4]],
      ["maylander", [1, 2, 3]],
      ["rhodes", [1, 2, 3]],
    ] as const) {
      const s = effect(fixture(), [step("trigger", { company })]);
      expect(s.decision!.options.map((o) => o.id)).toEqual(
        expected.map((n) => `${company}:${n}`),
      );
    }
    let s = fixture();
    s.players[0].enterprise.stonehoove = 2;
    s = effect(s, [step("upgrade-at", { company: "stonehoove", count: 1 })]);
    expect(s.players[0].wallet.score).toBe(1);
  });
  it("新兴建筑群宣告得四分，后续建设只能选择非彩色设施和空格", () => {
    let s = fixture();
    s.patterns = ["o-emerging"];
    for (const [cell, cardId] of Object.entries({
      1: "camp",
      3: "industrial",
      4: "quarry-yellow",
      5: "quarry-red",
    }))
      s.players[0].built[cell] = { cardId, used: false };
    s.market = ["administration@wild", "quarry-red@red"];
    s = applyCommand(s, "p0", { type: "declare", patternId: "o-emerging" });
    s = choose(s, "0");
    expect(s.players[0].wallet.score).toBe(4);
    expect(s.decision!.kind).toBe("build");
    expect(
      s.decision!.options.every(
        (o) =>
          o.id.startsWith("quarry-red@red:") &&
          !Object.keys(s.players[0].built).includes(o.id.split(":")[1]),
      ),
    ).toBe(true);
  });
  it("城区管理中心返还一个高级样式标记，获得至纯源石", () => {
    let s = fixture();
    s.patterns = ["o-management"];
    for (const [cell, cardId] of Object.entries({
      0: "camp",
      3: "industrial",
      4: "quarry-red",
    }))
      s.players[0].built[cell] = { cardId, used: false };
    s.players[0].claims = [
      { patternId: "industrial-core", uses: 1, cooldown: 1 },
    ];
    s = applyCommand(s, "p0", { type: "declare", patternId: "o-management" });
    s = choose(s, "0");
    s = choose(s, "0");
    expect(s.players[0].wallet.score).toBe(3);
    expect(s.players[0].wallet.prime).toBe(11);
    expect(s.players[0].claims.map((c) => c.patternId)).toEqual([
      "o-management",
    ]);
  });
  it("综合企业办公区得六分，使用时同企业升两级再触发，阻止本轮角色", () => {
    let s = fixture();
    s.patterns = ["o-offices"];
    for (const [cell, cardId] of Object.entries({
      0: "industrial",
      3: "quarry-red",
      4: "quarry-yellow",
      6: "camp",
      7: "refinery-blue",
      8: "smelter-red",
    }))
      s.players[0].built[cell] = { cardId, used: false };
    s.players[0].enterprise.bank = 0;
    s = applyCommand(s, "p0", { type: "declare", patternId: "o-offices" });
    s = choose(s, "0");
    expect(s.players[0].wallet.score).toBe(6);
    s = applyCommand(s, "p0", { type: "special", patternId: "o-offices" });
    s = choose(s, "bank");
    expect(s.players[0].enterprise.bank).toBe(2);
    s = choose(s, "bank:1");
    expect(s.players[0].wallet.cash).toBe(108);
    expect(s.players[0].claims[0]).toMatchObject({ uses: 1, cooldown: 1 });
    expect(
      getLegalActions(s, "p0").some((a) => a.command.type === "role"),
    ).toBe(false);
  });
  it.each(
    ENTREPRENEURS.flatMap((who) =>
      [1, 3, 5, 7].flatMap((round) =>
        ["A", "B"].map((side) => ({ who, round, side })),
      ),
    ),
  )(
    "$who.name 第 $round 回合 $side：原版牌面、持续状态与单回合能力限制",
    ({ who, round, side }) => {
      let s = fixture();
      s.oripathy!.expert = true;
      s.round = round;
      const e = s.players[0].oripathy!;
      e.entrepreneur = who.id;
      e.markers = 6;
      if (who.id === "martin")
        e.blueprint = ["red", "blue", "yellow"].flatMap((color) =>
          [0, 1, 2].map((i) => `o-urban-${color}@private-${i}`),
        );
      s = effect(s, [step("o:dilemma")]);
      expect(s.decision!.options.map((o) => o.id)).toEqual(["A", "B"]);
      expect(s.decision!.options[side === "A" ? 0 : 1].image).toBe(
        `/assets/oripathy/${who.dilemmas[(round - 1) / 2]}${side === "B" ? "-back" : ""}.webp`,
      );
      s = settle(choose(s, side));
      expect(s.players[0].oripathy!.dilemmas).toContainEqual(
        expect.objectContaining({ round, side, used: false }),
      );
      const active = getLegalActions(s, "p0").find(
        (a) => a.command.type === "ability",
      );
      if (active) {
        s = settle(applyCommand(s, "p0", active.command));
        expect(
          s.players[0].oripathy!.dilemmas.find((d) => d.round === round)!.used,
        ).toBe(true);
        expect(getLegalActions(s, "p0").some((a) => a.id === active.id)).toBe(
          false,
        );
      }
      for (const p of s.players) {
        for (const [r, n] of Object.entries(p.wallet))
          if (r !== "score") expect(n).toBeGreaterThanOrEqual(0);
        expect(
          projectView(s, p.id).players.find((v) => v.id === p.id)!
            .availableMarkers,
        ).toBeGreaterThanOrEqual(0);
      }
    },
  );
  it("新罗德岛四级升级直接从整副干员选择，三级解锁不触发特派", () => {
    let s = fixture();
    s.players[0].enterprise.rhodes = 2;
    s = effect(s, [step("upgrade-at", { company: "rhodes", count: 1 })]);
    expect(s.decision).toBe(null);
    const count = s.operativeDeck.length;
    s = effect(s, [step("upgrade-at", { company: "rhodes", count: 1 })]);
    expect(s.decision!.kind).toBe("operative-draw");
    expect(s.decision!.options.filter((o) => o.id !== "score")).toHaveLength(
      count,
    );
  });
  it("红区开放的企业升级先于两三人供应移除和企业家抉择", () => {
    for (const count of [2, 3]) {
      let s = fixture(count);
      s.round = count === 2 ? 6 : 5;
      for (const p of s.players)
        for (const c of s.activeEnterprises) p.enterprise[c] = 0;
      s = effect(s, [step("start-round")]);
      expect(s.decision!.kind).toBe("upgrade");
      expect(s.queue.some((v) => v.kind === "market-remove")).toBe(true);
    }
  });
  it("规则书第七页：赫默锁定随城市移动，禁止新放置但允许移入", () => {
    let s = fixture();
    s = settle(effect(s, [step("o:lock")]));
    const previousRegion = s.oripathy!.lock!.region;
    const target = s.board.nodes.find(
      (n) =>
        n.region !== previousRegion && !s.players.some((p) => p.city === n.id),
    )!;
    s = settle(effect(s, [step("relocate", { to: target.id, road: null })]));
    const region = target.region;
    expect(s.oripathy!.lock!.region).toBe(region);
    s = effect(s, [step("place")]);
    expect(
      s.decision!.options.every(
        (o) =>
          [...s.board.nodes, ...s.board.roads].find((n) => n.id === o.target)!
            .region !== region,
      ),
    ).toBe(true);
    s = effect(s, [step("shift-target", { slot: "A-1:0", owner: "p0" })]);
    expect(
      s.decision!.options.some(
        (o) =>
          [...s.board.nodes, ...s.board.roads].find((n) => n.id === o.target)!
            .region === region,
      ),
    ).toBe(true);
  });
  it("岩蹄与其他玩家共同驻守的航道，可选择向银行支付路费", () => {
    let s = fixture();
    const road = s.board.roads.find((r) => s.sites[r.id].slots.length >= 2)!;
    s.sites[road.id].slots = ["p1", null];
    s.oripathy!.security = [`${road.id}:1`];
    s = effect(s, [step("toll", { road: road.id })]);
    expect(s.decision!.options.map((o) => o.id)).toEqual(["p1", "bank"]);
    expect(() => chooseBotAction(projectView(s, "p0"))).not.toThrow();
    s = choose(s, "bank");
    expect(s.players[0].wallet.cash).toBe(98);
    expect(s.players[1].wallet.cash).toBe(100);
  });
  it("流形额外盖放保留在同一个并行屏障，直到全部玩家完成", () => {
    let s = fixture();
    s.phase = "select";
    s.players[0].persistent.push({
      roleId: "o-muelsyse",
      markers: 0,
      stash: [],
    });
    s.players[0].hand = ["texas", "o-flow-a"];
    s = effect(s, [step("parallel-roles"), step("begin-actions")]);
    s = applyCommand(s, "p0", { type: "choose", optionId: "texas" });
    expect(projectView(s, "p0").decision!.kind).toBe("o:cover-flow");
    expect(s.parallel!.players.p0.ready).toBe(false);
    s = applyCommand(s, "p0", { type: "choose", optionId: "o-flow-a" });
    expect(s.parallel!.players.p0.ready).toBe(true);
    expect(projectView(s, "p1").players[0].coveredFlows).toEqual([]);
    for (const id of ["p1", "p2"])
      s = applyCommand(s, id, projectView(s, id).actions[0].command);
    expect(s.phase).toBe("actions");
    expect(s.players[0].coveredFlows).toEqual(["o-flow-a"]);
    expect(
      getLegalActions(s, "p0").some((a) => a.command.mode?.startsWith("flow|")),
    ).toBe(true);
  });
  it("待定裁定：最后一张流形移出游戏后，缪尔赛思结束持续效果进入弃牌区", () => {
    let s = fixture();
    s.oripathy!.pendingRulings = true;
    const p = s.players[0];
    p.persistent.push({ roleId: "o-muelsyse", markers: 0, stash: [] });
    s.oripathy!.flows = [];
    p.removed.push("o-flow-a", "o-flow-b");
    p.discard = ["o-flow-c"];
    s = effect(s, [step("retire-role", { role: "o-flow-c" })]);
    expect(s.players[0].persistent.some((v) => v.roleId === "o-muelsyse")).toBe(
      false,
    );
    expect(s.players[0].discard).toContain("o-muelsyse");
  });
  it("未开启待定裁定时，流形用完缪尔赛思仍保持持续效果", () => {
    let s = fixture();
    const p = s.players[0];
    p.persistent.push({ roleId: "o-muelsyse", markers: 0, stash: [] });
    s.oripathy!.flows = [];
    p.removed.push("o-flow-a", "o-flow-b");
    p.discard = ["o-flow-c"];
    s = effect(s, [step("retire-role", { role: "o-flow-c" })]);
    expect(s.players[0].persistent.some((v) => v.roleId === "o-muelsyse")).toBe(
      true,
    );
  });
  it("仍有流形在手牌时，缪尔赛思保持持续效果", () => {
    let s = fixture();
    const p = s.players[0];
    p.persistent.push({ roleId: "o-muelsyse", markers: 0, stash: [] });
    s.oripathy!.flows = [];
    p.hand = ["o-flow-b"];
    p.discard = ["o-flow-c"];
    s = effect(s, [step("retire-role", { role: "o-flow-c" })]);
    expect(s.players[0].persistent.some((v) => v.roleId === "o-muelsyse")).toBe(
      true,
    );
  });
  it("供应叠放只暴露顶牌，取得后先露出下层，刷新供应收回整叠", () => {
    let s = fixture();
    s.market = ["o-settlement@top"];
    s.oripathy!.marketUnder = {
      "o-settlement@top": ["o-urban-red@under", "industrial@bottom"],
    };
    s = effect(s, [step("build")]);
    expect(
      s.decision!.options.every((o) => o.id.startsWith("o-settlement@top:")),
    ).toBe(true);
    s = settle(choose(s, "o-settlement@top:11:cash"));
    expect(s.market).toContain("o-urban-red@under");
    expect(s.oripathy!.marketUnder["o-urban-red@under"]).toEqual([
      "industrial@bottom",
    ]);
    s = effect(s, [step("refresh-market")]);
    expect(s.oripathy!.marketUnder).toEqual({});
    expect([...s.market, ...s.facilityDeck]).toContain("industrial@bottom");
  });
  it("林可以只移除标记，没有富有对手时也能结束持续效果", () => {
    let s = fixture();
    s.players[0].persistent.push({ roleId: "o-lin", markers: 1, stash: [] });
    for (const p of s.players) p.wallet.cash = 0;
    s = effect(s, [step("o:lin-cleanup")]);
    expect(s.decision!.options.map((o) => o.id)).toEqual(["skip", "discard"]);
    s = choose(s, "discard");
    expect(s.players[0].persistent.some((v) => v.roleId === "o-lin")).toBe(
      false,
    );
    expect(s.players[0].discard).toContain("o-lin");
  });
  it("刻俄柏计谋额外主要行动可以选择企业家特殊行动，策略仍限普通主要行动", () => {
    let s = fixture();
    s.oripathy!.expert = true;
    s.players[0].oripathy!.entrepreneur = "martin";
    s.players[0].oripathy!.dilemmas = [
      { round: 1, side: "A", used: false, marker: true },
    ];
    s.mainDone = true;
    s = effect(s, [step("o:extra-action", { special: true })]);
    expect(
      s.decision!.options.some((o) => o.id === "expert:dilemma:1:main"),
    ).toBe(true);
    s = effect(s, [step("o:extra-action")]);
    expect(s.decision!.options.some((o) => o.id.startsWith("expert:"))).toBe(
      false,
    );
  });
  it.each(["o-urban-red", "o-urban-blue", "o-urban-yellow"])(
    "%s 入场按拥有的核心数量结算，并可选择对手分享",
    (cardId) => {
      let s = fixture();
      s.players[0].built["0"] = { cardId: "core", used: false };
      s = effect(s, [step("o:urban-entry", { cardId })]);
      s = settle(s);
      if (cardId.endsWith("blue")) expect(s.players[0].wallet.cash).toBe(124);
      else if (cardId.endsWith("yellow"))
        expect(s.players[0].wallet).toMatchObject({ prime: 12, score: 0 });
      else
        expect(
          Object.values(s.sites)
            .flatMap((site) => site.slots)
            .filter((owner) => owner === "p0").length,
        ).toBe(3);
      s = effect(s, [step("o:share-urban", { cardId, cell: "11" })]);
      expect(s.decision!.options.map((o) => o.id)).toEqual(["p1", "p2"]);
      s = settle(choose(s, "p1"));
      if (cardId.endsWith("blue")) expect(s.players[1].wallet.cash).toBe(112);
      else if (cardId.endsWith("yellow"))
        expect(s.players[1].wallet).toMatchObject({ prime: 11, score: 0 });
    },
  );
  it("拓荒企业家与多萝西同时生效时，一个被移除的普通标记只能选择一个去向", () => {
    let s = fixture();
    s.players[0].oripathy!.entrepreneur = "pioneer";
    s.players[0].persistent.push({ roleId: "dorothy", markers: 0, stash: [] });
    s = effect(s, [step("remove-at", { slot: "A-1:0" })]);
    expect(s.decision!.options.map((o) => o.id)).toEqual([
      "supply",
      "pioneer",
      "dorothy",
    ]);
    s = choose(s, "pioneer");
    expect(s.players[0].oripathy!.markers).toBe(1);
    expect(s.players[0].persistent[0].markers).toBe(0);
  });
  /** Two influences of p0 on one road, and no other marker left. */
  function lastTwo(entrepreneur: "agnes" | "paul", dilemma: number) {
    const s = fixture(),
      p = s.players[0];
    const road = s.board.roads.find((r) => s.sites[r.id].slots.length > 1)!.id;
    for (const site of Object.values(s.sites))
      site.slots = site.slots.map(() => null);
    s.sites[road].slots = ["p0", "p0"];
    p.oripathy!.entrepreneur = entrepreneur;
    p.oripathy!.dilemmas = [
      { round: dilemma, side: "A", used: false, marker: false },
    ];
    p.persistent = [{ roleId: "dorothy", markers: 0, stash: [] }];
    p.tokenLimit -= left(s) + (entrepreneur === "paul" ? 1 : 0);
    if (entrepreneur === "paul") p.oripathy!.gangSlots = [`${road}:0`];
    expect(left(s)).toBe(0);
    return {
      s,
      go: () =>
        effect(s, [step("public-road-at", { road, noCompensation: true })]),
    };
  }
  const left = (s: GameState) =>
    projectView(s, "p0").players.find((v) => v.id === "p0")!.availableMarkers;
  it.each([
    ["yes", "yes", 2, 0],
    ["yes", "no", 1, 1],
    ["no", "yes", 1, 1],
    ["no", "no", 0, 2],
  ])(
    "艾格尼丝用光标记时同时失去两个影响力，多萝西选 %s、%s：等着选去向的标记不能先变成指令",
    (first, second, kept, commands) => {
      let s = lastTwo("agnes", 3).go();
      const cash = s.players[0].wallet.cash;
      for (let n = 0, asked = 0; s.decision; n++) {
        expect(n).toBeLessThan(6);
        s =
          s.decision.kind === "capture"
            ? choose(s, asked++ ? second : first)
            : choose(s, s.decision.options.at(-1)!.id);
        expect(left(s)).toBeGreaterThanOrEqual(0);
      }
      expect(s.players[0].persistent[0].markers).toBe(kept);
      expect(s.players[0].oripathy!.markers).toBe(commands);
      expect(s.players[0].wallet.cash).toBe(cash - 2 * commands);
    },
  );
  it("多萝西只剩一个位置时，放不下的那个标记照样能变成指令", () => {
    const { s: start, go } = lastTwo("agnes", 3);
    start.players[0].persistent[0].markers = 3;
    start.players[0].tokenLimit += 3;
    let s = choose(go(), "yes");
    expect(s.decision!.options.map((o) => o.id)).toEqual(["0", "1"]);
    s = choose(s, "1");
    expect(s.players[0].persistent[0].markers).toBe(4);
    expect(s.players[0].oripathy!.markers).toBe(1);
  });
  it("保罗用光标记时同时失去帮派和普通影响力，等着选去向的标记不能先放到城市", () => {
    const { s: start, go } = lastTwo("paul", 1);
    expect(start.players[0].city).toBeTruthy();
    let s = go();
    for (let n = 0; s.decision; n++) {
      expect(n).toBeLessThan(4);
      s = choose(s, s.decision.kind === "capture" ? "yes" : undefined);
      expect(left(s)).toBeGreaterThanOrEqual(0);
    }
    expect(s.players[0].persistent[0].markers).toBe(1);
  });
  it("两份安保合约分别按区块内每两个安保计入控制，安保不成为玩家", () => {
    const s = fixture();
    for (const p of s.players) p.city = null;
    for (const site of Object.values(s.sites))
      site.slots = site.slots.map(() => null);
    s.oripathy!.security = ["A-1:0", "A-1:1", "A-2:0"];
    s.oripathy!.contracts = ["p0", "p1"];
    const scores = scoreGame(s);
    expect(scores.every((v) => v.regions.A === undefined)).toBe(true);
    const extra = [...s.board.nodes, ...s.board.roads]
      .filter((n) => n.region === "A")
      .flatMap((n) =>
        s.sites[n.id].slots.map((_, index) => ({
          site: n.id,
          index,
          slot: `${n.id}:${index}`,
        })),
      )
      .find((v) => !s.oripathy!.security.includes(v.slot))!;
    s.sites[extra.site].slots[extra.index] = "p0";
    expect(scoreGame(s)[0].regions.A).toBe(3);
  });
});

describe("感染者整局回归", () => {
  it.each(
    [2, 3, 4].flatMap((count) =>
      [false, true].map((expert) => ({ count, expert })),
    ),
  )("$count 人／专家 $expert：八回合可保存重放至终局", ({ count, expert }) => {
    let s = createGame(players(count), { oripathy: true, expert, seed: 64 });
    const initial = JSON.parse(JSON.stringify(s));
    const commands: {
      id: string;
      command: ReturnType<typeof getLegalActions>[number]["command"];
    }[] = [];
    for (let i = 0; s.phase !== "finished"; i++) {
      expect(i, `回合 ${s.round} / ${s.decision?.kind}`).toBeLessThan(5000);
      const id = s.decision?.playerId ?? s.players[s.active].id;
      const actions = getLegalActions(s, id);
      expect(
        actions.length,
        `${s.phase} / ${s.decision?.kind}`,
      ).toBeGreaterThan(0);
      const a = s.decision
        ? (actions.find((a) => ["done", "skip", "no", "keep"].includes(a.id)) ??
          actions[0])
        : (actions.find((a) => a.command.type === "role") ??
          actions.find((a) => a.group === "main") ??
          actions.find((a) => a.command.type === "end") ??
          actions[0]);
      commands.push({ id, command: a.command });
      s = applyCommand(s, id, a.command);
    }
    expect(s.round).toBe(8);
    expect(s.finalScores).toHaveLength(count);
    expect(s.winners.length).toBeGreaterThan(0);
    const replay = commands.reduce(
      (state, { id, command }) => applyCommand(state, id, command),
      initial,
    );
    expect(replay).toEqual(s);
  });
});

describe("马丁图纸选择", () => {
  function martin() {
    const s = fixture();
    const e = s.players[0].oripathy!;
    e.entrepreneur = "martin";
    e.blueprint = ["o-urban-red@p0-0", "o-urban-blue@p0-0"];
    const red = Object.keys(FACILITY_BY_ID).find(
      (id) => FACILITY_BY_ID[id].color === "red" && !id.startsWith("o-urban-"),
    )!;
    s.market[0] = `${red}@99`;
    return { s, market: s.market[0] };
  }
  it.each([
    ["o:blueprint-swap", {}, "swap", "↔"],
    ["o:blueprint-stack", { below: true }, "below", "放到"],
    ["o:blueprint-stack", { below: false }, "above", "盖在"],
  ] as const)("%s %o 的标题与选项写明图纸去向", (kind, data, mode, word) => {
    const { s: start, market } = martin();
    const s = effect(start, [step(kind, data)]);
    expect(s.decision!.title).toBe(BLUEPRINT_TITLES[mode]);
    const option = s.decision!.options.find(
      (v) => v.id === `${market}|o-urban-red@p0-0`,
    )!;
    expect(option.label).toContain("红色城市化区域");
    expect(option.label).toContain(word);
    // Only same-colour pairs are offered.
    expect(
      s.decision!.options.some(
        (v) => v.id.endsWith("|o-urban-blue@p0-0") && v.id.startsWith(market),
      ),
    ).toBe(false);
  });
  it("盖到上方时图纸成为最上层，放到下方时原设施仍在上", () => {
    const { s: start, market } = martin();
    let above = effect(structuredClone(start), [
      step("o:blueprint-stack", { below: false }),
    ]);
    above = choose(above, `${market}|o-urban-red@p0-0`);
    expect(above.market[0]).toBe("o-urban-red@p0-0");
    expect(above.oripathy!.marketUnder["o-urban-red@p0-0"]).toEqual([market]);
    let below = effect(start, [step("o:blueprint-stack", { below: true })]);
    below = choose(below, `${market}|o-urban-red@p0-0`);
    expect(below.market[0]).toBe(market);
    expect(below.oripathy!.marketUnder[market]).toEqual(["o-urban-red@p0-0"]);
  });
  it("普通建设不能用图纸；盖进供应后可以；5B 的特殊行动可以", () => {
    const { s: start, market } = martin();
    start.players[0].wallet = { ...start.players[0].wallet, cash: 60 };
    const plans = (s: GameState) =>
      s.decision!.options.map((v) => v.id.split(":")[0]);
    const plain = effect(structuredClone(start), [step("build")]);
    expect(plans(plain)).toContain(market);
    expect(plans(plain).some((v) => v.startsWith("o-urban-"))).toBe(false);
    let above = effect(structuredClone(start), [
      step("o:blueprint-stack", { below: false }),
      step("build"),
    ]);
    above = choose(above, `${market}|o-urban-red@p0-0`);
    expect(plans(above)).toContain("o-urban-red@p0-0");
    expect(plans(above)).not.toContain("o-urban-blue@p0-0");
    const fromPlans = effect(start, [step("build", { source: "blueprint" })]);
    expect(new Set(plans(fromPlans))).toEqual(
      new Set(["o-urban-red@p0-0", "o-urban-blue@p0-0"]),
    );
  });
});

describe("图纸叠放与新兴建筑群的落点", () => {
  const ability = { type: "ability", action: "dilemma:5:quick" } as const;
  function research(plan: string[], market: string[]) {
    const s = fixture();
    s.oripathy!.expert = true;
    const e = s.players[0].oripathy!;
    e.entrepreneur = "martin";
    e.dilemmas = [{ round: 5, side: "A", used: false, marker: true }];
    e.blueprint = plan;
    s.market = market;
    return s;
  }

  it.each([
    { plans: [], card: "quarry-yellow@0" },
    { plans: ["o-urban-yellow@0"], card: "quarry-red@0" },
    { plans: ["o-urban-yellow@0"], card: "core@0" },
  ])("马丁 5A 无同色配对时不能直接置底 $card", ({ plans, card }) => {
    const s = research(plans, [card]);
    expect(getLegalActions(s, "p0").map((a) => a.command)).not.toContainEqual(
      ability,
    );
    expect(() => applyCommand(s, "p0", ability)).toThrow();
    expect(s.players[0].oripathy!.dilemmas[0].used).toBe(false);
  });

  it("马丁 5A 只列合法同色组合，盖好后必须置底", () => {
    const s = research(
      ["o-urban-yellow@0"],
      ["quarry-yellow@0", "quarry-red@1"],
    );
    const first = applyCommand(s, "p0", ability);
    expect(first.decision?.kind).toBe("o:blueprint-stack");
    expect(first.decision?.options.map((o) => o.id)).toEqual([
      "quarry-yellow@0|o-urban-yellow@0",
    ]);
    const next = choose(first);
    expect(next.market[0]).toBe("o-urban-yellow@0");
    expect(next.decision?.kind).toBe("market-remove");
    expect(next.decision?.options.some((o) => o.id === "skip")).toBe(false);
  });

  it.each([false, true])(
    "水月 3B 新兴建筑群不占指令卡，城市满格 %s",
    (full) => {
      const s = fixture();
      s.oripathy!.expert = true;
      const p = s.players[0];
      p.oripathy!.entrepreneur = "fan-mizuki";
      p.oripathy!.dilemmas = [
        { round: 3, side: "B", used: false, marker: false },
      ];
      p.instructions = {
        3: { roles: [], owners: [], resources: [], spent: [], facilities: [] },
      };
      p.built = {};
      for (let i = 0; i < (full ? 12 : 11); i++)
        p.built[i] = {
          cardId:
            i === 1
              ? "refinery-blue"
              : i === 5
                ? "quarry-red"
                : "quarry-yellow",
          used: ![1, 3, 4, 5].includes(i),
        };
      s.market = ["quarry-red@0"];
      const result = effect(s, [
        step("pattern-declare", { pattern: "o-emerging" }),
      ]);
      const after = choose(result);
      expect(after.players[0].wallet.score).toBe(4);
      if (full) {
        expect(after.decision?.kind).not.toBe("build");
        expect(after.market).toEqual(s.market);
      } else {
        expect(after.decision?.kind).toBe("build");
        expect(
          after.decision!.options.some((o) =>
            o.id.startsWith("quarry-red@0:11:"),
          ),
        ).toBe(true);
        expect(
          after
            .decision!.options.filter((o) => o.id.includes("@"))
            .every((o) => o.id.split(":")[1] === "11"),
        ).toBe(true);
      }
    },
  );
});
