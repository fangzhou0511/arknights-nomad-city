import { describe, expect, it } from "vitest";
import type { ModuleDef } from "../packages/rules/src/mods/compile.ts";
import { cardTemplates } from "../packages/shared/card-templates.ts";
import { SIDES, type SideOf } from "../apps/web/src/creator/dilemma.ts";
import {
  followWords,
  printedOrder,
  refreshed,
  textPath,
  unsaid,
} from "../apps/web/src/creator/follow-words.ts";
import { at, put } from "../apps/web/src/creator/model.ts";
import {
  addSkill,
  arrangeSkills,
  dropSkill,
  keysOf,
  moveSkill,
  pasteSkill,
  headOf,
  retype,
  skillsOf,
  startsOf,
  takeSkill,
} from "../apps/web/src/creator/skills.ts";
import { skillLine } from "../apps/web/src/creator/say-card.ts";
import { termsOf, putTerms, RULES } from "../apps/web/src/creator/standing.ts";
import { chipsOf } from "../apps/web/src/creator/face/rich.ts";

const experts = cardTemplates().entrepreneur.map((v) => v.card);
const martin = experts.find((v) => v.expert!.id === "martin")!;
const A: SideOf = { round: 5, half: "a" };
const B: SideOf = { round: 5, half: "b" };
const text = (def: ModuleDef, side: SideOf) => String(at(def, textPath(side)));
const sorted = (v: string) => v.split("\n").sort();
const gain = (cash: number) => [{ do: "gain", res: { cash } }] as never;

