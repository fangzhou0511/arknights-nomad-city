import { specialMarkers } from "../apps/web/src/entrepreneur-markers.ts";
import { coveredText } from "../apps/web/src/components/CoveredBacks.tsx";
import { describe, it, expect } from "vitest";
import {
  createGame,
  applyCommand,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import { ENTREPRENEURS } from "../packages/rules/src/oripathy-data.ts";
import type { GameState, Command } from "../packages/rules/src/types.ts";

const agent = "fan-caster-agent",
  h1 = "fan-hat-1",
  h2 = "fan-hat-2",
  h3 = "fan-hat-3";
const fresh = (n = 3) =>
  createGame(
    ["a", "b", "c", "d"].slice(0, n).map((id) => ({ id, name: id })),
    {
      oripathy: true,
      expert: true,
      seed: 42,
      fanCards: ["entrepreneur-caster-agent"],
    },
  );
const ids = (s: GameState) => s.decision?.options.map((o) => o.id) ?? [];
function choose(s: GameState, optionId: string) {
  expect(ids(s), s.decision?.title).toContain(optionId);
  return applyCommand(s, s.decision!.playerId, { type: "choose", optionId });
}
function table() {
  let s = fresh();
  expect(ENTREPRENEURS).toHaveLength(5);
  expect(ids(s)).toHaveLength(6);
  expect(s.operativeDeck.some((r) => r.startsWith("fan-hat"))).toBe(false);
  s = choose(s, agent);
  while (s.decision?.kind !== "fan-predict") {
    if (s.decision?.kind === "trim") expect(ids(s)).not.toContain(h1);
    s = choose(
      s,
      s.decision?.kind === "select-role"
        ? ids(s).find((r) => !r.startsWith("fan-"))!
        : ids(s)[0],
    );
  }
  return s;
}
function run(s: GameState, kind: string, data = {}, actor = "c") {
  s.decision = {
    playerId: actor,
    kind: "test",
    title: "结算",
    options: [{ id: "run", label: "结算", steps: [{ actor, kind, data }] }],
  };
  return choose(s, "run");
}
const action = (s: GameState, id: string, cmd: string) =>
  applyCommand(
    s,
    id,
    getLegalActions(s, id).find((a) => a.id === cmd)!.command,
  );
const start = () => choose(choose(table(), "deploy"), "skip");
const add = (s: GameState, round: number, side: "A" | "B") =>
  s.players[2].oripathy!.dilemmas.push({
    round,
    side,
    used: false,
    marker: round === 3,
  });
describe("开斯特公爵代理人", () => {
  it("命中才公开，普通与额外行动每次触发，情报可拒绝", () => {
    let s = start();
    expect(projectView(s, "a").players[2].prediction).toBeUndefined();
    expect(projectView(s, "c").players[2].prediction?.label).toBe("部署");
    expect(
      specialMarkers(projectView(s, "a").players[2]).map((m) => m.label),
    ).toEqual(["情报"]);
    expect(specialMarkers(projectView(s, "c").players[2])).toContainEqual(
      expect.objectContaining({ label: "预言", value: "部署" }),
    );
    const n = s.players[2].oripathy!.markers;
    s = action(s, "a", "deploy");
    expect(projectView(s, "b").players[2].prediction?.public).toBe(true);
    s = choose(s, "0");
    expect(s.players[2].oripathy!.markers).toBe(n);
    s = choose(s, ids(s)[0]);
    s = choose(run(s, "o:extra-action", {}, "a"), "deploy");
    s = choose(s, "1");
    expect(s.players[2].oripathy!.markers).toBe(n + 1);
  });
  it("旧存档的额外行动已带命中步骤时只结算一次", () => {
    let s = run(start(), "o:extra-action", {}, "a");
    s.decision!.options.find((o) => o.id === "deploy")!.steps.unshift({
      kind: "fan:entrepreneur-caster-agent:hit",
      actor: "c",
      data: { actor: "a" },
    });
    s = choose(JSON.parse(JSON.stringify(s)), "deploy");
    s = choose(s, "1");
    expect(s.log.filter((l) => l.text.includes("预言命中"))).toHaveLength(1);
    expect(s.decision?.playerId).toBe("a");
  });
  function predict(kind: string) {
    const setup = table();
    expect(ids(setup)).toHaveLength(7);
    const s = choose(choose(setup, kind), "skip");
    const p = s.players[0];
    p.claims = [{ patternId: "military", cooldown: 0, uses: -1 }];
    p.oripathy!.entrepreneur = "agnes";
    p.oripathy!.markers = 3;
    p.oripathy!.dilemmas = [{ round: 1, side: "A", marker: true, used: false }];
    return s;
  }
  it.each([
    ["special", "使用城市样式", "special:military", "military"],
    [
      "expert",
      "企业家主要行动",
      "expert:tactical:1:main",
      "expert:tactical:1:main",
    ],
  ])(
    "预言%s：直接和额外执行都命中一次，首次命中后公开",
    (kind, label, direct, extra) => {
      for (const bonus of [false, true]) {
        let s = predict(kind);
        const before = s.players[2].oripathy!.markers;
        expect(projectView(s, "a").players[2].prediction).toBeUndefined();
        s = bonus
          ? choose(run(s, "o:extra-action", { special: true }, "a"), extra)
          : action(s, "a", direct);
        expect(s.decision?.kind).toBe("fan-intel");
        expect(projectView(s, "a").players[2].prediction).toMatchObject({
          public: true,
          label,
        });
        s = choose(s, "1");
        expect(s.players[2].oripathy!.markers).toBe(before + 1);
        expect(s.log.filter((l) => l.text.includes("预言命中"))).toHaveLength(
          1,
        );
        expect(s.decision?.playerId).toBe("a");
      }
    },
  );
  it("企业家快速行动、借用样式和另一类主要行动不命中", () => {
    const quick = action(predict("expert"), "a", "expert:tactical:1:quick");
    const borrow = run(
      predict("special"),
      "special",
      { pattern: "military", borrowed: true },
      "a",
    );
    const other = action(predict("expert"), "a", "special:military");
    for (const s of [quick, borrow, other]) {
      expect(s.players[2].prediction?.public).toBe(false);
      expect(s.decision?.kind).not.toBe("fan-intel");
    }
  });
  it("独立盖牌仅收发方知道牌面，单用后复制，不能被对手收回", () => {
    let s = choose(choose(choose(table(), "build"), "a"), h1);
    expect(projectView(s, "a").players[0].coveredFlows).toEqual([h1]);
    const view = projectView(s, "b");
    expect(view.players[0].coveredBacks).toContain("hat");
    expect(coveredText(view.players[0])).toContain("1 张灰礼帽");
    expect(JSON.stringify(view)).not.toContain(h1);
    expect(
      getLegalActions(s, "a").filter((a) => a.id.includes(h1)),
    ).toHaveLength(2);
    const cash = s.players.map((p) => p.wallet.cash);
    s = choose(action(s, "a", "role:flow:" + h1 + ":strategy"), "1");
    expect(s.players[0].wallet.cash).toBe(cash[0] + 10);
    expect(s.players[2].wallet.cash).toBe(cash[2] + 10);
    expect(s.players[0].selected).toBeTruthy();
    s = run(s, "recall", {}, "a");
    expect(s.players[0].discard).toContain(h1);
    expect(s.players[0].hand).not.toContain(h1);
  });
  it("老总两张可同给，邦德公示不消耗，未使用分别翻牌和结算", () => {
    let s = start();
    add(s, 5, "A");
    add(s, 7, "A");
    s.players[2].wallet.cash = 30;
    s = run(s, "fan:entrepreneur-caster-agent:cover");
    for (const id of ["shift", "b", h1, "b", h2, "b"]) s = choose(s, id);
    expect(projectView(s, "a").players[1].selected).toBeNull();
    s = choose(s, "show");
    expect(projectView(s, "a").players[1].selected).toBeTruthy();
    expect(s.players[2].wallet.cash).toBe(23);
    s = run(s, "fan:entrepreneur-caster-agent:unused");
    for (const id of ["1", "2", "0", "0"]) s = choose(s, id);
    expect(s.players[1].discard).toEqual([h1, h2]);
    s = run(s, "o:entrepreneur-cleanup");
    s = choose(s, h1);
    expect(s.players[2].removed).toContain(h1);
    expect(s.players[1].discard).toEqual([h2]);
    for (const id of ["iron", "iron", "iron", "2"]) s = choose(s, id);
    expect(ids(s)).not.toContain(h2);
    expect(s.players[2].wallet.cash).toBe(33);
  });
  it("灰礼帽全部回手后，下回合仍回收已用完的普通角色", () => {
    let s = start();
    const p = s.players[2];
    p.selected = null;
    p.hand = [];
    p.discard = ["texas", "mountain", h1];
    s.players[0].discard.push(h2, h3);
    s.round = 6;
    s = run(s, "next-round");
    expect(s.round).toBe(7);
    expect(s.players[2].hand).toEqual([h1, h2, h3, "texas", "mountain"]);
    expect(s.players[2].discard).toEqual([]);
  });
  it("仅剩部分灰礼帽时不提前回收其他帽子，有普通手牌时不回收", () => {
    for (const extra of [[], ["mountain"]]) {
      const s = start();
      const p = s.players[2];
      p.selected = null;
      p.hand = [h1, ...extra];
      p.discard = [h2, "texas"];
      s.players[0].discard.push(h3);
      s.round = 6;
      const next = run(s, "next-round");
      expect(next.players[2].hand).toEqual([
        h1,
        ...(extra.length ? extra : ["texas"]),
      ]);
      expect(next.players[2].discard).toEqual(
        extra.length ? [h2, "texas"] : [h2],
      );
      expect(next.players[0].discard).toContain(h3);
    }
  });
  it("自己双用，所有未退役灰礼帽弃置后立即收回", () => {
    let s = start();
    s.active = s.first = 2;
    const p = s.players[2];
    p.hand = p.hand.filter((r) => ![h1, h2, h3].includes(r));
    p.selected = h1;
    p.removed.push(h3);
    s.players[0].discard.push(h2);
    s = action(s, "c", "role:strategy-tactic");
    for (const id of ["0", "ore", "ore", "ore"]) s = choose(s, id);
    expect(s.players[2].hand).toEqual(expect.arrayContaining([h1, h2]));
    expect(s.players[0].discard).not.toContain(h2);
    expect(s.players[2].hand).not.toContain(h3);
  });
  it.each(["A", "B"] as const)(
    "博士减免第 3 张 %s 面的快速和重复收尾费用",
    (side) => {
      let s = start();
      s.active = 2;
      add(s, 3, side);
      add(s, 7, "B");
      s.players[2].oripathy!.markers = 12;
      s = action(s, "c", "expert:dilemma:3:quick");
      expect(s.players[2].oripathy!.markers).toBe(side === "A" ? 7 : 5);
      expect(s.players[2].oripathy!.dilemmas[1].used).toBe(true);
      if (side === "B") expect(ids(s)).toContain("deploy");
      s = start();
      add(s, 3, side);
      add(s, 7, "B");
      s.players[2].oripathy!.markers = 8;
      const resource = side === "A" ? "prime" : "score";
      const n = s.players[2].wallet[resource];
      s = choose(
        choose(run(s, "o:entrepreneur-cleanup"), "convert"),
        "convert",
      );
      expect(s.players[2].wallet[resource]).toBe(n + 2);
      expect(s.players[2].oripathy!.markers).toBe(0);
    },
  );
  it("情报混合兑换按份计费，允许保留，拒绝越界和伪造资源", () => {
    let s = start();
    s.active = 2;
    s.players[2].oripathy!.markers = 6;
    s = action(s, "c", "expert:exchange");
    const before = s.players[2].wallet;
    const exchange = (optionIds: string[]) =>
      applyCommand(s, "c", { type: "choose-many", optionIds });
    for (const bad of [[], ["prime"], ["basic"], Array(7).fill("cash")])
      expect(() => exchange(bad)).toThrow();
    expect(projectView(s, "a").decision?.batch).toBeUndefined();
    const next = exchange(["cash", "cash", "rock", "iron", "ore"]);
    expect(next.players[2].wallet).toEqual({
      ...before,
      cash: before.cash + 6,
      rock: before.rock + 1,
      iron: before.iron + 1,
      ore: before.ore + 1,
    });
    expect(next.players[2].oripathy!.markers).toBe(1);
    expect(next.decision).toBeNull();
    expect(next.revision).toBe(s.revision + 1);
  });
  it("收尾批量兑换后按剩余情报刷新选项，仍能发动士兵", () => {
    let s = start();
    add(s, 3, "A");
    s.players[2].oripathy!.markers = 7;
    const prime = s.players[2].wallet.prime;
    s = run(s, "o:entrepreneur-cleanup");
    s = applyCommand(s, "c", {
      type: "choose-many",
      optionIds: ["ore", "iron"],
    });
    expect(projectView(s, "c").decision?.batch?.count).toBe(5);
    s = choose(s, "convert");
    expect(s.players[2].wallet.prime).toBe(prime + 1);
    expect(s.players[2].oripathy!.markers).toBe(0);
  });
  it("情报库存限制、行动兑换及跨两次行动的使用次数", () => {
    let s = start();
    s.active = 2;
    s = choose(action(s, "c", "expert:exchange"), "cash");
    s = action(s, "c", "expert:dilemma:1:quick");
    expect(s.players[2].oripathy!.markers).toBe(0);
    s = choose(s, ids(s)[0]);
    s.lap = 2;
    s.players[2].oripathy!.markers = 3;
    expect(
      getLegalActions(s, "c").some((a) => a.id === "expert:dilemma:1:quick"),
    ).toBe(false);
    s.players[2].tokenLimit -=
      projectView(s, "c").players[2].availableMarkers - 1;
    s = run(s, "fan:entrepreneur-caster-agent:intel", { count: 4 });
    expect(ids(s)).toEqual(["1", "0"]);
  });

  it("乞丐可部分领取，博士可拒绝，兑换不触发但书", () => {
    let s = start();
    add(s, 5, "B");
    add(s, 7, "B");
    const p = s.players[2];
    p.wallet.rock = 1;
    p.oripathy!.markers = 0;
    s = run(s, "fan:entrepreneur-caster-agent:cover");
    for (const id of ["explore", "skip", "pay", "rock", "1", "0"])
      s = choose(s, id);
    expect(s.players[2].wallet.rock).toBe(0);
    expect(s.players[2].oripathy!.markers).toBe(1);
    s.active = 2;
    expect(
      getLegalActions(s, "c").find((a) => a.id === "expert:exchange")?.group,
    ).toBe("free");
    s = choose(choose(action(s, "c", "expert:exchange"), "basic"), "rock");
    expect(s.players[2].wallet.rock).toBe(1);
  });
  it("灰礼帽之三双方分别支付，复制方可以跳过", () => {
    let s = choose(choose(choose(table(), "shift"), "a"), h3);
    const cash = s.players[0].wallet.cash;
    const score = s.players[0].wallet.score;
    s = choose(action(s, "a", "role:flow:" + h3 + ":tactic"), "0");
    s = choose(s, "yes");
    expect(s.decision?.playerId).toBe("c");
    s = choose(s, "no");
    expect(s.players[0].wallet.cash).toBe(cash - 5);
    expect(s.players[0].wallet.score).toBe(score + 1);
  });
  it("对手弃牌区有帽时不能再送，也不能拿来招募、换牌或重新盖放", () => {
    let s = start();
    s.players[2].hand = s.players[2].hand.filter((r) => r !== h1);
    s.players[0].discard.push(h1);
    for (const kind of [
      "operative-recruit",
      "rhodes-recall",
      "o:hellagur-cover",
      "fan:role-191:recover",
      "fan:role-335:recover",
      "fan:role-237:exchange",
    ]) {
      const r = run(structuredClone(s), kind, {}, "a");
      expect(ids(r)).not.toContain(h1);
    }
    s = run(s, "fan:entrepreneur-caster-agent:send", { cash: 2 });
    expect(ids(s)).not.toContain("a");
    expect(ids(s)).toContain("b");
  });
  it.each([2, 3, 4])(
    "%i 人整局与逐指令回放一致",
    (n) => {
      let s = fresh(n);
      const history: { id: string; command: Command }[] = [];
      const owner = s.decision!.playerId;
      while (s.phase !== "finished") {
        if (history.length > 4000)
          throw Error(s.decision?.title ?? "整局未结束");
        const id = s.decision?.playerId ?? s.players[s.active].id;
        const command: Command = !history.length
          ? { type: "choose", optionId: agent }
          : s.decision?.kind === "o:dilemma" && id === owner
            ? { type: "choose", optionId: n === 3 ? "B" : "A" }
            : chooseBotCommand(projectView(s, id))!;
        history.push({ id, command });
        s = applyCommand(s, id, command);
      }
      let replay = fresh(n);
      for (const { id, command } of history)
        replay = applyCommand(replay, id, command);
      expect(replay).toEqual(s);
      expect(
        s.players.find((p) => p.id === owner)!.oripathy!.dilemmas,
      ).toHaveLength(4);
    },
    60000,
  );
});
