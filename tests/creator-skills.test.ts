import { afterEach, describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import type { Block } from "../packages/rules/src/mods/blocks.ts";
import { EXAMPLES } from "../packages/rules/src/mods/examples.ts";
import {
  packTrouble,
  type ActionDef,
  type ExpertDef,
  type ModuleDef,
} from "../packages/rules/src/mods/compile.ts";
import { inspect } from "../packages/rules/src/mods/pack.ts";
import { registerPack } from "../packages/rules/src/mods/register.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import {
  asking,
  forChecking,
  landing,
  paysBlindly,
  paysUnasked,
} from "../apps/web/src/creator/block-edit.ts";
import {
  settledAt,
  sideBlocks,
  type SideOf,
} from "../apps/web/src/creator/dilemma.ts";
import { cardAt, tabAt } from "../apps/web/src/creator/hand.ts";
import { withSigns } from "../apps/web/src/creator/face/rich.ts";
import { at, emptyPack, newCard, put } from "../apps/web/src/creator/model.ts";
import {
  follows,
  insertWords,
  linksOf,
  PHRASES,
  readText,
  sameBlocks,
  TERMS,
  write,
} from "../apps/web/src/creator/read-text.ts";
import {
  addSkill,
  dropSkill,
  moveSkill,
  pasteSkill,
  restamp,
  retype,
  skillsOf,
  takeSkill,
  type SkillType,
} from "../apps/web/src/creator/skills.ts";

const trouble: string[] = [];
const note = (_: string, text: string) => void trouble.push(text);
packTrouble.add(note);
afterEach(() => expect(trouble.splice(0)).toEqual([]));

const A1 = { round: 1, half: "a" as const };
const blocks = (text: string, opts = {}) => {
  const { blocks, unread } = readText(text, opts);
  expect(unread).toEqual([]);
  return blocks;
};

describe("牌面文字读成积木", () => {
  it("常见的说法", () => {
    expect(blocks("立刻放置一个影响力")).toEqual([{ do: "place" }]);
    expect(blocks("获得 5 金券，移除两个影响力；获得1分。")).toEqual([
      { do: "gain", res: { cash: 5 } },
      { do: "remove", count: 2 },
      { do: "gain", res: { score: 1 } },
    ]);
    expect(blocks("所有对手获得 2 金券")).toEqual([
      { do: "gain", res: { cash: 2 }, who: "others" },
    ]);
    expect(blocks("如果有至少 3 金券，获得 1 分")).toEqual([
      {
        do: "if",
        if: "me.cash >= 3",
        then: [{ do: "gain", res: { score: 1 } }],
      },
    ]);
    expect(blocks("可以支付 3 金券，放置 1 个影响力")[0]).toMatchObject({
      do: "choose",
      options: [
        {
          when: "me.cash >= 3",
          then: [{ do: "pay", res: { cash: 3 } }, { do: "place" }],
        },
        { idle: true },
      ],
    });
    expect(blocks("获得 3 金券或放置 1 个影响力")[0].options).toHaveLength(2);
    expect(blocks("放置或移除一次影响力")).toEqual([{ do: "placeOrRemove" }]);
    expect(blocks("获得 3 金券；持续", { tactic: true })).toEqual([
      { do: "gain", res: { cash: 3 } },
      { do: "stay", marks: 0 },
    ]);
  });
  it("没读懂的整句留下，不猜一半", () => {
    for (const text of [
      "获得 5",
      "支付 4 金券，替换两名不同对手各一个影响力",
      "获得5金券放置1个影响力",
      "若你这次放置的位置有对手的影响力，获得 1 分",
      "每次建设获得 2 金券，每提升一级获得 1 金券",
    ])
      expect(readText(text)).toEqual({
        blocks: [],
        unread: [text],
        names: [],
        skills: [],
      });
  });
  it("和示例卡里手写的积木对得上", () => {
    // Longer effects are built of other blocks; these say it in the same.
    const plain = (v: unknown): unknown =>
      JSON.parse(JSON.stringify(v, (k, x) => (k === "source" ? undefined : x)));
    const cards = Object.values(EXAMPLES).flatMap(
      (p: any) => p.cards ?? [p],
    ) as ModuleDef[];
    let same = 0;
    for (const card of cards)
      for (const r of card.roles ?? [])
        for (const [text, effect, tactic] of [
          [r.strategyText, r.strategy, false],
          [r.tacticText, r.tactic, true],
        ] as const) {
          const found = readText(text, { tactic, once: !tactic });
          if (found.unread.length || !Array.isArray(effect)) continue;
          if (sameBlocks(plain(effect), found.blocks)) same++;
        }
    expect(same).toBeGreaterThan(8);
  });
});

