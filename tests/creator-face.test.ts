import { describe, expect, it } from "vitest";
import { levelsOf, sidesOf } from "../apps/web/src/creator/face/card.ts";
import { LAYOUT, ownTint, TINTS } from "../apps/web/src/creator/face/draw.ts";
import { withSigns } from "../apps/web/src/creator/face/rich.ts";
import { readBrought } from "../apps/web/src/creator/draft-file.ts";
import {
  emptyPack,
  fitsCity,
  fromOfficial,
  KINDS,
  newCard,
  renamed,
} from "../apps/web/src/creator/model.ts";
import { faceless, withoutDrawn } from "../apps/web/src/creator/pictures.ts";
import { layOut, sheetsOf } from "../apps/web/src/creator/print.ts";
import { PATTERN_BY_ID } from "../packages/rules/src/data.ts";
import type { ModuleDef } from "../packages/rules/src/mods/compile.ts";
import { inspect, type CardPack } from "../packages/rules/src/mods/pack.ts";

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const packOf = (...cards: ModuleDef[]): CardPack => ({
  ...emptyPack("测试"),
  cards,
});
const wrong = (pack: CardPack) =>
  inspect(faceless(pack)).map((p) => `${p.at}：${p.text}`);

describe("牌面文字换成图标", () => {
  it.each([
    ["放置 2 个影响力。", "[放置][放置]"],
    ["放置 5 个影响力。", "5 [放置]"],
    ["支付 3 金券，替换 1 个影响力。", "支付 3[金券][箭头][替换]"],
    ["获得 1 至纯源石和 2 分。", "获得 1[至纯源石]和 [2分]"],
    ["提升 1 家企业。", "选择 1 家企业，[提升]"],
    // 山、玛恩纳和凯尔希的牌上就是这样印的。
    [
      "支付 2 金券，提升并触发同一家企业。",
      "支付 2[金券][箭头]选择 1 家企业，[提升][触发]",
    ],
    ["所有玩家提升同一家企业。", "选择 1 家企业，**所有玩家**[提升]"],
    ["提升同一家企业两级。", "选择 1 家企业，[提升][提升]"],
    ["提升一家企业 1 级。", "选择 1 家企业，[提升]"],
    ["触发 1 个企业特效。", "选择 1 家企业，[触发]"],
    ["两位玩家提升同一家企业。", "两位玩家提升同一家企业。"],
    ["执行 1 次免费城市移动。", "**免费**[城市移动]"],
    ["免费城市移动 1 次。", "**免费**[城市移动]"],
    ["每次被放置 1 个影响力时", "每次被放置 1 个影响力时"],
    // 规范化开采的牌上就是这样印的。
    ["移除 1 个影响力，进行一次干员特派。", "[移除]，[干员特派]"],
    ["干员特派，或获得 1 分", "[干员特派]，或获得 [1分]"],
    ["每次干员特派后，获得 1 分", "每次干员特派后，获得 [1分]"],
    ["干员特派：抽取三张干员", "干员特派：抽取三张干员"],
    ["分别结算，十分钟内", "分别结算，十分钟内"],
    [
      "选择一个资源点，移除该资源点和相邻航道的所有影响力",
      "选择一个**资源点**，移除该**资源点**和相邻**航道**的所有影响力",
    ],
    ["**相邻航道**和资源点", "**相邻航道**和**资源点**"],
  ])("%s", (from, to) => expect(withSigns(from)).toBe(to));
  it("已经写好的图标不会再换一遍", () => {
    const once = withSigns("支付 3 金券，放置 1 个影响力，快速行动。");
    expect(withSigns(once).replaceAll("**", "")).toBe(
      once.replaceAll("**", ""),
    );
  });
});

