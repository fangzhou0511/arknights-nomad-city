/**
 * The official roles, facilities, patterns and companies put together again
 * from blocks, as templates to learn from and to change. What is printed on
 * them comes from the rules' own tables; only the effects are written here.
 * The tests play them beside the official ones.
 */
import {
  ENTERPRISE_IMAGES,
  ENTERPRISE_NAMES,
  ENTERPRISE_TEXT,
  FACILITY_BY_ID,
  FACILITY_EFFECT_TEXT,
  PATTERN_BY_ID,
  ROLE_BY_ID,
} from "../data.ts";
import {
  ORIPATHY_ENTERPRISE_TEXT,
  oripathyEnterpriseImage,
} from "../oripathy-data.ts";
import type { Block, Choice, Field } from "./blocks.ts";
import type {
  CompanyDef,
  FacilityDef,
  ModuleDef,
  PatternDef,
  RoleDef,
} from "./compile.ts";

type Res = Partial<
  Record<"rock" | "ore" | "iron" | "prime" | "cash" | "score", Field>
>;
const NAMES = {
  rock: "源岩",
  ore: "源石",
  iron: "异铁",
  prime: "至纯源石",
  cash: "金券",
  score: "分",
};
const gain = (res: Res | string, who?: string): Block => ({
  do: "gain",
  res,
  ...(who ? { who } : {}),
});
const pay = (res: Res | string, who?: string): Block => ({
  do: "pay",
  res,
  ...(who ? { who } : {}),
});
const run = (name: string, fields: Record<string, unknown> = {}): Block => ({
  do: name,
  ...fields,
});
const place = (count: Field = 1) => run("place", { count });
const shift = (count: Field = 1) => run("shift", { count });
const remove = (count: Field = 1, whose = "any") =>
  run("remove", { count, whose });
const set = (name: string, to: string) => run("set", { name, to });
const when = (test: string, then: Block[], other?: Block[]): Block => ({
  do: "if",
  if: test,
  then,
  ...(other ? { else: other } : {}),
});
const choose = (
  title: string,
  options: Choice[],
  more: Record<string, unknown> = {},
): Block => ({ do: "choose", title, options, ...more });
/** One option for each item of a list. */
const each = (
  list: string,
  as: string,
  label: string,
  then: Block[],
  more: Partial<Choice> = {},
): Choice => ({ each: list, as, label, ...more, then });
/** 「可以支付……」：the player may decline, and is not asked without the means. */
const may = (cost: Res, then: Block[], what?: string): Block =>
  choose(
    what ??
      `可选：支付 ${Object.entries(cost)
        .map(([k, n]) => `${n} ${NAMES[k as keyof typeof NAMES]}`)
        .join("、")}`,
    [
      {
        label: "执行",
        when: `canPay({${Object.entries(cost)
          .map(([k, n]) => `${k}: ${n}`)
          .join(", ")}})`,
        then: [pay(cost), ...then],
      },
      { label: "跳过", idle: true, then: [] },
    ],
  );
const company = (then: Block[], list = "companies"): Choice =>
  each(list, "c", "{c.companyName}", then, { image: "c.companyImage" });
/** Picks unlocked effects of level 1 and 2, each only once. */
const lowTriggers = (times: number): Block[] => [
  set("用过的", "[]"),
  {
    do: "repeat",
    times,
    body: [
      choose("选择一个已解锁的 1–2 级企业特效", [
        each(
          "filter(flat(companies, c => map(filter(levels(c), n => n <= 2), n => ({c: c, n: n}))), v => !any(用过的, u => u.c == v.c && u.n == v.n))",
          "v",
          "{v.c.companyName} · {v.n} 级",
          [
            set("用过的", "用过的 + [v]"),
            run("triggerAt", { company: "v.c", level: "v.n" }),
          ],
          { image: "v.c.companyImage" },
        ),
      ]),
    ],
  },
];

