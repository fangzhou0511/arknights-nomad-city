import { globSync, readFileSync } from "node:fs";
import { resolve, dirname, sep } from "node:path";
import { preProcessFile } from "typescript";
import { describe, expect, it } from "vitest";
import { FAN_MODULES, fanContent } from "../packages/rules/src/fan/index.ts";
import { FAN_CARDS, fanImage } from "../packages/shared/fan-cards.ts";

describe("同人插件登记", () => {
  it("只有注册表可以导入具体插件，公共界面和引擎走统一接口", () => {
    const root = resolve("packages/rules/src/fan");
    const violations: string[] = [];
    for (const file of globSync([
      "apps/*/src/**/*.ts",
      "apps/*/src/**/*.tsx",
      "packages/**/*.ts",
      "tools/**/*.ts",
    ])) {
      if (resolve(file) === resolve(root, "registry.ts")) continue;
      const { importedFiles } = preProcessFile(readFileSync(file, "utf8"));
      for (const { fileName } of importedFiles) {
        if (!fileName.startsWith(".")) continue;
        const target = resolve(dirname(file), fileName);
        if (
          (target.startsWith(resolve(root, "cards") + sep) &&
            resolve(file) !== dirname(target) + ".ts") ||
          (target === resolve(root, "registry.ts") &&
            resolve(file) !== resolve(root, "index.ts"))
        )
          violations.push(file + " → " + fileName);
      }
    }
    expect(violations).toEqual([]);
  });

  it("目录编号、插件编号和规则编号各自唯一，规则编号使用同人前缀", () => {
    const ids = FAN_MODULES.flatMap((m) => [
      ...(m.patterns ?? []).map((v) => v.card.id),
      ...(m.facilities ?? []).map((v) => v.card.id),
      ...(m.company
        ? [
            m.company.id,
            ...Object.values(m.company.decks).flatMap((d) =>
              d.roles.map((r) => r.card.id),
            ),
          ]
        : []),
      ...(m.roles ?? []).map((v) => v.card.id),
      ...(m.expert
        ? [m.expert.id, ...(m.expert.attached ?? []).map((v) => v.card.id)]
        : []),
    ]);
    for (const list of [
      FAN_CARDS.map((c) => c.id),
      FAN_MODULES.map((m) => m.id),
      ids,
    ])
      expect(new Set(list).size).toBe(list.length);
    for (const id of ids) expect(id).toMatch(/^fan-/);
  });

  for (const m of FAN_MODULES)
    it(m.id + " 的分类、图片和附属牌归属与目录一致", () => {
      const entry = FAN_CARDS.find((c) => c.id === m.id)!;
      expect(entry).toBeDefined();
      const images = new Set(entry.images.map((i) => fanImage(i.file)));
      const content = fanContent([m.id]);
      const byCategory = {
        company: content.companies,
        role: content.roles,
        facility: content.facilities,
        pattern: content.patterns,
        entrepreneur: content.entrepreneurs,
        scenario: [],
      };
      expect(byCategory[entry.category].length).toBeGreaterThan(0);
      for (const v of [
        ...Object.values(m.company?.decks ?? {}).flatMap((d) => d.roles),
        ...(m.roles ?? []),
        ...(m.patterns ?? []),
        ...(m.facilities ?? []),
        ...(m.expert?.attached ?? []),
      ])
        expect(images.has(v.card.image), v.card.image).toBe(true);
      if (m.expert) {
        for (const face of [m.expert.face, ...m.expert.dilemmas])
          for (const file of face.split("/").slice(1))
            expect(images.has(fanImage(file)), file).toBe(true);
        for (const role of m.expert.attached ?? [])
          expect(content.roles).not.toContain(role.card.id);
      }
    });
});