describe("每一类卡的牌面", () => {
  const all = KINDS.map(({ id }) => newCard(emptyPack("测试"), id));
  it("都有自己的版式，颜色取自这一类的配色", () => {
    const sides = all.flatMap((def) => sidesOf(packOf(def), def));
    expect(new Set(sides.map((s) => s.kind))).toEqual(
      new Set(["role", "facility", "pattern", "company", "expert", "dilemma"]),
    );
    for (const s of sides) {
      expect(LAYOUT[s.kind]).toHaveLength(3);
      expect(TINTS[s.kind].map(([v]) => v)).toContain(ownTint(s.painting));
    }
    // 企业家牌，加上四张抉择的两面
    expect(sides.filter((s) => s.kind === "dilemma")).toHaveLength(8);
  });
  it("设施和样式默认跟着自己的颜色和等级", () => {
    const def = all.find((c) => c.kind === "facility")!;
    const tint = (color: "blue" | "red") =>
      ownTint(
        sidesOf(packOf(def), {
          ...def,
          facilities: [{ ...def.facilities![0], color }],
        })[0].painting,
      );
    expect(tint("blue")).not.toBe(tint("red"));
  });
  it("企业各级说明按级分开，奖励和特效分得清", () => {
    const base = all.find((c) => c.kind === "company")!.company!;
    const levels = levelsOf({
      ...base,
      effects: {},
      rewards: {},
      text: "1 级：获得 4 源岩。\n2、4 级升级奖励：各 1 分。\n3 级：支付 2 源岩，\n获得 15 金券。",
    });
    expect(levels).toEqual([
      { special: true, text: "获得 4 源岩。" },
      { special: false, text: "各 1 分。" },
      { special: true, text: "支付 2 源岩，\n获得 15 金券。" },
      { special: false, text: "各 1 分。" },
      { special: false, text: "" },
    ]);
  });
  it("自己写的牌面文字盖过规则文字，只改印出来的样子", () => {
    const def = all.find((c) => c.kind === "role")!;
    const [r] = def.roles!;
    const next = {
      ...def,
      roles: [{ ...r, face: { print: { strategy: "[放置]" } } }],
    };
    const { painting } = sidesOf(packOf(next), next)[0];
    expect(painting).toMatchObject({
      strategy: "[放置]",
      rawStrategy: true,
      tactic: r.tacticText,
      rawTactic: false,
    });
  });
  it("改名时单张卡的牌名一起改", () => {
    const def = all.find((c) => c.kind === "role")!;
    expect(renamed(def, "新名字").roles![0].name).toBe("新名字");
  });
});

describe("牌面设定的检查", () => {
  const def = newCard(emptyPack("测试"), "role");
  const dressed = (face: unknown) =>
    packOf({ ...def, roles: [{ ...def.roles![0], face } as never] });
  it("写对的能用，图要在卡包里或游戏自带", () => {
    const face = {
      tint: "#0a5c90",
      sub: "向导",
      art: "mine",
      align: "center",
      ink: "#f3ede2",
      fit: { x: -0.25, y: 0.1, zoom: 1.5, flip: true },
      print: { strategy: "[放置]" },
    };
    expect(wrong({ ...dressed(face), images: { mine: PIXEL } })).toEqual([]);
    expect(wrong(dressed(face)).join()).toContain("找不到图片「mine」");
    expect(
      wrong(dressed({ art: "/assets/role-1231-hd.webp", figure: "view-lab" })),
    ).toEqual([]);
  });
  it.each([
    [{ tint: "red" }, "颜色写得不对"],
    [{ figure: "../x" }, "没有这个剪影"],
    [{ art: "https://example.com/a.png" }, "找不到图片"],
    [{ print: { script: "x" } }, "牌面上没有「script」"],
    [{ align: "right" }, "靠左或居中"],
    [{ ink: "white" }, "颜色写得不对"],
    [{ fit: { zoom: 9 } }, "0.3 到 4"],
    [{ fit: { x: "1" } }, "-8 到 8"],
    [{ fit: { turn: 1 } }, "turn"],
    [{ onload: "x" }, "onload"],
    [{ badge: "太长的角标" }, "最多 3 个字"],
    ["x", "牌面样式写得不对"],
  ])("写错的说清楚：%j", (face, text) =>
    expect(wrong(dressed(face)).join()).toContain(text),
  );
});

