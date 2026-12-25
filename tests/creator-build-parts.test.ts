import { describe, expect, it } from "vitest";
import { applyCommand, getLegalActions } from "../packages/rules/src/engine.ts";
import { payWays, wayText } from "../packages/rules/src/fan/swaps.ts";
import type { Block } from "../packages/rules/src/mods/blocks.ts";
import type {
  ExpertDef,
  ModuleDef,
} from "../packages/rules/src/mods/compile.ts";
import { inspect } from "../packages/rules/src/mods/pack.ts";
import { cardTemplates } from "../packages/shared/card-templates.ts";
import { problemsOf, tidyPack } from "../packages/shared/ai-cards.ts";
import type { SideOf } from "../apps/web/src/creator/dilemma.ts";
import { doerIn, withDoer } from "../apps/web/src/creator/block-edit.ts";
import { at, namesAt, put, voiceAt } from "../apps/web/src/creator/model.ts";
import {
  addPin,
  dropPin,
  onceBuilt,
  partsIn,
  whilePaying,
} from "../apps/web/src/creator/pins.ts";
import {
  describe as describe_,
  explainField,
  sayBlock,
  speaking,
} from "../apps/web/src/creator/words.ts";
import { skillLine } from "../apps/web/src/creator/say-card.ts";
import { verbOf } from "../apps/web/src/creator/sentence.ts";
import {
  addSkill,
  pasteSkill,
  resay,
  skillsOf,
  takeSkill,
} from "../apps/web/src/creator/skills.ts";
import {
  expert,
  go,
  packOf,
  settle,
  table,
  wallet,
} from "./fixtures/pack-table.ts";

const gain = (res: object, more = {}): Block => ({ do: "gain", res, ...more });
const swap = {
  index: 0,
  owner: "a",
  source: "测试员",
  pay: { cash: 1 },
  for: { basic: 1 },
  most: 1,
};
const cut = { ...swap, index: 1, pay: {}, for: { ore: 1 } };

