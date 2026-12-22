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
const start = (n = 3) =>
  createGame(
    ["a", "b", "c", "d"].slice(0, n).map((id) => ({ id, name: id })),
    {
      seed: 42,
      oripathy: true,
      expert: true,
      fanCards: ["ivan", "emma", "mizuki", "caster-agent"].map(
        (k) => "entrepreneur-" + k,
      ),
    },
  );
const ids = (s: GameState) => s.decision?.options.map((o) => o.id) ?? [];
const pick = (s: GameState, optionId: string) =>
  applyCommand(s, s.decision!.playerId, { type: "choose", optionId });
function table(ivan = "A", emma = "A") {
  let s = pick(pick(start(), "fan-ivan"), "fan-emma");
  while (s.decision)
    s = pick(
      s,
      s.decision.kind === "o:dilemma"
        ? s.decision.playerId === "c"
          ? ivan
          : emma
        : ids(s)[0],
    );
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
const add = (s: GameState, seat: number, round: number, side: "A" | "B") =>
  s.players[seat].oripathy!.dilemmas.push({
    round,
    side,
    used: false,
    marker: true,
  });
const actions = (s: GameState) => getLegalActions(s, s.players[s.active].id);
function act(s: GameState, key: string) {
  const a = actions(s).find((a) => a.id === key);
  expect(a, key).toBeDefined();
  return applyCommand(s, s.players[s.active].id, a!.command);
}
const counts = (s: GameState) => s.players.map((v) => v.revelation!.count);
it("专属企业为第五家；未开放时不占对手标记，直接提升和集体提升均受限", () => {
  let s = table();
  const c = s.players[1].exclusiveCompany!;
  expect(s.activeEnterprises).toHaveLength(5);
  expect(s.players.map((v) => v.enterprise[c])).toEqual([
    undefined,
    1,
    undefined,
  ]);
  expect(s.players[1].wallet.iron).toBeGreaterThanOrEqual(1);
  expect(ids(run(structuredClone(s), "a", "upgrade"))).not.toContain(c);
  s = run(s, "a", "upgrade-at", { company: c, all: true });
  expect(s.players.map((v) => v.enterprise[c])).toEqual([
    undefined,
    2,
    undefined,
  ]);
});
it.each(["A", "B"])("伊万 1%s 先特派，再从更新后的手牌选角色", (side) => {
  let s = pick(pick(start(), "fan-ivan"), "fan-emma");
  while (
    s.decision &&
    !(s.decision.kind === "o:dilemma" && s.decision.playerId === "c")
  )
    s = pick(s, ids(s)[0]);
  s = pick(s, side);
  expect(s.decision?.kind).toBe("operative-draw");
  const score = pick(structuredClone(s), "score");
  expect(score.decision?.kind).toBe("fan-role-pick");
  expect(ids(score)).toEqual(score.players[2].hand);
  const recruit = ids(s).find((id) => id !== "score")!;
  s = pick(s, recruit);
  expect(s.decision?.kind).toBe("operative-retire");
  const retired = ids(s)[0];
  s = pick(s, retired);
  expect(s.decision?.kind).toBe("fan-role-pick");
  expect(ids(s)).toEqual(s.players[2].hand);
  expect(ids(s)).toContain(recruit);
  expect(ids(s)).not.toContain(retired);
  const player = pick(s, recruit).players[2];
  if (side === "A") expect(player.singleCovered).toContain(recruit);
  else expect(player.persistent.map((r) => r.roleId)).toContain(recruit);
});
it("互利共赢开放专属企业，1B只安装不发动，盖牌和特派不冲突", () => {
  const s = table("B", "B"),
    c = s.players[1].exclusiveCompany!;
  expect(s.players.map((v) => v.enterprise[c])).toEqual([0, 2, 0]);
  expect(s.players[2].persistent[0].roleId).toBe("cannott");
  expect(projectView(s, "a").players[2].persistent[0].sourceLabel).toBe(
    "历法角色",
  );
  expect(counts(s)).toEqual([0, 0, 0]);
  expect(s.players[2].wallet.score).toBeGreaterThan(0);
});
it("联盟革新和珠璧联合允许合作方在触发时借用，奖励归企业家", () => {
  let s = table();
  const c = s.players[1].exclusiveCompany!;
  add(s, 1, 5, "B");
  add(s, 1, 7, "A");
  s.players[0].partnership = true;
  s = run(s, "a", "trigger", { company: c });
  expect(ids(s)).toContain(c + ":1");
  s = pick(s, c + ":1");
  while (s.decision && s.decision.playerId === "a") s = pick(s, ids(s)[0]);
  expect(s.decision?.playerId).toBe("b");
  expect(ids(s)).toContain("rock");
});
it("源石科技转换本身要支付两颗至纯源石且保留普通主要行动", () => {
  let s = table();
  add(s, 1, 5, "A");
  s.active = 1;
  s.players[1].wallet.prime = 1;
  expect(actions(s).map((a) => a.id)).not.toContain("expert:convert-special");
  s.players[1].wallet.prime = 2;
  s = pick(act(s, "expert:convert-special"), "expert:dilemma:5:main");
  expect(s.players[1].wallet.prime).toBe(0);
  expect(s.decision?.kind).toBe("o:extra-action");
  expect(s.mainDone).toBe(false);
  expect(s.players[1].oripathy?.dilemmas.at(-1)?.used).toBe(true);
});
it("拒绝不扣费；允许后只付选定档，剩余保留，未消耗原盖牌", () => {
  let s = table();
  s.players[0].revelation!.count = 5;
  const key = "expert:guest:2";
  s = pick(act(s, key), "no");
  expect(counts(s)).toEqual([5, 0, 0]);
  s = pick(act(s, key), "yes");
  expect(ids(s)).toEqual(["3", "4"]);
  s = pick(s, "3");
  expect(ids(s)).not.toContain("hand:o-amiya:strategy");
  s = pick(s, "hand:tinman:strategy");
  expect(counts(s)).toEqual([2, 0, 3]);
  expect(s.players[0].selected).toBe("cannott");
  expect(s.players[0].revelation?.used).toBe(true);
  expect(s.players[2].revelation?.supply).toBe(8);
});
it("言语强制发动不占用主动次数，双方获得金券", () => {
  let s = table();
  add(s, 2, 3, "A");
  s.active = 2;
  s.players[0].revelation!.count = 8;
  const money = s.players[2].wallet.cash;
  s = pick(pick(act(s, "expert:dilemma:3:quick"), "a"), "4");
  s = pick(s, "hand:tinman:strategy");
  while (s.decision) s = pick(s, ids(s)[0]);
  expect(s.players[0].revelation?.used).toBeFalsy();
  expect(s.players[2].wallet.cash).toBe(money + 8);
  s.active = 0;
  expect(actions(s).map((v) => v.id)).toContain("expert:guest:2");
});
it("历法余量不足2个不发；价值收尾对每名玩家独立封顶", () => {
  let s = table("B");
  add(s, 2, 3, "B");
  s.players[0].revelation!.count = 8;
  s.players[2].revelation!.count = 4;
  s = run(s, "c", "fan:entrepreneur-ivan:skill");
  expect(s.decision).toBeNull();
  const cash = s.players.map((p) => p.wallet.cash);
  s = run(s, "c", "o:entrepreneur-cleanup");
  expect(s.players.map((p, i) => p.wallet.cash - cash[i])).toEqual([5, 0, 4]);
});
it("价值调动不混用启示和普通标记", () => {
  let s = table("B");
  add(s, 2, 3, "B");
  s.active = 2;
  s.players[2].revelation!.count = 1;
  s.players[2].persistent.push({ roleId: "dorothy", markers: 0, stash: [] });
  const stock = projectView(s, "c").players[2].availableMarkers;
  s = act(s, "expert:dilemma:3:quick");
  for (let i = 0; i < 3; i++)
    s = pick(
      s,
      s.decision!.options.find((o) => o.label.startsWith("玩家标记供应堆"))!.id,
    );
  expect(counts(s)).toEqual([0, 0, 0]);
  expect(s.players[2].persistent.at(-1)?.markers).toBe(3);
  expect(projectView(s, "c").players[2].availableMarkers).toBe(stock - 3);
});
it.each([2, 3, 4])(
  "%i 人整局及重放，启示守恒",
  (n) => {
    let s = start(n);
    const history: { id: string; command: Command }[] = [];
    const people = ["fan-ivan", "fan-emma", "fan-mizuki", "fan-caster-agent"];
    while (s.phase !== "finished") {
      if (history.length > 2500) throw Error("对局未结束 " + s.decision?.title);
      const id = s.decision?.playerId ?? s.players[s.active].id;
      const command: Command =
        s.decision?.kind === "o:entrepreneur-draft"
          ? { type: "choose", optionId: people.shift()! }
          : s.decision?.kind === "o:dilemma"
            ? {
                type: "choose",
                optionId:
                  n === 2 ? "A" : n === 3 ? "B" : s.round === 5 ? "B" : "A",
              }
            : chooseBotCommand(projectView(s, id))!;
      history.push({ id, command });
      s = applyCommand(s, id, command);
      const owner = s.players.find(
        (v) => v.oripathy?.entrepreneur === "fan-ivan",
      );
      if (
        owner &&
        counts(s).reduce((a, b) => a + b, owner.revelation!.supply!) !== 13
      )
        throw Error("启示数量错误");
    }
    let replay = start(n);
    for (const { id, command } of history)
      replay = applyCommand(replay, id, command);
    expect(replay).toEqual(s);
    expect(scoreGame(replay)).toHaveLength(n);
  },
  90000,
);

it("真实与尊严两种额外盖牌分别限制技能，使用持续牌不会同时进弃牌区", () => {
  let s = table();
  s.first = s.active = 2;
  const p = s.players[2];
  add(s, 2, 7, "A");
  p.hand.push("dorothy");
  p.revelation!.count = 3;
  s = pick(act(s, "expert:dilemma:7:quick"), "dorothy");
  const roles = actions(s).map((a) => a.id);
  expect(roles).not.toContain("role:flow:cannott:strategy-tactic");
  expect(roles).toContain("role:flow:dorothy:strategy-tactic");
  expect(projectView(s, "a").players[2].coveredFlows).toEqual([]);
  s = act(s, "role:flow:dorothy:tactic");
  while (s.decision) s = pick(s, ids(s)[0]);
  expect(s.players[2].persistent.some((v) => v.roleId === "dorothy")).toBe(
    true,
  );
  expect(s.players[2].discard).not.toContain("dorothy");
});
it("规则 · 归还自己启示，从弃牌区单独发动，保留原盖牌", () => {
  let s = table("B");
  s.active = 2;
  add(s, 2, 5, "A");
  s.players[2].hand = s.players[2].hand.filter((r) => r !== "mountain");
  s.players[2].discard.push("mountain");
  s.players[2].revelation!.count = 3;
  const original = s.players[2].selected;
  s = pick(
    pick(act(s, "expert:dilemma:5:main"), "3"),
    "discard:mountain:strategy",
  );
  while (s.decision) s = pick(s, ids(s)[0]);
  expect(s.players[2].selected).toBe(original);
  expect(s.players[2].discard.filter((r) => r === "mountain")).toHaveLength(1);
  expect(counts(s)).toEqual([2, 0, 0]);
  expect(s.mainDone).toBe(true);
});
it("意义 · 多人支付后，留场角色重做入场并遵守标记上限", () => {
  let s = table("B");
  s.active = 2;
  add(s, 2, 5, "B");
  s.players[2].persistent.push({ roleId: "dorothy", markers: 2, stash: [] });
  s.players[0].revelation!.count = 2;
  s.players[1].revelation!.count = 2;
  s = pick(pick(act(s, "expert:dilemma:5:main"), "4"), "field:dorothy:tactic");
  while (s.decision?.kind !== "persistent-markers") s = pick(s, ids(s)[0]);
  expect(ids(s)).toEqual(["0", "1", "2"]);
  s = pick(s, "2");
  expect(
    s.players[2].persistent
      .filter((v) => v.roleId === "dorothy")
      .map((v) => v.markers),
  ).toEqual([4]);
  expect(s.players[2].discard).not.toContain("dorothy");
  expect(counts(s)).toEqual([2, 0, 4]);
});
it("尊严按各对手独立计分，在光明中行集齐13启示得5分", () => {
  const s = table();
  add(s, 2, 7, "A");
  s.players[0].revelation!.count = 5;
  s.players[1].revelation!.count = 8;
  expect(
    scoreGame(s).map((v) => v.expert?.["尊严 · 启示"] ?? v.expert?.["尊严"]),
  ).toEqual([1, 2, 8]);
  s.players[2].oripathy!.dilemmas.at(-1)!.side = "B";
  s.players.forEach((p, i) => (p.revelation!.count = i === 2 ? 13 : 0));
  expect(scoreGame(s)[2].expert?.["在光明中行"]).toBe(5);
});
it("在光明中行 · 展示仅本人和教宗可读，下一次特殊行动不占主要行动", () => {
  let s = table();
  s.active = 2;
  add(s, 2, 5, "A");
  add(s, 2, 7, "B");
  s = run(s, "c", "fan:entrepreneur-ivan:show", { actor: "a" });
  s = pick(s, "tinman");
  const seen = (id: string) =>
    projectView(s, id).log.some((l) => l.text.includes("向教宗展示 锡人"));
  expect([seen("a"), seen("b"), seen("c")]).toEqual([true, false, true]);
  expect(
    pick(structuredClone(s), "keep").players[0].persistent[0],
  ).toMatchObject({ sourceLabel: "在光明中行", sourceShort: "光明" });
  const scores = s.players.map((p) => p.wallet.score);
  s = pick(s, "point");
  // The point goes to Ivan (the Pope), not to the player who showed the card.
  expect(s.players.map((p) => p.wallet.score)).toEqual([
    scores[0],
    scores[1],
    scores[2] + 1,
  ]);
  s.players[2].revelation!.count = 9;
  s = act(s, "expert:dilemma:7:quick");
  expect(counts(s)[2]).toBe(4);
  const old = applyCommand(s, "c", {
    type: "ability",
    action: "convert-special",
  });
  expect(old.decision?.kind).toBe("convert-special");
  expect(pick(old, "expert:dilemma:5:main").decision?.kind).toBe("fan-sermon");
  s = act(s, "quick-special:expert:dilemma:5:main");
  expect(s.decision?.kind).toBe("fan-sermon");
  expect(s.mainDone).toBe(false);
  expect(s.players[2].revelation?.quick).toBeFalsy();
});
it("光明转换「意义」只算对手的启示，自己的不算", () => {
  const quick = "quick-special:expert:dilemma:5:main";
  let s = table();
  s.active = 2;
  add(s, 2, 5, "B");
  add(s, 2, 7, "B");
  s.players[0].revelation!.count = 1;
  s.players[1].revelation!.count = 1;
  s.players[2].revelation!.count = 9;
  s = act(s, "expert:dilemma:7:quick");
  expect(counts(s)).toEqual([1, 1, 4]);
  expect(actions(s).map((a) => a.id)).not.toContain(quick);
  expect(actions({ ...s, legacyFan: true }).map((a) => a.id)).toContain(quick);
  s.players[0].revelation!.count = 2;
  expect(actions(s).map((a) => a.id)).toContain(quick);
  expect(act(s, quick).decision?.kind).toBe("fan-sermon");
});
it("光明直接列出可用的样式和企业家特殊行动，共用一次转换", () => {
  let s = table();
  s.active = 2;
  add(s, 2, 5, "A");
  add(s, 2, 7, "B");
  const p = s.players[2];
  p.revelation!.count = 9;
  p.claims = ["military", "military", "relay", "mobilize", "composite"].map(
    (patternId) => ({
      patternId,
      uses: patternId === "composite" ? 0 : -1,
      cooldown: patternId === "mobilize" ? 1 : 0,
    }),
  );
  s = act(s, "expert:dilemma:7:quick");
  const list = actions(s);
  expect(
    list
      .filter((a) => a.quickBadge === "光明" && a.group === "quick")
      .map((a) => a.id)
      .sort(),
  ).toEqual(["quick-special:expert:dilemma:5:main", "quick-special:military"]);
  expect(
    list.some((a) =>
      [
        "expert:convert-special",
        "special:military",
        "expert:dilemma:5:main",
      ].includes(a.id),
    ),
  ).toBe(false);
  expect(() =>
    applyCommand(s, "c", {
      type: "ability",
      action: "convert-special",
      optionId: "mobilize",
    }),
  ).toThrow();
  const quick = list.find((a) => a.id === "quick-special:military")!.command;
  s = applyCommand(s, "c", quick);
  expect(s.players[2].claims[0].cooldown).toBe(1);
  expect(s.players[2].revelation!.quick).toBeFalsy();
  expect(counts(s)[2]).toBe(4);
  while (s.decision) s = pick(s, ids(s)[0]);
  expect(s.mainDone).toBe(false);
  expect(actions(s).find((a) => a.id === "expert:dilemma:5:main")?.group).toBe(
    "main",
  );
  expect(() => applyCommand(s, "c", quick)).toThrow();
});
it("第三、七回合合作标记不重复，收尾分别选择", () => {
  let s = table();
  add(s, 1, 3, "B");
  add(s, 1, 7, "A");
  s = pick(run(s, "b", "fan:entrepreneur-emma:grant"), "a");
  s = run(s, "b", "fan:entrepreneur-emma:grant", { other: true });
  expect(ids(s)).toEqual(["c"]);
  s = pick(s, "c");
  s.players.forEach((v) => (v.wallet.iron = 3));
  s = run(s, "b", "o:entrepreneur-cleanup");
  for (const actor of ["b", "a", "c"]) {
    expect(s.decision?.playerId).toBe(actor);
    s = pick(s, actor === "a" ? "skip" : "accept");
  }
  expect(s.players.map((p) => p.wallet.iron)).toEqual([3, 0, 0]);
});
it("产业集群 · 核心计分但不产资源，专属降级后能再次升级", () => {
  let s = table();
  add(s, 1, 7, "B");
  s.active = 1;
  const p = s.players[1],
    c = p.exclusiveCompany!;
  const n = scoreGame(s)[1].expert?.["产业集群"];
  expect(n).toBeGreaterThan(0);
  s = act(s, "expert:dilemma:7:main");
  expect(s.players[1].enterprise[c]).toBe(0);
  expect(s.players[1].wallet).toEqual(p.wallet);
  s = run(s, "b", "upgrade-at", { company: c });
  expect(s.players[1].enterprise[c]).toBe(1);
});
