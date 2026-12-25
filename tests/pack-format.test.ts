import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../packages/rules/src/mods/examples.ts";
import { formula } from "../packages/rules/src/mods/formula.ts";
import {
  inspect,
  packHash,
  PACK_FORMAT,
  readPack,
  type CardPack,
} from "../packages/rules/src/mods/pack.ts";

const role = (fields: object = {}, slots: object = {}) => ({
  format: PACK_FORMAT,
  name: "测试",
  images: {},
  cards: [
    {
      id: "one",
      kind: "role",
      name: "一",
      roles: [
        {
          id: "one",
          name: "一",
          image: "/assets/role-1231.webp",
          strategyText: "一",
          tacticText: "二",
          strategy: [{ do: "gain", res: { cash: 1 } }],
          tactic: [],
          ...slots,
        },
      ],
      ...fields,
    },
  ],
});
const wrong = (pack: unknown) =>
  inspect(pack)
    .map((v) => v.at + v.text)
    .join("\n");

describe("卡包文件检查", () => {
  it("示例都能通过，来回保存后内容和编号不变", () => {
    for (const card of Object.values(EXAMPLES)) {
      const pack = { ...role(), cards: [card] } as CardPack;
      expect(inspect(pack)).toEqual([]);
      expect(packHash(readPack(JSON.stringify(pack)))).toBe(packHash(pack));
    }
  });
  it("编号只看内容，不看书写顺序", () => {
    const pack = role() as unknown as CardPack;
    const turned = Object.fromEntries(
      Object.entries(pack).reverse(),
    ) as unknown as CardPack;
    expect(packHash(turned)).toBe(packHash(pack));
    expect(packHash({ ...pack, name: "别的" })).not.toBe(packHash(pack));
  });
  it("写错的地方会指出来，不会放进游戏", () => {
    expect(wrong(role())).toBe("");
    expect(wrong(role({ kind: "map" }))).not.toBe("");
    expect(wrong(role({}, { strategy: [{ do: "nothing" }] }))).toContain(
      "strategy",
    );
    expect(
      wrong(role({}, { strategy: [{ do: "gain", res: { gold: 1 } }] })),
    ).not.toBe("");
    expect(
      wrong(role({}, { strategy: [{ do: "gain", res: { cash: "roud" } }] })),
    ).toContain("不认识「roud」");
    expect(
      wrong(role({}, { strategy: [{ do: "gain", res: { cash: "1 +" } }] })),
    ).not.toBe("");
    expect(wrong(role({ replaces: "nobody" }))).not.toBe("");
    expect(wrong(role({}, { tactic: "original" }))).not.toBe("");
    expect(wrong(role({ extra: 1 }))).not.toBe("");
  });
  it("式子只是算式，碰不到程序和外部地址", () => {
    for (const text of [
      "constructor",
      "me.constructor",
      "me.__proto__",
      "toString()",
      "globalThis",
      "process.exit()",
      "(() => 1)()",
      "me['wallet']",
      "`x`",
      "a = 1",
      "new Date",
    ])
      expect(
        wrong(role({}, { strategy: [{ do: "gain", res: { cash: text } }] })),
        text,
      ).not.toBe("");
    for (const image of [
      "https://example.com/a.png",
      "//example.com/a.png",
      "javascript:alert(1)",
      "/assets/../api/rooms",
      "missing",
    ])
      expect(wrong(role({}, { image })), image).not.toBe("");
    expect(
      wrong({ ...role(), images: { a: "data:image/svg+xml;base64,AAAA" } }),
    ).not.toBe("");
    expect(
      wrong(
        JSON.parse(
          JSON.stringify(role()).replace(
            '"images":{}',
            '"images":{"__proto__":"x"}',
          ),
        ),
      ),
    ).not.toBe("");
    expect(formula("1 + 2 * 3")).toBeTruthy();
  });
  it("太大、太深或不是卡包的文件直接拒绝", () => {
    for (const value of [null, 1, "x", [], {}, { format: "nomad-diy/1" }])
      expect(inspect(value).length).toBeGreaterThan(0);
    let deep: object[] = [];
    for (let i = 0; i < 60; i++) deep = [{ do: "cleanup", then: deep }];
    expect(wrong(role({}, { strategy: deep }))).not.toBe("");
    const many = Array.from({ length: 4000 }, () => ({
      do: "gain",
      res: { cash: 1 },
    }));
    expect(wrong(role({}, { strategy: many }))).not.toBe("");
    expect(() => readPack("x".repeat(9 * 1024 * 1024))).toThrow("8 MB");
  });
});