describe("一个技能里放好几块", () => {
  it("减免都算上，代替的可以一起用；不同技能的还是各选各的", () => {
    const team = [
      { ...cut, group: 0 },
      { ...cut, index: 2, for: { rock: 1 }, group: 0 },
      { ...swap, group: 0 },
    ];
    expect(payWays({ rock: 2, ore: 1 }, team).map(wayText)).toEqual([
      "少付 1 源石，少付 1 源岩：1 源岩、0 源石、0 异铁、0 金券",
      "少付 1 源石，少付 1 源岩，1 金券替代 1 源岩：0 源岩、0 源石、0 异铁、1 金券",
    ]);
    const two = [
      { ...swap, group: 0 },
      { ...swap, index: 1, pay: { prime: 1 }, for: { cash: 5 }, group: 0 },
    ];
    expect(payWays({ rock: 1, cash: 5 }, two).map(wayText)).toEqual([
      "照常支付：1 源岩、0 源石、0 异铁、5 金券",
      "1 至纯源石替代 5 金券：1 源岩、0 源石、0 异铁、0 金券、1 至纯源石",
      "1 金券替代 1 源岩：0 源岩、0 源石、0 异铁、6 金券",
      "1 金券替代 1 源岩，1 至纯源石替代 5 金券：0 源岩、0 源石、0 异铁、1 金券、1 至纯源石",
    ]);
    expect(payWays({ rock: 2, ore: 1 }, [cut, swap]).map(wayText)).toHaveLength(
      3,
    );
  });

  const rivalBuilds = (more: Partial<ExpertDef>, ...answers: string[]) => {
    const { g, me } = table(expert({}, [], more));
    const rival = g.players[(g.active + 1) % 3];
    g.active = rival.seat;
    Object.assign(rival.wallet, {
      rock: 9,
      ore: 9,
      iron: 9,
      prime: 0,
      cash: 9,
    });
    const offer = getLegalActions(g, rival.id).find((a) =>
      /建设/.test(a.label),
    )!;
    const next = applyCommand(g, rival.id, offer.command);
    const way = next.decision!.options.find((o) =>
      / · (?!.*金券)/.test(o.label),
    )!;
    const rest = g.players.find((p) => p.id !== me && p.id !== rival.id)!.id;
    return {
      g,
      me,
      rival: rival.id,
      rest,
      ...settleOn(next, way.label, answers),
    };
  };
  const settleOn = (
    g: Parameters<typeof settle>[0],
    way: string,
    more: string[],
  ) => {
    const { g: done, asked } = settle(g, way, ...more);
    return { done, asked };
  };
  it("对手建好以后：由那名对手来做，也可以每人各做一遍；怎么付的都算", () => {
    const { g, me, rival, rest, done } = rivalBuilds(
      {
        swaps: [
          {
            pay: { cash: 1 },
            for: { basic: 1 },
            do: [{ do: "letDo", who: "actor", body: [gain({ prime: 5 })] }],
            also: [{ pay: {}, for: { cash: 50 } }],
            when: "facility != ''",
            after: [
              {
                do: "letDo",
                who: "actor",
                body: [
                  gain({ prime: 1 }),
                  { do: "if", if: "host != me", then: [gain({ prime: 1 })] },
                ],
              },
              gain({ prime: 7 }),
            ],
          },
        ],
      },
      "照常支付",
    );
    const got = (id: string) => wallet(done, id).prime - wallet(g, id).prime;
    expect(got(rival)).toBe(2);
    expect(got(me)).toBe(7);
    expect(got(rest)).toBe(0);
  });
  it("这样付了以后：由那名对手来做", () => {
    const { g, me, rival, done } = rivalBuilds(
      {
        swaps: [
          {
            pay: { cash: 1 },
            for: { basic: 1 },
            do: [{ do: "letDo", who: "actor", body: [gain({ prime: 5 })] }],
          },
        ],
      },
      "金券替代",
    );
    expect(wallet(done, rival).prime - wallet(g, rival).prime).toBe(5);
    expect(wallet(done, me).prime).toBe(wallet(g, me).prime);
  });
  it("每名对手各做一遍，自己选自己的；后面的积木还是我做", () => {
    const { g, me } = table(
      expert({}, [
        {
          do: "letDo",
          who: "others",
          body: [{ do: "gain", res: { prime: "me == host ? 9 : 2" } }],
        },
        { do: "letDo", who: "me", body: [gain({ rock: 1 })] },
        gain({ ore: 1 }),
      ]),
    );
    const { g: next } = go(g, me);
    for (const p of g.players)
      expect(wallet(next, p.id).prime - p.wallet.prime).toBe(
        p.id === me ? 0 : 2,
      );
    expect(wallet(next, me).rock - wallet(g, me).rock).toBe(1);
    expect(wallet(next, me).ore - wallet(g, me).ore).toBe(1);
  });
  it("由我指定一名：只有选中的那名来做，里面的「我」是他", () => {
    const list = withDoer(
      { list: [gain({ prime: 3 }), gain({ prime: 1 }, { who: "host" })] },
      "list",
      undefined,
      "others",
    ).list as Block[];
    const { g, me } = table(expert({}, list));
    const [, other] = g.players.filter((p) => p.id !== me);
    const { g: next, asked } = go(g, me, other.name);
    expect(asked[0]).toBe(`${me}|指定一名玩家来做`);
    for (const p of g.players)
      expect(wallet(next, p.id).prime - p.wallet.prime).toBe(
        p.id === me ? 1 : p.id === other.id ? 3 : 0,
      );
  });
  it("写错的地方照样指得出来，一共最多 12 种", () => {
    const part = { pay: { cash: 1 }, for: { basic: 1 } };
    const bad = expert({}, [gain({ cash: 1 })], {
      swaps: [
        { ...part, also: [{ pay: {}, for: {} }], after: [{ do: "nope" }] },
      ],
    });
    expect(inspect(packOf(bad)).map((v) => v.at)).toEqual([
      "cards.0.expert.swaps.0.also.0.for",
      "cards.0.expert.swaps.0.after.0",
    ]);
    const many = expert({}, [gain({ cash: 1 })], {
      swaps: [{ ...part, also: Array.from({ length: 12 }, () => part) }],
    });
    expect(inspect(packOf(many)).map((v) => v.text)).toEqual([
      "付法最多 12 种",
    ]);
  });
});

