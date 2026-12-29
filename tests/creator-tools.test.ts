import { describe, expect, it } from "vitest";
import {
  carry,
  countInside,
  foldAll,
  forChecking,
  insertAll,
  mark,
  range,
  removeAll,
  shift,
  unwrap,
  withoutMarks,
  wrap,
} from "../apps/web/src/creator/block-edit.ts";
import {
  apart,
  comparePacks,
  summary,
} from "../apps/web/src/creator/changes.ts";
import {
  clipBlocks,
  clipCards,
  clipText,
  placeBlocks,
  placeCards,
} from "../apps/web/src/creator/clip.ts";
import {
  checkDraft,
  draftFile,
  finishDraft,
  readBrought,
} from "../apps/web/src/creator/draft-file.ts";
import {
  adopt,
  at,
  emptyPack,
  fromOfficial,
  newCard,
  put,
} from "../apps/web/src/creator/model.ts";
import { findIn, replaceIn } from "../apps/web/src/creator/search.ts";
import {
  fill,
  parseCells,
  readTable,
  removeRows,
  rowsOf,
  TABLES,
  writeCells,
} from "../apps/web/src/creator/table.ts";
import { describe as told } from "../apps/web/src/creator/words.ts";
import { EXAMPLES } from "../packages/rules/src/mods/examples.ts";
import { SCENARIO_EXAMPLES } from "../packages/rules/src/mods/examples-scenario.ts";
import type { ModuleDef } from "../packages/rules/src/mods/compile.ts";
import { originals } from "../packages/rules/src/mods/originals.ts";
import { packHash, type CardPack } from "../packages/rules/src/mods/pack.ts";

const list = (names: string) =>
  [...names].map((name) => ({ do: "log", text: name }));
const say = (v: unknown): string =>
  (v as any[]).map((b) => (b.then ? `(${say(b.then)})` : b.text)).join("");
const holder = (inside: string) => ({
  do: "if",
  if: "me.cash >= 1",
  then: list(inside),
});
const packOf = (...cards: ModuleDef[]): CardPack =>
  cards.reduce(
    (p, c) => ({ ...p, cards: [...p.cards, adopt(p, c)] }),
    emptyPack("测试"),
  );
const PICTURE = "data:image/png;base64,AAAA";
const OTHER = "data:image/png;base64,BBBB";
const SOUND = "data:audio/wav;base64,AAAA";
const TUNE = "data:audio/wav;base64,BBBB";

