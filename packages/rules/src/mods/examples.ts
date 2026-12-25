/**
 * The fan cards written in code, put together again from blocks. They are the
 * starting points the creator offers, and the tests play both versions side
 * by side to show that blocks can do what code does.
 */
import type { Block } from "./blocks.ts";
import type { FacilityDef, ModuleDef } from "./compile.ts";
import { LARGE_EXAMPLES } from "./examples-large.ts";

const art = (file: string) => `/assets/fan/${file}.webp`;
const GOODS =
  "[{id: 'rock', name: '源岩', price: 3}, {id: 'ore', name: '源石', price: 3}, {id: 'iron', name: '异铁', price: 4}]";
const skip = (label = "不执行", then: Block[] = []) => ({
  id: "skip",
  label,
  idle: true,
  then,
});
const anyRole = (then: Block[]) => ({
  each: "me.recallable",
  as: "role",
  label: "{role.roleName}",
  image: "role.roleImage",
  then,
});

const amiyaCaster: ModuleDef = {
  id: "amiya-caster",
  kind: "role",
  name: "阿米娅·术士",
  roles: [
    {
      id: "amiya-caster",
      name: "阿米娅·术士",
      image: art("238"),
      strategyText: "获得 10 金券；选择一家企业触发。",
      tacticText:
        "可支付 10 金券提升一家企业。持续，每收尾阶段一次，可支付合计 3 个基础资源或 10 金券提升一家企业。",
      skills: ["情绪感知", "合作协议"],
      strategy: [
        { do: "gain", res: { cash: 10 } },
        { do: "trigger", source: "阿米娅·术士 · 策略" },
      ],
      tactic: [
        {
          do: "choose",
          when: "any(canUpgrade())",
          title: "阿米娅·术士 · 计谋 · 付费提升企业",
          options: [
            {
              id: "cash",
              label: "支付 10 金券",
              when: "me.cash >= 10",
              then: [
                { do: "pay", res: { cash: 10 } },
                { do: "upgrade", source: "阿米娅·术士 · 计谋" },
              ],
            },
            skip(),
          ],
        },
        { do: "stay" },
      ],
      lasting: {
        status: "每收尾阶段一次，可支付 3 个基础资源或 10 金券提升一家企业。",
        cleanupText: "阿米娅·术士 · 计谋 · 付费提升企业",
        cleanup: [
          {
            do: "choose",
            when: "inPlay(self) && any(canUpgrade())",
            title: "阿米娅·术士 · 计谋 · 付费提升企业",
            options: [
              {
                id: "cash",
                label: "支付 10 金券",
                when: "me.cash >= 10",
                then: [
                  { do: "pay", res: { cash: 10 } },
                  { do: "upgrade", source: "阿米娅·术士 · 计谋" },
                ],
              },
              {
                id: "basic",
                label: "支付 3 个基础资源",
                when: "me.basicTotal >= 3",
                then: [
                  { do: "payBasic", count: 3, source: "阿米娅·术士 · 计谋" },
                  { do: "upgrade", source: "阿米娅·术士 · 计谋" },
                ],
              },
              skip(),
            ],
          },
        ],
      },
    },
  ],
};