describe("文字带着效果走", () => {
  const card = () => newCard(emptyPack(), "entrepreneur");
  const path = "expert.dilemmas.0.a";
  it("新卡一写就换掉起始的效果，改过积木就不再动", () => {
    let def = write(card(), path, "立刻放置一个影响力");
    expect(sideBlocks(def, A1)).toEqual([{ do: "place" }]);
    def = write(def, path, "立刻放置两个影响力");
    expect(sideBlocks(def, A1)).toEqual([{ do: "place", count: 2 }]);
    // Half a sentence on the way does not break the link.
    def = write(def, path, "立刻放置两个影");
    expect(sideBlocks(def, A1)).toEqual([]);
    def = write(def, path, "获得 1 分");
    expect(sideBlocks(def, A1)).toEqual([{ do: "gain", res: { score: 1 } }]);
    const own = put(def, "expert.on.dilemma.0.then.0.res.score", 4);
    const next = write(own, path, "获得 2 分");
    expect(at(next, path)).toBe("获得 2 分");
    expect(sideBlocks(next, A1)).toEqual([{ do: "gain", res: { score: 4 } }]);
    expect(follows(next, linksOf(next, path, "获得 2 分")[0])).toBe(false);
  });
  it("别的面写了也不影响这一面", () => {
    const def = write(card(), "expert.dilemmas.2.b", "获得 2 异铁");
    expect(sideBlocks(def, { round: 5, half: "b" })).toEqual([
      { do: "gain", res: { iron: 2 } },
    ]);
    expect(sideBlocks(def, A1)).toEqual([{ do: "gain", res: { cash: 5 } }]);
  });
  it("计谋用完以后的设置留着，官方效果不动", () => {
    let def = newCard(emptyPack(), "role");
    def = put(def, "roles.0.tactic", [{ do: "place" }, { do: "retire" }]);
    def = write(def, "roles.0.tacticText", "获得 3 金券");
    expect(def.roles![0].tactic).toEqual([
      { do: "gain", res: { cash: 3 } },
      { do: "retire" },
    ]);
    def = put(def, "roles.0.strategy", "original");
    def = write(def, "roles.0.strategyText", "获得 9 金券");
    expect(def.roles![0].strategy).toBe("original");
  });
  it("企业按级分开读", () => {
    let def = newCard(emptyPack(), "company");
    def = write(
      def,
      "company.text",
      "1 级：获得 4 金券。\n2 级升级奖励：获得 1 分。\n3 级：放置 1 个影响力。",
    );
    expect(def.company!.effects).toEqual({
      "1": [{ do: "gain", res: { cash: 4 } }],
      "3": [{ do: "place" }],
    });
    def = write(def, "company.text", "1 级：获得 4 金券。");
    expect(def.company!.effects).toEqual({
      "1": [{ do: "gain", res: { cash: 4 } }],
    });
  });
});

