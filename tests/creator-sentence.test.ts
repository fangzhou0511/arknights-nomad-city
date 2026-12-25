import { describe, expect, it } from "vitest";
import { cardTemplates } from "../packages/shared/card-templates.ts";
import type { ModuleDef } from "../packages/rules/src/mods/compile.ts";
import { EXPERT_EVENTS } from "../packages/rules/src/mods/pack.ts";
import { problemsOf, tidyPack } from "../packages/shared/ai-cards.ts";
import { expertGiven } from "../packages/rules/src/mods/slots.ts";
import type { Block } from "../packages/rules/src/mods/blocks.ts";
import {
  at,
  misplaced,
  misplacedIn,
  put,
} from "../apps/web/src/creator/model.ts";
import {
  addPin,
  lostBy,
  onceBuilt,
  pinOf,
  PINS,
  pinWords,
  sentenceIn,
  whilePaying,
  type PinId,
} from "../apps/web/src/creator/pins.ts";
import {
  conditionWith,
  headWords,
  objectIn,
  objectsOf,
  readHead,
  resultsFor,
  sentenceOf,
  SUBJECTS,
  thingsFor,
  typeOf,
  VERBS,
  verbOf,
  verbsFor,
  type Subject,
} from "../apps/web/src/creator/sentence.ts";
import {
  addSkill,
  askedIn,
  askFor,
  dropSkill,
  givenTo,
  moveSkill,
  pasteSkill,
  resay,
  retype,
  shownSkills,
  skillsOf,
  startsOf,
  takeSkill,
  type SkillType,
} from "../apps/web/src/creator/skills.ts";
import { skillLine } from "../apps/web/src/creator/say-card.ts";
import { followWords } from "../apps/web/src/creator/follow-words.ts";
import type { SideOf } from "../apps/web/src/creator/dilemma.ts";
import { read } from "../apps/web/src/creator/words.ts";

const martin = cardTemplates().entrepreneur.find((t) =>
  t.name.includes("马丁"),
)!.card;
const A: SideOf = { round: 5, half: "a" };
const faults = (def: ModuleDef) => problemsOf(tidyPack({ cards: [def] }));
const idsIn = (v: unknown): string[] =>
  !Array.isArray(v) ? [] : v[0] === "id" ? [String(v[1])] : v.flatMap(idsIn);
const find = (def: ModuleDef, tab: string, side?: SideOf) =>
  skillsOf(def, side).find((v) => v.tab === tab)!;

describe("造句：谁、做了什么、对什么", () => {
  it("企业家的每个时机都有对应的一句话，来回都对得上", () => {
    const said = VERBS.flatMap((v) => Object.values(v.on ?? {}));
    expect(new Set(said).size).toBe(said.length);
    expect(
      Object.keys(EXPERT_EVENTS).filter((k) => !said.includes(k as never)),
    ).toEqual(["companies", "dilemma"]);
    for (const [who] of SUBJECTS)
      for (const verb of verbsFor(who))
        for (const [result] of resultsFor(who, verb)) {
          const type = typeOf({ who, verb, result });
          if (type === "swap") continue;
          expect(sentenceOf(type), type).toEqual({ who, verb, result });
        }
  });
  it("对象用到的名字，那个时机都真的会给", () => {
    for (const verb of VERBS)
      for (const [who, key] of Object.entries(verb.on ?? {}))
        for (const { items } of thingsFor(verb, who as Subject, martin))
          for (const v of items) {
            const names = idsIn(read(v.text)).filter((n) => n !== "me");
            expect(expertGiven(key!), `${key} ${v.text}`).toEqual(
              expect.arrayContaining(names),
            );
          }
    for (const type of ["rule.blocksCity", "rule.banTactic", "rule.keepOnce"])
      for (const { items } of objectsOf(sentenceOf(type)!))
        for (const v of items)
          expect(givenTo(type as SkillType), v.text).toEqual(
            expect.arrayContaining(
              idsIn(read(v.text)).filter((n) => n !== "me"),
            ),
          );
  });
  it("每一种说法写成牌面以后，都能读回同一个时机和对象", () => {
    let n = 0;
    for (const verb of VERBS)
      for (const [by, key] of Object.entries(verb.on ?? {})) {
        const who = by as Subject;
        // Those have sentences of their own.
        if (["round", "cleanup", "lose"].includes(verb.id)) continue;
        const things = thingsFor(verb, who).flatMap((g) => g.items);
        for (const v of [undefined, ...things]) {
          const head = headWords(who, verb, v?.say);
          expect(readHead(`${head}：获得 1 分`), head).toEqual({
            type: `on.${key}`,
            rest: "获得 1 分",
            ...(v ? { only: v.text } : {}),
          });
          n++;
        }
      }
    expect(n).toBeGreaterThan(400);
  });
  it("条件里分得出对象和其余的要求，再合起来意思不变", () => {
    const things = thingsFor(verbOf("build"), "rival");
    const all = "me.cash >= 3 && facility.color == 'red'";
    const { object, rest } = objectIn(things, all);
    expect(object?.label).toBe("红色设施");
    expect(rest).toBe("me.cash >= 3");
    expect(conditionWith("facility.unique", "a || b")).toBe(
      "facility.unique && (a || b)",
    );
    expect(objectIn(things, "me.cash >= 3 || facility.unique")).toEqual({
      rest: "me.cash >= 3 || facility.unique",
    });
  });
});