const amiyaMedic: ModuleDef = {
  id: "amiya-medic",
  kind: "role",
  name: "阿米娅·医疗",
  roles: [
    {
      id: "amiya-medic",
      name: "阿米娅·医疗",
      image: art("237"),
      strategyText:
        "获得 2 源岩、2 源石、2 异铁；可弃至多 1 张手牌，再从弃牌区收回至多 1 张角色牌。",
      tacticText:
        "可支付合计 6 个基础资源，将手牌或弃牌区的 2 张不同初始角色牌放进弃牌区，并分别使用其策略或计谋。此牌用后放回游戏盒。",
      skills: ["诚挚期许", "慈悲愿景"],
      strategy: [
        { do: "gain", res: { rock: 2, ore: 2, iron: 2 } },
        {
          do: "choose",
          title: "阿米娅·医疗 · 策略 · 弃置一张手牌",
          kind: "medic-exchange",
          secret: true,
          options: [
            {
              each: "me.hand",
              as: "role",
              label: "{role.roleName}",
              image: "role.roleImage",
              then: [
                { do: "moveRole", role: "role", from: "hand", to: "discard" },
              ],
            },
            skip(),
          ],
        },
        {
          do: "choose",
          title: "阿米娅·医疗 · 策略 · 收回一张弃牌",
          kind: "medic-exchange",
          options: [
            anyRole([
              { do: "moveRole", role: "role", from: "discard", to: "hand" },
            ]),
            skip(),
          ],
        },
      ],
      tactic: [
        {
          do: "choose",
          when: "count(filter(unique(me.hand + me.discard), r => r.isStarting)) >= 2 && me.basicTotal >= 6",
          title: "阿米娅·医疗 · 计谋 · 支付费用",
          options: [
            {
              id: "yes",
              label: "支付合计 6 个基础资源",
              then: [
                { do: "payBasic", count: 6, source: "阿米娅·医疗 · 计谋" },
                { do: "set", name: "chosen", to: "[]" },
                {
                  do: "repeat",
                  times: 2,
                  as: "k",
                  body: [
                    {
                      do: "choose",
                      title: "阿米娅·医疗 · 计谋 · 选择第 {k} 张初始角色",
                      kind: "medic-role",
                      secret: true,
                      options: [
                        {
                          each: "filter(unique(me.hand + me.discard), r => r.isStarting && !(r in chosen))",
                          as: "role",
                          label: "{role.roleName}",
                          image: "role.roleImage",
                          then: [
                            {
                              do: "set",
                              name: "chosen",
                              to: "chosen + [role]",
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  do: "each",
                  in: "chosen",
                  as: "role",
                  body: [
                    {
                      do: "moveRole",
                      role: "role",
                      from: "hand",
                      to: "discard",
                    },
                  ],
                },
                {
                  do: "each",
                  in: "chosen",
                  as: "role",
                  body: [
                    {
                      do: "choose",
                      title: "阿米娅·医疗 · 计谋 · 使用{role.roleName}",
                      kind: "medic-mode",
                      options: [
                        {
                          id: "strategy",
                          label: "使用策略",
                          then: [
                            { do: "useRole", role: "role", side: "'strategy'" },
                          ],
                        },
                        {
                          id: "tactic",
                          label: "使用计谋",
                          when: "!(role in me.bannedTactics)",
                          then: [
                            { do: "useRole", role: "role", side: "'tactic'" },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            skip(),
          ],
        },
        { do: "retire" },
      ],
    },
  ],
};

const archetto: ModuleDef = {
  id: "archetto",
  kind: "role",
  name: "空弦",
  roles: [
    {
      id: "archetto",
      name: "空弦",
      image: art("193"),
      strategyText:
        "依次掷骰两次。1 获得 9 金券；2–3 放置或移除；4–5 提升一家企业；6 可支付 2 金券触发一家企业。",
      tacticText:
        "持续。每次建设获得 2 金券，每提升一级合作等级或触发一次企业特效获得 1 金券。",
      skills: ["创新求变", "虔诚筹款"],
      dice: { text: "空弦掷出 {die}", side: "strategy" },
      strategy: [
        {
          do: "repeat",
          times: 2,
          as: "k",
          body: [
            { do: "dice", sides: 6, as: "die", log: "空弦掷出 {die}" },
            { do: "gain", when: "die == 1", res: { cash: 9 } },
            {
              do: "choose",
              when: "die == 2 || die == 3",
              title: "空弦 · 策略 · 放置或移除",
              kind: "blacksteel",
              options: [
                {
                  id: "place",
                  label: "放置 1 个影响力",
                  when: "any(emptySlots())",
                  then: [{ do: "place" }],
                },
                {
                  id: "remove",
                  label: "移除 1 个影响力",
                  when: "any(influence())",
                  then: [{ do: "remove", source: "空弦 · 策略" }],
                },
              ],
            },
            {
              do: "upgrade",
              when: "die == 4 || die == 5",
              source: "空弦 · 策略",
            },
            {
              do: "choose",
              when: "die == 6 && me.cash >= 2 && any(canTrigger())",
              title: "空弦 · 策略 · 付费触发企业",
              options: [
                {
                  id: "yes",
                  label: "支付 2 金券",
                  then: [
                    { do: "pay", res: { cash: 2 } },
                    { do: "trigger", source: "空弦 · 策略" },
                  ],
                },
                skip(),
              ],
            },
          ],
        },
      ],
      tactic: [{ do: "stay" }],
      lasting: {
        status: "建设得 2 金券；每提升一级或触发一次企业特效得 1 金券。",
        on: {
          built: [{ do: "gain", res: { cash: 2 } }],
          upgraded: [{ do: "gain", res: { cash: "count" } }],
          triggered: [{ do: "gain", res: { cash: 1 } }],
        },
      },
    },
  ],
};

const artificialBeach: ModuleDef = {
  id: "artificial-beach",
  kind: "facility",
  name: "人工海滩",
  facilities: [
    {
      id: "artificial-beach",
      name: "人工海滩",
      image: art("316"),
      color: "blue",
      cost: { prime: 1, cash: 8 },
      cashCost: 24,
      points: 2,
      copies: 1,
      price: { cash: "cash - 2 * wildKinds" },
      note: "城市里每有 1 种彩色设施（核心指挥塔也算），建造费用减少 2 金券，两种付款方式都减，最低减到 0。",
    },
  ],
};

const blackMarket: ModuleDef = {
  id: "black-market",
  kind: "facility",
  name: "“非法”黑市",
  facilities: [
    {
      id: "black-market",
      name: "“非法”黑市",
      image: art("107-4"),
      color: "red",
      cost: { ore: 1, iron: 1 },
      cashCost: 6,
      points: 0,
      copies: 2,
      text: "入场：可用金券购买任意数量的资源，源岩／源石／异铁单价分别为 3／3／4 金券。",
      entry: [
        { do: "set", name: "again", to: "false" },
        {
          do: "while",
          while: "true",
          body: [
            {
              do: "choose",
              title: "“非法”黑市：选择购买的资源，可多次购买",
              kind: "fan:buy",
              options: [
                {
                  id: "done",
                  label: "完成购买",
                  idle: true,
                  then: [{ do: "stop" }],
                },
                {
                  each: GOODS,
                  as: "g",
                  options: [
                    {
                      each: "amounts(me.cash / g.price)",
                      as: "n",
                      id: "{g.id}:{n}",
                      label:
                        "获得 {n} {g.name}，支付 {n * g.price} 金券{n == me.cash / g.price ? '（最多）' : ''}",
                      then: [
                        { do: "pay", res: { cash: "n * g.price" } },
                        { do: "gain", res: "some(g.id, n)" },
                      ],
                    },
                  ],
                },
              ],
              none: [
                {
                  do: "log",
                  when: "!again",
                  text: "金券不足，没有在黑市购买资源",
                },
                { do: "stop" },
              ],
            },
            { do: "set", name: "again", to: "true" },
          ],
        },
      ],
    },
  ],
};

const cityCannon: ModuleDef = {
  id: "city-cannon",
  kind: "facility",
  name: "城防炮",
  facilities: [
    {
      id: "city-cannon",
      name: "城防炮",
      image: art("107-6"),
      color: "yellow",
      cost: { rock: 2, ore: 2, iron: 2 },
      cashCost: 18,
      points: 0,
      copies: 2,
      text: "入场：移除两个影响力。",
      entry: [{ do: "remove", count: 2, source: "城防炮" }],
    },
  ],
};

const cityExpansion: ModuleDef = {
  id: "city-expansion",
  kind: "pattern",
  name: "城建开拓区（同人）",
  patterns: [
    {
      id: "city-expansion",
      name: "城建开拓区（同人）",
      image: art("086-4"),
      score: 3,
      level: 1,
      shape: [
        [0, 0, "blue"],
        [1, 0, "yellow"],
        [1, 1, "red"],
      ],
      description:
        "失去 1 分，从牌堆选择并付费建造非彩色设施，张数等于自己在该样式上的标记数量，最多 2 张；之后洗牌。",
      special: [
        { do: "pay", res: { score: 1 } },
        {
          do: "repeat",
          times: "min(2, markers)",
          as: "k",
          body: [
            {
              do: "build",
              from: "deck",
              colouredOnly: true,
              note: "{markers > 1 ? '第 ' + k + ' 张，共 2 张' : ''}",
            },
          ],
        },
        { do: "shuffleDeck" },
      ],
      specialText:
        "失去 1 分，从牌堆选 {min(2, markers)} 张非彩色设施付费建造{markers == 1 ? '（再宣告一次可建 2 张）' : markers > 1 ? '（已达上限 2）' : ''}",
      declaredText: "执行建造 {min(2, markers)} 张",
    },
  ],
};

const commandAnnex: ModuleDef = {
  id: "command-annex",
  kind: "facility",
  name: "附属指挥塔",
  facilities: [
    {
      id: "command-annex",
      name: "附属指挥塔",
      image: art("107-8"),
      color: "wild",
      cost: { rock: 2, ore: 1, iron: 1 },
      cashCost: 13,
      points: 1,
      copies: 1,
      unique: true,
    },
  ],
};

const executorAlter: ModuleDef = {
  id: "executor-alter",
  kind: "role",
  name: "圣约送葬人",
  roles: [
    {
      id: "executor-alter",
      name: "圣约送葬人",
      image: art("224"),
      strategyText:
        "执行两次：移除 1 个影响力；若在航道上，获得 4 金券；若在资源点上，获得指示物标示的基础资源。",
      tacticText:
        "持续。每次移除或替换影响力，可放 1 个标记，至多 7 个。收尾可清空标记并将牌放回游戏盒。每 2 个标记可放置或移除一次，每 3 个可替换一次或触发一家企业，剩余额度作废。",
      skills: ["遗嘱执行", "圣约裁决"],
      strategy: [
        {
          do: "repeat",
          times: 2,
          as: "k",
          body: [
            {
              do: "choose",
              title: "圣约送葬人 · 策略 · 移除影响力 · 剩 {3 - k} 次",
              kind: "remove",
              options: [
                {
                  each: "influence()",
                  as: "slot",
                  label: "{slot.ownedText}",
                  target: "slot.site",
                  then: [
                    { do: "removeAt", slot: "slot" },
                    { do: "gain", when: "slot.site.isRoad", res: { cash: 4 } },
                    {
                      do: "gain",
                      when: "!slot.site.isRoad && slot.site.resource in basics",
                      res: "some(slot.site.resource, slot.site.amount)",
                    },
                  ],
                },
              ],
              none: [{ do: "stop" }],
            },
          ],
        },
      ],
      tactic: [{ do: "stay" }],
      lasting: {
        cap: 7,
        status: "已存 {marks} 个标记。收尾可放回游戏盒并用标记额度结算行动。",
        cleanupText: "圣约送葬人 · 计谋 · 用标记执行行动",
        on: {
          removed: [
            {
              do: "choose",
              when: "inPlay(self) && marks(self) < 7 && me.stock > 0",
              title: "圣约送葬人 · 计谋 · 放置标记",
              options: [
                {
                  id: "yes",
                  label: "在圣约送葬人上放 1 个标记",
                  then: [{ do: "marks", add: 1 }],
                },
                skip("不放置"),
              ],
            },
          ],
        },
        cleanup: [
          {
            do: "choose",
            when: "inPlay(self)",
            title: "圣约送葬人 · 计谋 · 收尾",
            options: [
              {
                id: "yes",
                label: "清空 {marks(self)} 个标记并将此牌放回游戏盒",
                then: [
                  { do: "set", name: "left", to: "marks(self)" },
                  { do: "retire" },
                  {
                    do: "while",
                    while: "left >= 2",
                    body: [
                      {
                        do: "choose",
                        title: "圣约送葬人 · 计谋 · 剩 {left} 个标记额度",
                        kind: "executor-spend",
                        options: [
                          {
                            id: "place",
                            label: "2 个标记 · 放置 1 个影响力",
                            when: "any(emptySlots())",
                            then: [
                              { do: "place" },
                              { do: "set", name: "left", to: "left - 2" },
                            ],
                          },
                          {
                            id: "remove",
                            label: "2 个标记 · 移除 1 个影响力",
                            when: "any(influence())",
                            then: [
                              {
                                do: "remove",
                                source: "圣约送葬人 · 计谋",
                              },
                              { do: "set", name: "left", to: "left - 2" },
                            ],
                          },
                          {
                            id: "replace",
                            label: "3 个标记 · 替换 1 个影响力",
                            when: "left >= 3 && any(influence())",
                            then: [
                              { do: "replace" },
                              { do: "set", name: "left", to: "left - 3" },
                            ],
                          },
                          {
                            id: "trigger",
                            label: "3 个标记 · 触发一家企业",
                            when: "left >= 3 && any(canTrigger())",
                            then: [
                              {
                                do: "trigger",
                                source: "圣约送葬人 · 计谋",
                              },
                              { do: "set", name: "left", to: "left - 3" },
                            ],
                          },
                          {
                            id: "done",
                            label: "结束",
                            idle: true,
                            then: [{ do: "stop" }],
                          },
                        ],
                        none: [{ do: "stop" }],
                      },
                    ],
                  },
                ],
              },
              skip("留到以后"),
            ],
          },
        ],
      },
    },
  ],
};

const fiammetta: ModuleDef = {
  id: "fiammetta",
  kind: "role",
  name: "菲亚梅塔",
  roles: [
    {
      id: "fiammetta",
      name: "菲亚梅塔",
      image: art("335"),
      strategyText:
        "放置 1 个影响力；收回 1 张角色弃牌；选择一家企业提升合作等级。",
      tacticText:
        "持续。每收尾阶段一次，选择你的城市停靠的资源点或有你影响力的资源点，移除其相邻航道上的 1 个影响力。",
      skills: ["患难之交", "“你需偿还”"],
      strategy: [
        { do: "place", source: "菲亚梅塔 · 策略" },
        {
          do: "choose",
          title: "菲亚梅塔 · 策略 · 收回一张角色牌",
          kind: "rhodes-recall",
          options: [
            anyRole([
              { do: "moveRole", role: "role", from: "discard", to: "hand" },
              { do: "log", text: "菲亚梅塔 · 策略 · 收回 {role.roleName}" },
            ]),
          ],
        },
        { do: "upgrade", source: "菲亚梅塔 · 策略" },
      ],
      tactic: [{ do: "stay" }],
      lasting: {
        status: "每收尾阶段一次，移除符合条件的相邻航道上的 1 个影响力。",
        cleanupText: "菲亚梅塔 · 计谋 · 移除相邻航道的影响力",
        cleanup: [
          {
            do: "remove",
            when: "inPlay(self)",
            at: "filter(roads, r => any(r.ends, n => n == me.city || me in n.owners))",
            source: "菲亚梅塔 · 计谋",
          },
        ],
      },
    },
  ],
};

const heidi: ModuleDef = {
  id: "heidi",
  kind: "role",
  name: "海蒂",
  roles: [
    {
      id: "heidi",
      name: "海蒂",
      image: art("221"),
      strategyText:
        "选择一家企业，触发其一个已解锁特效；收尾阶段选择一家企业提升合作等级。",
      tacticText: "选择三家不同企业提升合作等级；一次性。",
      skills: ["私人信使", "情报分享"],
      strategy: [
        { do: "trigger", source: "海蒂 · 策略" },
        { do: "later", body: [{ do: "upgrade", source: "海蒂 · 策略" }] },
      ],
      tactic: [
        { do: "set", name: "done", to: "[]" },
        {
          do: "repeat",
          times: 3,
          as: "k",
          body: [
            {
              do: "choose",
              title:
                "海蒂 · 计谋 · 选择提升的不同企业 · 剩 {min(4 - k, count(without(canUpgrade(), done)))} 次",
              kind: "upgrade",
              options: [
                {
                  each: "without(canUpgrade(), done)",
                  as: "c",
                  label: "{c.companyName} · {level(c)} → {level(c) + 1}",
                  image: "c.companyImage",
                  then: [
                    { do: "upgradeAt", company: "c", count: 1 },
                    { do: "set", name: "done", to: "done + [c]" },
                  ],
                },
              ],
            },
          ],
        },
        { do: "retire" },
      ],
    },
  ],
};

const hoolheyak: ModuleDef = {
  id: "hoolheyak",
  kind: "role",
  name: "霍尔海雅",
  roles: [
    {
      id: "hoolheyak",
      name: "霍尔海雅",
      image: art("236"),
      strategyText:
        "可支付 16 金券或 1 至纯源石，选择一家企业，触发两次其已解锁特效。",
      tacticText:
        "可执行两次：移除一个影响力，移动一个对手的影响力；若移除的是自己的影响力，改为移动自己的影响力，提升一家企业，并获得 1 至纯源石。",
      skills: ["文献顾问", "博览风云"],
      strategy: [
        {
          do: "choose",
          title: "霍尔海雅 · 策略 · 选择支付方式",
          kind: "fan:payment",
          options: [
            {
              id: "cash",
              label: "支付 16 金券",
              when: "canPay({cash: 16})",
              then: [{ do: "pay", res: { cash: 16 } }],
            },
            {
              id: "prime",
              label: "支付 1 至纯源石",
              when: "canPay({prime: 1})",
              then: [{ do: "pay", res: { prime: 1 } }],
            },
            skip("跳过", [{ do: "stop" }]),
          ],
          none: [
            { do: "log", text: "金券与至纯源石不足，没有发动文献顾问" },
            { do: "stop" },
          ],
        },
        {
          do: "choose",
          title: "霍尔海雅 · 策略 · 选择触发两次的企业",
          kind: "trigger-all-company",
          options: [
            {
              each: "canTrigger()",
              as: "c",
              label: "{c.companyName}",
              image: "c.companyImage",
              then: [
                { do: "trigger", company: "c", source: "霍尔海雅 · 策略" },
                { do: "trigger", company: "c", source: "霍尔海雅 · 策略" },
              ],
            },
          ],
          none: [{ do: "log", text: "没有已解锁的企业特效" }],
        },
      ],
      tactic: [
        { do: "set", name: "acted", to: "false" },
        {
          do: "repeat",
          times: 2,
          as: "k",
          body: [
            {
              do: "choose",
              title: "霍尔海雅 · 计谋 · 移除影响力 · 剩 {3 - k} 次",
              kind: "remove",
              options: [
                {
                  each: "influence()",
                  as: "slot",
                  label: "{slot.ownedText}",
                  target: "slot.site",
                  then: [
                    { do: "set", name: "acted", to: "true" },
                    { do: "set", name: "mine", to: "slot.owner == me" },
                    { do: "removeAt", slot: "slot" },
                    {
                      do: "if",
                      if: "mine",
                      then: [
                        { do: "shift", count: 1, source: "霍尔海雅 · 计谋" },
                        { do: "upgrade", count: 1, source: "霍尔海雅 · 计谋" },
                        { do: "gain", res: { prime: 1 } },
                      ],
                      else: [
                        {
                          do: "shift",
                          count: 1,
                          whose: "opponent",
                          source: "霍尔海雅 · 计谋",
                        },
                      ],
                    },
                  ],
                },
                skip("不移除影响力"),
              ],
              none: [
                { do: "log", when: "!acted", text: "场上没有可移除的影响力" },
                { do: "stop" },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const improvedBurner: ModuleDef = {
  id: "improved-burner",
  kind: "pattern",
  name: "改良动力燃烧室",
  patterns: [
    {
      id: "improved-burner",
      name: "改良动力燃烧室",
      image: art("085-2"),
      score: 2,
      level: 1,
      shape: [
        [0, 0, "yellow"],
        [1, 1, "red"],
      ],
      description:
        "没有特殊行动。每次自己城市移动之后，此样式上自己每有 1 个标记，获得 2 金券和任意 1 个基础资源。",
      afterCityMove: [
        {
          do: "log",
          text: "改良动力燃烧室：城市移动后，按 {markers} 个标记获得奖励",
        },
        { do: "gain", res: { cash: "2 * markers" } },
        {
          do: "repeat",
          times: "markers",
          as: "k",
          body: [
            {
              do: "choose",
              title:
                "改良动力燃烧室：选择 1 个基础资源{markers > 1 ? '（第 ' + k + ' 个，共 ' + markers + ' 个）' : ''}",
              kind: "fan:resource",
              options: [
                {
                  each: "basics",
                  as: "r",
                  label: "1 {r.resourceName}",
                  then: [{ do: "gain", res: "some(r, 1)" }],
                },
              ],
            },
          ],
        },
      ],
      declaredText: "城市移动后得 {2 * markers} 金券和 {markers} 个基础资源",
    },
  ],
};

const investmentZoning: ModuleDef = {
  id: "investment-zoning",
  kind: "pattern",
  name: "产业投资区划",
  patterns: [
    {
      id: "investment-zoning",
      name: "产业投资区划",
      image: art("085-5"),
      score: 3,
      level: 1,
      shape: [
        [0, 0, "red"],
        [0, 1, "wild"],
        [0, 2, "blue"],
      ],
      description:
        "彩虹格须为任意彩色设施。支付 6 金券，选择一家企业提升 1 级，并执行一次非特殊主要行动。",
      cost: { cash: 6 },
      special: [{ do: "upgrade", source: "产业投资区划" }, { do: "extraMain" }],
      specialText: "付 6 金券，提升一家企业，再执行一次非特殊主要行动",
    },
  ],
};

const largePlatform: ModuleDef = {
  id: "large-platform",
  kind: "pattern",
  name: "大型采集平台",
  patterns: [
    {
      id: "large-platform",
      name: "大型采集平台",
      image: art("086-1"),
      score: 6,
      level: 2,
      shape: [
        [0, 0, "blue"],
        [1, 0, "red"],
        [1, 1, "blue"],
        [2, 0, "yellow"],
        [2, 1, "yellow"],
        [2, 2, "red"],
      ],
      description:
        "本轮禁用角色；支付 16 金券或失去 1 分，立即进行一次免费采集（不付路费），本轮额外执行一次主要行动，可以是特殊行动。",
      special: [
        {
          do: "choose",
          title: "大型采集平台：选择支付方式",
          kind: "fan:payment",
          options: [
            {
              id: "cash",
              label: "支付 16 金券",
              when: "canPay({cash: 16})",
              then: [{ do: "pay", res: { cash: 16 } }],
            },
            {
              id: "score",
              label: "失去 1 分",
              then: [{ do: "pay", res: { score: 1 } }],
            },
          ],
        },
        { do: "harvest", free: true },
        { do: "extraMain", special: true },
      ],
      specialText: "付 16 金券或失去 1 分，免费采集，再执行一次主要行动",
    },
  ],
};

const tower = (
  color: "blue" | "yellow" | "red",
  file: string,
): FacilityDef => ({
  id: `office-tower-${color}`,
  name: "高档写字楼",
  image: art(file),
  color,
  cost: { rock: 2, ore: 1, iron: 2 },
  cashCost: 18,
  points: 1,
  copies: 1,
  text: "入场：选择一家合作企业，提升 1 级合作等级。",
  entry: [{ do: "upgrade" }],
});
const officeTower: ModuleDef = {
  id: "office-tower",
  kind: "facility",
  name: "高档写字楼",
  facilities: [
    tower("blue", "107-1"),
    tower("yellow", "107-2"),
    tower("red", "107-3"),
  ],
};

const pioneerInsurance: ModuleDef = {
  id: "pioneer-insurance",
  kind: "pattern",
  name: "拓荒保障机构",
  patterns: [
    {
      id: "pioneer-insurance",
      name: "拓荒保障机构",
      image: art("085-6"),
      score: 3,
      level: 1,
      shape: [
        [0, 0, "yellow"],
        [0, 1, "wild"],
        [0, 2, "blue"],
      ],
      description:
        "彩虹格须为任意彩色设施。支付 13 金券，获得 1 分，并执行一次非特殊主要行动。",
      cost: { cash: 13 },
      special: [{ do: "gain", res: { score: 1 } }, { do: "extraMain" }],
      specialText: "付 13 金券，获得 1 分，再执行一次非特殊主要行动",
    },
  ],
};

const provisoPlace: Block = {
  do: "choose",
  title: "但书 · 策略 · 放置影响力",
  kind: "place",
  options: [
    {
      each: "emptySlots()",
      as: "slot",
      label: "{slot.slotText}",
      target: "slot.site",
      then: [
        { do: "placeAt", slot: "slot" },
        { do: "set", name: "sites", to: "sites + [slot.site]" },
      ],
    },
  ],
};
const proviso: ModuleDef = {
  id: "proviso",
  kind: "role",
  name: "但书",
  roles: [
    {
      id: "proviso",
      name: "但书",
      image: art("225"),
      strategyText:
        "你放置 1 个影响力，然后所有玩家各放置 1 个。若你这次放置的位置有对手的影响力，获得 1 分，每名符合条件的对手各获得 5 金券。",
      tacticText:
        "持续。收尾可付 2 金券存 1 个标记。执行其他快速行动后，可花 1 个标记提升并触发同一家企业，然后将此牌放回游戏盒。",
      skills: ["理想星空", "致胜立论"],
      strategy: [
        { do: "set", name: "sites", to: "[]" },
        { do: "call", name: "自己放一个" },
        {
          do: "each",
          in: "turnOrder",
          as: "p",
          body: [
            {
              do: "if",
              if: "p == me",
              then: [{ do: "call", name: "自己放一个" }],
              else: [{ do: "place", who: "p", source: "但书 · 策略" }],
            },
          ],
        },
        {
          do: "set",
          name: "met",
          to: "filter(unique(flat(sites, s => s.owners)), o => o != me)",
        },
        {
          do: "if",
          if: "any(met)",
          then: [
            { do: "gain", res: { score: 1 } },
            { do: "gain", who: "met", res: { cash: 5 } },
          ],
        },
      ],
      tactic: [{ do: "stay" }],
      lasting: {
        cap: 999,
        status:
          "已存 {marks} 个标记。执行其他快速行动后可花 1 个标记提升并触发同一家企业。",
        cleanupText: "但书 · 计谋 · 付费放置标记",
        cleanup: [
          {
            do: "choose",
            when: "inPlay(self) && me.cash >= 2 && me.stock > 0",
            title: "但书 · 计谋 · 收尾",
            options: [
              {
                id: "yes",
                label: "支付 2 金券并在但书上放 1 个标记",
                then: [
                  { do: "pay", res: { cash: 2 } },
                  { do: "marks", add: 1 },
                ],
              },
              skip(),
            ],
          },
        ],
        on: {
          "quick-used": [
            {
              do: "choose",
              when: "marks(self) > 0 && any(companies)",
              title: "但书 · 计谋 · 快速行动后",
              options: [
                {
                  id: "yes",
                  label: "移除 1 个标记，提升并触发同一家企业",
                  then: [
                    { do: "marks", add: -1 },
                    { do: "upgradeTrigger", source: "但书 · 计谋" },
                    { do: "retire" },
                  ],
                },
                skip("留到以后"),
              ],
            },
          ],
        },
      },
    },
  ],
  parts: { 自己放一个: [provisoPlace] },
};

const smallPlatform: ModuleDef = {
  id: "small-platform",
  kind: "pattern",
  name: "小型采集平台",
  patterns: [
    {
      id: "small-platform",
      name: "小型采集平台",
      image: art("325"),
      score: 3,
      level: 1,
      shape: [
        [0, 0, "yellow"],
        [1, 0, "wild"],
        [1, 1, "blue"],
      ],
      description:
        "彩虹格须为任意彩色设施。失去 1 分，进行一次免费采集（不付路费）。",
      special: [
        { do: "pay", res: { score: 1 } },
        { do: "harvest", free: true },
      ],
      specialText: "失去 1 分，免费采集一次",
    },
  ],
};

const theresa: ModuleDef = {
  id: "theresa",
  kind: "role",
  name: "魔王",
  roles: [
    {
      id: "theresa",
      name: "魔王",
      image: art("217"),
      strategyText:
        "可移除 1 个自己的影响力以建设。资源付款减免合计 3 个基础资源，金券付款减免 10 金券。",
      tacticText:
        "持续。每次使用一张结算后未留场的角色牌，可放 1 个标记，双用只计一次。收尾可花 3 个标记，让下一回合盖放的角色牌可使用策略和计谋。",
      skills: ["驻留往昔", "赠与未来"],
      strategy: [
        {
          do: "choose",
          title: "魔王 · 策略 · 移除自己的影响力以建设",
          kind: "remove",
          options: [
            {
              each: "filter(influence('self'), s => canBuild({basicDiscount: 3, cashDiscount: 10}, s))",
              as: "slot",
              label: "{slot.ownedText}",
              target: "slot.site",
              then: [
                { do: "removeAt", slot: "slot" },
                {
                  do: "build",
                  basicDiscount: 3,
                  cashDiscount: 10,
                  note: "魔王 · 策略",
                },
              ],
            },
            skip(),
          ],
        },
      ],
      tactic: [{ do: "stay" }],
      lasting: {
        cap: 999,
        status:
          "已存 {marks} 个标记。收尾可花 3 个标记获得下一回合的角色牌双用机会。",
        cleanupText: "魔王 · 计谋 · 获得下回合双用机会",
        on: {
          "role-used": [
            {
              do: "choose",
              when: "role != self && !inPlay(role) && me.stock > 0 && inPlay(self)",
              title: "魔王 · 计谋 · 放置标记",
              options: [
                {
                  id: "yes",
                  label: "在魔王上放 1 个标记",
                  then: [{ do: "marks", add: 1 }],
                },
                skip("不放置"),
              ],
            },
          ],
        },
        cleanup: [
          {
            do: "choose",
            when: "marks(self) >= 3 && round < totalRounds",
            title: "魔王 · 计谋 · 收尾",
            options: [
              {
                id: "yes",
                label: "移除 3 个标记，获得下回合双用机会",
                then: [
                  { do: "marks", add: -3 },
                  { do: "dual", source: "魔王 · 赠与未来" },
                ],
              },
              skip(),
            ],
          },
        ],
      },
    },
  ],
};

const tradeStreet: ModuleDef = {
  id: "trade-street",
  kind: "facility",
  name: "商贸大街",
  facilities: [
    {
      id: "trade-street",
      name: "商贸大街",
      image: art("318"),
      color: "blue",
      cost: { rock: 1, ore: 2, iron: 1 },
      cashCost: 12,
      points: 1,
      copies: 1,
      text: "入场：可按单价买入或卖出任意数量的资源，买卖可以穿插，源岩／源石／异铁单价分别为 3／3／4 金券。同一种资源这次只能买或只能卖。",
      entry: [
        { do: "set", name: "again", to: "false" },
        { do: "set", name: "bought", to: "[]" },
        { do: "set", name: "sold", to: "[]" },
        {
          do: "while",
          while: "true",
          body: [
            {
              do: "choose",
              title: "商贸大街：按单价买入或卖出资源，可多次交易",
              kind: "fan:trade",
              options: [
                {
                  id: "done",
                  label: "完成交易",
                  idle: true,
                  then: [{ do: "stop" }],
                },
                {
                  each: GOODS,
                  as: "g",
                  options: [
                    {
                      each: "g.id in sold ? [] : amounts(me.cash / g.price)",
                      as: "n",
                      id: "buy:{g.id}:{n}",
                      label: "买入 {n} {g.name}，支付 {n * g.price} 金券",
                      then: [
                        { do: "pay", res: { cash: "n * g.price" } },
                        { do: "gain", res: "some(g.id, n)" },
                        { do: "set", name: "bought", to: "bought + [g.id]" },
                      ],
                    },
                    {
                      each: "g.id in bought ? [] : amounts(g.id == 'rock' ? me.rock : g.id == 'ore' ? me.ore : me.iron)",
                      as: "n",
                      id: "sell:{g.id}:{n}",
                      label: "卖出 {n} {g.name}，获得 {n * g.price} 金券",
                      then: [
                        { do: "pay", res: "some(g.id, n)" },
                        { do: "gain", res: { cash: "n * g.price" } },
                        { do: "set", name: "sold", to: "sold + [g.id]" },
                      ],
                    },
                  ],
                },
              ],
              none: [
                {
                  do: "log",
                  when: "!again",
                  text: "没有金券和基础资源，没有在商贸大街交易",
                },
                { do: "stop" },
              ],
            },
            { do: "set", name: "again", to: "true" },
          ],
        },
      ],
    },
  ],
};

const vigil: ModuleDef = {
  id: "vigil",
  kind: "role",
  name: "伺夜",
  roles: [
    {
      id: "vigil",
      name: "伺夜",
      image: art("229"),
      strategyText:
        "放置 1 个影响力；执行三次：获得 1 异铁，或移动 1 个影响力。",
      tacticText:
        "持续，至多放 3 个标记。每收尾阶段至多三次，支付 1 异铁并移除 1 个牌上标记，移除 1 个影响力。无标记时移至角色弃牌区。",
      skills: ["狼群领袖", "狼群天性"],
      strategy: [
        { do: "place", source: "伺夜 · 策略" },
        {
          do: "repeat",
          times: 3,
          as: "k",
          body: [
            {
              do: "choose",
              title: "伺夜 · 策略 · 剩 {4 - k} 次",
              kind: "vigil-strategy",
              options: [
                {
                  id: "iron",
                  label: "获得 1 异铁",
                  then: [{ do: "gain", res: { iron: 1 } }],
                },
                {
                  id: "shift",
                  label: "移动 1 个影响力",
                  when: "canMove()",
                  then: [{ do: "shift", source: "伺夜 · 策略" }],
                },
              ],
            },
          ],
        },
      ],
      tactic: [{ do: "stay", marks: 3, source: "伺夜 · 计谋" }],
      lasting: {
        cap: 3,
        discardAtZero: true,
        status:
          "剩 {marks} 个标记。每收尾阶段至多三次，支付 1 异铁和 1 个标记以移除 1 个影响力。",
        cleanupText: "伺夜 · 计谋 · 付费移除影响力",
        cleanup: [
          {
            do: "repeat",
            times: 3,
            as: "k",
            body: [
              {
                do: "stop",
                when: "marks(self) == 0 || me.iron == 0 || !any(influence())",
              },
              {
                do: "choose",
                title: "伺夜 · 计谋 · 付费移除影响力 · 剩 {4 - k} 次",
                options: [
                  {
                    id: "pay",
                    label: "支付 1 异铁和 1 个标记",
                    then: [
                      { do: "pay", res: { iron: 1 } },
                      { do: "marks", add: -1 },
                      { do: "remove", source: "伺夜 · 计谋" },
                    ],
                  },
                  skip("不再执行", [{ do: "stop" }]),
                ],
              },
            ],
          },
        ],
      },
    },
  ],
};

const warmie: ModuleDef = {
  id: "warmie",
  kind: "role",
  name: "温米",
  roles: [
    {
      id: "warmie",
      name: "温米",
      image: art("191"),
      strategyText: "获得 18 金券；从弃牌区收回任意张角色牌。",
      tacticText:
        "持续。主要行动移动城市少付 1 源石，且在经过的航道放置 1 个影响力。本回合因移动城市移除至少 3 个影响力时，收尾将此牌放回游戏盒。",
      skills: ["美味佳肴", "炉火光明"],
      strategy: [
        { do: "gain", res: { cash: 18 } },
        {
          do: "while",
          while: "any(me.recallable)",
          body: [
            {
              do: "choose",
              title: "温米 · 策略 · 收回弃牌",
              kind: "rhodes-recall",
              options: [
                anyRole([
                  { do: "moveRole", role: "role", from: "discard", to: "hand" },
                ]),
                {
                  id: "done",
                  label: "完成",
                  idle: true,
                  then: [{ do: "stop" }],
                },
              ],
            },
          ],
        },
      ],
      tactic: [{ do: "stay" }],
      lasting: {
        status: "主要行动移动城市少付 1 源石，并在经过的航道放置 1 个影响力。",
        cityMove: { oreDiscount: 1, placeRoad: true },
        cleanupText: "温米 · 计谋 · 检查移动城市移除的影响力",
        cleanup: [{ do: "retire", when: "me.cityRemovals >= 3" }],
      },
    },
  ],
};

/** By the id the card in code has in the catalogue. */
export const EXAMPLES: Record<string, ModuleDef> = {
  "pattern-086-1": largePlatform,
  "pattern-325": smallPlatform,
  "pattern-086-4": cityExpansion,
  "facility-office-tower": officeTower,
  "facility-black-market": blackMarket,
  "facility-city-cannon": cityCannon,
  "facility-command-annex": commandAnnex,
  "facility-artificial-beach": artificialBeach,
  "role-221": heidi,
  "role-236": hoolheyak,
  "role-335": fiammetta,
  "role-238": amiyaCaster,
  "role-229": vigil,
  "role-193": archetto,
  "role-224": executorAlter,
  "role-225": proviso,
  "role-191": warmie,
  "role-237": amiyaMedic,
  "role-217": theresa,
  "pattern-085-5": investmentZoning,
  "pattern-085-6": pioneerInsurance,
  "pattern-085-2": improvedBurner,
  "facility-trade-street": tradeStreet,
  ...LARGE_EXAMPLES,
};