describe("成批改积木", () => {
  const root = { a: list("甲乙丙丁") };
  it("选一段、上下移、删掉几块", () => {
    expect(range("a.3", "a.1")).toEqual(["a.1", "a.2", "a.3"]);
    expect(range("a.3", "b.1")).toEqual(["b.1"]);
    const up = shift(root, ["a.2", "a.3"], -1);
    expect(say(up.root.a)).toBe("甲丙丁乙");
    expect(up.paths).toEqual(["a.1", "a.2"]);
    expect(say(shift(root, ["a.0"], 1).root.a)).toBe("乙甲丙丁");
    expect(say(shift(root, ["a.0"], -1).root.a)).toBe("甲乙丙丁");
    // 不挨着的几块，移动后靠在一起
    expect(say(shift(root, ["a.0", "a.3"], 1).root.a)).toBe("乙甲丁丙");
    expect(say(removeAll(root, ["a.3", "a.0"]).a)).toBe("乙丙");
    expect(say(root.a)).toBe("甲乙丙丁");
  });
  it("几块一起拖到别处，拖不进自己里面；按住 Ctrl 是复制", () => {
    const deep = { a: [...list("甲乙"), holder("子"), ...list("丙")] };
    const into = carry(deep, ["a.0", "a.1"], "a.2.then", 1).root;
    expect(say(into.a)).toBe("(子甲乙)丙");
    const out = carry(deep, ["a.0", "a.3"], "a", 3).root;
    expect(say(out.a)).toBe("乙(子)甲丙");
    expect(carry(deep, ["a.2"], "a.2.then", 0).root).toBe(deep);
    expect(say(carry(deep, ["a.0"], "a", 4, true).root.a)).toBe("甲乙(子)丙甲");
  });
  it("套进如果、重复、可以不做，再拆开还是原样", () => {
    for (const kind of ["if", "repeat", "choose"] as const) {
      const done = wrap(root, ["a.1", "a.2"], kind);
      expect(at(done.root, "a")).toHaveLength(3);
      expect(at(done.root, done.paths[0]).do).toBe(kind);
      expect(say(unwrap(done.root, done.paths[0]).root.a)).toBe("甲乙丙丁");
    }
  });
  it("停用、备注和收起只留在草稿里；停用的积木不占位置也不打乱问题的位置", () => {
    const card = put(newCard(emptyPack(), "role"), "roles.0.strategy", [
      { do: "gain", res: { cash: 3 }, memo: "再试试 4" },
      { do: "gain" },
      { ...holder("子"), fold: true },
    ]);
    const plain = packOf(card);
    expect(checkDraft(plain).map((p) => p.at)).toEqual([
      "cards.0.roles.0.strategy.1.res",
    ]);
    const quiet = mark(plain, ["cards.0.roles.0.strategy.1"], "off", true);
    expect(checkDraft(quiet)).toEqual([]);
    const strategy = (p: CardPack) => at(p, "cards.0.roles.0.strategy");
    expect(strategy(forChecking(quiet))).toHaveLength(3);
    expect(strategy(withoutMarks(quiet))).toEqual([
      { do: "gain", res: { cash: 3 } },
      holder("子"),
    ]);
    expect(told(strategy(quiet), "x")[1].text).toMatch(/^（停用）/);
    // 没有这些记号的卡包，编号不变
    expect(packHash(withoutMarks(plain))).not.toBe(packHash(plain));
    const { fennel } = { fennel: Object.values(EXAMPLES)[0] };
    expect(packHash(withoutMarks(packOf(fennel)))).toBe(
      packHash(packOf(fennel)),
    );
  });
  it("全部收起只收里面有积木的", () => {
    const deep = { a: [...list("甲"), holder("子丑")] };
    const all = foldAll(deep, "a", true);
    expect(all.a.map((b: any) => !!b.fold)).toEqual([false, true]);
    expect(countInside(all.a[1])).toBe(2);
    expect(foldAll(all, "a", false)).toEqual(deep);
  });
});