describe("造价和规则也是积木", () => {
  const add = (
    def: ModuleDef,
    type: SkillType,
    id: PinId,
    blocks: Block[] = [],
    side: SideOf | undefined = A,
  ) => {
    const start = addSkill(def, side, type, blocks);
    return {
      before: start.def,
      ...addPin(start.def, side, find(start.def, start.tab, side), id),
    };
  };
  it("空技能直接变成它；建设的技能里已经有积木，就排到「建好以后」", () => {
    const own = add(martin, "on.rivalBuilt", "swap");
    expect(own.made).toBe(false);
    const skill = find(own.def, own.tab, A);
    expect(pinOf(own.def, skill)?.id).toBe("swap");
    expect(pinWords(own.def, A, skill)).toBe(
      "对手可以把 1 金券 换成造价里的 1 任意基础资源",
    );
    const gain = [{ do: "gain", res: { cash: 1 } }];
    const beside = add(martin, "on.rivalBuilt", "cut", gain);
    expect(beside.made).toBe(false);
    expect(skillsOf(beside.def, A)).toHaveLength(
      skillsOf(beside.before, A).length,
    );
    expect(at(beside.def, beside.tab.replace(/do$/, "after"))).toEqual(gain);
    expect(pinWords(beside.def, A, find(beside.def, beside.tab, A))).toBe(
      "对手少付造价里的 1 任意基础资源",
    );
    expect(faults(beside.def)).toEqual([]);
  });
  it("示例没人改过也算空的：对手得到分数，点一下就成了对手建设时换", () => {
    const { blocks, asked } = startsOf("on.rivalGained");
    const start = addSkill(
      martin,
      A,
      "on.rivalGained",
      blocks,
      undefined,
      asked,
    );
    const next = addPin(start.def, A, find(start.def, start.tab, A), "swap");
    expect(next.made).toBe(false);
    expect(at(next.def, next.tab)).toBeUndefined();
    expect(sentenceIn(next.def, find(next.def, next.tab, A))).toMatchObject({
      who: "rival",
      result: "swap",
    });
  });
  it("「什么时候换」来回改，付什么、换什么、几次都跟着", () => {
    const start = addSkill(martin, A, "on.anyBuilt", [
      {
        do: "exchange",
        from: { cash: 2 },
        to: { ore: 1 },
        most: 3,
        who: "actor",
      },
    ]);
    const skill = find(start.def, start.tab, A);
    const paying = whilePaying(start.def, A, skill, `${start.tab}.0`);
    const place = paying.tab.replace(/\.do$/, "");
    expect(at(paying.def, place)).toMatchObject({
      who: "any",
      pay: { cash: 2 },
      for: { ore: 1 },
      most: 3,
    });
    const back = onceBuilt(paying.def, A, find(paying.def, paying.tab, A));
    expect(at(back.def, back.tab)).toEqual(at(start.def, start.tab));
    expect(faults(back.def)).toEqual([]);
  });
  it("永续换成按钮，写好的积木不丢；放不下的先说出来", () => {
    const { blocks, asked } = startsOf("on.gained");
    const trade = { do: "exchange", from: { score: 1 }, to: { prime: 1 } };
    for (const side of [A, undefined])
      for (const type of ["quick", "main", "free", "varies", "once"] as const) {
        const start = addSkill(
          martin,
          side,
          "on.gained",
          blocks,
          undefined,
          asked,
        );
        const skill = find(start.def, start.tab, side);
        expect(lostBy(start.def, side, skill, type)).toEqual([]);
        const next = retype(start.def, side, skill, type);
        // 按钮里没有「这次得到多少」，只留换一次
        expect(at(next.def, next.tab)).toEqual([trade]);
        expect(find(next.def, next.tab, side).type).toBe(type);
        expect(faults(next.def)).toEqual([]);
        const back = retype(
          next.def,
          side,
          find(next.def, next.tab, side),
          "on.gained",
        );
        expect(at(back.def, back.tab)).toEqual(blocks);
        expect(askedIn(back.def, side, find(back.def, back.tab, side))).toBe(
          asked,
        );
      }
    const mixed = addSkill(martin, A, "on.rivalGained", [
      { ...trade, most: "reward.score", who: "actor" },
      { do: "place" },
    ]);
    const skill = find(mixed.def, mixed.tab, A);
    const next = retype(mixed.def, A, skill, "once");
    expect(at(next.def, next.tab)).toEqual([trade, { do: "place" }]);
    expect(faults(next.def)).toEqual([]);
    // 终局计分只有一个数，积木放不下
    expect(lostBy(mixed.def, A, skill, "score")).toHaveLength(2);
    // 官方那条补贴是付造价的规则，按钮里没有
    const subsidy = skillsOf(martin, A).find((v) => v.type === "rule.subsidy")!;
    expect(lostBy(martin, A, subsidy, "once")).toEqual([
      "对手可以把 1 金券 换成造价里的 1 任意基础资源",
    ]);
  });
  it("每一种都加得上、没有错、说得出话，删掉以后和原来一样", () => {
    for (const side of [A, undefined])
      for (const { id, old } of PINS) {
        if (old || id === "extra.stack") continue;
        const own = addSkill(martin, undefined, "on.companies", [
          { do: "gain", res: { cash: 1 } },
        ]);
        const base = side ? martin : own.def;
        const next = addPin(
          base,
          side,
          side ? skillsOf(base, side)[0] : find(base, own.tab),
          id,
        );
        if (id === "extra.sharedLevel") {
          expect(find(next.def, next.tab), id).toBeTruthy();
          continue;
        }
        const skill = find(next.def, next.tab, side);
        expect(skill, id).toBeTruthy();
        expect(pinOf(next.def, skill)?.id).toBe(id);
        expect(pinWords(next.def, side ?? A, skill), id).toBeTruthy();
        // Nothing hangs on these yet, which is all the check may say.
        expect(faults(next.def), id).toEqual([]);
        expect(
          shownSkills(dropSkill(next.def, side, skill), side).map(
            (v) => v.type,
          ),
        ).toEqual(shownSkills(base, side).map((v) => v.type));
      }
  });
  it("只能有一个的规则：再加就打开原来那个；能搬到别的面，也能复制走", () => {
    const first = add(martin, "on.gained", "extra.scoreChange");
    const again = addPin(
      first.def,
      A,
      skillsOf(first.def, A)[0],
      "extra.scoreChange",
    );
    expect(again).toMatchObject({ had: true, tab: "expert.scoreChange.do" });
    const skill = find(first.def, first.tab, A);
    const asked = askFor(first.def, A, skill, "me.cash >= 3");
    expect(at(asked.def, "expert.scoreChange.when")).toBe(
      "side(5) == 'A' && (me.cash >= 3)",
    );
    const B: SideOf = { round: 3, half: "b" };
    const moved = moveSkill(asked.def, A, skill, B);
    expect(at(moved.def, "expert.scoreChange.when")).toBe(
      "side(3) == 'B' && (me.cash >= 3)",
    );
    const data = takeSkill(moved.def, B, find(moved.def, moved.tab, B));
    const pasted = pasteSkill(martin, A, data);
    expect(at(pasted.def, "expert.scoreChange")).toEqual(
      at(asked.def, "expert.scoreChange"),
    );
  });
  it("示例跟着「对什么」变，改过的不动", () => {
    const { blocks, asked } = startsOf("on.rivalGained");
    const mine = { do: "gain", res: { cash: 1 } };
    const start = addSkill(
      martin,
      A,
      "on.rivalGained",
      [...blocks, mine],
      undefined,
      asked,
    );
    const next = askFor(
      start.def,
      A,
      find(start.def, start.tab, A),
      "reward.ore >= 1",
    );
    expect(at(next.def, next.tab)).toEqual([
      {
        do: "exchange",
        from: { ore: 1 },
        to: { prime: 1 },
        most: "reward.ore",
        who: "actor",
      },
      mine,
    ]);
    const kept = askFor(
      put(next.def, `${next.tab}.0.to`, { iron: 1 }) as ModuleDef,
      A,
      find(next.def, next.tab, A),
      "reward.cash >= 1",
    );
    expect(at(kept.def, `${kept.tab}.0.from`)).toEqual({ ore: 1 });
  });
  it("只有角色牌能用的积木，写在别处会说为什么", () => {
    expect(misplaced({ do: "stay" }, "expert.on.gained.0")).toBeTruthy();
    expect(misplaced({ do: "stay" }, "roles.0.tactic.0")).toBeUndefined();
    expect(
      misplaced({ do: "marks", add: 1 }, "expert.on.gained.0"),
    ).toBeTruthy();
    expect(
      misplaced({ do: "marks", add: 1, role: "role" }, "expert.on.gained.0"),
    ).toBeUndefined();
    for (const t of Object.values(cardTemplates()).flat())
      expect(misplacedIn(t.card), t.name).toEqual([]);
  });
});
describe("改一个词，技能跟着变", () => {
  const start = startsOf("on.gained");
  const fresh = (side?: SideOf) =>
    addSkill(martin, side, "on.gained", start.blocks, undefined, start.asked);
  for (const side of [A, undefined])
    it(`${side ? "一面的" : "企业家自己的"}永续技能：换谁、换动作、换对象、换结果`, () => {
      let { def, tab } = fresh(side);
      const now = () => find(def, tab, side);
      const say = (who: Subject, verb: string, result = "do") => {
        ({ def, tab } = resay(def, side, now(), {
          who,
          verb: verbOf(verb),
          result: result as "do",
        }));
      };
      expect(askedIn(def, side, now())).toBe("reward.score >= 1");
      // Another subject keeps the object and turns the example around.
      say("rival", "gain");
      expect(now().type).toBe("on.rivalGained");
      expect(askedIn(def, side, now())).toBe("reward.score >= 1");
      expect(at(def, tab)[0].who).toBe("actor");
      // Another verb has another object, and the example goes.
      say("rival", "build");
      expect(now().type).toBe("on.rivalBuilt");
      expect(askedIn(def, side, now())).toBe("");
      expect(at(def, tab)).toEqual([]);
      ({ def, tab } = askFor(
        def,
        side,
        now(),
        "facility.color == 'red' && me.cash >= 1",
      ));
      // 减免 and 替换 are about the same buildings.
      say("rival", "build", "cut");
      expect(now().type).toBe("swap");
      expect(askedIn(def, side, now())).toBe(
        "facility.color == 'red' && me.cash >= 1",
      );
      const place = tab.replace(/\.do$/, "");
      expect(at(def, place).pay).toEqual({});
      say("any", "build", "swap");
      expect(at(def, tab.replace(/\.do$/, ""))).toMatchObject({
        who: "any",
        pay: { cash: 1 },
        for: { basic: 1 },
      });
      expect(faults(def)).toEqual([]);
      // What every sentence can ask stays, what only this one knows goes.
      say("rival", "city", "do");
      expect(askedIn(def, side, now())).toBe("me.cash >= 1");
      say("rival", "city", "rule.blocksCity");
      expect(now().type).toBe("rule.blocksCity");
      expect(askedIn(def, side, now())).toBe("me.cash >= 1");
      ({ def, tab } = askFor(def, side, now(), "place.resource == 'iron'"));
      say("rival", "city", "do");
      expect(askedIn(def, side, now())).toBe("to.resource == 'iron'");
      say("rival", "city", "rule.blocksCity");
      expect(askedIn(def, side, now())).toBe("place.resource == 'iron'");
      expect(skillLine(def, side ?? A, now())).toBe(
        "剩余游戏：对手的移动城市不能停在产异铁的资源点。",
      );
      def = dropSkill(def, side, now());
      expect(skillsOf(def, side).map((v) => v.type)).toEqual(
        skillsOf(martin, side).map((v) => v.type),
      );
    });
  it("同一个时机可以有很多个技能，搬家、复制都带着条件", () => {
    let { def, tab } = fresh();
    ({ def } = addSkill(def, undefined, "on.gained", [{ do: "place" }]));
    const own = () => skillsOf(def).filter((v) => v.type === "on.gained");
    expect(own()).toHaveLength(2);
    const data = takeSkill(def, undefined, find(def, tab));
    expect(data.asked).toBe("reward.score >= 1");
    const pasted = pasteSkill(def, A, data);
    expect(askedIn(pasted.def, A, find(pasted.def, pasted.tab, A))).toBe(
      "reward.score >= 1",
    );
    const moved = moveSkill(def, undefined, find(def, tab), A);
    def = moved.def;
    expect(own()).toHaveLength(1);
    expect(at(def, moved.tab.replace(/then$/, "if"))).toBe(
      "side(5) == 'A' && (reward.score >= 1)",
    );
    expect(faults(def)).toEqual([]);
  });
  it("老卡包里直接写在时机下面的积木还是一个技能，加了条件才搬进去", () => {
    const old = put(martin, "expert.on.placed", [
      { do: "gain", res: { cash: 1 } },
      { do: "gain", res: { score: 1 } },
    ]) as ModuleDef;
    const skill = find(old, "expert.on.placed");
    expect(askedIn(old, undefined, skill)).toBe("");
    const next = askFor(old, undefined, skill, "!slot.site.isRoad");
    expect(at(next.def, "expert.on.placed")).toEqual([
      {
        do: "if",
        if: "true && (!slot.site.isRoad)",
        then: at(old, "expert.on.placed"),
      },
    ]);
    expect(find(next.def, next.tab).type).toBe("on.placed");
    expect(
      dropSkill(next.def, undefined, find(next.def, next.tab)).expert!.on,
    ).not.toHaveProperty("placed.0");
  });
  it("牌面按句子写：对象进开头，其余写成如果", () => {
    const line = (type: SkillType, asked: string) => {
      const { def, tab } = addSkill(
        martin,
        A,
        type,
        [{ do: "gain", res: { score: 1 } }],
        undefined,
        asked,
      );
      const said = skillLine(def, A, find(def, tab, A));
      const text = at(followWords(martin, def), "expert.dilemmas.2.a");
      expect(text).toContain(said);
      return said;
    };
    expect(line("on.rivalBuilt", "facility.color == 'red'")).toBe(
      "剩余游戏：对手每次建设红色设施后：获得 1 分。",
    );
    expect(line("on.anyMoved", "owner == me")).toBe(
      "剩余游戏：每次有人移动你的影响力后：获得 1 分。",
    );
    expect(line("on.ownActed", "action == 'explore' && me.cash >= 3")).toBe(
      "剩余游戏：每次执行探索后：如果我的金券 至少 3：获得 1 分。",
    );
    const { def, tab } = addSkill(martin, A, "swap");
    const cut = put(
      put(def, tab.replace(/do$/, "pay"), {}),
      tab.replace(/do$/, "when"),
      "side(5) == 'A' && (facility.unique)",
    ) as ModuleDef;
    expect(skillLine(cut, A, find(cut, tab, A))).toBe(
      "剩余游戏：对手建设唯一设施时：少付 1 个基础资源。",
    );
  });
});