describe("一面有几个技能", () => {
  it("换类型时积木跟着走，回合和面自己绑好", () => {
    let def = newCard(emptyPack(), "entrepreneur");
    let tab = "side.1.a";
    const types: SkillType[] = [
      "quick",
      "varies",
      "once",
      "main",
      "on.cleanup",
      "on.built",
      "now",
    ];
    for (const type of types) {
      const skill = skillsOf(def, A1).find((v) => v.tab === tab)!;
      ({ def, tab } = retype(def, A1, skill, type));
      const now = skillsOf(def, A1).find((v) => v.tab === tab)!;
      expect(now.type).toBe(type);
      expect(type === "now" ? sideBlocks(def, A1) : at(def, tab)).toEqual([
        { do: "gain", res: { cash: 5 } },
      ]);
      expect(cardAt(def, tab)).toBe("dilemma.1");
      expect(
        inspect(forChecking({ ...emptyPack(), cards: [def] })).filter((p) =>
          /expert\.(on|actions|scores)/.test(p.at),
        ),
      ).toEqual([]);
    }
    expect(def.expert!.actions).toBeUndefined();
    expect(Object.keys(def.expert!.on!)).toEqual(["dilemma"]);
  });
  it("第二个按钮各算各的次数，删掉只删自己", () => {
    let def = newCard(emptyPack(), "entrepreneur");
    let tab = "";
    ({ def } = addSkill(def, A1, "quick", [{ do: "place" }]));
    ({ def, tab } = addSkill(def, A1, "on.cleanup", [{ do: "place" }]));
    ({ def } = addSkill(def, A1, "main", [{ do: "remove" }]));
    ({ def } = addSkill(def, A1, "score"));
    // 两个都印标识：第一个用这一面的，第二个自己带一个
    expect(def.expert!.actions!.map((a) => [!!a.own, !!a.stamp])).toEqual([
      [false, false],
      [true, true],
    ]);
    expect(def.expert!.dilemmas[0].marked).toEqual(["A"]);
    expect(skillsOf(def, A1)).toHaveLength(5);
    expect(skillsOf(def, { round: 1, half: "b" })).toHaveLength(1);
    expect(tabAt(def, `${tab}.0.count`)).toBe(tab);
    expect(settledAt(def, `${tab}.0`)).toContain("side(1) == 'A'");
    const lasting = skillsOf(def, A1).find((v) => v.tab === tab)!;
    def = dropSkill(def, A1, lasting);
    expect(def.expert!.on!.cleanup).toBeUndefined();
    expect(skillsOf(def, A1)).toHaveLength(4);
  });
  it("牌上的「未使用 / 已使用」跟着技能走", () => {
    let def = newCard(emptyPack(), "entrepreneur");
    const marks = (round = 0) => def.expert!.dilemmas[round].marked;
    const stamp = (i: number, on: boolean) => {
      const { own: _o, stamp: _s, ...rest } = def.expert!.actions![i];
      def = restamp(
        def,
        put(def, `expert.actions.${i}`, on ? rest : { ...rest, own: true }),
      );
    };
    ({ def } = addSkill(def, A1, "quick", [{ do: "place" }]));
    ({ def } = addSkill(def, A1, "main", [{ do: "remove" }]));
    expect(marks()).toEqual(["A"]);
    // 第一个不占了，第二个就用这一面的标识；两个都不占，牌上就不印
    stamp(0, false);
    expect(marks()).toEqual(["A"]);
    expect(def.expert!.actions![1]).not.toHaveProperty("stamp");
    stamp(1, false);
    expect(marks()).toBeUndefined();
    stamp(1, true);
    expect(marks()).toEqual(["A"]);
    // 印着的那个搬到别的面，印记跟过去
    const second = skillsOf(def, A1).find((v) => v.type === "main")!;
    ({ def } = moveSkill(def, A1, second, { round: 3, half: "b" }));
    expect([marks(), marks(1)]).toEqual([undefined, ["B"]]);
    def = dropSkill(
      def,
      { round: 3, half: "b" },
      skillsOf(def, { round: 3, half: "b" })[1],
    );
    expect(marks(1)).toBeUndefined();
    // 没有按钮技能、作者自己印上的，加减别的技能都不动它
    def = put(def, "expert.dilemmas.3.marked", ["B"]);
    ({ def } = addSkill(def, { round: 7, half: "b" }, "on.cleanup"));
    expect(marks(3)).toEqual(["B"]);
  });
  it("复制和搬动：没有标识的还是没有，有标识的在哪一面都各算各的", () => {
    const B3: SideOf = { round: 3, half: "b" };
    let def = newCard(emptyPack(), "entrepreneur");
    ({ def } = addSkill(def, A1, "quick", [{ do: "place" }]));
    ({ def } = addSkill(def, A1, "main", [{ do: "remove" }]));
    const act = (type: string) =>
      skillsOf(def, A1).find((v) => v.type === type)!;
    const paste = (type: string, to: SideOf) =>
      pasteSkill(
        def,
        to,
        takeSkill(def, A1, act(type)),
      ).def.expert!.actions!.at(-1)!;
    expect(paste("main", A1)).toMatchObject({ own: true, stamp: true });
    expect(paste("main", B3)).not.toHaveProperty("own");
    const { stamp: _, ...bare } = def.expert!.actions![1];
    def = put(def, "expert.actions.1", bare);
    for (const to of [A1, B3]) {
      expect(paste("main", to)).toMatchObject({ own: true });
      expect(paste("main", to)).not.toHaveProperty("stamp");
    }
    const moved = moveSkill(def, A1, act("main"), B3).def;
    expect(moved.expert!.actions![1]).toMatchObject({ uses: 3, own: true });
    expect(moved.expert!.dilemmas[1].marked).toBeUndefined();
  });
  it("补贴改一处就成了能改的付法；换面、复制、删除都跟着", () => {
    const B7: SideOf = { round: 7, half: "b" };
    let def = newCard(emptyPack(), "entrepreneur");
    def = put(def, "expert.subsidy", "side(1) == 'A' && (round >= 3)");
    const old = skillsOf(def, A1).find((v) => v.type === "rule.subsidy")!;
    let tab = "";
    ({ def, tab } = retype(def, A1, old, "swap"));
    expect(def.expert!.subsidy).toBeUndefined();
    expect(def.expert!.swaps).toEqual([
      {
        pay: { cash: 1 },
        for: { basic: 1 },
        when: "side(1) == 'A' && (round >= 3)",
      },
    ]);
    expect(tab).toBe("expert.swaps.0.do");
    expect(tabAt(def, "expert.swaps.0.pay")).toBe(tab);
    def = put(def, tab, [{ do: "place" }]);
    const own = skillsOf(def, A1).find((v) => v.type === "swap")!;
    const copied = pasteSkill(def, B7, takeSkill(def, A1, own)).def;
    expect(copied.expert!.swaps![1]).toEqual({
      ...def.expert!.swaps![0],
      when: "side(7) == 'B' && (round >= 3)",
    });
    const moved = moveSkill(def, A1, own, undefined).def;
    expect(moved.expert!.swaps![0].when).toBe("round >= 3");
    expect(skillsOf(moved).map((v) => v.type)).toEqual(["swap"]);
    expect(dropSkill(def, A1, own).expert!.swaps).toBeUndefined();
  });
  it("企业家牌上的技能：换时机、变按钮，搬到一面再搬回来", () => {
    let def = newCard(emptyPack(), "entrepreneur");
    let tab = "";
    const place = [{ do: "place" }];
    ({ def, tab } = addSkill(def, undefined, "on.companies", place));
    expect(tab).toBe("expert.on.companies");
    const now = () => skillsOf(def).find((v) => v.tab === tab)!;
    for (const type of ["on.cleanup", "quick", "once", "on.flip"] as const) {
      ({ def, tab } = retype(def, undefined, now(), type));
      expect(now().type).toBe(type);
      expect(at(def, tab)).toEqual(place);
      expect(cardAt(def, tab)).toBe("expert");
      expect(tabAt(def, tab)).toBe(tab);
    }
    expect(def.expert!.actions).toBeUndefined();
    ({ def, tab } = retype(def, undefined, now(), "on.cleanup"));
    ({ def, tab } = moveSkill(def, undefined, now(), A1));
    expect(at(def, "expert.on.cleanup.0.if")).toBe("side(1) == 'A'");
    expect(skillsOf(def)).toEqual([]);
    // One of the side stays while the entrepreneur's own moves on.
    ({ def, tab } = addSkill(def, undefined, "on.cleanup", [{ do: "remove" }]));
    ({ def, tab } = retype(def, undefined, now(), "on.round"));
    expect(at(def, tab)).toEqual([{ do: "remove" }]);
    const lasting = skillsOf(def, A1)[1];
    expect(lasting.type).toBe("on.cleanup");
    ({ def, tab } = moveSkill(def, A1, lasting, undefined));
    expect(at(def, tab)).toEqual(place);
    expect(skillsOf(def).map((v) => v.type)).toEqual([
      "on.round",
      "on.cleanup",
    ]);

    ({ def, tab } = addSkill(def, undefined, "main", place));
    ({ def, tab } = moveSkill(def, undefined, now(), A1));
    expect(at(def, "expert.actions.0")).toMatchObject({ uses: 1, side: "A" });
    expect(def.expert!.dilemmas[0].marked).toEqual(["A"]);
    ({ def, tab } = addSkill(def, undefined, "score"));
    def = put(def, `${tab}.when`, "me.cash > 3 || me.ore > 1");
    ({ def, tab } = moveSkill(def, undefined, now(), A1));
    const score = skillsOf(def, A1).find((v) => v.type === "score")!;
    ({ def, tab } = moveSkill(def, A1, score, undefined));
    expect(at(def, `${tab}.when`)).toBe("me.cash > 3 || me.ore > 1");
  });
  it("「快速行动：」开头的句子单独是一个技能", () => {
    const found = readText(
      "获得 3 金券。快速行动：支付 2 金券，放置 1 个影响力。每次收尾获得 1 分",
      { sided: true },
    );
    expect(found.unread).toEqual([]);
    expect(found.blocks).toEqual([{ do: "gain", res: { cash: 3 } }]);
    expect(found.skills.map((v) => v.type)).toEqual(["quick", "on.cleanup"]);
    expect(found.skills[0].blocks).toHaveLength(2);
  });
});

