import { describe, expect, it } from "vitest";
import { applyCommand, getLegalActions } from "../packages/rules/src/engine.ts";
import { fanNotes } from "../packages/rules/src/fan/index.ts";
import type { ModuleDef } from "../packages/rules/src/mods/compile.ts";
import { inspect } from "../packages/rules/src/mods/pack.ts";
import { cardTemplates } from "../packages/shared/card-templates.ts";
import type { SideOf } from "../apps/web/src/creator/dilemma.ts";
import { labelsOf } from "../apps/web/src/creator/face/rich.ts";
import {
  laidOut,
  placed,
  type Track,
} from "../apps/web/src/creator/face/skill-text.ts";
import {
  followWords,
  refreshed,
  textPath,
  unsaid,
} from "../apps/web/src/creator/follow-words.ts";
import { at } from "../apps/web/src/creator/model.ts";
import { readText } from "../apps/web/src/creator/read-text.ts";
import { skillLine } from "../apps/web/src/creator/say-card.ts";
import {
  countedHead,
  headWords,
  SUBJECTS,
  uncounted,
  verbOf,
  verbsFor,
} from "../apps/web/src/creator/sentence.ts";
import {
  addSkill,
  askFor,
  everyFor,
  everyIn,
  moveSkill,
  pasteSkill,
  resay,
  retype,
  skillsOf,
  takeSkill,
} from "../apps/web/src/creator/skills.ts";
import {
  expert,
  packOf,
  player,
  table,
  wallet,
} from "./fixtures/pack-table.ts";

const martin = cardTemplates().entrepreneur.find(
  (v) => v.card.expert!.id === "martin",
)!.card;
const A: SideOf = { round: 1, half: "a" };
const B: SideOf = { round: 3, half: "b" };
const skillAt = (def: ModuleDef, side: SideOf, tab: string) =>
  skillsOf(def, side).find((v) => v.tab === tab)!;
/** 「我每累计放置 2 个影响力后，获得 1 分」 on side A. */
const counted = (every: unknown = 2) => {
  const made = addSkill(martin, A, "on.placed", [
    { do: "gain", res: { score: 1 } },
  ]);
  return everyFor(made.def, A, skillAt(made.def, A, made.tab), every);
};

