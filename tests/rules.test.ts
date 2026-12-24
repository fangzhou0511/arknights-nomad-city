import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  patternMatches,
  projectView,
  routeTo,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import {
  FACILITIES,
  BASE_ROLES,
  EVENTS,
  redZoneOpensAt,
} from "../packages/rules/src/data.ts";
import { isFanId } from "../packages/rules/src/fan/index.ts";
import type { Command, GameState } from "../packages/rules/src/types.ts";

function choose(s: GameState, id?: string) {
  const d = s.decision!;
  const selected = d.options.find((o) => o.id === id) ?? d.options[0];
  return applyCommand(s, d.playerId, { type: "choose", optionId: selected.id });
}
function fixture(count = 3, expansion = false) {
  let s = createGame(
    Array.from({ length: count }, (_, i) => ({
      id: `p${i}`,
      name: `玩家${i + 1}`,
    })),
    { expansion, seed: 42 },
  );
  let n = 0;
  while (s.phase !== "actions") {
    expect(++n).toBeLessThan(300);
    s = choose(s);
  }
  return s;
}
function settle(s: GameState) {
  let n = 0;
  while (s.decision) {
    expect(++n).toBeLessThan(300);
    const d = s.decision;
    const target =
      d.kind === "sell"
        ? "done"
        : d.kind === "harvest"
          ? (d.options.find((o) => s.board.nodes.some((n) => n.id === o.id))
              ?.id ?? "done")
          : d.options[0].id;
    s = choose(s, target);
  }
  return s;
}