/** A table where the first to act chose side A of round 1 of a new card. */
function table(expert: Partial<ExpertDef>) {
  const card = newCard(emptyPack(), "entrepreneur");
  const def: ModuleDef = {
    ...card,
    id: "tester",
    expert: {
      ...card.expert!,
      id: "tester",
      name: "测试员",
      image: "/assets/oripathy/1403.webp",
      dilemmas: card.expert!.dilemmas.map((d) => ({
        ...d,
        image: "/assets/oripathy/1381.webp",
        marked: ["A"],
      })) as ExpertDef["dilemmas"],
      on: {},
      ...expert,
    },
  };
  const pack = { ...emptyPack(), name: "技能", cards: [def] };
  expect(inspect(pack)).toEqual([]);
  const hash = registerPack(pack);
  const SEATS = ["a", "b", "c"].map((id) => ({ id, name: id }));
  let g = createGame(SEATS, { seed: 5, oripathy: true, expert: true });
  while (g.phase !== "actions" || g.decision || g.queue.length) {
    const id = g.players.find((p) => getLegalActions(g, p.id).length)!.id;
    g = applyCommand(g, id, chooseBotCommand(projectView(g, id))!);
  }
  g = structuredClone(g);
  const me = g.players[g.active];
  me.oripathy!.entrepreneur = `fan-m${hash}-tester`;
  me.oripathy!.dilemmas = [{ round: 1, side: "A", marker: true, used: false }];
  Object.assign(me.wallet, { rock: 9, ore: 9, iron: 9, prime: 3, cash: 9 });
  return { g, me: me.id };
}
const button = (g: GameState, id: string, label: string) =>
  getLegalActions(g, id).find((a) => a.label === label);
