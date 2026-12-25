/**
 * One small card of every kind, printed in the guide other AIs write cards
 * from. The tests check and play them, so what the guide shows always works.
 */
import type { ModuleDef } from "../rules/src/mods/compile.ts";

export const AI_EXAMPLES: Record<ModuleDef["kind"], ModuleDef> = {
  role: {
    id: "surveyor",
    kind: "role",
    name: "测绘员艾达",
    roles: [
      {
        id: "surveyor",
        name: "测绘员艾达",
        image: "",
        skills: ["勘测", "长期合同"],
        strategyText: "获得 5 金券。可以支付 3 金券，放置 1 个影响力。",
        tacticText:
          "持续。每次建设获得 2 金券。每收尾阶段一次，可支付 2 个基础资源，提升 1 家企业。",
        strategy: [
          { do: "gain", res: { cash: 5 } },
          {
            do: "choose",
            title: "测绘员艾达 · 策略 · 支付 3 金券放置影响力？",
            options: [
              {
                label: "支付 3 金券，放置 1 个影响力",
                when: "me.cash >= 3 && any(emptySlots())",
                then: [
                  { do: "pay", res: { cash: 3 } },
                  { do: "place", count: 1 },
                ],
              },
              { label: "不执行", idle: true, then: [] },
            ],
          },
        ],
        tactic: [{ do: "stay" }],
        lasting: {
          status: "建设得 2 金券；收尾可付 2 个基础资源提升企业。",
          on: { built: [{ do: "gain", res: { cash: 2 } }] },
          cleanupText: "测绘员艾达 · 付资源提升企业",
          cleanup: [
            {
              do: "choose",
              when: "any(canUpgrade())",
              title: "测绘员艾达 · 支付 2 个基础资源，提升 1 家企业？",
              options: [
                {
                  label: "支付 2 个基础资源",
                  when: "me.basicTotal >= 2",
                  then: [
                    { do: "payBasic", count: 2 },
                    { do: "upgrade", count: 1 },
                  ],
                },
                { label: "不执行", idle: true, then: [] },
              ],
            },
          ],
        },
        face: { figure: "figure-pilot", sub: "荒野测绘队" },
      },
    ],
  },
  facility: {
    id: "waystation",
    kind: "facility",
    name: "荒野驿站",
    facilities: [
      {
        id: "waystation",
        name: "荒野驿站",
        image: "",
        color: "blue",
        cost: { rock: 2, iron: 1 },
        cashCost: 12,
        points: 1,
        copies: 2,
        text: "入场效果：城市里每有 1 张蓝色设施，获得 2 金券。",
        entry: [
          {
            do: "gain",
            res: {
              cash: "2 * count(filter(me.facilities, f => f.color == 'blue'))",
            },
          },
        ],
        face: { figure: "view-station" },
      },
    ],
  },
  pattern: {
    id: "twin-yard",
    kind: "pattern",
    name: "双子货场",
    patterns: [
      {
        id: "twin-yard",
        name: "双子货场",
        image: "",
        level: 1,
        score: 3,
        shape: [
          [0, 0, "red"],
          [0, 1, "yellow"],
          [1, 1, "blue|red" as "blue"],
        ],
        description:
          "特殊行动：支付 4 金券，放置 1 个影响力，再移动 1 个自己的影响力。",
        cost: { cash: 4 },
        special: [{ do: "place" }, { do: "shift", whose: "self" }],
        specialText: "双子货场 · 放置并移动影响力",
      },
    ],
  },
  company: {
    id: "wild-post",
    kind: "company",
    name: "荒野邮局",
    company: {
      id: "wild-post",
      name: "荒野邮局",
      image: "",
      text: "1 级：获得 4 金券。\n2 级：可以支付 1 源岩，移动 1 个自己的影响力。\n3 级升级奖励：获得 1 分。\n4 级：获得 10 金券，每名对手获得 2 金券。\n5 级升级奖励：获得 1 至纯源石、2 分。",
      effects: {
        "1": [{ do: "gain", res: { cash: 4 } }],
        "2": [
          {
            do: "choose",
            title: "荒野邮局 · 支付 1 源岩移动影响力？",
            options: [
              {
                label: "支付 1 源岩",
                when: "me.rock >= 1 && canMove()",
                then: [
                  { do: "pay", res: { rock: 1 } },
                  { do: "shift", whose: "self" },
                ],
              },
              { label: "不执行", idle: true, then: [] },
            ],
          },
        ],
        "4": [
          { do: "gain", res: { cash: 10 } },
          { do: "gain", res: { cash: 2 }, who: "others" },
        ],
      },
      rewards: {
        "3": [{ do: "gain", res: { score: 1 } }],
        "5": [{ do: "gain", res: { prime: 1, score: 2 } }],
      },
    },
  },
  entrepreneur: {
    id: "courier",
    kind: "entrepreneur",
    name: "信使长伊恩",
    zones: {
      信件: {
        label: "信件",
        start: 0,
        see: "all",
        note: "探索和技能会用到，最多 5 封。",
      },
    },
    parts: {
      收信: [{ do: "note", name: "信件", to: "min(5, note('信件') + 1)" }],
    },
    expert: {
      id: "courier",
      name: "信使长伊恩",
      image: "",
      dilemmas: [
        {
          image: "",
          a: "立即：获得 1 封信件。\n快速行动：支付 2 金券，获得 1 封信件。",
          b: "立即：获得 6 金券。\n快速行动：弃 1 封信件，放置 1 个影响力。",
          marked: ["A", "B"],
          face: {
            print: {
              titleA: "代笔人",
              titleB: "急件",
              storyA:
                "荒野上识字的人不多，愿意听完一整个故事的更少。\n**伊恩支起一张桌子，替他们把话写下来。**",
              storyB:
                "天灾预警比车队先到，聚落等不起下一班邮车。\n**伊恩把信塞进怀里，独自上了路。**",
            },
          },
        },
        {
          image: "",
          a: "剩余游戏：每次移动城市后，获得 1 封信件。",
          b: "剩余游戏：每收尾阶段，每有 1 封信件获得 1 金券。",
          face: { print: { titleA: "沿途收件", titleB: "邮资" } },
        },
        {
          image: "",
          face: { print: { titleA: "长途邮路", titleB: "推荐信" } },
          a: "特殊行动：弃 3 封信件，移动 2 次影响力，获得 1 至纯源石。",
          b: "快速行动：弃 2 封信件，提升 1 家企业。信件有 4 封以上时不占行动。",
          marked: ["A", "B"],
        },
        {
          image: "",
          a: "分数结算时：每有 2 封信件得 1 分。",
          b: "不占行动：整局一次，弃掉全部信件，每封换成 5 金券。",
          face: { print: { titleA: "珍藏", titleB: "清空邮袋" } },
        },
      ],
      on: {
        dilemma: [
          {
            do: "if",
            if: "round == 1 && side == 'A'",
            then: [{ do: "call", name: "收信" }],
          },
          {
            do: "if",
            if: "round == 1 && side == 'B'",
            then: [{ do: "gain", res: { cash: 6 } }],
          },
        ],
        cityMoved: [
          {
            do: "if",
            if: "side(3) == 'A'",
            then: [{ do: "call", name: "收信" }],
          },
        ],
        cleanup: [
          {
            do: "if",
            if: "side(3) == 'B'",
            then: [{ do: "gain", res: { cash: "note('信件')" } }],
          },
        ],
      },
      actions: [
        {
          id: "write",
          label: "写信 · 支付 2 金券",
          timing: "quick",
          uses: 1,
          side: "A",
          when: "me.cash >= 2 && note('信件') < 5",
          do: [
            { do: "pay", res: { cash: 2 } },
            { do: "call", name: "收信" },
          ],
        },
        {
          id: "deliver",
          label: "送信 · 弃 1 封放置影响力",
          timing: "quick",
          uses: 1,
          side: "B",
          when: "note('信件') >= 1 && any(emptySlots())",
          do: [
            { do: "note", name: "信件", to: "note('信件') - 1" },
            { do: "place" },
          ],
        },
        {
          id: "route",
          label: "长途邮路 · 弃 3 封信件",
          timing: "main",
          uses: 5,
          side: "A",
          when: "note('信件') >= 3",
          do: [
            { do: "note", name: "信件", to: "note('信件') - 3" },
            { do: "shift", whose: "self", count: 2 },
            { do: "gain", res: { prime: 1 } },
          ],
        },
        {
          id: "recommend",
          label: "推荐信 · 弃 2 封提升企业",
          timing: "quick",
          turns: [{ when: "note('信件') >= 4", timing: "free" }],
          uses: 5,
          side: "B",
          when: "note('信件') >= 2 && any(canUpgrade())",
          do: [
            { do: "note", name: "信件", to: "note('信件') - 2" },
            { do: "upgrade" },
          ],
        },
        {
          id: "clear",
          label: "清空邮袋 · 每封换 5 金券",
          timing: "free",
          uses: 7,
          side: "B",
          own: true,
          once: true,
          when: "note('信件') >= 1",
          do: [
            { do: "gain", res: { cash: "5 * note('信件')" } },
            { do: "note", name: "信件", to: "0" },
          ],
        },
      ],
      scores: [
        {
          name: "信件",
          when: "side(7) == 'A'",
          points: "note('信件') / 2",
        },
      ],
      face: { tint: "#1f6147", figure: "figure-hood", sub: "荒野邮路的主人" },
    },
  },
  scenario: {
    id: "dry-season",
    kind: "scenario",
    name: "旱季",
    note: "资源更紧，多一个集市行动和一条计分。",
    scenario: {
      rules: { cityCost: 4, rates: { rock: 6 } },
      phases: [
        {
          name: "运水阶段",
          note: "金券换源岩",
          at: "reap",
          how: "turns",
          laps: 1,
          pass: true,
          join: "me.cash >= 3",
          text: "采集之前，每人可以支付 3 金券，获得 1 源岩。",
          do: [
            { do: "pay", res: { cash: 3 } },
            { do: "gain", res: { rock: 1 } },
          ],
        },
      ],
      moments: [
        {
          name: "水荒",
          at: "round",
          when: "me.rock >= 5",
          text: "回合开始时，源岩有 5 个以上的玩家失去 1 源岩，获得 2 金券。",
          do: [
            { do: "pay", res: { rock: 1 } },
            { do: "gain", res: { cash: 2 } },
          ],
        },
      ],
      actions: [
        {
          id: "well",
          label: "打井 · 支付 6 金券",
          timing: "quick",
          when: "me.cash >= 6",
          limit: 1,
          per: "round",
          text: "每回合一次：支付 6 金券，获得 3 源岩。",
          do: [
            { do: "pay", res: { cash: 6 } },
            { do: "gain", res: { rock: 3 } },
          ],
        },
      ],
      scores: [
        {
          name: "蓝色设施",
          points: "count(filter(me.facilities, f => f.color == 'blue'))",
          text: "城市里每有 1 张蓝色设施得 1 分。",
        },
      ],
    },
  },
};