describe("在卡包之间搬东西", () => {
  it("卡带着自己的图和音效走，重名的换个名字", () => {
    const card = put(
      put(newCard(emptyPack(), "role"), "roles.0.image", "face"),
      "roles.0.strategy",
      [{ do: "sound", name: "叮" }],
    );
    const from: CardPack = {
      ...emptyPack(),
      cards: [card],
      images: { face: PICTURE, unused: OTHER },
      sounds: { 叮: SOUND, 没用: TUNE },
    };
    const clip = clipCards(from, from.cards);
    expect(Object.keys(clip.images)).toEqual(["face"]);
    expect(Object.keys(clip.sounds)).toEqual(["叮"]);
    const there: CardPack = {
      ...from,
      images: { face: OTHER },
      sounds: { 叮: TUNE },
    };
    const next = placeCards(there, clip);
    expect(next.images).toEqual({ face: OTHER, "face-2": PICTURE });
    expect(next.sounds).toEqual({ 叮: TUNE, "叮-2": SOUND });
    expect(next.cards[1].id).not.toBe(card.id);
    expect(at(next, "cards.1.roles.0.image")).toBe("face-2");
    expect(at(next, "cards.1.roles.0.strategy.0.name")).toBe("叮-2");
    expect(at(next, "cards.0.roles.0.image")).toBe("face");
    expect(checkDraft(next)).toEqual([]);
    // 一样的图不存两份
    expect(Object.keys(placeCards(from, clip).images)).toHaveLength(2);
  });
  it("替换同一张官方卡的不能放两张", () => {
    const pack = packOf(
      fromOfficial(emptyPack(), "role", originals().role[0].id),
    );
    expect(() => placeCards(pack, clipCards(pack, pack.cards))).toThrow(
      /已经有一张替换/,
    );
  });
  it("粘贴积木复用相同式子，同名异义时保留原式并改写所带段落", () => {
    const def: ModuleDef = {
      ...newCard(emptyPack(), "role"),
      zones: { 次数: { start: 0 }, 别的: { start: 0 } } as any,
      parts: { 结算: [{ do: "gain", res: { cash: "加成" } }] },
      formulas: { 加成: "note('次数') + 1", 没用: "1" },
    };
    const clip = clipBlocks(packOf(def), def, [{ do: "call", name: "结算" }]);
    expect(Object.keys(clip.parts!)).toEqual(["结算"]);
    expect(Object.keys(clip.formulas!)).toEqual(["加成"]);
    expect(Object.keys(clip.zones!)).toEqual(["次数"]);
    const target: ModuleDef = {
      ...newCard(emptyPack(), "role"),
      formulas: { 加成: "2" },
    };
    const same = { ...target, formulas: { 加成: def.formulas!.加成 } };
    const reused = placeBlocks(packOf(same), same, clip);
    expect(reused.brought.sort()).toEqual(["次数", "结算"]);
    expect(reused.def.formulas).toEqual(same.formulas);
    expect(reused.def.parts!.结算).toEqual(def.parts!.结算);

    const placed = placeBlocks(packOf(target), target, clip);
    expect(placed.brought.sort()).toEqual(["加成_2", "次数", "结算"]);
    expect(placed.def.formulas).toEqual({
      加成: "2",
      加成_2: def.formulas!.加成,
    });
    expect(at(placed.def, "parts.结算.0.res.cash")).toBe("加成_2");
    expect(target.formulas).toEqual({ 加成: "2" });
    expect(at(clip, "parts.结算.0.res.cash")).toBe("加成");
    const next = insertAll(placed.def, "roles.0.strategy", 0, placed.blocks);
    expect(checkDraft(packOf(next.root))).toEqual([]);
  });
});

describe("草稿文件", () => {
  const unfinished = packOf(
    put(newCard(emptyPack(), "role"), "roles.0.strategy", [
      { do: "gain", memo: "还没想好" },
    ]),
  );
  const saved = {
    name: "一",
    card: "role",
    hash: "abc",
    setup: {},
    moves: [],
    expect: [],
  } as any;
  it("没改完的草稿也能存，测试和备注都在", () => {
    const text = draftFile([{ pack: unfinished, tests: [saved] }]);
    const [got] = readBrought(text).packs;
    expect(got).toEqual({ pack: unfinished, tests: [saved], draft: true });
  });
  it("一个备份里有好几份草稿和收藏；卡包和卡包组也读得进来", async () => {
    const clip = clipBlocks(unfinished, unfinished.cards[0], [{ do: "place" }]);
    const text = draftFile(
      [{ pack: unfinished }, { pack: emptyPack("空的") }],
      [{ id: "x", name: "放一个", clip }],
    );
    const got = readBrought(text);
    expect(got.packs.map((p) => p.pack.name)).toEqual(["测试", "空的"]);
    expect(got.favourites[0]).toMatchObject({ name: "放一个", clip });
    const done = await finishDraft(packOf(Object.values(EXAMPLES)[0]));
    expect(readBrought(JSON.stringify(done)).packs[0].draft).toBe(false);
    expect(readBrought(JSON.stringify([done, done])).packs).toHaveLength(2);
    const cards = clipCards(done, done.cards);
    expect(readBrought(clipText(cards)).clip).toEqual(cards);
  });
  it("读不懂的说清楚原因，不会放进坏东西", () => {
    const bad = (v: unknown) => () =>
      readBrought(typeof v === "string" ? v : JSON.stringify(v));
    expect(bad("你好")).toThrow("这不是卡包或草稿文件");
    expect(bad([1])).toThrow("这不是卡包或草稿文件");
    expect(bad({ format: "nomad-diy/1", name: "x", cards: [] })).toThrow(
      /在工坊里导入/,
    );
    const draft = (pack: unknown) => ({
      format: "nomad-draft/1",
      drafts: [{ pack }],
    });
    expect(bad(draft({}))).toThrow("草稿内容不完整");
    expect(bad(draft({ ...unfinished, cards: [null] }))).toThrow(/草稿/);
    expect(bad(draft({ ...unfinished, cards: [{ kind: "role" }] }))).toThrow(
      /草稿/,
    );
    expect(
      bad(draft({ ...unfinished, images: { a: "https://example.com/x" } })),
    ).toThrow(/草稿打不开/);
    expect(
      bad({
        format: "nomad-clip/1",
        kind: "cards",
        cards: [],
        images: { a: "javascript:1" },
        sounds: {},
      }),
    ).toThrow("复制的内容不完整");
  });
  it("备份里有一份坏了，别的照样拿得回来", () => {
    const text = JSON.parse(
      draftFile([{ pack: unfinished }, { pack: unfinished }]),
    );
    text.drafts[0].pack.cards = "坏的";
    const got = readBrought(JSON.stringify(text));
    expect(got.packs).toHaveLength(1);
    expect(got.wrong).toEqual(["测试：草稿内容不完整，打不开"]);
  });
  it("每个示例都能当草稿存取，内容一字不差", () => {
    for (const card of [
      ...Object.values(EXAMPLES),
      ...Object.values(SCENARIO_EXAMPLES),
    ]) {
      const pack = packOf(card);
      expect(readBrought(draftFile([{ pack }])).packs[0].pack).toEqual(pack);
      expect(comparePacks(pack, structuredClone(pack))).toEqual([]);
    }
  });
});