const use = (g: GameState, id: string, label: string) =>
  applyCommand(g, id, button(g, id, label)!.command);
const action = (id: string, more: Partial<ActionDef> = {}): ActionDef => ({
  id,
  label: id,
  timing: "quick",
  uses: 1,
  side: "A",
  do: [{ do: "gain", res: { rock: 1 } }],
  ...more,
});
/** The same table a round later. */
const later = (g: GameState) => {
  const next = structuredClone(g);
  next.round++;
  next.players.forEach((p) =>
    p.oripathy!.dilemmas.forEach((d) => (d.used = false)),
  );
  return next;
};

describe("技能类型在牌局里", () => {
  it("按条件变化：满足时换一种行动", () => {
    const { g, me } = table({
      actions: [
        action("turning", {
          timing: "main",
          turns: [
            { when: "me.cash >= 20", timing: "free" },
            { when: "me.cash >= 10", timing: "quick" },
          ],
        }),
      ],
    });
    const at = (cash: number) => {
      const s = structuredClone(g);
      s.players.find((p) => p.id === me)!.wallet.cash = cash;
      return s;
    };
    expect(button(at(9), me, "turning")!.group).toBe("main");
    expect(button(at(10), me, "turning")!.group).toBe("quick");
    expect(button(at(20), me, "turning")!.group).toBe("free");
    // It takes the turn's main action only while it is one.
    const done = (s: GameState) => s.mainDone || s.players[s.active].id !== me;
    expect(done(use(at(9), me, "turning"))).toBe(true);
    expect(done(use(at(10), me, "turning"))).toBe(false);
  });
  it("整局一次：以后的回合也不再出现", () => {
    const { g, me } = table({
      actions: [action("single", { once: true }), action("other")],
    });
    const used = later(use(g, me, "single"));
    expect(button(used, me, "single")).toBeUndefined();
    expect(button(used, me, "other")).toBeTruthy();
  });
  it("同一面的两个技能各算各的次数，每回合各一次", () => {
    const { g, me } = table({
      actions: [action("one"), action("two", { own: true })],
    });
    const first = use(g, me, "one");
    expect(button(first, me, "one")).toBeUndefined();
    const second = use(first, me, "two");
    expect(button(second, me, "two")).toBeUndefined();
    const next = later(second);
    expect(button(next, me, "one")).toBeTruthy();
    expect(button(next, me, "two")).toBeTruthy();
    // The other way round neither takes the marker of the other.
    expect(button(use(g, me, "two"), me, "one")).toBeTruthy();
  });
  it("另一面的技能不出现", () => {
    const { g, me } = table({
      actions: [action("mine"), action("theirs", { side: "B", own: true })],
    });
    expect(button(g, me, "mine")).toBeTruthy();
    expect(button(g, me, "theirs")).toBeUndefined();
  });
  it("写错的变化会被指出来", () => {
    const card = newCard(emptyPack(), "entrepreneur");
    const bad = put(card, "expert.actions", [
      action("x", { turns: [{ when: "", timing: "never" as "main" }] }),
    ]);
    const found = inspect({ ...emptyPack(), cards: [bad] })
      .map((p) => p.at)
      .filter((v) => v.includes("turns"));
    expect(found).toEqual([
      "cards.0.expert.actions.0.turns.0.timing",
      "cards.0.expert.actions.0.turns.0.when",
    ]);
  });
});