type RoleRules = Pick<RoleDef, "strategy" | "tactic" | "lasting" | "dice"> & {
  /** More roles that come with the card. */
  flows?: string[];
};
const short = (id: string) => id.replace(/^o-/, "");
const ROLES: Record<string, RoleRules> = {
  liskarm: {
    strategy: [
      place(2),
      run("later", {
        body: [
          run("remove", {
            count: 1,
            whose: "self",
            source: "雷蛇 · 策略",
          }),
        ],
      }),
    ],
    tactic: [may({ cash: 3 }, [run("replace", { count: 1 })])],
  },
  elysium: {
    strategy: [
      choose("选择持有数量最少的基础资源", [
        each(
          "filter(basics, r => held(r) == min(me.rock, me.ore, me.iron))",
          "r",
          "{r.resourceName}",
          [gain("some(r, 4)")],
        ),
      ]),
    ],
    tactic: [may({ ore: 3 }, [run("city", { free: true, requiredOwn: true })])],
  },
  texas: {
    strategy: [
      gain({ cash: 12 }),
      run("takeMarket", { count: 1, bottom: true }),
    ],
    tactic: [may({ cash: 3 }, [remove(), shift(2)])],
  },
  cannott: {
    strategy: [
      run("sell", { prices: { rock: 3, ore: 3, iron: 4, prime: 15 } }),
    ],
    tactic: [
      choose("选择强制出售的资源种类", [
        each("basics", "r", "{r.resourceName}", [
          {
            do: "each",
            in: "players",
            as: "p",
            body: [
              set("n", "held(r, p)"),
              { ...pay("some(r, n)", "p"), plain: true },
              gain({ cash: "n * 2" }, "p"),
            ],
          },
        ]),
      ]),
      gain({ score: 1 }),
    ],
  },
  tinman: {
    strategy: [
      gain({ score: 1 }),
      may({ cash: 12 }, [gain({ prime: 1 })]),
      may({ cash: 15 }, [gain({ prime: 1 })]),
    ],
    tactic: [
      set("收回的", "me.recallable"),
      {
        do: "each",
        in: "收回的",
        as: "r",
        body: [run("moveRole", { role: "r", from: "discard", to: "hand" })],
      },
      {
        do: "repeat",
        times: "count(收回的)",
        body: [
          choose("选择收回一张弃牌的奖励", [
            { label: "获得 5 金券", then: [gain({ cash: 5 })] },
            { label: "移动一个影响力", then: [shift()] },
          ]),
        ],
      },
    ],
  },
  mountain: {
    strategy: [run("publicRoad"), gain({ score: 1 })],
    tactic: [may({ cash: 2 }, [run("upgradeTrigger")])],
  },
  mlynar: {
    strategy: [run("upgrade", { all: true }), run("trigger")],
    tactic: [run("upgrade"), gain({ rock: 1, ore: 1, iron: 1 })],
  },
  w: {
    strategy: [
      place(3),
      run("later", {
        body: [run("remove", { count: 2, whose: "self", source: "W · 策略" })],
      }),
    ],
    tactic: [
      may({ cash: 4 }, [
        set("换过的", "[]"),
        {
          do: "repeat",
          times: 2,
          body: [
            choose("选择不同对手的影响力", [
              each(
                "filter(influence('opponent'), s => !any(换过的, p => p == s.owner))",
                "slot",
                "{slot.ownedText}",
                [
                  set("换过的", "换过的 + [slot.owner]"),
                  run("removeAt", { slot: "slot" }),
                  run("placeAt", { slot: "slot" }),
                ],
                { target: "slot.site" },
              ),
            ]),
          ],
        },
        run("retire"),
      ]),
    ],
  },
  kaltsit: {
    strategy: [run("upgrade", { count: 2 }), gain({ score: 1 })],
    tactic: [
      choose("选择企业，触发所有已解锁特效", [
        company(
          [
            set("剩下的", "levels(c)"),
            {
              do: "while",
              while: "count(剩下的) > 0",
              body: [
                choose("选择下一个企业特效的结算顺序", [
                  each("剩下的", "n", "{c.companyName} · {n} 级", [
                    set("剩下的", "without(剩下的, [n])"),
                    run("triggerAt", { company: "c", level: "n" }),
                  ]),
                ]),
              ],
            },
          ],
          "filter(companies, c => level(c) > 0)",
        ),
      ]),
      run("retire"),
    ],
  },
  closure: {
    strategy: [gain({ rock: 1, ore: 1, iron: 1 }), run("trigger")],
    tactic: [
      run("stay"),
      run("takeMarket", { count: 2, different: true, upTo: true, keep: true }),
    ],
    lasting: { status: "牌上保留了 {stored} 张设施，建完离场" },
  },
  dorothy: {
    strategy: [remove(2, "self"), place(3)],
    tactic: [run("stay", { marks: 4 })],
    lasting: {
      status: "牌上有 {marks} 个标记",
      cap: 4,
      cleanupText: "多萝西：支付两个标记，放置一次影响力",
      cleanup: [
        choose("支付两个标记，放置一次影响力", [
          {
            label: "执行",
            when: "marks(self) >= 2",
            then: [run("marks", { add: -2 }), place()],
          },
          { label: "保留标记", idle: true, then: [] },
        ]),
      ],
      on: {
        lost: [
          choose("{how}是否将被移除的影响力存入角色牌", [
            {
              label: "存入一个标记",
              when: "marker && marks(self) < 4",
              then: [run("marks", { add: 1 })],
            },
            { label: "放回供应堆", idle: true, then: [] },
          ]),
        ],
      },
    },
  },
  silverash: {
    strategy: [
      choose("选择强制出售的资源种类", [
        each("basics", "r", "{r.resourceName}", [
          choose("选择出售资源的玩家", [
            each("players", "p", "{p.name}", [
              set("n", "held(r, p)"),
              { ...pay("some(r, n)", "p"), plain: true },
              gain({ cash: "n * 4" }, "p"),
            ]),
          ]),
        ]),
      ]),
      gain({ score: 1 }),
    ],
    tactic: [
      { do: "each", in: "players", as: "p", body: [remove(1, "p")] },
      place(2),
      run("retire"),
    ],
  },
  mudrock: {
    strategy: [may({ rock: 1 }, [run("build")])],
    tactic: [run("stay")],
    lasting: {
      status: "每次收尾可以支付 2 源岩，放置 1 个影响力",
      cleanupText: "泥岩：支付 2 源岩，放置 1 个影响力",
      cleanup: [may({ rock: 2 }, [place()])],
    },
  },
  passenger: {
    strategy: [
      choose("选择对手和基础资源", [
        {
          each: "others",
          as: "p",
          options: [
            each("basics", "r", "{p.name} · {r.resourceName}", [
              set("n", "min(4, held(r, p))"),
              { ...pay("some(r, n)", "p"), plain: true },
              gain("some(r, n)"),
              gain({ score: 1 }),
              gain({ score: 1 }, "p"),
            ]),
          ],
        },
      ]),
    ],
    tactic: [run("stay", { marks: 5 })],
    lasting: {
      status: "牌上有 {marks} 个标记，每次付资源最多用 2 个",
      cap: 5,
      discardAtZero: true,
      paysBasics: 2,
    },
  },
  eunectes: {
    strategy: [run("city", { free: true, pushAway: true })],
    tactic: [
      run("takeMarket", { count: 2, different: true, upTo: true }),
      gain({ iron: 3 }),
    ],
  },
  "o-amiya": {
    strategy: [run("operative")],
    tactic: [run("stay")],
    lasting: {
      status: "下一张角色牌连用策略和计谋，然后这张离场",
      dual: true,
    },
  },
  "o-silence": {
    strategy: [
      choose("执行场上一张Ⅰ级样式的特殊行动", [
        each(
          "filter(patterns, k => k.patternLevel == 1 && canSpecial(k))",
          "k",
          "{k.patternName}",
          [run("patternAction", { pattern: "k" })],
          { image: "k.patternImage" },
        ),
      ]),
    ],
    tactic: [
      { ...run("lockRegion", { region: "me.city.region" }), when: "me.city" },
      gain({ score: 1 }),
    ],
  },
  "o-ceobe": {
    strategy: [may({ ore: 1 }, [run("actNow")])],
    dice: { text: "刻俄柏掷出 {die}", side: "tactic" },
    tactic: [
      run("dice", { sides: 6, as: "die", log: "刻俄柏掷出 {die}" }),
      when("die <= 2", [remove(), place(2)]),
      when("die == 3 || die == 4", [gain({ prime: 2 })]),
      when("die >= 5", [
        run("actNow", { special: true }),
        choose("把这张牌交给一位对手", [
          each("others", "p", "{p.name}", [
            when(
              "me.selected == self",
              [
                run("moveRole", {
                  role: "self",
                  from: "selected",
                  to: "hand",
                  toWho: "p",
                }),
              ],
              [run("moveRole", { role: "self", to: "hand", toWho: "p" })],
            ),
          ]),
        ]),
      ]),
    ],
  },
  "o-swire": {
    strategy: lowTriggers(2),
    tactic: [
      set("伙伴", "[]"),
      {
        do: "repeat",
        times: 2,
        body: [
          choose("邀请至多两位对手放置标记", [
            each(
              "filter(others, p => p.stock > 0 && !any(伙伴, q => q == p))",
              "p",
              "{p.name}",
              [set("伙伴", "伙伴 + [p]")],
            ),
            {
              label: "确认 {count(伙伴)} 位合作伙伴",
              idle: true,
              then: [run("break")],
            },
          ]),
        ],
      },
      when("count(伙伴) > 0", [
        run("stay"),
        {
          do: "each",
          in: "伙伴",
          as: "p",
          body: [run("guestMark", { who: "p", add: "add" })],
        },
      ]),
    ],
    lasting: {
      status: "牌上有 {guests} 个合作伙伴的标记",
      cleanupText: "诗怀雅：移除标记，获得 6 金券并提升合作等级",
      cleanup: [
        choose("选择返还的合作标记", [
          each("guests(self)", "p", "{p.name}", [
            run("guestMark", { who: "p", add: "remove" }),
            { ...run("endStay"), when: "count(guests(self)) == 0" },
            choose("两位玩家提升同一家企业", [
              company([
                run("upgradeAt", { company: "c" }),
                run("upgradeAt", { company: "c", who: "p" }),
              ]),
            ]),
            gain({ cash: 6 }),
          ]),
        ]),
      ],
    },
  },
  "o-hellagur": {
    strategy: [
      run("placeOrRemove", { count: 3 }),
      run("later", {
        body: [
          run("remove", { count: 2, whose: "self", source: "赫拉格 · 策略" }),
        ],
      }),
    ],
    tactic: [
      choose(
        "可先弃置一张手牌",
        [
          each(
            "me.hand",
            "r",
            "{r.roleName}",
            [run("moveRole", { role: "r", from: "hand", to: "discard" })],
            { image: "r.roleImage" },
          ),
          { label: "不弃牌，继续盖放", idle: true, then: [] },
        ],
        { secret: true },
      ),
      choose(
        "秘密盖放一张手牌或弃牌，本轮不能使用",
        [
          each(
            "unique(me.hand + me.recallable)",
            "r",
            "{r.roleName}",
            [
              run("moveRole", { role: "r", to: "selected" }),
              run("flag", { set: "turnBlocked" }),
            ],
            { image: "r.roleImage" },
          ),
        ],
        { secret: true },
      ),
    ],
  },
  "o-gavial": {
    strategy: [
      choose("免费移至任意已探索的空闲资源点", [
        each(
          "filter(nodes, n => me.city && n != me.city && n.resource && canDock(n))",
          "n",
          "{n}",
          [run("dock", { to: "n", asMove: true, placeIfCleared: true })],
          { target: "n" },
        ),
      ]),
    ],
    tactic: [
      choose("在任意资源点放置指示物", [
        each(
          "nodes",
          "n",
          "{n}",
          [run("stay"), run("mapMark", { place: "n" })],
          { target: "n" },
        ),
      ]),
    ],
    lasting: {
      status: "指示物在 {markedPlace(self)}，每次收尾转移并移动 1 个影响力",
      cleanupText: "百炼嘉维尔：转移到相邻资源点并移动影响力",
      cleanup: [
        set("现在", "markedPlace(self)"),
        {
          ...choose("转移至相邻资源点", [
            each(
              "filter(unique(flat(现在.roadsOf, r => r.ends)), n => n != 现在)",
              "n",
              "{n}",
              [
                run("mapMark", { place: "n" }),
                choose("移动该点一个影响力", [
                  each(
                    "influence('any', [n])",
                    "slot",
                    "{slot.ownedText}",
                    [run("moveFrom", { slot: "slot" })],
                    { target: "n" },
                  ),
                ]),
              ],
              { target: "n" },
            ),
          ]),
          when: "现在",
        },
      ],
    },
  },
  "o-lin": {
    strategy: [
      set("次数", "10"),
      {
        do: "while",
        while: "次数 > 0",
        body: [
          choose("剩 {次数} 次资源交易", [
            { label: "结束交易", idle: true, then: [set("次数", "0")] },
            {
              each: "[{r: 'rock', price: 3}, {r: 'ore', price: 4}, {r: 'iron', price: 5}, {r: 'prime', price: 15}]",
              as: "v",
              options: [
                {
                  when: "held(v.r) > 0",
                  label: "出售 1 {v.r.resourceName}，获得 {v.price} 金券",
                  then: [
                    pay("some(v.r, 1)"),
                    gain({ cash: "v.price" }),
                    set("次数", "次数 - 1"),
                  ],
                },
                {
                  when: "me.cash >= v.price - 2",
                  label: "支付 {v.price - 2} 金券，购入 1 {v.r.resourceName}",
                  then: [
                    pay({ cash: "v.price - 2" }),
                    gain("some(v.r, 1)"),
                    set("次数", "次数 - 1"),
                  ],
                },
              ],
            },
          ]),
        ],
      },
    ],
    tactic: [run("stay", { marks: 2 })],
    lasting: {
      status: "牌上有 {marks} 个标记",
      cap: 2,
      discardAtZero: true,
      cleanupText: "林：可移除标记，取走对手 10 金券",
      cleanup: [
        {
          ...choose("可消耗一个标记，取走富有对手的 10 金券", [
            { label: "保留标记", idle: true, then: [] },
            { label: "只移除一个标记", then: [run("marks", { add: -1 })] },
            each("filter(others, p => p.cash >= 20)", "p", "{p.name}", [
              run("marks", { add: -1 }),
              pay({ cash: 10 }, "p"),
              gain({ cash: 10 }),
            ]),
          ]),
          when: "marks(self) > 0",
        },
      ],
    },
  },
  "o-jessica": {
    strategy: [
      choose("选择一位对手已解锁的企业特效", [
        {
          each: "others",
          as: "p",
          options: [
            {
              each: "companies",
              as: "c",
              options: [
                each(
                  "levels(c, p)",
                  "n",
                  "{p.name} · {c.companyName} {n} 级",
                  [run("triggerAt", { company: "c", level: "n" })],
                  { image: "c.companyImage" },
                ),
              ],
            },
          ],
        },
      ]),
    ],
    tactic: [
      run("buildChoose", {
        title: "失去 2 分并抵押免费建设",
        from: "[{free: true}]",
        pay: { score: 2 },
        keep: true,
      }),
    ],
    lasting: {
      status: "抵押在 {kept(self) ? kept(self).facilityName : '拆掉的设施'} 下",
      cleanupText: "涤火杰西卡：可赎回抵押，获得 2 分",
      cleanup: [
        when("kept(self)", [
          set("赎金", "kept(self).cashCost + 2"),
          choose("赎回抵押", [
            { label: "保留抵押", idle: true, then: [] },
            {
              when: "me.cash >= 赎金",
              label: "支付 {赎金} 金券，获得 2 分并收回角色",
              then: [pay({ cash: "赎金" }), gain({ score: 2 }), run("endStay")],
            },
          ]),
        ]),
      ],
    },
  },
  "o-muelsyse": {
    strategy: [
      place(),
      shift(),
      run("later", {
        text: "缪尔赛思：放置并移动一次影响力",
        body: [place(), shift()],
      }),
    ],
    tactic: [
      run("stay"),
      {
        do: "each",
        in: "[card('flow-a'), card('flow-b'), card('flow-c')]",
        as: "r",
        body: [
          choose(
            "{r.roleName} 加入手牌或弃牌",
            [
              {
                label: "加入手牌",
                then: [
                  run("moveRole", { role: "r", from: "none", to: "hand" }),
                ],
              },
              {
                label: "加入弃牌",
                then: [
                  run("moveRole", { role: "r", from: "none", to: "discard" }),
                ],
              },
            ],
            { secret: true },
          ),
        ],
      },
    ],
    lasting: {
      status: "盖放角色牌时可以额外盖放一张流形",
      on: {
        covered: [
          choose(
            "可额外盖放一张流形",
            [
              { id: "skip", label: "完成盖放", idle: true, then: [] },
              each(
                "filter(me.hand, r => any([card('flow-a'), card('flow-b'), card('flow-c')], f => f == r))",
                "r",
                "{r.roleName}",
                [run("moveRole", { role: "r", from: "hand", to: "covered" })],
                { image: "r.roleImage" },
              ),
            ],
            { secret: true, kind: "o:cover-flow" },
          ),
        ],
      },
    },
    flows: ["o-flow-a", "o-flow-b", "o-flow-c"],
  },
};
const FLOWS: Record<string, RoleRules> = {
  "o-flow-a": { strategy: [shift(2)], tactic: [place(), run("retire")] },
  "o-flow-b": {
    strategy: [
      run("takeMarket", {
        count: 2,
        bottom: true,
        different: true,
        upTo: true,
      }),
    ],
    tactic: [...lowTriggers(1), run("retire")],
  },
  "o-flow-c": {
    strategy: [
      {
        do: "repeat",
        times: 2,
        body: [
          choose("选择资源", [
            each("basics", "r", "获得 1 {r.resourceName}", [
              gain("some(r, 1)"),
            ]),
            { label: "获得 4 金券", then: [gain({ cash: 4 })] },
          ]),
        ],
      },
    ],
    tactic: [run("upgrade"), run("retire")],
  },
};