describe("每累计几次", () => {
  it("牌局里：放到第 2 个才做一次，然后从头数，跨行动接着数", () => {
    const card = expert({}, [], {
      on: {
        placed: [
          {
            do: "if",
            if: "true",
            every: 2,
            then: [{ do: "gain", res: { score: 1 } }],
          },
        ],
      },
      actions: [
        {
          id: "drop",
          label: "放影响力",
          timing: "quick",
          again: true,
          do: [{ do: "place" }],
        },
      ],
    });
    expect(inspect(packOf(card))).toEqual([]);
    let { g, me } = table(card);
    const start = wallet(g, me).score;
    const seen: [number, string | undefined][] = [];
    for (let n = 0; n < 5; n++) {
      const act = getLegalActions(g, me).find((v) =>
        v.label.includes("放影响力"),
      )!;
      g = applyCommand(g, me, act.command);
      while (g.decision?.playerId === me)
        g = applyCommand(g, me, getLegalActions(g, me)[0].command);
      seen.push([
        wallet(g, me).score - start,
        fanNotes(player(g, me)).find((v) => v.label === "放置影响力后")?.value,
      ]);
    }
    expect(seen).toEqual([
      [0, "1/2"],
      [1, "0/2"],
      [1, "1/2"],
      [2, "0/2"],
      [2, "1/2"],
    ]);
  });

  it("每一种「谁做了什么」都说得出几次，也读得回来", () => {
    for (const [who] of SUBJECTS)
      for (const verb of verbsFor(who, martin)) {
        if (!verb.on?.[who]) continue;
        const head = headWords(who, verb);
        const said = countedHead(head, 3);
        expect(said, head).toMatch(/每累计.* 3 /);
        expect(uncounted(said)).toEqual({ text: head, every: 3 });
        expect(countedHead(head, 1)).toBe(head);
        expect(uncounted(head)).toEqual({ text: head });
      }
    expect(countedHead(headWords("me", verbOf("place")), 2)).toBe(
      "每累计放置 2 个影响力后",
    );
    expect(
      countedHead(headWords("rival", verbOf("build"), "红色设施"), 2),
    ).toBe("对手每累计 2 次建设红色设施后");
  });

  it("写在牌面上，读得成同样的技能", () => {
    const { def, tab } = counted();
    const line = skillLine(def, A, skillAt(def, A, tab));
    expect(line).toBe("剩余游戏：每累计放置 2 个影响力后：获得 1 分。");
    for (const text of [line, "每放置两个影响力后，获得 1 分。"]) {
      const read = readText(text, { sided: true });
      expect(read.unread).toEqual([]);
      expect(read.skills).toMatchObject([
        {
          type: "on.placed",
          every: 2,
          blocks: [{ do: "gain", res: { score: 1 } }],
        },
      ]);
    }
    // 只读「每次」的不受影响
    expect(
      readText("每次放置影响力后，获得 1 分。", { sided: true }).skills[0],
    ).not.toHaveProperty("every");
  });

  it("改次数，牌面那一段跟着改；刷新以后不变", () => {
    const { def, tab } = counted();
    const one = followWords(martin, def);
    const text = (v: ModuleDef) => String(at(v, textPath(A)));
    expect(text(one)).toContain("每累计放置 2 个影响力后：");
    const two = followWords(one, everyFor(one, A, skillAt(one, A, tab), 4).def);
    expect(text(two)).toBe(text(one).replace("累计放置 2 个", "累计放置 4 个"));
    expect(unsaid(two, A)).toEqual([]);
    expect(refreshed(two, A).text).toContain("每累计放置 4 个影响力后：");
    const none = everyFor(two, A, skillAt(two, A, tab), 1).def;
    expect(at(none, tab.replace(/then$/, "every"))).toBeUndefined();
    expect(text(followWords(two, none))).toContain("每次放置影响力后：");
  });

  it("换对象、换说法、搬动和复制都带着次数，变成按钮就没有", () => {
    const { def, tab } = counted();
    const skill = skillAt(def, A, tab);
    const every = (v: { def: ModuleDef; tab: string }, side = A) =>
      everyIn(v.def, skillAt(v.def, side, v.tab));
    expect(every(askFor(def, A, skill, "slot.site.isRoad"))).toBe(2);
    expect(
      every(
        resay(def, A, skill, {
          who: "rival",
          verb: verbOf("build"),
          result: "do",
        }),
      ),
    ).toBe(2);
    expect(every(moveSkill(def, A, skill, B), B)).toBe(2);
    expect(every(pasteSkill(def, B, takeSkill(def, A, skill)), B)).toBe(2);
    const button = retype(def, A, skill, "quick");
    expect(every(button)).toBeUndefined();
    expect(JSON.stringify(button.def)).not.toContain('"every"');
  });
});

describe("标识紧跟自己的技能", () => {
  const text = laidOut(
    "立即：获得 10 金券。\n快速行动：甲。\n之后再做乙。\n特殊行动：丙。",
    ["立即", "快速行动", "特殊行动"],
  );
  const track = (skill: Track["skill"], nth?: number): Track => ({
    kind: "round",
    skill,
    nth,
  });
  it("按标签找到是哪一段", () => {
    const labels = labelsOf(text);
    expect(labels).toEqual(["立即", "快速行动", "特殊行动"]);
    expect(labelsOf({ own: text })).toEqual(labels);
    expect(placed([track("快速行动"), track("特殊行动")], labels)).toEqual([
      1, 2,
    ]);
  });
  it("同样的标签按次序分；文字里没有的另放", () => {
    const labels = ["快速行动", "剩余游戏", "快速行动"];
    expect(placed([track("快速行动", 1)], labels)).toEqual([2]);
    expect(
      placed([track("快速行动", 0), track("快速行动", 1)], labels),
    ).toEqual([0, 2]);
    expect(placed([track("特殊行动", 0), track(undefined)], labels)).toEqual([
      -1, -1,
    ]);
    // 两个行动合用的，跟着「战术行动」；只有它一个时照官方印在牌底
    const tactic = ["战术行动", "快速行动"];
    expect(placed([track(undefined), track("快速行动", 0)], tactic)).toEqual([
      0, 1,
    ]);
    expect(placed([track(undefined)], tactic)).toEqual([-1]);
  });
});