describe("把积木拖到另一块上", () => {
  const root = {
    list: [
      { do: "place" },
      { do: "if", if: "true", then: [{ do: "gain" }], else: [] },
      {
        do: "choose",
        options: [
          { label: "一", then: [{ do: "gain" }] },
          { label: "不做", idle: true, then: [] },
        ],
      },
      {
        do: "choose",
        options: [
          { label: "一", then: [] },
          { label: "二", then: [] },
        ],
      },
      { do: "together", options: [] },
    ],
  };
  const drop = (from: string, over: string) =>
    landing(root, [`list.${from}`], `list.${over}`);
  it("能装的放到里面最后", () => {
    expect(drop("0", "1")).toMatchObject({ list: "list.1.then", index: 1 });
    expect(drop("0", "1.else")).toMatchObject({
      list: "list.1.else",
      index: 0,
    });
    expect(drop("0", "2")).toMatchObject({ list: "list.2.options.0.then" });
    expect(drop("0", "3.options.1")).toMatchObject({
      list: "list.3.options.1.then",
      index: 0,
    });
  });
  it("不能装的说明原因", () => {
    expect(drop("1", "0")).toMatchObject({
      why: expect.stringContaining("里面不能再放积木"),
    });
    expect(drop("1", "1.then.0")).toMatchObject({
      why: "不能放进它自己里面",
    });
    expect(drop("0", "3")).toMatchObject({
      why: expect.stringContaining("几个选项"),
    });
    expect(drop("0", "2.options.1")).toMatchObject({
      why: expect.stringContaining("什么也不做"),
    });
    expect(drop("0", "4")).toMatchObject({
      why: expect.stringContaining("只收集"),
    });
    expect(drop("0", "0")).toBeNull();
  });
});