describe("两个版本差在哪里", () => {
  it("只说不同的行", () => {
    expect(apart(["a", "b", "c"], ["a", "x", "c", "d"])).toEqual([
      ["b"],
      ["x", "d"],
    ]);
  });
  it("改数值、改效果、加卡、删卡各说一句", () => {
    const pack = emptyPack("测试");
    const old = packOf(newCard(pack, "facility"), newCard(pack, "role"));
    let next = put(old, "cards.0.facilities.0.points", 4);
    next = put(next, "cards.0.facilities.0.cost.ore", 5);
    next = put(next, "cards.0.facilities.0.entry.0.res.cash", 6);
    next = {
      ...next,
      cards: [next.cards[0], adopt(next, newCard(next, "pattern"))],
    };
    const found = comparePacks(old, next);
    expect(summary(found)).toBe("改了 1 项、新增 1 项、删了 1 项");
    const lines = found.find((c) => c.what === "changed")!.lines;
    expect(lines.map((l) => l.label)).toEqual(
      expect.arrayContaining(["入场效果", "分数", "造价"]),
    );
    expect(lines.find((l) => l.label === "分数")).toMatchObject({
      from: ["1"],
      to: ["4"],
    });
    const effect = lines.find((l) => l.label === "入场效果")!;
    expect(effect.from).toEqual(["获得 3 金券"]);
    expect(effect.to).toEqual(["获得 6 金券"]);
  });
  it("剧本改了规则也说得出来", () => {
    const old = packOf(SCENARIO_EXAMPLES.fair);
    const next = put(old, "cards.0.scenario.rules.rounds", 5);
    const [{ lines }] = comparePacks(old, next);
    expect(lines).toHaveLength(1);
    expect(lines[0].to[0]).toContain("5");
  });
});