const CORES = "count(filter(me.facilities, f => f == 'core'))";
const FACILITIES: Record<string, Partial<FacilityDef>> = {
  administration: {},
  energy: {
    entry: [
      choose("选择十字相邻设施，结算其入场效果", [
        each(
          "filter(nextTo(cell), k => facilityAt(k) && (facilityAt(k).color != 'wild' || facilityAt(k).exclusive))",
          "k",
          "{facilityAt(k).facilityName}",
          [run("entry", { facility: "facilityAt(k)", cell: "k" })],
        ),
      ]),
    ],
  },
  federal: { entry: [run("firstPlayer")] },
  camp: { entry: [run("build")] },
  logistics: { entry: [run("extension")] },
  "refinery-blue": { entry: [gain({ ore: 6 })] },
  "smelter-blue": { entry: [gain({ iron: 4 })] },
  trade: {
    entry: [run("sell", { prices: { rock: 3, ore: 3, iron: 4, prime: 15 } })],
  },
  industrial: {
    price: {
      rock: "max(0, rock - (red > 0 ? 1 : 0) - (yellow > 0 ? 1 : 0) - (blue > 0 ? 1 : 0))",
    },
  },
  power: { entry: [run("city", { free: true, placeRoad: true })] },
  "quarry-yellow": { entry: [gain({ rock: 7 })] },
  excavator: { entry: [run("allocate", { count: 5 })] },
  mercenary: {
    entry: [
      choose("替换或放置一次影响力", [
        {
          label: "替换一个影响力",
          when: "any(influence('any'))",
          then: [run("replace", { count: 1 })],
        },
        {
          label: "放置一个影响力",
          when: "any(emptySlots())",
          then: [place()],
        },
      ]),
    ],
  },
  escort: { entry: [place(2)] },
  garage: {
    entry: [
      choose("选择入场效果", [
        { label: "移除一个影响力并移动一次", then: [remove(), shift()] },
        {
          label: "执行一次探索",
          when: "canExplore()",
          then: [run("explore")],
        },
      ]),
    ],
  },
  "office-red": { entry: [run("trigger")] },
  "o-rhodes-red": {
    entry: [
      choose("干员特派或提升两家不同企业", [
        { label: "干员特派", then: [run("operative")] },
        {
          label: "提升两家不同企业",
          then: [
            set("提升过的", "[]"),
            {
              do: "repeat",
              times: 2,
              body: [
                choose("选择提升的不同企业", [
                  company(
                    [
                      set("提升过的", "提升过的 + [c]"),
                      run("upgradeAt", { company: "c" }),
                    ],
                    "without(canUpgrade(), 提升过的)",
                  ),
                ]),
              ],
            },
          ],
        },
      ]),
    ],
  },
  "o-settlement": {
    used: [
      choose("是否拆除并获得 12 金券", [
        { label: "保留设施", idle: true, then: [] },
        {
          label: "放回游戏盒，获得 12 金券",
          then: [run("demolish", { cell: "cell" }), gain({ cash: 12 })],
        },
      ]),
    ],
  },
  urban: {
    entry: [
      gain({
        cash: "4 * count(filter(me.cells, k => any(nextTo(k), n => facilityAt(n) == 'core')))",
      }),
    ],
  },
  "o-urban-red": { entry: [place(CORES)] },
  "o-urban-yellow": { entry: [gain({ prime: CORES })] },
  "o-urban-blue": { entry: [gain({ cash: `12 * ${CORES}` })] },
};