describe("付钱的说法不含糊", () => {
  const pay = { do: "pay", res: { cash: 3 } };
  const iron = { do: "gain", res: { iron: 2 } };
  const held = { do: "if", if: "me.cash >= 3", then: [pay, iron] };
  it("看得出哪里是直接付的", () => {
    const root = { list: [pay, held, { ...held, then: [iron, pay] }] };
    expect(paysBlindly(root, "list.0")).toBe(true);
    expect(paysBlindly(root, "list.1.then.0")).toBe(false);
    expect(paysUnasked(held)).toBe(true);
    expect(paysUnasked(root.list[2])).toBe(false);
  });
  it("改成让玩家选：付得起才出现，不付时做原来的否则", () => {
    expect(asking(held, "支付 3 金券")).toEqual({
      do: "choose",
      title: "是否支付 3 金券？",
      options: [
        { label: "支付 3 金券", when: "me.cash >= 3", then: [pay, iron] },
        { label: "不支付", idle: true, then: [] },
      ],
    });
    const other = asking({ ...held, else: [iron] }, "支付 3 金券");
    expect(other.options[1]).toEqual({ label: "不支付", then: [iron] });
  });
  /** Iron and cash after a skill made of these blocks. */
  const after = (blocks: Block[], cash: number) => {
    const { g, me } = table({ actions: [action("try", { do: blocks })] });
    const own = (s: GameState) => s.players.find((p) => p.id === me)!.wallet;
    Object.assign(own(g), { cash, iron: 0, rock: 0 });
    const next = own(use(g, me, "try"));
    return [next.cash, next.iron, next.rock];
  };
  it("界面上说的和牌局里一样", () => {
    const rock = { do: "gain", res: { rock: 1 } };
    // Enough: paid at once. Not enough: only this block is skipped.
    expect(after([held, rock], 5)).toEqual([2, 2, 1]);
    expect(after([held, rock], 2)).toEqual([2, 0, 1]);
    // 「不满足就结束整个效果」, and a payment nothing looks after.
    expect(after([{ ...held, else: [{ do: "stop" }] }, rock], 2)).toEqual([
      2, 0, 0,
    ]);
    expect(after([pay, iron, rock], 2)).toEqual([2, 0, 0]);
  });
});