describe("查找和替换", () => {
  const pack = packOf(
    put(
      put(newCard(emptyPack(), "role"), "roles.0.strategy", [
        { do: "set", name: "金券数", to: "me.cash" },
        { do: "log", text: "金券还有 {me.cash} 金券" },
        { do: "gain", res: { cash: 2 } },
      ]),
      "roles.0.tacticText",
      "获得金券",
    ),
  );
  it("名字、文字、积木和式子都找得到，指到那块积木", () => {
    const hits = findIn(pack, "金券");
    expect(hits.map((h) => h.at)).toEqual(
      expect.arrayContaining([
        "cards.0.roles.0.tacticText",
        "cards.0.roles.0.strategy.0",
        "cards.0.roles.0.strategy.1",
        "cards.0.roles.0.strategy.2",
      ]),
    );
    expect(findIn(pack, "ME.CASH").map((h) => h.at)).toEqual([
      "cards.0.roles.0.strategy.0",
      "cards.0.roles.0.strategy.1",
    ]);
    expect(findIn(pack, " ")).toEqual([]);
  });
  it("替换只动玩家看到的文字，不动式子和积木之间的名字", () => {
    const done = replaceIn(pack, "金券", "钱");
    // 策略文字 1 处、计谋文字 1 处、对局记录 2 处
    expect(done.count).toBe(4);
    expect(at(done.pack, "cards.0.roles.0.strategy.0.name")).toBe("金券数");
    expect(at(done.pack, "cards.0.roles.0.strategy.1.text")).toBe(
      "钱还有 {me.cash} 钱",
    );
    expect(replaceIn(pack, "cash", "x").count).toBe(0);
    expect(replaceIn(pack, "", "x").pack).toBe(pack);
  });
});

describe("表格", () => {
  const pack = packOf(
    newCard(emptyPack(), "facility"),
    newCard(emptyPack(), "role"),
  );
  const { columns } = TABLES.facility!;
  it("认得逗号、制表符、引号和换行", () => {
    expect(parseCells('\ufeffa,"b,""c""\nd"\r\n1,2\r\n')).toEqual([
      ["a", 'b,"c"\nd'],
      ["1", "2"],
    ]);
    expect(parseCells("a,1\tb")).toEqual([["a,1", "b"]]);
    expect(parseCells("a;b\n1;2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
  it("写出去再读回来，什么也不变", () => {
    for (const kind of ["facility", "role"] as const) {
      const back = readTable(pack, kind, writeCells(pack, kind));
      expect(back).toMatchObject({ changed: 0, added: 0, skipped: [] });
      expect(back.pack).toBe(pack);
    }
  });
  it("从表格贴一片格子：改旧的，不够就加新的，看不懂的跳过", () => {
    const done = fill(pack, "facility", 0, columns, [
      ["矿场", "蓝", "1", "0", "2"],
      ["工厂", "紫", "x"],
    ]);
    expect(done).toMatchObject({ added: 1 });
    expect(done.skipped).toHaveLength(2);
    const rows = rowsOf(done.pack, "facility");
    expect(rows).toHaveLength(2);
    expect(at(done.pack, rows[0].path)).toMatchObject({
      name: "矿场",
      color: "blue",
      cost: { rock: 1, iron: 2 },
    });
    expect(done.pack.cards[rows[0].card].name).toBe("矿场");
    expect(done.pack.cards[rows[1].card].name).toBe("工厂");
    expect(checkDraft(done.pack)).toEqual([]);
  });
  it("手写的表：按牌名对上旧卡，认得列的别名，多余的列不管", () => {
    const text = "名称,分数,备注,效果\n新设施,5,随便写,得很多分\n新的,2,,\n";
    const done = readTable(pack, "facility", text);
    expect(done).toMatchObject({ added: 1, skipped: ["没有「备注」这一列"] });
    expect(at(done.pack, "cards.0.facilities.0")).toMatchObject({
      points: 5,
      text: "得很多分",
    });
    expect(() => readTable(pack, "facility", "甲,乙\n1,2")).toThrow(/列名/);
  });
  it("一张卡里有几张牌时，删一行只少那一张", () => {
    const two = put(pack, "cards.0.facilities.1", {
      ...at(pack, "cards.0.facilities.0"),
      id: "second",
    });
    const left = removeRows(two, "facility", new Set(["second"]));
    expect(left.cards).toHaveLength(2);
    expect(rowsOf(left, "facility")).toHaveLength(1);
    const none = removeRows(left, "facility", new Set(["facility"]));
    expect(none.cards.map((c) => c.kind)).toEqual(["role"]);
  });
});
