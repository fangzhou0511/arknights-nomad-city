import { expect, it, vi } from "vitest";
import {
  normalize,
  defaults,
  validatePack,
  catalogue,
  install,
  installMany,
  library,
} from "../apps/web/src/diy.ts";
it("旧库默认停用，重复卡牌合并，移除模组同步清理预设", () => {
  const a = { ...catalogue, name: "甲", cards: ["role-191"] },
    b = { ...catalogue, name: "乙", cards: ["role-191", "pattern-325"] };
  expect(defaults(normalize([a, b]))).toEqual([]);
  const data = normalize({
    packs: [a, b],
    enabled: ["甲", "乙"],
    presets: [{ name: "双人", enabled: ["甲", "乙"] }],
  });
  expect(defaults(data)).toEqual(["role-191", "pattern-325"]);
  const remaining = normalize({ ...data, packs: [a] });
  expect(remaining.presets[0].enabled).toEqual(["甲"]);
  expect(defaults(remaining)).toEqual(["role-191"]);
});
it("内容相同的模组不重复存，全选的自选就是合集", () => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  });
  try {
    const names = () => library().map((p) => p.name);
    const own = (name: string, cards: string[]) => ({
      ...catalogue,
      name,
      cards,
    });
    install(own("自选 · 一", ["role-191"]));
    install(own("自选 · 二", [...catalogue.cards].reverse()));
    expect(names()).toEqual(["自选 · 一", catalogue.name]);
    const { recent } = installMany([
      own("朋友的", ["role-191"]),
      own("两张", ["pattern-325", "role-191"]),
      own("又两张", ["role-191", "pattern-325"]),
    ]);
    expect(recent).toEqual(["自选 · 一", "两张"]);
    expect(names()).toEqual(["自选 · 一", catalogue.name, "两张"]);
    // Many a new card later the old collection still has its name.
    kept.clear();
    installMany([own(catalogue.name, ["role-191"])]);
    install(own("自选 · 三", catalogue.cards));
    expect(names()).toEqual([catalogue.name, "自选 · 三"]);
    installMany([own("全部", catalogue.cards)]);
    expect(names()).toHaveLength(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
it("模组只接受已登记的唯一卡牌，拒绝脚本字段、重复项和空清单", () => {
  const pack = {
    ...catalogue,
    name: " 合作 ",
    cards: ["pattern-325", "role-191"],
  };
  expect(validatePack(pack)).toEqual({
    ...pack,
    name: "合作",
    cards: ["role-191", "pattern-325"],
  });
  for (const extra of [
    { format: "unknown" },
    { name: " " },
    { script: "no" },
    { cards: ["role-191", "role-191"] },
    { cards: ["unknown"] },
    { cards: [] },
  ])
    expect(() => validatePack({ ...pack, ...extra })).toThrow();
});