describe("创作台：付造价的时候、建好以后", () => {
  const martin = cardTemplates().entrepreneur.find((t) =>
    t.name.includes("马丁"),
  )!.card;
  const A: SideOf = { round: 5, half: "a" };
  const find = (def: ModuleDef, tab: string) =>
    skillsOf(def, A).find((v) => v.tab === tab)!;
  const faults = (def: ModuleDef) => problemsOf(tidyPack({ cards: [def] }));
  const line = (def: ModuleDef, tab: string) =>
    skillLine(def, A, find(def, tab));
  const made = () => {
    const start = addSkill(martin, A, "on.rivalBuilt", [gain({ rock: 1 })]);
    const one = addPin(start.def, A, find(start.def, start.tab), "cut");
    return addPin(one.def, A, find(one.def, one.tab), "swap");
  };
  it("里面的积木说「该玩家」，不说「我」；外面的照旧", () => {
    const block: Block = { do: "gain", res: { cash: "me.score" } };
    const say = () => sayBlock(block);
    expect(speaking("该玩家", say)).toContain("该玩家的分数");
    expect(say()).toContain("我的分数");
    expect(speaking("该玩家", () => explainField("others"))).toBe(
      "该玩家以外的所有玩家",
    );
    const lines = describe_([{ do: "letDo", who: "actor", body: [block] }], "");
    expect(lines.map((l) => l.text).join()).not.toMatch(/我/);
  });
  it("加几块都在一个技能里，牌面一段话说完", () => {
    const { def, tab, part } = made();
    expect(part).toBe(1);
    expect(partsIn(def, find(def, tab))).toHaveLength(2);
    expect(line(def, tab)).toBe(
      "剩余游戏：对手建设时：少付 1 个基础资源；可以支付 1 金券，代替 1 个基础资源；建好以后，获得 1 源岩。",
    );
    const after = tab.replace(/do$/, "after");
    const other = withDoer(def, after, "actor");
    expect(line(other, tab)).toContain("建好以后，由该玩家来做：获得 1 源岩");
    expect(namesAt(other, `${after}.0.body.0`)).toContain("actor");
    expect(withDoer(other, after)).toEqual(def);
    expect(voiceAt(other, `${after}.0.body.0`)).toBe("该玩家");
    expect(voiceAt(other, `${after}.0`)).toBeUndefined();
    const but = "filter(others, p => p != actor)";
    const named = withDoer(other, after, undefined, but);
    const by = doerIn(named, after)!;
    expect(by).toMatchObject({ who: "rival", among: but });
    expect(voiceAt(named, `${after}.${by.at}.0`)).toBe("指定的玩家");
    expect(namesAt(named, `${after}.${by.at}.0`)).toContain("host");
    expect(line(named, tab)).toContain(
      "由我指定的 1 名其他对手来做：获得 1 源岩",
    );
    expect(faults(named)).toEqual([]);
    expect(withDoer(named, after)).toEqual(def);
    expect(faults(other)).toEqual([]);
  });
  it("删一块留一块；删光了，建好以后的还在；整个搬走也不少东西", () => {
    const { def, tab } = made();
    const place = tab.replace(/\.do$/, "");
    const data = takeSkill(def, A, find(def, tab));
    const pasted = pasteSkill(martin, A, data);
    expect(at(pasted.def, pasted.tab.replace(/\.do$/, ""))).toEqual(
      at(def, place),
    );
    const left = dropPin(def, A, find(def, tab), false)!;
    expect(at(left.def, `${place}.pay`)).toEqual({ cash: 1 });
    expect(at(left.def, `${place}.also`)).toBeUndefined();
    const none = dropPin(left.def, A, find(left.def, left.tab), false)!;
    expect(find(none.def, none.tab).type).toBe("on.rivalBuilt");
    expect(at(none.def, none.tab)).toEqual([gain({ rock: 1 })]);
    expect(at(left.def, `${place}.when`)).toBe(at(def, `${place}.when`));
    const verb = verbOf("explore");
    const moved = resay(def, A, find(def, tab), {
      who: "rival",
      verb,
      result: "do",
    });
    expect(at(moved.def, moved.tab)).toEqual([gain({ rock: 1 })]);
  });
  it("「什么时候换」在同一个技能里来回换；句子改成我，就没有那名对手", () => {
    const { def, tab } = made();
    const late = onceBuilt(def, A, find(def, tab), 1);
    const after = tab.replace(/do$/, "after");
    expect(late.tab).toBe(tab);
    expect(at(late.def, after)).toHaveLength(2);
    expect(at(late.def, `${after}.0.do`)).toBe("exchange");
    const again = whilePaying(late.def, A, find(late.def, tab), `${after}.0`);
    expect(again.made).toBe(false);
    expect(partsIn(again.def, find(again.def, tab))).toHaveLength(2);
    expect(at(again.def, after)).toHaveLength(1);
    const theirs = withDoer(withDoer(def, after, "actor"), tab, "others");
    const mine = resay(theirs, A, find(theirs, tab), {
      who: "me",
      verb: verbOf("build"),
      result: "swap",
    });
    expect(doerIn(mine.def, after)).toBeUndefined();
    expect(doerIn(mine.def, tab)?.who).toBe("others");
    expect(faults(put(mine.def, "name", "马丁"))).toEqual([]);
  });
});