describe("文字框上的常用行动", () => {
  const all = PHRASES.flatMap((g) => g.items);
  it.each(all)("「%s」写进去的话都读得懂", (_, words) => {
    const { blocks, unread } = readText(words);
    expect(unread).toEqual([]);
    expect(blocks.length).toBeGreaterThan(0);
  });
  const CLEAR = "选择一个资源点，移除该资源点和相邻航道的所有影响力";
  it.each([
    ["在航道放置 2 个影响力", [{ do: "place", count: 2, at: "roads" }]],
    [
      "移除资源点上的 1 个对手的影响力",
      [{ do: "remove", whose: "opponent", at: "nodes" }],
    ],
    [
      "在你的移动城市所在资源点放置 2 个影响力",
      [{ do: "place", count: 2, at: "[me.city]" }],
    ],
  ])("地图上的位置也读得懂：%s", (text, made) =>
    expect(blocks(text)).toEqual(made),
  );
  it("说到两种不同的地方，或者同一处放几个，就不乱猜", () => {
    for (const text of [
      "选择一个资源点，移除该航道的所有影响力",
      "在一条航道放置 2 个影响力",
      "选择一个区块，移除该区块和相邻航道的所有影响力",
    ])
      expect(readText(text)).toMatchObject({ blocks: [], unread: [text] });
  });
  it.each([
    [CLEAR, true, "any"],
    ["移除一条航道的所有影响力", false, "any"],
    ["选择 1 条航道移除其上所有影响力", false, "any"],
    ["选择一个区块，移除该区块的全部影响力", false, "any"],
    ["选择一个资源点，移除其和相邻航道上的所有对手的影响力", true, "mine"],
  ])("选一处清空：%s", (text, beside, whose) => {
    const { g, me } = table({
      actions: [action("clear", { do: blocks(text) })],
    });
    const rival = g.players.find((p) => p.id !== me)!.id;
    for (const site of Object.values(g.sites)) site.slots.fill(null);
    const { nodes, roads } = g.board;
    const node = nodes.find((n) => roads.some((r) => r.nodes.includes(n.id)))!;
    const near = roads.filter((r) => r.nodes.includes(node.id));
    const far = roads.find(
      (r) => !r.nodes.includes(node.id) && r.region !== node.region,
    )!;
    const put = (id: string, who: string) => (g.sites[id].slots[0] = who);
    put(node.id, rival);
    near.forEach((r, i) => put(r.id, i ? rival : me));
    put(far.id, rival);
    let s = use(g, me, "clear");
    const pick = text.includes("区块")
      ? node.region
      : text.includes("航道") && !text.includes("资源点")
        ? near[0].id
        : node.id;
    const chosen = s.decision!.options.find((o) =>
      o.label.startsWith(`${pick}：`),
    )!;
    s = applyCommand(s, me, {
      type: "choose",
      optionId: chosen.id,
    } as never);
    // Whose influence it was may be asked where the marker goes.
    while (s.decision?.kind === "o:removed-marker")
      s = applyCommand(s, s.decision.playerId, {
        type: "choose",
        optionId: "supply",
      } as never);
    const left = (id: string) => s.sites[id].slots.filter(Boolean);
    expect(left(far.id)).toEqual([rival]);
    if (pick === node.id) expect(left(node.id)).toEqual([]);
    if (beside)
      near.forEach((r, i) =>
        expect(left(r.id)).toEqual(!i && whose === "mine" ? [me] : []),
      );
    if (pick === near[0].id) {
      expect(left(near[0].id)).toEqual([]);
      expect(left(node.id)).toEqual([rival]);
    }
  });
  it("词语照原样写进句子里，不加逗号", () => {
    const def = ship("选择一个，移除其所有影响力");
    const next = insertWords(
      def,
      "facilities.0.text",
      "资源点",
      4,
      4,
      undefined,
      true,
    );
    expect(next.text).toBe("选择一个资源点，移除其所有影响力");
    expect(next.def.facilities![0].entry).toEqual(blocks(next.text));
    // Every word said to be bold is, and no other.
    for (const [word, bold] of TERMS)
      expect([word, withSigns(word).includes("**")]).toEqual([word, bold]);
  });
  const facility = () => newCard(emptyPack("试"), "facility");
  const ship = (text: string, entry?: any): ModuleDef => ({
    ...facility(),
    facilities: [{ ...facility().facilities![0], text, entry }],
  });
  it("前面的名字不算效果，按钮把话接在后面，积木跟着拼好", () => {
    const def = ship("轨道轰炸，");
    const next = insertWords(def, "facilities.0.text", "移除 1 个影响力", 5, 5);
    expect(next.text).toBe("轨道轰炸，移除 1 个影响力");
    expect(next.def.facilities![0].entry).toEqual([{ do: "remove" }]);
    const more = insertWords(
      next.def,
      "facilities.0.text",
      "获得 1 分",
      99,
      99,
    );
    expect(more.text).toBe("轨道轰炸，移除 1 个影响力，获得 1 分");
    expect(more.def.facilities![0].entry).toEqual([
      { do: "remove" },
      { do: "gain", res: { score: 1 } },
    ]);
    expect(readText(more.text).names).toEqual(["轨道轰炸"]);
  });
  it("像规则的半句不会当成名字放过去", () => {
    for (const text of ["弃一张手牌，获得 1 分", "对手同意后，获得 1 分"])
      expect(readText(text)).toMatchObject({ blocks: [], unread: [text] });
  });
  it("效果改过也不会被冲掉，新的一步接在最后", () => {
    const made = [{ do: "gain", res: { cash: 9 } }];
    const next = insertWords(
      ship("放置 1 个影响力", made),
      "facilities.0.text",
      "移除 1 个影响力",
      0,
      0,
    );
    expect(next.text).toBe("移除 1 个影响力，放置 1 个影响力");
    expect(next.def.facilities![0].entry).toEqual([...made, { do: "remove" }]);
  });
});