describe("规则来源与配件数量", () => {
  it("本体具有 41 张供应设施、4 核心、3 延伸枢纽、20 初始角色、22 事件", () => {
    expect(
      FACILITIES.filter(
        (f) =>
          !isFanId(f.id) &&
          !f.expansion &&
          f.id !== "core" &&
          !f.id.startsWith("extension-"),
      ).reduce((n, f) => n + f.copies, 0),
    ).toBe(41);
    expect(FACILITIES.find((f) => f.id === "core")!.copies).toBe(4);
    expect(
      FACILITIES.filter((f) => f.id.startsWith("extension-")).reduce(
        (n, f) => n + f.copies,
        0,
      ),
    ).toBe(3);
    expect(BASE_ROLES.filter((r) => !r.expansion).length * 4).toBe(20);
    expect(EVENTS.length).toBe(22);
  });
  it("三人局移除标有四人的四张事件，三种颜色与资源点数量相符", () => {
    const s = createGame(
      [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
        { id: "c", name: "C" },
      ],
      { seed: 15 },
    );
    for (const tier of ["green", "yellow", "red"]) {
      const count = s.board.nodes.filter((n) => n.tier === tier).length;
      const discovered = s.board.nodes.filter(
        (n) => n.tier === tier && s.sites[n.id].resource,
      ).length;
      expect(s.eventDecks[tier].length + discovered).toBe(count);
    }
  });
  it("航道可连接三个或四个资源点", () => {
    const s = fixture(4);
    expect(s.board.roads.some((r) => r.nodes.length === 4)).toBe(true);
    expect(s.board.nodes).toHaveLength(22);
  });
});
describe("规则引擎", () => {
  it("指令字段顺序不影响合法行动，但拒绝附加效果字段", () => {
    const s = fixture();
    const normal: Command = { type: "main", action: "deploy" };
    const reordered: Command = JSON.parse('{"action":"deploy","type":"main"}');
    expect(applyCommand(s, "p0", reordered)).toEqual(
      applyCommand(s, "p0", normal),
    );
    expect(() =>
      applyCommand(s, "p0", {
        ...normal,
        steps: [
          { kind: "gain", actor: "p0", data: { reward: { score: 999 } } },
        ],
      } as Command),
    ).toThrow();
  });
  it.each([2, 3, 4])("%i 人局完成初始入场，并按原表发放起始资金", (count) => {
    const s = fixture(count);
    expect(s.round).toBe(1);
    expect(s.lap).toBe(1);
    expect(s.players.every((p) => p.city && p.selected)).toBe(true);
    if (count === 2) {
      expect(s.players[0].city).not.toBe("B-01");
      expect(s.players[1].city).not.toBe("B-01");
      expect(s.players[1].wallet.score).toBe(3);
    }
  });
  it.each([{}, { expansion: true }, { oripathy: true }])(
    "双人后手落城后、缩手前可在红区航道放置一次或跳过 %j",
    (config) => {
      let s = createGame(
        [
          { id: "a", name: "甲" },
          { id: "b", name: "乙" },
        ],
        { ...config, seed: 42, first: 1 },
      );
      const landed: string[] = [];
      for (let i = 0; i < 40 && s.decision?.kind !== "place"; i++) {
        if (s.decision?.kind === "initial-node") {
          landed.push(s.decision.playerId);
          expect(
            projectView(s, s.decision.playerId).influencePlacements,
          ).toEqual([]);
          expect(() =>
            applyCommand(s, s.decision!.playerId, {
              type: "main",
              action: "deploy",
            }),
          ).toThrow();
        }
        s = choose(s);
      }
      expect(landed).toEqual(["b", "a"]);
      const d = s.decision!;
      expect(d.kind).toBe("place");
      expect(d.playerId).toBe("a");
      expect(d.title).toContain("后手");
      expect(projectView(s, "b").actions).toEqual([]);
      const targets = d.options.map((o) => o.target);
      const red = s.board.nodes.find((n) => n.tier === "red")!;
      const road = s.board.roads.find((r) => r.nodes.includes(red.id))!;
      expect(targets).toContain(road.id);
      expect(targets).not.toContain(red.id);
      expect(targets).toContain(s.players[0].city);
      expect(targets).not.toContain(s.players[1].city);
      for (const node of [red.id, s.players[1].city!])
        expect(() =>
          applyCommand(s, "a", { type: "choose", optionId: node + ":0" }),
        ).toThrow();
      const placed = choose(s, d.options.find((o) => o.target === road.id)!.id);
      expect(placed.sites[road.id].slots).toContain("a");
      expect(d.options.some((o) => o.id === "skip")).toBe(true);
      const passed = choose(s, "skip");
      expect(
        Object.values(passed.sites)
          .flatMap((site) => site.slots)
          .filter(Boolean),
      ).toEqual([]);
      for (const result of [placed, passed]) {
        if (s.expansion) expect(result.decision?.kind).toBe("trim");
        else expect(result.phase).toBe("select");
      }
      if (!s.expansion) {
        d.options = d.options.filter((o) => o.id !== "skip");
        d.title = "放置影响力 · 剩 1 次";
        expect(projectView(s, "a", { historical: true }).decision?.title).toBe(
          d.title,
        );
        expect(projectView(s, "a").decision?.title).toContain("后手");
        expect(
          applyCommand(s, "a", { type: "choose", optionId: "skip" }).phase,
        ).toBe("select");
        expect(d.options.some((o) => o.id === "skip")).toBe(false);
      }
    },
  );
  it.each([3, 4])("%i 人初始落城不会额外放置影响力", (count) => {
    const s = fixture(count);
    expect(
      Object.values(s.sites)
        .flatMap((site) => site.slots)
        .filter(Boolean),
    ).toEqual([]);
  });
  it("指定起始席位后，开局顺序、起始资金与两人后手补偿都从该席位算起", () => {
    const seats = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `玩家${i}` }));
    let s = createGame(seats(3), { seed: 42, first: 2 });
    expect(s.first).toBe(2);
    const picks: string[] = [];
    while (s.round === 1 && s.phase === "setup" && s.decision) {
      if (s.decision.kind === "initial-node") picks.push(s.decision.playerId);
      s = choose(s);
    }
    expect(picks).toEqual(["p2", "p0", "p1"]);
    expect(s.phase).toBe("select");
    expect(s.players.map((p) => p.wallet.cash)).toEqual([12, 18, 10]);

    let two = createGame(seats(2), { seed: 42, first: 1 });
    while (two.phase === "setup" || two.decision?.kind !== "select-role")
      two = choose(two);
    expect(two.players[0].wallet.score).toBe(3);
    expect(two.players[1].wallet.score).toBe(0);

    const expert = createGame(seats(3), {
      oripathy: true,
      expert: true,
      seed: 42,
      first: 1,
    });
    // Entrepreneurs are drafted from the last seat in turn order backwards.
    expect(expert.decision?.playerId).toBe("p0");
    expect(() => createGame(seats(3), { first: 3 })).toThrow();
  });
  it("拒绝越权行动且原状态保持不变", () => {
    const s = fixture();
    const before = JSON.stringify(s);
    expect(() =>
      applyCommand(s, "p1", { type: "main", action: "deploy" }),
    ).toThrow();
    expect(JSON.stringify(s)).toBe(before);
  });
  it("第一轮所有人行动后进入第二轮，第二轮结束才采集", () => {
    let s = fixture();
    for (let i = 0; i < 3; i++) {
      s = settle(
        applyCommand(s, s.players[s.active].id, {
          type: "main",
          action: "deploy",
        }),
      );
      s = applyCommand(s, s.players[s.active].id, { type: "end" });
    }
    expect(s.phase).toBe("actions");
    expect(s.lap).toBe(2);
    for (let i = 0; i < 3; i++) {
      s = settle(
        applyCommand(s, s.players[s.active].id, {
          type: "main",
          action: "deploy",
        }),
      );
      s = applyCommand(s, s.players[s.active].id, { type: "end" });
    }
    expect(s.phase).toBe("harvest");
  });
  it("每轮只有一个主要行动", () => {
    let s = fixture();
    s = settle(applyCommand(s, "p0", { type: "main", action: "deploy" }));
    expect(() =>
      applyCommand(s, "p0", { type: "main", action: "deploy" }),
    ).toThrow();
    expect(getLegalActions(s, "p0").some((a) => a.command.type === "end")).toBe(
      true,
    );
  });
  it("先手能连续使用策略和计谋，后手只有一种", () => {
    let s = fixture();
    expect(
      getLegalActions(s, "p0").some(
        (a) => a.command.mode === "strategy-tactic",
      ),
    ).toBe(true);
    s = settle(applyCommand(s, "p0", { type: "main", action: "deploy" }));
    s = applyCommand(s, "p0", { type: "end" });
    expect(
      getLegalActions(s, "p1").filter((a) => a.command.type === "role"),
    ).toHaveLength(2);
  });
  it("公共投影隐藏手牌、盖放角色、牌库顺序、随机状态和待执行效果", () => {
    const s = fixture();
    const view = projectView(s, "p0");
    expect(view.players[1].hand).toEqual([]);
    expect(view.players[1].selected).toBeNull();
    expect(view).not.toHaveProperty("randomState");
    expect(view).not.toHaveProperty("facilityDeck");
    expect(view).not.toHaveProperty("queue");
    expect(view).not.toHaveProperty("scheduled");
  });
  it("建局只接收昵称和身份，席位凭证及其他服务字段不进入规则状态", () => {
    const seats = [
      {
        id: "a",
        name: "A",
        tokenHash: "private-a",
        ready: true,
        serverOnly: "internal",
      },
      {
        id: "b",
        name: "B",
        tokenHash: "private-b",
        ready: true,
        serverOnly: "internal",
      },
    ];
    const s = createGame(seats, { seed: 42 });
    expect(
      s.players.some(
        (p) => "tokenHash" in p || "ready" in p || "serverOnly" in p,
      ),
    ).toBe(false);
  });
  it("旧存档中的附加席位字段也不会出现在任何玩家视图", () => {
    const s = fixture();
    Object.assign(s.players[0], {
      tokenHash: "legacy-private",
      ready: true,
      serverOnly: "internal",
    });
    for (const player of s.players) {
      const view = projectView(s, player.id);
      expect(
        view.players.some(
          (p) => "tokenHash" in p || "ready" in p || "serverOnly" in p,
        ),
      ).toBe(false);
      expect(view.players[0].name).toBe(s.players[0].name);
    }
  });
  it("可用标记扣除影响力、样式、企业和持续角色，并在部署后同步减少", () => {
    let s = fixture(3, true);
    for (const site of Object.values(s.sites)) site.slots.fill(null);
    s.sites["A-1"].slots[0] = "p0";
    s.sites["A-01"].slots = ["p0", "p0"];
    const p = s.players[0];
    p.enterprise = { rhodes: 1, heide: 0, bank: 0, rim: 0 };
    p.claims = [
      { patternId: "mobilize", cooldown: 0, uses: -1 },
      { patternId: "relay", cooldown: 0, uses: -1 },
    ];
    p.persistent = [
      { roleId: "dorothy", markers: 3, stash: [] },
      { roleId: "passenger", markers: 2, stash: [] },
    ];
    expect(projectView(s, "p0").players[0].availableMarkers).toBe(15);
    s = settle(applyCommand(s, "p0", { type: "main", action: "deploy" }));
    expect(projectView(s, "p0").players[0].availableMarkers).toBe(14);
  });
  it("秘密决策不会把选项或私人日志发送给对手", () => {
    const s = createGame(
      [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
      ],
      { expansion: true, seed: 16 },
    );
    expect(s.decision?.private).toBe(true);
    const actor = s.decision!.playerId;
    const other = s.players.find((p) => p.id !== actor)!.id;
    expect(projectView(s, other).decision!.options).toEqual([]);
    const next = choose(s);
    expect(
      projectView(next, other).log.some(
        (e) => e.text.includes("莱茵") && e.actor === actor,
      ),
    ).toBe(false);
  });
  it("企业开局放回盒中的两张角色是非公开信息，投影不暴露退役列表", () => {
    let s = createGame(
      [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
      ],
      { expansion: true, seed: 22 },
    );
    while (s.decision?.kind !== "trim") s = choose(s);
    const actor = s.decision.playerId;
    const other = s.players.find((p) => p.id !== actor)!.id;
    const card = s.decision.options[0].id;
    s = choose(s);
    expect(s.players.find((p) => p.id === actor)!.removed).toContain(card);
    const view = projectView(s, other);
    expect(view.players.find((p) => p.id === actor)!.removed).not.toContain(
      card,
    );
    expect(view.players[0]).not.toHaveProperty("privateRemoved");
    expect(view.log.some((e) => e.actor === actor && e.text === card)).toBe(
      false,
    );
  });
  it("影响力区域平局没有区域分，移动城市按两个影响力计入", () => {
    const s = fixture();
    for (const site of Object.values(s.sites)) site.slots.fill(null);
    s.players.forEach((p) => (p.city = null));
    s.sites["A-01"].slots = ["p0", "p1"];
    expect(scoreGame(s)[0].regions.A).toBeUndefined();
    s.players[0].city = "A-01";
    expect(scoreGame(s)[0].regions.A).toBe(3);
  });
  it("盖放的角色牌只公开卡背：普通、罗德岛与流形各有其背，翻开后不再算盖牌", () => {
    const s = fixture();
    const [a, b, c] = s.players;
    a.selected = "texas";
    a.revealed = false;
    b.selected = "w";
    b.revealed = false;
    b.coveredFlows = ["o-flow-a"];
    c.selected = "liskarm";
    c.revealed = true;
    const view = projectView(s, "p2");
    expect(view.players[0]).toMatchObject({
      selected: null,
      coveredBacks: ["role"],
    });
    expect(view.players[1]).toMatchObject({
      selected: null,
      coveredFlows: [],
      coveredBacks: ["rhodes", "flow"],
    });
    expect(view.players[2].coveredBacks).toEqual([]);
  });
  it("牌桌视图的区域影响力与终局区域分一致，平局列出并列者", () => {
    const s = fixture();
    for (const site of Object.values(s.sites)) site.slots.fill(null);
    s.players.forEach((p) => (p.city = null));
    s.sites["A-01"].slots = ["p0", "p1"];
    s.players[2].city = "E-01";
    const view = projectView(s, "p1");
    const a = view.regionStandings!.find((r) => r.region === "A")!;
    expect(a.leaders).toEqual(["p0", "p1"]);
    expect(a.winner).toBeNull();
    expect(a.players.map((v) => v.total)).toEqual([1, 1, 0]);
    const e = view.regionStandings!.find((r) => r.region === "E")!;
    expect(e.players[2]).toMatchObject({ influence: 0, city: 2, total: 2 });
    expect(e).toMatchObject({ winner: "p2", points: 4 });
    const scores = scoreGame(s);
    for (const r of view.regionStandings!)
      for (const line of scores)
        expect(line.regions[r.region]).toBe(
          r.winner === line.playerId ? r.points : undefined,
        );
  });
  it("资源分按 9/8/6/1 转换，与金券分开", () => {
    const s = fixture();
    s.players[0].wallet = {
      rock: 19,
      ore: 17,
      iron: 13,
      prime: 4,
      cash: 999,
      score: 7,
    };
    const result = scoreGame(s)[0];
    expect(result.resources).toEqual({ rock: 2, ore: 2, iron: 2, prime: 4 });
    expect(result.ongoing).toBe(7);
  });
  it("红区开放轮次为四人4、三人5、两人6；航道一直可放置", () => {
    for (const count of [2, 3, 4]) {
      const s = fixture(count);
      expect(getLegalActions(s, "p0").some((a) => a.id === "explore")).toBe(
        true,
      );
      const main = applyCommand(s, "p0", { type: "main", action: "explore" });
      expect(
        main.decision!.options.some(
          (o) => s.board.nodes.find((n) => n.id === o.id)?.tier === "red",
        ),
      ).toBe(false);
      s.round = count === 4 ? 4 : count === 3 ? 5 : 6;
      const open = applyCommand(s, "p0", { type: "main", action: "explore" });
      expect(
        open.decision!.options.some(
          (o) => s.board.nodes.find((n) => n.id === o.id)?.tier === "red",
        ),
      ).toBe(true);
    }
  });
  it.each([
    [2, 6],
    [3, 5],
    [4, 4],
  ])(
    "%i 人红区在第 %i 回合边界统一开放探索、城市与地图快捷目标，旧存档可直接继续",
    (count, opensAt) => {
      expect(redZoneOpensAt(count)).toBe(opensAt);
      const saved = fixture(count);
      const red = saved.board.nodes.find((n) => n.tier === "red")!;
      const road = saved.board.roads.find(
        (r) =>
          r.nodes.includes(red.id) &&
          r.nodes.some(
            (id) => saved.board.nodes.find((n) => n.id === id)?.tier !== "red",
          ),
      )!;
      saved.players.forEach((p) => (p.city = null));
      saved.players[0].city = road.nodes.find(
        (id) => saved.board.nodes.find((n) => n.id === id)?.tier !== "red",
      )!;
      saved.players[0].wallet.ore = 20;
      saved.players[0].wallet.cash = 100;
      for (const round of [opensAt - 1, opensAt, 8]) {
        const s = JSON.parse(JSON.stringify(saved)) as GameState;
        s.round = round;
        const open = round >= opensAt;
        const view = projectView(s, "p0");
        expect(view.explorationTargets!.some((o) => o.target === red.id)).toBe(
          open,
        );
        expect(view.cityDestinations!.some((o) => o.target === red.id)).toBe(
          open,
        );
        expect(
          view.influencePlacements!.some((o) => o.target === road.id),
        ).toBe(true);
        const explore = applyCommand(s, "p0", {
          type: "main",
          action: "explore",
        });
        expect(explore.decision!.options.some((o) => o.id === red.id)).toBe(
          open,
        );
        if (!open) {
          expect(() =>
            applyCommand(explore, "p0", { type: "choose", optionId: red.id }),
          ).toThrow();
        } else {
          const move = applyCommand(s, "p0", { type: "main", action: "city" });
          const option = move.decision!.options.find(
            (o) => o.target === red.id,
          )!;
          const moved = applyCommand(move, "p0", {
            type: "choose",
            optionId: option.id,
          });
          expect(moved.players[0].city).toBe(red.id);
          expect(moved.players[0].wallet.ore).toBe(17);
        }
      }
    },
  );
  // 《游城拓荒：铸基者》勘误（2023-12-15）将规则书第 7 页城市移动第 3 步
  // 更正为「在出发点放置影响力」；「免费」只是跳过支付。
  function moveFrom(s: GameState, steps?: GameState["decision"]) {
    for (const site of Object.values(s.sites)) site.slots.fill(null);
    for (const n of s.board.nodes) {
      s.sites[n.id].resource ??= "rock";
      s.sites[n.id].amount ??= 1;
    }
    s.players.forEach((p) => (p.city = null));
    s.players[0].city = "A-01";
    s.players[0].wallet.ore = 10;
    const moved = steps
      ? applyCommand({ ...s, decision: steps }, "p0", {
          type: "choose",
          optionId: "go",
        })
      : applyCommand(s, "p0", { type: "main", action: "city" });
    return applyCommand(moved, "p0", {
      type: "choose",
      optionId: moved.decision!.options[0].id,
    });
  }
  it("城市移动后只在出发点放置影响力", () => {
    const placed = moveFrom(fixture());
    expect(placed.players[0].city).not.toBe("A-01");
    expect(placed.decision!.kind).toBe("place");
    expect(
      placed.decision!.options.every((o) => o.id.startsWith("A-01:")),
    ).toBe(true);
  });
  it("免费移动并在航道放置：出发点和经过的航道各放一个", () => {
    const placed = moveFrom(fixture(), {
      playerId: "p0",
      title: "测试",
      kind: "effect",
      options: [
        {
          id: "go",
          label: "免费移动城市并在航道放置",
          steps: [
            {
              kind: "city",
              actor: "p0",
              data: { free: true, placeRoad: true },
            },
          ],
        },
      ],
    });
    expect(placed.players[0].wallet.ore).toBe(10);
    expect(
      placed.decision!.options.every((o) => o.id.startsWith("A-01:")),
    ).toBe(true);
    const next = applyCommand(placed, "p0", {
      type: "choose",
      optionId: placed.decision!.options[0].id,
    });
    expect(next.sites["A-01"].slots).toContain("p0");
    expect(next.decision!.kind).toBe("place");
    const road = next.decision!.options[0].id.split(":")[0];
    expect(next.board.roads.some((r) => r.id === road)).toBe(true);
    expect(
      next.decision!.options.every((o) => o.id.startsWith(`${road}:`)),
    ).toBe(true);
  });
  it("自己控制的航道免费，公路免费，其他航道每条2金券", () => {
    const s = fixture();
    s.players[0].city = "A-01";
    s.sites["A-1"].slots = ["p0"];
    expect(routeTo(s, "p0", "A-02").cost).toBe(0);
    s.sites["A-1"].slots = [null];
    expect(routeTo(s, "p0", "A-02").cost).toBe(2);
    s.sites["A-1"].publicRoad = true;
    expect(routeTo(s, "p0", "A-02").cost).toBe(0);
  });
  it("不能在对手城市停靠的资源点部署", () => {
    let s = fixture();
    const target = s.players[1].city!;
    s = applyCommand(s, "p0", { type: "main", action: "deploy" });
    expect(s.decision!.options.some((o) => o.target === target)).toBe(false);
  });
  it("同一资源点的两个影响力不使产出翻倍", () => {
    let s = fixture();
    for (const site of Object.values(s.sites)) site.slots.fill(null);
    s.players.forEach((p) => (p.city = null));
    s.players[0].city = "A-01";
    s.sites["A-01"].resource = "rock";
    s.sites["A-01"].amount = 1;
    s.sites["A-01"].slots = ["p0", "p0"];
    s.phase = "harvest";
    s.decision = {
      playerId: "p0",
      title: "采集",
      kind: "harvest",
      options: [
        {
          id: "begin",
          label: "begin",
          steps: [{ kind: "harvest", actor: "p0" }],
        },
      ],
    };
    const before = s.players[0].wallet.rock;
    s = choose(s, "begin");
    s = choose(s, "A-01");
    s = choose(s, "done");
    expect(s.players[0].wallet.rock).toBe(before + 1);
  });
  it("采集确认前可撤回资源点选择，清除其路费且不提前发放资源", () => {
    let s = fixture();
    for (const site of Object.values(s.sites)) site.slots.fill(null);
    s.players[0].city = "A-01";
    s.sites["A-01"].resource = "rock";
    s.sites["A-01"].amount = 1;
    s.sites["A-02"].resource = "ore";
    s.sites["A-02"].amount = 1;
    s.sites["A-02"].slots[0] = "p0";
    const initial = { ...s.players[0].wallet };
    s.phase = "harvest";
    s.decision = {
      playerId: "p0",
      kind: "fixture",
      title: "采集场景",
      options: [
        {
          id: "begin",
          label: "开始",
          steps: [{ kind: "harvest", actor: "p0" }],
        },
      ],
    };
    s = choose(s, "begin");
    s = choose(s, "A-01");
    s = choose(s, "A-02");
    expect(s.players[0].wallet).toEqual(initial);
    const remove = s.decision!.options.find((o) => o.id === "unselect:A-02");
    expect(remove).toBeDefined();
    s = choose(s, "unselect:A-02");
    expect(s.decision!.options.find((o) => o.id === "done")!.label).toContain(
      "0 金券",
    );
    expect(s.players[0].wallet).toEqual(initial);
    s = choose(s, "done");
    expect(s.players[0].wallet).toEqual({ ...initial, rock: initial.rock + 1 });
  });
  it("采集时可改走同价的另一条航道，自己决定路费付给谁", () => {
    let s = fixture(2);
    for (const site of Object.values(s.sites)) {
      site.slots.fill(null);
      site.publicRoad = false;
    }
    s.players[0].city = "A-01";
    s.players[1].city = "C-03";
    s.sites["A-03"].resource = "rock";
    s.sites["A-03"].amount = 1;
    s.sites["A-03"].slots[0] = "p0";
    // The usual way, A-1 then A-2, pays p1 for A-1.
    s.sites["A-1"].slots[0] = "p1";
    const cash = [s.players[0].wallet.cash, s.players[1].wallet.cash];
    s.phase = "harvest";
    s.decision = {
      playerId: "p0",
      kind: "fixture",
      title: "采集场景",
      options: [
        {
          id: "begin",
          label: "开始",
          steps: [{ kind: "harvest", actor: "p0" }],
        },
      ],
    };
    s = choose(s, "begin");
    s = choose(s, "A-03");
    expect(s.decision!.map!.roads).toEqual(["A-1", "A-2"]);
    const other = s.decision!.options.find((o) =>
      o.label.includes("经 R-1 付银行"),
    );
    expect(other?.label).toContain("总路费 4");
    s = choose(s, other!.id);
    expect(s.decision!.map!.roads.sort()).toEqual(["D-2", "R-1"]);
    // Changing back is offered too, and the site stays chosen.
    expect(
      s.decision!.options.some((o) => o.label.includes("经 A-1 付玩家2")),
    ).toBe(true);
    expect(s.decision!.map!.selected).toEqual(["A-03"]);
    s = choose(s, "done");
    while (s.decision?.kind === "toll") s = choose(s);
    expect(s.players[0].wallet.cash).toBe(cash[0] - 4);
    expect(s.players[1].wallet.cash).toBe(cash[1]);
  });
  it("样式可以旋转、不能镜像，已用于宣告的设施不能重复使用", () => {
    const s = fixture();
    const p = s.players[0];
    p.built = {
      "0": { cardId: "industrial", used: false },
      "3": { cardId: "escort", used: false },
      "4": { cardId: "industrial", used: false },
    };
    expect(patternMatches(p, "composite").length).toBeGreaterThan(0);
    p.built["3"].used = true;
    expect(patternMatches(p, "composite")).toEqual([]);
  });
  it("等待选择的状态经 JSON 存档恢复后继续相同效果", () => {
    const s = applyCommand(fixture(), "p0", { type: "main", action: "deploy" });
    const restored = JSON.parse(JSON.stringify(s));
    const command: Command = {
      type: "choose",
      optionId: s.decision!.options[0].id,
    };
    expect(applyCommand(restored, "p0", command)).toEqual(
      applyCommand(s, "p0", command),
    );
  });
});
describe("整局自动验收", () => {
  it.each([
    [2, false],
    [3, false],
    [4, false],
    [2, true],
    [3, true],
    [4, true],
  ])("%i 人、企业扩展 %s：完整八回合且确定性重放", (count, expansion) => {
    const seed = 841;
    let s = createGame(
      Array.from({ length: count as number }, (_, i) => ({
        id: `p${i}`,
        name: `P${i}`,
      })),
      { expansion: expansion as boolean, seed },
    );
    const initial = structuredClone(s);
    const history: { player: string; command: Command }[] = [];
    for (let n = 0; s.phase !== "finished"; n++) {
      expect(n).toBeLessThan(5000);
      let actor: string;
      let command: Command;
      if (s.decision) {
        actor = s.decision.playerId;
        const d = s.decision;
        const selected =
          d.kind === "sell"
            ? d.options.find((o) => o.id === "done")!
            : d.kind === "harvest"
              ? (d.options.find((o) =>
                  s.board.nodes.some((n) => n.id === o.id),
                ) ?? d.options[0])
              : d.options[0];
        command = { type: "choose", optionId: selected.id };
      } else {
        actor = s.players[s.active].id;
        const actions = getLegalActions(s, actor);
        const selected =
          actions.find(
            (a) => a.command.type === "role" && a.command.mode === "strategy",
          ) ??
          actions.find((a) => a.id === "build") ??
          actions.find((a) => a.id === "explore") ??
          actions.find((a) => a.id === "deploy") ??
          actions.find((a) => a.id === "shift") ??
          actions.find((a) => a.id === "end");
        expect(selected, `无可用行动，phase=${s.phase}`).toBeDefined();
        command = selected!.command;
      }
      history.push({ player: actor, command });
      s = applyCommand(s, actor, command);
    }
    expect(s.round).toBe(8);
    expect(s.finalScores).toHaveLength(count as number);
    expect(s.winners.length).toBeGreaterThan(0);
    expect(
      s.players.every((p) => BASIC_KEYS.every((r) => p.wallet[r] >= 0)),
    ).toBe(true);
    const replay = history.reduce(
      (state, item) => applyCommand(state, item.player, item.command),
      initial,
    );
    expect(replay).toEqual(s);
  });
});
const BASIC_KEYS = ["rock", "ore", "iron", "cash", "prime"] as const;
