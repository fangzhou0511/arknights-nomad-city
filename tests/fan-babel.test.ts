import { expect, it } from "vitest";
import {
  createGame,
  applyCommand,
  getLegalActions,
  projectView,
  scoreGame,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import type { GameState, Command } from "../packages/rules/src/types.ts";
import { ROLE_BY_ID } from "../packages/rules/src/data.ts";
const c = "fan-babel";
const start = (seed = 42, n = 3) =>
  createGame(
    ["a", "b", "c", "d"].slice(0, n).map((id) => ({ id, name: id })),
    { seed, expansion: true, fanCards: ["company-babel"] },
  );
const ids = (s: GameState) => s.decision?.options.map((o) => o.id) ?? [];
const pick = (s: GameState, optionId: string) =>
  applyCommand(s, s.decision!.playerId, { type: "choose", optionId });

function table() {
  let s = start();
  for (let i = 0; s.decision && i < 50; i++)
    s = pick(s, ids(s).includes(c) ? c : ids(s)[0]);
  if (!s.activeEnterprises.includes(c)) s.activeEnterprises.push(c);
  for (const v of s.players) v.enterprise[c] = 0;
  s.active = 0;
  return s;
}
function run(s: GameState, actor: string, kind: string, data = {}) {
  expect(s.queue).toHaveLength(0);
  s.decision = {
    kind: "test",
    playerId: actor,
    title: "test",
    options: [{ id: "go", label: "go", steps: [{ actor, kind, data }] }],
  };
  return pick(s, "go");
}

const role = (s: GameState, r: string, side = "tactic") =>
  run(s, "a", "fan-use-role", { role: "fan-babel-" + r, side });
it("等级上限与私密抽二选一", () => {
  let s = table();
  expect(s.operativeDeck.some((k) => k.startsWith(c))).toBe(false);
  s = run(s, "a", "upgrade-at", { company: c, count: 5, all: true });
  expect(s.players.map((v) => v.enterprise[c])).toEqual([1, 1, 1]);
  for (const level of [4, 5]) {
    s.round = level;
    s = run(s, "a", "upgrade-at", { company: c, count: 5 });
    expect(ids(s)).toHaveLength(3);
    const [_, a, b] = ids(s);
    expect(JSON.stringify(projectView(s, "b"))).not.toContain(a);
    s = pick(s, a);
    s = pick(s, ids(s)[0]);
    expect(s.players[0].hand).toContain(a);
    expect(s.companyDecks![c][level]).toContain(b);
    expect(projectView(s, "b").companyStocks![c][level]).toBe(3);
    expect(JSON.stringify(projectView(s, "b"))).not.toContain(a);
    expect(JSON.stringify(projectView(s, "b"))).not.toContain(
      ROLE_BY_ID[a].name,
    );
  }
});
it("巴别塔 2、3 级企业特效", () => {
  let s = table();
  s.round = 3;
  s.players[0].enterprise[c] = 2;
  s = pick(pick(run(s, "a", "trigger", { company: c }), c + ":2"), c);
  expect(s.players[0].enterprise[c]).toBe(3);
  s.players[0].wallet.prime = 1;
  const before = s.players[0].wallet.cash;
  s = pick(pick(run(s, "a", "trigger", { company: c }), c + ":3"), "yes");
  expect(s.players[0].wallet.cash).toBe(before + 30);
});
it("伊内丝只按回合首次放置给券", () => {
  let s = role(table(), "ines");
  const before = s.players[0].wallet.cash;
  s = run(s, "a", "place", { count: 2 });
  s = pick(s, ids(s)[0]);
  s = pick(s, ids(s)[0]);
  expect(s.players[0].wallet.cash).toBe(before + 8);
});
it("阿斯卡纶记录上场前的移除且反击数量受目标限制", () => {
  let s = table();
  const k = s.players[0].city!;
  const h = s.players[1].city!;
  s.sites[k].slots[0] = "a";
  s.sites[h].slots.fill(null);
  s.sites[h].slots[0] = "b";
  s = run(s, "b", "remove-at", { slot: k + ":0" });
  s = pick(role(s, "ascalon"), "3");
  s = run(s, "a", "fan:company-babel:revenge");
  expect(ids(s)).toEqual(["b:0", "skip"]);
  s = pick(pick(s, "b:0"), h + ":0");
  expect(s.players[0].persistent.at(-1)?.markers).toBe(2);
});
it("恶灵仅在入场回收，退役公开", () => {
  let s = table();
  const p = s.players[0];
  const r = p.hand.pop()!;
  p.discard.push(r);
  s = role(s, "ghost");
  expect(s.players[0].hand).toContain(r);
  const v = s.players[0].hand.shift()!;
  s.players[0].discard.push(v);
  s = pick(run(s, "a", "fan:company-babel:offer"), r);
  expect(projectView(s, "b").players[0].removed).toContain(r);
  expect(s.players[0].discard).toContain(v);
});
it("未来仅由阿米娅建造，附属能源可再触发", () => {
  let s = table();
  s.players[0].wallet.cash = 20;
  s = role(s, "amiya");
  const key = ids(s).find(
    (k) => k.startsWith("fan-future-2@") && k.endsWith(":cash"),
  )!;
  s = pick(s, key);
  while (s.decision) s = pick(s, ids(s)[0]);
  const cell = key.split(":")[1];
  expect(s.players[0].built[cell].cardId).toBe("fan-future-2");
  expect(s.scheduled).toHaveLength(1);
  s = run(s, "a", "copy-entry", { cell: String(+cell + 1) });
  s = pick(s, cell);
  while (s.decision) s = pick(s, ids(s)[0]);
  expect(s.scheduled).toHaveLength(2);
});
it.each([2, 3, 4])(
  "巴别塔 %i 人整局确定性回放",
  (n) => {
    let seed = 1;
    while (seed < 100 && !ids(start(seed, n)).includes(c)) seed++;
    let s = start(seed, n);
    expect(ids(s)).toContain(c);
    const history: { id: string; cmd: Command }[] = [];
    while (s.phase !== "finished") {
      if (history.length > 2400) throw Error(s.decision?.title);
      const id = s.decision?.playerId ?? s.players[s.active].id;
      const cmd: Command = ids(s).includes(c)
        ? { type: "choose", optionId: c }
        : chooseBotCommand(projectView(s, id))!;
      history.push({ id, cmd });
      s = applyCommand(s, id, cmd);
    }
    let replay = start(seed, n);
    for (const { id, cmd } of history) replay = applyCommand(replay, id, cmd);
    expect(replay).toEqual(s);
    expect(scoreGame(replay)).toHaveLength(n);
  },
  30000,
);

it("赫德雷在入场结算后选择复制，不复制分数且每回合一次", () => {
  let s = table();
  for (const v of s.players) v.wallet.ore = 0;
  s.players[0].wallet.cash = 10;
  s = role(s, "hoederer");
  expect(s.players[0].persistent[0].markers).toBe(4);
  for (const cell of ["0", "1"]) {
    const instance = "refinery-blue@" + cell;
    s.market.push(instance);
    s = run(s, "b", "construct", { instance, cell });
    if (cell === "0") {
      expect(s.players[1].wallet.ore).toBe(6);
      s = pick(s, "yes");
    }
  }
  expect(s.players[0].wallet.ore).toBe(6);
  expect(s.players[0].persistent[0].markers).toBe(2);
  expect(s.decision).toBeNull();
});
it("赫德雷先策略后计谋，用刚得的 10 金券支付；先计谋仍要先有钱", () => {
  const s = table();
  const p = s.players[0];
  p.selected = "fan-babel-hoederer";
  p.fanDual = { round: s.round, source: "测试" };
  p.wallet.cash = 0;
  s.first = 1;
  const modes = getLegalActions(s, "a")
    .filter((a) => a.command.type === "role")
    .map((a) => a.command.mode);
  expect(modes).toContain("strategy-tactic");
  expect(modes).not.toContain("tactic");
  expect(modes).not.toContain("tactic-strategy");
  const command: Command = { type: "role", mode: "strategy-tactic" };
  const score = p.wallet.score;
  const after = applyCommand(s, "a", command).players[0];
  expect(after.wallet).toMatchObject({ cash: 0, score: score + 1 });
  expect(after.persistent).toContainEqual(
    expect.objectContaining({ roleId: "fan-babel-hoederer", markers: 4 }),
  );
  // Games recorded before the correction are replayed as they were.
  const then = applyCommand({ ...s, legacyFan: true }, "a", command);
  expect(then.players[0].wallet.cash).toBe(10);
  expect(then.players[0].persistent.map((e) => e.roleId)).not.toContain(
    "fan-babel-hoederer",
  );
});
it("阿米娅两组各额外一次", () => {
  let s = role(table(), "amiya", "strategy");
  const order: string[] = [];
  while (s.decision) {
    order.push(s.decision.kind + s.decision.playerId);
    s = pick(s, ids(s)[0]);
  }
  expect(order).toEqual([
    "placea",
    "placeb",
    "placec",
    "placea",
    "upgradea",
    "upgradeb",
    "upgradec",
    "upgradea",
    ...Array(4).fill("allocatea"),
  ]);
});
it("特蕾西娅只移入一个也能获得奖励，无空位不提供策略", () => {
  let s = table();
  const p = s.players[0],
    k = p.city!;
  s.sites[k].slots.fill("a");
  const from = s.board.roads.find(
    (r) => r.region !== s.board.nodes.find((n) => n.id === k)!.region,
  )!;
  s.sites[from.id].slots[0] = "a";
  p.selected = "fan-babel-theresa";
  expect(getLegalActions(s, "a").some((a) => a.id === "role:strategy")).toBe(
    false,
  );
  s.sites[k].slots[0] = null;
  const before = s.mainRemaining;
  s = pick(role(s, "theresa", "strategy"), from.id + ":0");
  s = pick(s, "main");
  expect(s.mainRemaining).toBe(before + 1);
  expect(s.scheduled).toHaveLength(1);
});
it("维什戴尔零支付移除对手，离图玩家不参与", () => {
  let s = table();
  s.players[2].city = null;
  const city = s.players[1].city!;
  s.sites[city].slots[0] = "b";
  s = role(s, "wisadel");
  expect(ids(s)).not.toContain("c");
  s = pick(pick(s, "b"), city + ":0");
  expect(s.sites[city].slots[0]).toBeNull();
});
it("逻各斯收尾按锁定区域移除，优势变化不影响", () => {
  let s = table();
  const k = s.players[0].city!,
    region = s.board.nodes.find((n) => n.id === k)!.region;
  s.players[1].city = null;
  s.players[2].city = null;
  s.sites[k].slots[0] = "b";
  s = pick(role(s, "logos"), region);
  expect(projectView(s, "b").regionWarnings?.[0].region).toBe(region);
  s.players[0].city = null;
  const { kind, data } = s.scheduled.pop()!.step;
  s = run(s, "a", kind, data);
  expect(s.sites[k].slots[0]).toBeNull();
  expect(s.regionWarnings).toEqual([]);
});