describe("牌面文字跟着技能", () => {
  it("官方每一面刷新以后还是印着的那些话", () => {
    for (const def of experts)
      for (const side of SIDES) {
        const name = `${def.expert!.id} ${side.round}${side.half}`;
        expect(sorted(refreshed(def, side).text), name).toEqual(
          sorted(text(def, side)),
        );
        expect(unsaid(def, side), name).toEqual([]);
        expect(keysOf(def, skillsOf(def, side)), name).toEqual(
          printedOrder(def, side),
        );
      }
  });
  it("一个技能一段：加、改、删都只动自己那一段", () => {
    const added = addSkill(martin, A, "main", gain(3));
    const one = followWords(martin, added.def);
    expect(text(one, A).split("\n")).toContain("特殊行动：获得 3 金券。");
    expect(text(one, A)).toContain(text(martin, A));
    const more = put(one, `${added.tab}.0.res.cash`, 8) as ModuleDef;
    const two = followWords(one, more);
    expect(text(two, A)).toBe(text(one, A).replace("3 金券。", "8 金券。"));
    const skill = skillsOf(two, A).find((v) => v.tab === added.tab)!;
    const gone = followWords(two, dropSkill(two, A, skill));
    expect(text(gone, A)).toBe(text(martin, A));
  });
  it("自己改过的话：技能一改，仍换掉对应那段，不会多出一段", () => {
    const { def, tab } = addSkill(martin, A, "main", gain(3));
    const own = put(
      followWords(martin, def),
      textPath(A),
      "立即：放置 1 个影响力，获得 10 金券。\n拿走三块钱。",
    ) as ModuleDef;
    const blank = put(own, "expert.actions", [at(own, tab.slice(0, -3))]);
    const base = put(blank, "expert.subsidy", undefined) as ModuleDef;
    const at0 = "expert.actions.0.do.0.res.cash";
    const next = followWords(base, put(base, at0, 6) as ModuleDef);
    expect(text(next, A)).toBe(
      "立即：放置 1 个影响力，获得 10 金券。\n特殊行动：获得 6 金券。",
    );
  });
  it("没有标签的旧文字，刷新后每段一个技能、都有标签", () => {
    const old = put(
      martin,
      textPath(A),
      "放置 1 个影响力，获得 10 金券。对手建设时可用 1 金券代替 1 个基础资源。快速行动：将一张图纸盖在同色的供应设施上方，再可将一张供应设施放到牌堆底。",
    ) as ModuleDef;
    const now = refreshed(old, A).text.split("\n");
    expect(now[0]).toBe("立即：放置 1 个影响力，获得 10 金券。");
    expect(now.filter((v) => v.startsWith("快速行动："))).toHaveLength(1);
    expect(now.filter((v) => v.startsWith("剩余游戏："))).toHaveLength(1);
  });
});
describe("改变规则的技能", () => {
  it("马丁第 5 回合两面都有补贴；从一面删掉，另一面还在", () => {
    const names = (def: ModuleDef, side: SideOf) =>
      skillsOf(def, side).map((v) => v.name);
    expect(names(martin, A)).toContain("给对手建设补贴");
    const skill = skillsOf(martin, A).find((v) => v.type === "rule.subsidy")!;
    const next = dropSkill(martin, A, skill);
    expect(next.expert!.subsidy).toBe("side(5) == 'B'");
    expect(names(next, A)).not.toContain("给对手建设补贴");
    expect(names(next, B)).toContain("给对手建设补贴");
    const back = pasteSkill(next, A, takeSkill(martin, A, skill));
    expect(names(back.def, A)).toContain("给对手建设补贴");
    const own = moveSkill(next, B, skillsOf(next, B)[1], undefined);
    expect(own.def.expert!.subsidy).toBe(true);
  });
  it("官方的式子拆开再写回去，意思不变", () => {
    for (const def of experts)
      for (const rule of RULES) {
        const terms = termsOf(def, rule);
        const again = putTerms(def, rule, terms);
        expect(termsOf(again, rule)).toEqual(terms);
      }
  });
});
describe("资源转换和换一种付法", () => {
  const line = (def: ModuleDef, type: string) =>
    skillLine(
      def,
      A,
      skillsOf(def, A).find((v) => v.type === type)!,
    );
  it("对手得到分数时换成至纯源石：牌面写得出来，也读得回去", () => {
    const { def } = addSkill(
      martin,
      A,
      "on.rivalGained",
      startsOf("on.rivalGained").blocks,
      undefined,
      "reward.score >= 1",
    );
    const said = line(def, "on.rivalGained");
    expect(said).toBe(
      "剩余游戏：对手每次得到分数后：该玩家可以支付 1 分，获得 1 至纯源石（得到多少就能换多少）。",
    );
    expect(text(followWords(martin, def), A)).toContain(said);
    expect(headOf("对手每次得到金券后：放置 1 个影响力")).toEqual({
      type: "on.rivalGained",
      rest: "放置 1 个影响力",
      only: "reward.cash >= 1",
    });
  });
  it("付法改了，牌面那一段跟着改；和官方一样时写法也和官方一样", () => {
    const old = skillsOf(martin, A).find((v) => v.type === "rule.subsidy")!;
    const { def, tab } = retype(martin, A, old, "swap");
    const plain = "剩余游戏：对手建设时：可以支付 1 金券，代替 1 个基础资源。";
    expect(line(def, "swap")).toBe(plain);
    const more = put(
      put(def, tab.replace(/do$/, "pay"), { cash: 2 }),
      tab.replace(/do$/, "most"),
      3,
    ) as ModuleDef;
    const said =
      "剩余游戏：对手建设时：可以支付 2 金券，代替 1 个基础资源，每次建设最多 3 次。";
    expect(line(more, "swap")).toBe(said);
    const next = text(followWords(followWords(martin, def), more), A);
    expect(next).toContain(said);
    expect(next.match(/对手建设/g)).toHaveLength(1);
  });
});
describe("技能的顺序和复制", () => {
  it("拖动换位置，牌面上的段落也换", () => {
    const { def } = addSkill(martin, A, "main", gain(3));
    const start = followWords(martin, def);
    const list = skillsOf(start, A);
    const last = list.at(-1)!;
    const next = followWords(
      start,
      arrangeSkills(start, A, last.tab, list[0].tab).def,
    );
    const heads = (v: ModuleDef) =>
      text(v, A)
        .split("\n")
        .map((x) => x.slice(0, 4));
    expect(skillsOf(next, A)[0].type).toBe(last.type);
    expect(heads(next)[0]).toBe(heads(start).at(-1));
    expect([...heads(next)].sort()).toEqual([...heads(start)].sort());
  });
  it("每种技能都能贴到另一面，效果一样", () => {
    for (const def of experts)
      for (const side of SIDES)
        for (const skill of skillsOf(def, side)) {
          const data = takeSkill(def, side, skill);
          if (skill.type === "now" && !data.blocks!.length) continue;
          const to: SideOf = { round: side.round === 1 ? 3 : 1, half: "b" };
          const next = pasteSkill(def, to, data);
          expect(next.def).not.toBe(def);
          if (skill.type === "now") continue;
          const there = skillsOf(next.def, to).find((v) => v.tab === next.tab)!;
          expect(takeSkill(next.def, to, there)).toEqual(data);
        }
  });
});
describe("文字里的图标", () => {
  const signs = (v: string) => chipsOf(v).map((c) => c.signs.length);
  it("放置几个影响力就是几个图标", () => {
    expect(signs("放置两次影响力")).toEqual([2]);
    expect(signs("立即：放置 3 个影响力，获得 5 金券。")).toEqual([1, 3, 1]);
    expect(signs("每当放置影响力")).toEqual([]);
  });
});
