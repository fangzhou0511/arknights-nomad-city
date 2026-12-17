import { expect, it } from "vitest";
import {
  normalize,
  defaults,
  validatePack,
  catalogue,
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