describe("导出再打开", () => {
  const card = newCard(emptyPack("测试"), "role");
  const face = { tint: "#0a5c90", art: "mine" };
  const done: CardPack = {
    ...packOf({
      ...card,
      roles: [{ ...card.roles![0], image: "auto-x", face }],
    }),
    images: { "auto-x": PIXEL, mine: PIXEL },
  };
  it("画出来的牌面拿掉，设定和自己的图留着", () => {
    const [{ pack }] = readBrought(JSON.stringify(done)).packs;
    expect(pack.images).toEqual({ mine: PIXEL });
    expect(pack.cards[0].roles![0]).toMatchObject({ image: "", face });
  });
  it("整张自己上传的牌面原样留着", () => {
    const own = structuredClone(done);
    own.cards[0].roles![0].image = "mine";
    own.images = { mine: PIXEL };
    expect(withoutDrawn(own)).toBe(own);
  });
  it("可有可无的图不会留下空的", () => {
    const expert = newCard(emptyPack("测试"), "entrepreneur");
    const e = expert.expert!;
    const pack = withoutDrawn({
      ...packOf({
        ...expert,
        expert: {
          ...e,
          image: "auto-e",
          avatar: "auto-a",
          bust: "auto-b",
          dilemmas: e.dilemmas.map((d) => ({
            ...d,
            image: "auto-1",
            back: "auto-2",
          })) as typeof e.dilemmas,
        },
      }),
      images: { "auto-e": PIXEL },
    });
    const { expert: got } = pack.cards[0];
    expect(got!.image).toBe("");
    expect(got).not.toHaveProperty("avatar");
    expect(got).not.toHaveProperty("bust");
    expect(got!.dilemmas[0].image).toBe("");
    expect(got!.dilemmas[0]).not.toHaveProperty("back");
  });
  it("官方卡换成自己的版本后也能套模板", () => {
    const def = fromOfficial(emptyPack("测试"), "role", "liskarm");
    const [s] = sidesOf(packOf(def), def);
    expect(s.whole).toMatch(/^\/assets\//);
    expect(s.kind).toBe("role");
  });
});

describe("样式的图形放不放得进城市", () => {
  const row = (n: number, at = 0) =>
    Array.from({ length: n }, (_, i) => [at, i, "red"] as [0, 0, "red"]);
  it("官方样式都放得进", () => {
    for (const p of Object.values(PATTERN_BY_ID))
      expect(fitsCity(p.shape), p.name).toBe(true);
  });
  it.each([
    ["一排四格可以竖着放", row(4), true],
    ["横竖都占四格放不下", [...row(4), [3, 0, "blue"]], false],
    ["3×3 会压到核心指挥塔", [...row(3), ...row(3, 1), ...row(3, 2)], false],
    ["2×3 避得开", [...row(3), ...row(3, 1)], true],
  ] as const)("%s", (_, shape, fits) =>
    expect(fitsCity(shape as never)).toBe(fits),
  );
});

describe("A4 拼版", () => {
  const faces = [
    { kind: "facility", copies: 10 },
    { kind: "company", copies: 1 },
    { kind: "pattern", copies: 3 },
    { kind: "event", copies: 1 },
  ] as const;
  it("每张按张数排，不出纸边，也不互相压着", () => {
    const pages = layOut([...faces]);
    const all = pages.flat();
    expect(all).toHaveLength(15);
    expect(all.filter((p) => p.face === 0)).toHaveLength(10);
    for (const page of pages)
      for (const [i, a] of page.entries()) {
        expect(a.x + a.w).toBeLessThanOrEqual(202.01);
        expect(a.y + a.h).toBeLessThanOrEqual(289.01);
        for (const b of page.slice(i + 1))
          expect(
            a.x + a.w <= b.x ||
              b.x + b.w <= a.x ||
              a.y + a.h <= b.y ||
              b.y + b.h <= a.y,
          ).toBe(true);
      }
    expect(layOut([{ kind: "role", copies: 9 }])).toHaveLength(1);
  });
  it("PDF 的目录指到每个对象开头，同一张图只存一份", () => {
    const { pdf, pages } = sheetsOf([
      {
        kind: "role",
        copies: 10,
        width: 1,
        height: 1,
        jpeg: new Uint8Array([255, 216, 255, 217]),
      },
    ]);
    expect(pages).toBe(2);
    const text = Buffer.from(pdf).toString("latin1");
    expect(text.match(/\/Subtype \/Image/g)).toHaveLength(1);
    expect(text.match(/\/P0 Do/g)).toHaveLength(10);
    const table = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(table, table + 4)).toBe("xref");
    [...text.matchAll(/^(\d{10}) 00000 n $/gm)].forEach((m, i) =>
      expect(text.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)).toBe(true),
    );
  });
});
