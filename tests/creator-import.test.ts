import { describe, expect, it } from "vitest";
import type { ModuleDef } from "../packages/rules/src/mods/compile.ts";
import {
  cardTemplates,
  type CardTemplate,
} from "../packages/shared/card-templates.ts";
import { problemsOf, tidyPack } from "../packages/shared/ai-cards.ts";
import { SIDES, type SideOf } from "../apps/web/src/creator/dilemma.ts";
import {
  caveatOf,
  importCard,
  importExpert,
  importSide,
  needsOf,
} from "../apps/web/src/creator/import-face.ts";
import { at, emptyPack, newCard } from "../apps/web/src/creator/model.ts";
import {
  skillsOf,
  takeSkill,
  type Skill,
} from "../apps/web/src/creator/skills.ts";
import { textPath } from "../apps/web/src/creator/follow-words.ts";

const experts = cardTemplates().entrepreneur;
const named = (id: string) => experts.find((v) => v.id === id)!;
const blank = () => {
  const def = newCard(emptyPack("试"), "entrepreneur");
  return def;
};
const all = (def: ModuleDef, t: CardTemplate, from: SideOf) =>
  new Set(
    needsOf(def, t, from)
      .filter((v) => !v.have)
      .map((v) => v.key),
  );
const bring = (def: ModuleDef, to: SideOf, t: CardTemplate, from: SideOf) =>
  importSide(def, to, t, from, { needs: all(def, t, from) });
const faults = (def: ModuleDef) => problemsOf(tidyPack({ cards: [def] }));
const real = (def: ModuleDef, side: SideOf) =>
  skillsOf(def, side).filter(
    (v: Skill) => v.type !== "now" || takeSkill(def, side, v).blocks!.length,
  );

describe("导入牌面", () => {
  it("40 个官方面都能放到任意另一面，没有写错的地方", () => {
    for (const t of experts)
      for (const [i, from] of SIDES.entries())
        for (const to of [SIDES[i], SIDES[(i + 3) % 8]]) {
          const name = `${t.id} ${from.round}${from.half} → ${to.round}${to.half}`;
          const start = blank();
          const next = bring(start, to, t, from);
          expect(faults(next), name).toEqual([]);
          expect(
            real(next, to).map((v) => v.type),
            name,
          ).toEqual(real(t.card, from).map((v) => v.type));
          // 名字、颜色、图片都没动，别的面也没动
          expect(next.name).toBe(start.name);
          expect(next.expert!.image).toBe(start.expert!.image);
          expect(next.expert!.avatar).toBe(start.expert!.avatar);
          expect(next.expert!.face).toEqual(start.expert!.face);
          const text = JSON.stringify(next);
          for (const other of [1, 3, 5, 7])
            if (other !== to.round)
              expect(text, name).not.toContain(`side(${other})`);
        }
  });
  it("八面依次放回原位，和官方的每一面做的事一样", () => {
    for (const t of experts) {
      let def = blank();
      for (const side of SIDES) def = bring(def, side, t, side);
      expect(faults(def), t.id).toEqual([]);
      for (const side of SIDES) {
        const said = (d: ModuleDef) =>
          real(d, side).map((v) => {
            const { action, ...rest } = takeSkill(d, side, v);
            const { label: _, ...more } = action ?? { label: "" };
            return { ...rest, name: "", ...more };
          });
        // 它要用到别的面的战术，导入后只剩自己的
        if (caveatOf(t, side)) continue;
        expect(said(def), `${t.id} ${side.round}${side.half}`).toEqual(
          said(t.card),
        );
        expect(at(def, textPath(side))).toBe(at(t.card, textPath(side)));
      }
    }
  });
  it("缺什么先说清楚：马丁的图纸和叠建，蒂亚戈的声望和基金投资", () => {
    const keys = (id: string, round: number, half: "a" | "b") =>
      needsOf(blank(), named(id), { round, half }).map((v) => v.key);
    expect(keys("martin", 5, "a")).toEqual(["plans"]);
    expect(keys("martin", 3, "a")).toEqual(["stack"]);
    expect(keys("martin", 7, "a")).toEqual([]);
    expect(keys("thiago", 3, "a")).toEqual([
      "counter",
      "own:expert.on.cleanup",
    ]);
    expect(keys("agnes", 1, "a")).toEqual(["counter"]);
    const next = bring(blank(), SIDES[0], named("martin"), SIDES[4]);
    expect(next.expert!.plans).toHaveLength(3);
    expect(next.expert!.subsidy).toBe("side(1) == 'A'");
    expect(needsOf(next, named("martin"), SIDES[4]).every((v) => v.have)).toBe(
      true,
    );
  });
  it("蒂亚戈两面先后导入，费用一起算", () => {
    const t = named("thiago");
    let def = bring(blank(), SIDES[2], t, SIDES[0]);
    def = bring(def, SIDES[5], t, SIDES[2]);
    const text = def.formulas!.金券费用;
    expect(text).toContain("side(3) == 'A'");
    expect(text).toContain("side(5) == 'B'");
    // One skill of the entrepreneur itself, brought once.
    expect(def.expert!.on!.cleanup).toHaveLength(1);
    expect(def.expert!.on!.cleanup[0].then).toHaveLength(2);
    expect(faults(def)).toEqual([]);
  });
  it("企业家牌：换成官方的常驻技能，再把八面放回去就和官方一样", () => {
    for (const t of experts) {
      const start = blank();
      let def = importExpert(start, t);
      expect(faults(def), t.id).toEqual([]);
      expect(def.expert!.name).toBe(start.expert!.name);
      expect(def.expert!.image).toBe(start.expert!.image);
      expect(def.expert!.counter).toEqual(t.card.expert!.counter);
      expect(def.expert!.plans).toEqual(t.card.expert!.plans);
      // 还没有带进来的面，不该留下问它们的条件
      expect(JSON.stringify(def), t.id).not.toMatch(/side\([1357]\) ==/);
      // 再导入一次不会变成两份
      expect(importExpert(def, t), t.id).toEqual(def);
      for (const side of SIDES) def = bring(def, side, t, side);
      expect(faults(def), t.id).toEqual([]);
      expect(skillsOf(def).length, t.id).toBe(skillsOf(t.card).length);
    }
  });
  it("角色、设施、样式、企业：只换效果和文字", () => {
    for (const kind of ["role", "facility", "pattern", "company"] as const)
      for (const t of cardTemplates()[kind]) {
        const def = newCard(emptyPack("试"), kind);
        const path =
          kind === "company"
            ? "company"
            : `${
                { role: "roles", facility: "facilities", pattern: "patterns" }[
                  kind
                ]
              }.0`;
        const next = importCard(def, path, t);
        expect(faults(next), `${kind} ${t.name}`).toEqual([]);
        const [a, b] = [at(def, path), at(next, path)];
        expect([b.name, b.image, b.face, b.color, b.shape]).toEqual([
          a.name,
          a.image,
          a.face,
          a.color,
          a.shape,
        ]);
      }
  });
});