const PATTERNS: Record<string, Partial<PatternDef>> = {
  military: {
    special: [place("min(3, markers)")],
    specialText: "放置 {min(3, markers)} 个影响力",
  },
  mobilize: {
    special: [run("replace", { count: 1 })],
    specialText: "替换 1 个影响力",
  },
  composite: {
    specialText: "支付 4 个资源，免费移动城市并在航道放置影响力",
    special: [
      choose("选择资源组合", [
        each(
          "filter(range(0, 3), n => canMoveCity() && canPay({ore: 1, rock: n, iron: 3 - n}))",
          "n",
          "支付 {n > 0 ? n + ' 源岩、' : ''}1 源石{n < 3 ? '、' + (3 - n) + ' 异铁' : ''}",
          [
            pay({ ore: 1, rock: "n", iron: "3 - n" }),
            run("city", { free: true, placeRoad: true }),
          ],
        ),
        { label: "跳过付费效果", idle: true, then: [] },
      ]),
    ],
  },
  relay: { declared: [gain({ rock: 1, ore: 1, iron: 1 })] },
  "city-expansion": {
    specialText: "失去 1 分，从牌堆选一张付费建设",
    special: [
      pay({ score: 1 }),
      run("build", { from: "deck" }),
      run("shuffleDeck"),
    ],
  },
  outpost: {
    specialText: "在城市所在处放置 2 次，再移动 {markers} 次",
    special: [run("place", { count: 2, at: "[me.city]" }), shift("markers")],
  },
  commercial: {
    specialText: "获得 4 金券或 1 个基础资源，再执行一次主要行动",
    special: [
      choose("选择奖励", [
        { label: "4 金券", then: [gain({ cash: 4 })] },
        each("basics", "r", "1 {r.resourceName}", [gain("some(r, 1)")]),
      ]),
      run("extraMain"),
    ],
  },
  "enterprise-park": {
    specialText: "同一家企业提升两级",
    special: [run("upgrade", { count: 2 })],
  },
  "industrial-core": {
    specialText: "支付 6 金券，执行两次主要行动",
    special: [
      may({ cash: 6 }, [
        run("extraMain", { special: true }),
        run("extraMain", { special: true }),
      ]),
    ],
  },
  efficient: {
    specialText: "支付 3 源石，免费移动城市两次",
    special: [
      may({ ore: 3 }, [
        run("city", { free: true }),
        run("city", { free: true }),
      ]),
    ],
  },
  "command-center": {
    specialText: "执行一次主要行动，本轮可连用策略和计谋",
    keepsRoles: true,
    special: [run("flag", { set: "dualNow" }), run("extraMain")],
  },
  security: {
    specialText: "依次执行两次：替换、放置或移除影响力",
    special: [
      {
        do: "repeat",
        times: 2,
        body: [
          choose("选择行动", [
            {
              label: "支付 2 源岩、1 异铁，替换一个影响力",
              when: "canPay({rock: 2, iron: 1})",
              then: [pay({ rock: 2, iron: 1 }), run("replace", { count: 1 })],
            },
            {
              label: "放置影响力，获得 1 源石",
              then: [place(), gain({ ore: 1 })],
            },
            {
              label: "移除影响力，获得 2 异铁",
              then: [remove(), gain({ iron: 2 })],
            },
          ]),
        ],
      },
    ],
  },
  "o-emerging": { declared: [run("build", { nonWild: true })] },
  "o-management": {
    declared: [
      choose("收回一个Ⅱ级样式标记", [
        each(
          "filter(me.claims, k => k.patternLevel == 2)",
          "k",
          "{k.patternName}",
          [run("claim", { pattern: "k", add: "remove" }), gain({ prime: 1 })],
        ),
      ]),
    ],
  },
  "o-offices": {
    specialText: "同一家企业提升两级，再触发它的一个特效",
    special: [
      choose("同一家企业提升两次后触发", [
        company([
          run("upgradeAt", { company: "c", count: 2 }),
          run("trigger", { company: "c" }),
        ]),
      ]),
    ],
  },
};

const points = (score: number) => [gain({ score })];
const lab = (name: string, levels: [string, Block[]][]): Block =>
  when(
    `note('科室') == '${name}'`,
    levels.map(([level, then]) => ({
      do: "if",
      if: `level == ${level}`,
      then: then.map((b) =>
        b.do === "choose" && b.title.startsWith("可选")
          ? { ...b, title: `${name} ${level} 级奖励：${b.title}` }
          : b,
      ),
    })),
  );
const labs = (also: string) =>
  choose("选择科室", [
    ...["工程科", "防卫科", "结构科"].map((label) => ({
      label,
      when: also || `note('科室') != '${label}'`,
      then: [run("note", { name: "科室", to: `'${label}'`, who: "players" })],
    })),
  ]);
type CompanyRules = Pick<CompanyDef, "effects" | "rewards"> &
  Pick<ModuleDef, "parts" | "zones">;
const COMPANIES: Record<string, CompanyRules> = {
  rhodes: {
    effects: {
      1: [run("upgrade", { except: "company" })],
      2: [
        run("place", { count: 1, at: "roads" }),
        gain({ cash: "count(influence('self', roads))" }),
      ],
      3: [
        choose("收回一张弃牌，其余手牌弃置", [
          each(
            "me.recallable",
            "r",
            "{r.roleName}",
            [
              run("moveRole", { role: "r", from: "discard", to: "none" }),
              {
                do: "each",
                in: "me.hand",
                as: "h",
                body: [
                  run("moveRole", { role: "h", from: "hand", to: "discard" }),
                ],
              },
              run("moveRole", { role: "r", from: "none", to: "hand" }),
              gain({ cash: 10 }),
            ],
            { image: "r.roleImage" },
          ),
        ]),
      ],
    },
    rewards: { 4: [run("operative", { select: true })], 5: points(2) },
  },
  heide: {
    effects: {
      1: [gain({ rock: 4 })],
      2: [may({ rock: 2 }, [gain({ cash: 15 })])],
      4: [
        may({ rock: 6 }, [
          run("refreshMarket"),
          run("build", { free: true, marketOnly: true }),
        ]),
      ],
    },
    rewards: { 3: points(1), 5: points(2) },
  },
  rhine: {
    zones: {
      科室: {
        label: "激活的科室",
        note: "所有玩家共用，谁切换都一起变。",
        start: "工程科",
      },
    },
    parts: {
      科室奖励: [
        lab("工程科", [
          ["2", [gain({ rock: 3 })]],
          ["3", [gain({ iron: 2 })]],
          ["4", [may({ rock: 3 }, [run("build")])]],
          [
            "5",
            [
              may({ prime: 1 }, [
                run("build", {
                  free: true,
                  maximumCashPrice: 23,
                  marketOnly: true,
                }),
              ]),
            ],
          ],
        ]),
        lab("防卫科", [
          ["2", [gain({ cash: 7 })]],
          [
            "3",
            [
              may({ cash: 3 }, [
                choose("选择替换一次或移动两次影响力", [
                  {
                    label: "替换一次",
                    then: [run("replace", { count: 1 })],
                  },
                  { label: "移动两次", then: [shift(2)] },
                ]),
              ]),
            ],
          ],
          ["4", [may({ cash: 12 }, [run("placeOrRemove", { count: 2 })])]],
          ["5", [may({ cash: 25 }, [gain({ prime: 3 })])]],
        ]),
        lab("结构科", [
          ["2", [gain({ ore: 3 })]],
          ["3", [gain({ score: 1 })]],
          ["4", [may({ ore: 3 }, [gain({ prime: 1 })])]],
          [
            "5",
            [
              run("downgrade", { company: "company", count: 1 }),
              set("level", "level(company)"),
              run("call", { name: "科室奖励" }),
            ],
          ],
        ]),
      ],
    },
    effects: {
      1: [
        labs(""),
        set("level", "level(company)"),
        run("call", { name: "科室奖励" }),
      ],
    },
    rewards: {
      // Whoever starts with this company picks the first department.
      1: [labs("true")],
      2: [run("call", { name: "科室奖励" })],
      3: [run("call", { name: "科室奖励" })],
      4: [run("call", { name: "科室奖励" })],
      5: [run("call", { name: "科室奖励" })],
    },
  },
  bank: {
    effects: {
      1: [gain({ cash: 8 })],
      3: [gain({ cash: 20 }), gain({ cash: 4 }, "others")],
      4: [
        gain({ score: 1 }),
        choose("选择对手", [
          each("others", "p", "{p.name}", [pay({ score: 1 }, "p")]),
        ]),
      ],
    },
    rewards: { 5: points(3) },
  },
  raythean: {
    effects: {
      1: [gain({ ore: 3 })],
      3: [may({ ore: 2 }, [run("build")])],
      5: [run("build", { from: "deck" }), run("shuffleDeck")],
    },
    rewards: { 2: points(1), 4: points(1) },
  },
  mama: {
    effects: {
      2: [may({ score: 1 }, [gain({ cash: 20 })])],
      3: points(1),
      4: [may({ cash: 25 }, points(3))],
    },
    rewards: { 5: points(3) },
  },
  blacksteel: {
    effects: {
      1: [run("placeOrRemove", { count: 1 })],
      2: [shift(2)],
      4: [run("placeOrRemove", { count: 2 })],
    },
    rewards: { 3: points(1), 5: points(1) },
  },
  rim: {
    effects: {
      1: [gain({ rock: 1, ore: 1, iron: 1 })],
      2: [may({ cash: 4 }, [run("replace", { count: 1, nodesOnly: true })])],
      4: [may({ score: 1 }, [run("harvest")])],
    },
    rewards: { 3: points(1), 5: points(2) },
  },
  stonehoove: {
    effects: {
      1: [
        remove(),
        choose("放置一次或移动两次安保影响力", [
          {
            label: "放置一次",
            then: [run("security", { what: "place", count: 1 })],
          },
          {
            label: "移动两次",
            then: [run("security", { what: "move", count: 2 })],
          },
        ]),
      ],
      2: [
        run("security", { what: "place", count: 2 }),
        choose("移除一个自己的影响力以提升合作等级", [
          each(
            "influence('self')",
            "slot",
            "{slot.slotText}",
            [
              run("removeAt", { slot: "slot" }),
              run("upgradeAt", { company: "company" }),
            ],
            { target: "slot.site" },
          ),
        ]),
      ],
      4: [
        run("replace", { count: 1, ordinary: true }),
        run("security", { what: "move", count: 1 }),
      ],
    },
    rewards: {
      3: points(1),
      5: [
        gain({ prime: 1 }),
        run("security", { what: "place", count: 1 }),
        run("security", { what: "contract" }),
      ],
    },
  },
  maylander: {
    effects: {
      1: [gain({ cash: 4 }), run("allocate", { count: 2 })],
      2: [run("explore"), remove(1, "self")],
      3: [may({ iron: 4 }, points(2))],
    },
    rewards: { 4: [run("award")], 5: points(2) },
  },
};

const role = (id: string): ModuleDef => {
  const card = ROLE_BY_ID[id];
  const { flows = [], ...rules } = ROLES[id];
  const one = (id: string, rules: Omit<RoleRules, "flows">): RoleDef => ({
    id: short(id),
    name: ROLE_BY_ID[id].name,
    image: ROLE_BY_ID[id].image,
    strategyText: ROLE_BY_ID[id].strategy,
    tacticText: ROLE_BY_ID[id].tactic,
    ...rules,
  });
  return {
    id: short(id),
    kind: "role",
    name: card.name,
    note: "官方角色的积木版。",
    roles: [
      one(id, rules),
      ...flows.map((v) => ({ ...one(v, FLOWS[v]), extra: true })),
    ],
  };
};
const facility = (id: string): ModuleDef => {
  const card = FACILITY_BY_ID[id];
  const text = FACILITY_EFFECT_TEXT[card.effect];
  return {
    id: short(id),
    kind: "facility",
    name: card.name,
    note: "官方设施的积木版。",
    facilities: [
      {
        id: short(id),
        name: card.name,
        image: card.image,
        color: card.color,
        cost: { ...card.cost },
        cashCost: card.cashCost,
        points: card.points,
        copies: card.copies,
        ...(card.unique ? { unique: true } : {}),
        ...(text ? { text } : {}),
        ...FACILITIES[id],
      },
    ],
  };
};
const pattern = (id: string): ModuleDef => {
  const card = PATTERN_BY_ID[id];
  return {
    id: short(id),
    kind: "pattern",
    name: card.name,
    note: "官方城市样式的积木版。",
    patterns: [
      {
        id: short(id),
        name: card.name,
        image: card.image,
        level: card.level,
        score: card.score,
        shape: card.shape.map((v) => [...v]) as PatternDef["shape"],
        description: card.description,
        ...PATTERNS[id],
      },
    ],
  };
};
const enterprise = (id: string): ModuleDef => {
  const { parts, zones, ...rules } = COMPANIES[id];
  return {
    id,
    kind: "company",
    name: ENTERPRISE_NAMES[id],
    note: ORIPATHY_ENTERPRISE_TEXT[id]
      ? "官方合作企业的积木版，按感染者之城的牌面。"
      : "官方合作企业的积木版。",
    ...(parts ? { parts } : {}),
    ...(zones ? { zones } : {}),
    company: {
      id,
      name: ENTERPRISE_NAMES[id],
      image: oripathyEnterpriseImage(id) ?? ENTERPRISE_IMAGES[id],
      text: ORIPATHY_ENTERPRISE_TEXT[id] ?? ENTERPRISE_TEXT[id],
      ...rules,
    },
  };
};
export type OfficialKind = "role" | "facility" | "pattern" | "company";
let made: Record<OfficialKind, Record<string, ModuleDef>> | undefined;
/** By the official card's id. One stands for all colours of a facility. */
export const officialCards = () =>
  (made ??= {
    role: Object.fromEntries(Object.keys(ROLES).map((id) => [id, role(id)])),
    facility: Object.fromEntries(
      Object.keys(FACILITIES).map((id) => [id, facility(id)]),
    ),
    pattern: Object.fromEntries(
      Object.keys(PATTERNS).map((id) => [id, pattern(id)]),
    ),
    company: Object.fromEntries(
      Object.keys(COMPANIES).map((id) => [id, enterprise(id)]),
    ),
  });
