/**
 * The official entrepreneurs put together again from blocks, as templates to
 * learn from and to change. The tests play them beside the official ones.
 */
import type { Block } from "./blocks.ts";
import type { ModuleDef } from "./compile.ts";

const art = (file: string) => `/assets/oripathy/${file}.webp`;
const shift: Block = { do: "shift" };
/** Picks one influence, `slot` in what follows. */
const pick = (title: string, each: string, then: Block[]): Block => ({
  do: "choose",
  title,
  options: [
    {
      each,
      as: "slot",
      label: "{slot.slotText}",
      target: "slot.site",
      then,
    },
  ],
});

/** What is done once on choosing a side, and what lasts from then on. */
const once = (round: number, side: "A" | "B", then: Block[]): Block => ({
  do: "if",
  if: `round == ${round} && side == '${side}'`,
  then,
});
const since = (round: number, side: "A" | "B", then: Block[]): Block => ({
  do: "if",
  if: `side(${round}) == '${side}'`,
  then,
});
const call = (name: string): Block => ({ do: "call", name });
const set = (name: string, to: string): Block => ({ do: "set", name, to });
const marks = (add: string | number): Block => ({ do: "expertMarks", add });

const paul: ModuleDef = {
  id: "paul",
  kind: "entrepreneur",
  name: "保罗·蒂尔曼",
  note: "官方企业家的积木版：4 个帮派影响力是自己的一种特殊影响力。",
  pieces: {
    gang: {
      label: "帮派影响力",
      note: "4 个，不占玩家标记。放置影响力时可以改用它；被移除后回到自己手里。",
      color: "#9663b8",
      sign: "帮",
      cap: 4,
      offered: "true",
      only: "side(3) != null",
      free: "side(3) == 'B'",
      regionBonus: "side(5) == 'A' ? 1 : 0",
      regionPoints: "side(7) == 'B' ? 1 : 0",
      on: {
        removed: [
          {
            do: "if",
            if: "side(1) != null && me.city && any(emptySlots(me, [me.city]))",
            then: [
              {
                do: "placeAt",
                slot: "first(emptySlots(me, [me.city]))",
                ordinary: true,
              },
            ],
            else: [],
          },
        ],
      },
    },
  },
  formulas: {
    帮派资源点: "filter(pieces('gang'), s => !s.site.isRoad)",
    帮派区块: "unique(map(pieces('gang'), s => s.site.region))",
    城市里的影响力: "influence('any', [me.city])",
    三人局: "playerCount == 3",
  },
  parts: {
    共享收获: [
      {
        do: "choose",
        title: "企业家收尾",
        options: [
          { id: "done", label: "完成企业家收尾", idle: true, then: [] },
          {
            id: "gang",
            when: "any(帮派资源点)",
            label: "移除一个资源点的帮派影响力并共享收获",
            then: [
              pick("选择收获并移除的帮派影响力", "帮派资源点", [
                {
                  do: "set",
                  name: "分到的人",
                  to: "unique(flat([[me], slot.site.owners]))",
                },
                { do: "removeAt", slot: "slot" },
                {
                  do: "gain",
                  when: "slot.site.resource != null",
                  res: "some(slot.site.resource, slot.site.amount)",
                  who: "分到的人",
                },
              ]),
            ],
          },
        ],
      },
    ],
  },
  expert: {
    id: "paul",
    name: "保罗·蒂尔曼",
    image: art("1403"),
    dilemmas: [
      {
        image: art("1381"),
        a: "帮派影响力被移除时，在自己城市所在的资源点放置一个普通影响力。快速行动：可以移动一次影响力，再移除自己的一个影响力，移动一次影响力。",
        b: "帮派影响力被移除时，在自己城市所在的资源点放置一个普通影响力。快速行动：支付 4 金券，替换自己的一个影响力，再移动一次影响力。",
        marked: ["A", "B"],
      },
      {
        image: art("1382"),
        a: "放置一个普通影响力，之后放置影响力时只能用帮派影响力。快速行动：支付合计 2 个基础资源，放置一次影响力。收尾：可移除资源点上的一个帮派影响力，与那里的其他玩家各得一份产出。",
        b: "放置一个普通影响力，之后放置影响力时只能用帮派影响力。采集有帮派影响力的资源点免路费。收尾：可移除资源点上的一个帮派影响力，与那里的其他玩家各得一份产出。",
        marked: ["A"],
      },
      {
        image: art("1383"),
        a: "失去 2 分，获得 1 至纯源石和 15 金券。有帮派影响力的区块，自己的影响力 +1。快速行动：移除城市所在资源点的两个影响力，每个有帮派影响力的资源点产出一次。",
        b: "失去 2 分，获得 1 至纯源石和 15 金券，进行一次干员特派。对手的城市不能停到同时有自己帮派和普通影响力的资源点。快速行动：移除城市所在资源点的两个影响力，每个有帮派影响力的资源点产出一次。",
        marked: ["A", "B"],
      },
      {
        image: art("1384"),
        a: "终局改用自己的算法给剩余资源计分：每 6 源岩（三人局 7）、每 4 异铁（三人局 5）、每 1 至纯源石、每 25 金券（三人局 30）各 1 分，源石不计分。",
        b: "有帮派影响力的区块，区块分数 +1。终局每个有帮派影响力的区块再得 1 分。",
      },
    ],
    on: {
      dilemma: [
        once(3, "A", [{ do: "place", ordinary: true }]),
        once(3, "B", [{ do: "place", ordinary: true }]),
        once(5, "A", [
          { do: "gain", res: { score: "0 - 2", prime: 1, cash: 15 } },
        ]),
        once(5, "B", [
          { do: "gain", res: { score: "0 - 2", prime: 1, cash: 15 } },
          { do: "operative" },
        ]),
      ],
      cleanup: [
        since(3, "A", [call("共享收获")]),
        since(3, "B", [call("共享收获")]),
      ],
    },
    actions: [
      {
        id: "move",
        label: "帮派 · 行动调度",
        timing: "quick",
        uses: 1,
        side: "A",
        do: [
          {
            do: "choose",
            title: "可先移动一个自己的影响力",
            options: [
              { id: "yes", label: "移动一次", then: [shift] },
              { id: "skip", label: "跳过移动", then: [] },
            ],
          },
          pick("移除一个自己的影响力以支付费用", "influence('self')", [
            { do: "removeAt", slot: "slot" },
            shift,
          ]),
        ],
      },
      {
        id: "move",
        label: "帮派 · 行动调度",
        timing: "quick",
        when: "me.cash >= 4",
        uses: 1,
        side: "B",
        do: [
          { do: "pay", res: { cash: 4 } },
          pick("替换一个自己的影响力", "influence('self')", [
            { do: "removeAt", slot: "slot" },
            { do: "placeAt", slot: "slot" },
          ]),
          shift,
        ],
      },
      {
        id: "deploy",
        label: "帮派 · 支付两份资源部署",
        timing: "quick",
        when: "me.basicTotal >= 2",
        uses: 3,
        side: "A",
        do: [
          {
            do: "choose",
            title: "选择合计支付的基础资源",
            options: [
              {
                each: "filter(flat(range(0, 2), a => map(range(0, 2 - a), b => {rock: a, ore: b, iron: 2 - a - b})), c => canPay(c))",
                as: "cost",
                label: "{cost.rock} 源岩、{cost.ore} 源石、{cost.iron} 异铁",
                then: [{ do: "pay", res: "cost" }],
              },
            ],
          },
          { do: "place" },
        ],
      },
      {
        id: "clear",
        label: "帮派 · 移除城市驻军并收集资源",
        timing: "quick",
        when: "me.city && 城市里的影响力.count >= 2",
        uses: 5,
        do: [
          {
            do: "repeat",
            times: 2,
            body: [
              pick("移除城市所在资源点的影响力", "城市里的影响力", [
                { do: "removeAt", slot: "slot" },
              ]),
            ],
          },
          {
            do: "each",
            in: "unique(map(帮派资源点, s => s.site))",
            as: "node",
            body: [
              {
                do: "gain",
                when: "node.resource != null",
                res: "some(node.resource, node.amount)",
              },
            ],
          },
        ],
      },
    ],
    blocksCity:
      "side(5) == 'B' && any(pieces('gang'), s => s.site == place) && any(influence('self', [place]), s => s.piece != 'gang')",
    scores: [
      {
        name: "帮派经济（与通常算法的差）",
        when: "side(7) == 'A'",
        points:
          "me.rock / (三人局 ? 7 : 6) - me.rock / 9 - me.ore / 8 + me.iron / (三人局 ? 5 : 4) - me.iron / 6 + me.cash / (三人局 ? 30 : 25)",
      },
      {
        name: "帮派秩序",
        when: "side(7) == 'B'",
        points: "count(帮派区块)",
      },
    ],
  },
};

const URBAN = "['urban', 'o-urban-red', 'o-urban-blue', 'o-urban-yellow']";
const martin: ModuleDef = {
  id: "martin",
  kind: "entrepreneur",
  name: "马丁·费舍尔",
  note: "官方企业家的积木版：开局有 9 张自己的图纸，可以在已有的设施上叠建。",
  expert: {
    id: "martin",
    name: "马丁·费舍尔",
    image: art("1404"),
    plans: [
      { card: "o-urban-red", copies: 3 },
      { card: "o-urban-blue", copies: 3 },
      { card: "o-urban-yellow", copies: 3 },
    ],
    stack: { points: "more", influence: true },
    subsidy: "side(5) != null",
    dilemmas: [
      {
        image: art("1386"),
        a: "特殊行动：探索一次或放置两次影响力，再将一张图纸与同色的供应设施互换。",
        b: "特殊行动：支付 1 源石，免费移动城市，再将一张图纸放到同色的供应设施下方。",
        marked: ["A", "B"],
      },
      {
        image: art("1387"),
        a: "多建一座核心指挥塔。终局每个叠建过的城市格得 1 分，并算作多 1 异铁。",
        b: "多建一座核心指挥塔，可以建设一张延伸枢纽。终局按叠得最高的一格，每层得 2 分。",
      },
      {
        image: art("1388"),
        a: "放置一次影响力，获得 10 金券。对手建设时可用 1 金券代替 1 个基础资源。快速行动：先将一张图纸盖在同色的非彩色供应设施上方，才能将一张供应设施置于牌堆底。",
        b: "获得 10 金券。对手建设时可用 1 金券代替 1 个基础资源。特殊行动：支付 2 金券，从自己的图纸中建设。",
        marked: ["A", "B"],
      },
      {
        image: art("1389"),
        a: "快速行动：拆掉自己城市的一张设施，放置一次影响力，获得 2 个基础资源。",
        b: "快速行动：支付 1 至纯源石，建设一张设施，放置一次影响力。",
        marked: ["A", "B"],
      },
    ],
    on: {
      dilemma: [
        once(3, "A", [{ do: "addCore" }]),
        once(3, "B", [{ do: "addCore" }, { do: "extension" }]),
        once(5, "A", [{ do: "place" }, { do: "gain", res: { cash: 10 } }]),
        once(5, "B", [{ do: "gain", res: { cash: 10 } }]),
      ],
      built: [
        {
          do: "choose",
          when: `any(${URBAN}, v => v == facility)`,
          title: "选择一位对手分享城市化区域的入场效果",
          options: [
            {
              each: "others",
              as: "p",
              label: "{p.name}",
              then: [
                { do: "entry", facility: "facility", cell: "cell", who: "p" },
              ],
            },
          ],
        },
      ],
    },
    actions: [
      {
        id: "plan",
        label: "马丁 · 技术与拓荒",
        timing: "main",
        uses: 1,
        side: "A",
        do: [
          {
            do: "choose",
            title: "探索一次或放置两次影响力",
            options: [
              {
                id: "explore",
                label: "进行探索",
                then: [{ do: "explore" }],
              },
              {
                id: "place",
                label: "放置两次影响力",
                then: [{ do: "place", count: 2 }],
              },
            ],
          },
          { do: "planMove", mode: "swap" },
        ],
      },
      {
        id: "plan",
        label: "马丁 · 技术与拓荒",
        timing: "main",
        when: "me.ore >= 1",
        uses: 1,
        side: "B",
        do: [
          { do: "pay", res: { ore: 1 } },
          { do: "city", free: true },
          { do: "planMove", mode: "below" },
        ],
      },
      {
        id: "blueprint",
        label: "马丁 · 建设图纸",
        timing: "quick",
        when: "any(market, f => f.color != 'wild' && any(me.plans, v => v.color == f.color))",
        uses: 5,
        side: "A",
        do: [
          { do: "planMove", mode: "above" },
          { do: "takeMarket", count: 1, bottom: true },
        ],
      },
      {
        id: "blueprint",
        label: "马丁 · 建设图纸",
        timing: "main",
        when: "me.cash >= 2",
        uses: 5,
        side: "B",
        do: [
          { do: "pay", res: { cash: 2 } },
          { do: "build", from: "plans" },
        ],
      },
      {
        id: "urgent",
        label: "马丁 · 紧急建设",
        timing: "quick",
        when: "any(me.cells)",
        uses: 7,
        side: "A",
        do: [{ do: "demolish" }, { do: "place" }, { do: "allocate", count: 2 }],
      },
      {
        id: "urgent",
        label: "马丁 · 紧急建设",
        timing: "quick",
        when: "me.prime >= 1",
        uses: 7,
        side: "B",
        do: [
          { do: "pay", res: { prime: 1 } },
          { do: "build" },
          { do: "place" },
        ],
      },
    ],
    scores: [
      {
        name: "设施集群（含当作异铁的分数）",
        when: "side(3) == 'A'",
        points:
          "me.stacks.count + (me.iron + me.stacks.count) / 6 - me.iron / 6",
      },
      {
        name: "最高设施叠层",
        when: "side(3) == 'B'",
        points: "2 * max(0, map(me.cells, c => height(c)))",
      },
    ],
  },
};

const thiago: ModuleDef = {
  id: "thiago",
  kind: "entrepreneur",
  name: "蒂亚戈·H·罗德里格斯",
  note: "官方企业家的积木版：声望是企业家牌上的标记，基金投资写成一段，收尾和第 7 回合都用它。",
  formulas: {
    金券费用:
      "4 - (side(1) == 'A' ? 2 : 0) + (side(3) == 'A' ? 4 : 0) + (side(5) == 'B' ? 4 : 0)",
    资源费用: "(side(3) == 'B' ? 1 : 0) + (side(5) == 'A' ? 1 : 0)",
    付法: "filter(flat(range(0, 资源费用), a => map(range(0, 资源费用 - a), b => {cash: 金券费用, rock: a, ore: b, iron: 资源费用 - a - b})), c => canPay(c))",
    声望上限:
      "1 + (side(3) == 'A' ? 2 : 0) + (side(3) == 'B' ? 1 : 0) + (side(5) == 'B' ? 1 : 0)",
    换分价格: "side(5) == 'A' ? 2 : 3",
    点数说明:
      "['触发一项已解锁的企业特效', '替换一个影响力', '获得 15 金券', '提升一家企业 1 级合作等级', '出售资源：源岩、源石各 3 金券，异铁 4 金券，至纯源石 15 金券', '获得 2 源岩、2 源石、1 异铁', '放置一次并移动一次影响力', '提升一家企业 2 级合作等级']",
  },
  parts: {
    基金投资: [
      {
        do: "choose",
        title: "基金投资：确认合计费用",
        options: [
          {
            each: "付法",
            as: "cost",
            label:
              "{金券费用} 金券、{cost.rock} 源岩、{cost.ore} 源石、{cost.iron} 异铁",
            then: [{ do: "pay", res: "cost" }, call("掷骰子发动")],
          },
        ],
      },
    ],
    掷骰子发动: [
      set("骰子", "[]"),
      {
        do: "repeat",
        times: "side(5) == 'B' ? 3 : 2",
        body: [
          { do: "dice", sides: 6, as: "die", log: "掷出 {die}" },
          set("骰子", "骰子 + [die]"),
        ],
      },
      { do: "log", text: "基金投资掷出 {骰子}" },
      {
        do: "choose",
        title: "基金投资：可选择获得声望（现有 {me.expertMarks} 声望）",
        options: [
          {
            each: "range(0, min(声望上限, me.stock))",
            as: "n",
            label: "获得 {n} 声望",
            then: [marks("n")],
          },
        ],
      },
      set(
        "可选点数",
        "自己定点数 ? range(0, 7) : unique(side(3) == 'B' ? flat(map(骰子, v => [v - 1, v, v + 1])) : 骰子)",
      ),
      {
        do: "choose",
        title: "基金投资：选择要发动的点数效果",
        options: [
          {
            each: "可选点数",
            as: "v",
            label: "点数 {v}：{at(点数说明, v)}",
            then: [set("选中点数", "v"), call("点数效果")],
          },
        ],
      },
      {
        do: "choose",
        when: "side(3) == 'A' && me.expertMarks >= 2",
        title:
          "是否支付 2 声望发动另一颗点数不同的骰子（现有 {me.expertMarks} 声望）",
        options: [
          { label: "结束本次投资", idle: true, then: [] },
          {
            each: "filter(unique(骰子), v => v != 选中点数)",
            as: "v",
            label: "支付 2 声望，发动点数 {v}：{at(点数说明, v)}",
            then: [marks(-2), set("选中点数", "v"), call("点数效果")],
          },
        ],
      },
    ],
    点数效果: [
      { do: "trigger", when: "选中点数 == 0" },
      { do: "replace", when: "选中点数 == 1" },
      { do: "gain", when: "选中点数 == 2", res: { cash: 15 } },
      { do: "upgrade", when: "选中点数 == 3" },
      {
        do: "sell",
        when: "选中点数 == 4",
        prices: { rock: 3, ore: 3, iron: 4, prime: 15 },
      },
      { do: "gain", when: "选中点数 == 5", res: { rock: 2, ore: 2, iron: 1 } },
      { do: "place", when: "选中点数 == 6" },
      { do: "shift", when: "选中点数 == 6" },
      { do: "upgrade", when: "选中点数 == 7", count: 2 },
    ],
  },
  expert: {
    id: "thiago",
    name: "蒂亚戈·H·罗德里格斯",
    image: art("1405"),
    counter: {
      label: "声望",
      note: "基金投资时可以获得；收尾时可以支付声望换 1 分。每点声望占用一个玩家标记。",
    },
    dilemmas: [
      {
        image: art("1346"),
        a: "获得 1 源岩、1 源石、1 异铁。基金投资少支付 2 金券。收尾阶段任意次：支付 3 声望，获得 1 分。",
        b: "失去 1 分，获得 42 金券。收尾阶段任意次：支付 3 声望，获得 1 分。",
      },
      {
        image: art("1347"),
        a: "基金投资选择骰子时：支付 2 声望，额外发动一个点数不同的骰子。基金投资额外支付 4 金券，额外获得 2 声望。",
        b: "基金投资时可以发动骰子点数 +1 或 -1 对应的效果。基金投资额外支付合计 1 个基础资源，额外获得 1 声望。",
      },
      {
        image: art("1348"),
        a: "失去 1 分。支付声望获得分数时，少支付 1 声望。基金投资额外支付 1 个基础资源。",
        b: "失去 1 分。基金投资改为掷 3 个骰子，额外支付 4 金券，额外获得 1 声望。",
      },
      {
        image: art("1349"),
        a: "快速行动：将 3 声望放回游戏盒，立刻执行 1 次基金投资，并由你决定发动的效果（包括 0-7）。",
        b: "快速行动：支付 2 声望，立刻执行 1 次基金投资。",
        marked: ["A", "B"],
      },
    ],
    on: {
      dilemma: [
        once(1, "A", [{ do: "gain", res: { rock: 1, ore: 1, iron: 1 } }]),
        once(1, "B", [{ do: "gain", res: { cash: 42, score: "0 - 1" } }]),
        once(5, "A", [{ do: "pay", res: { score: 1 } }]),
        once(5, "B", [{ do: "pay", res: { score: 1 } }]),
      ],
      cleanup: [
        set("投过了", "false"),
        {
          do: "while",
          while: "!投过了 && any(付法) || me.expertMarks >= 换分价格",
          body: [
            {
              do: "choose",
              title: "企业家收尾",
              options: [
                {
                  label: "完成企业家收尾",
                  idle: true,
                  then: [{ do: "break" }],
                },
                {
                  label: "执行一次基金投资",
                  when: "!投过了 && any(付法)",
                  then: [
                    set("投过了", "true"),
                    set("自己定点数", "false"),
                    call("基金投资"),
                  ],
                },
                {
                  label: "支付 {换分价格} 声望，获得 1 分",
                  when: "me.expertMarks >= 换分价格",
                  then: [
                    marks("0 - 换分价格"),
                    { do: "gain", res: { score: 1 } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    actions: [
      {
        id: "invest",
        label: "企业家 · 立即基金投资",
        timing: "quick",
        when: "me.expertMarks >= 3",
        uses: 7,
        side: "A",
        do: [
          { do: "expertMarks", add: -3, retire: true },
          set("自己定点数", "true"),
          call("基金投资"),
        ],
      },
      {
        id: "invest",
        label: "企业家 · 立即基金投资",
        timing: "quick",
        when: "me.expertMarks >= 2",
        uses: 7,
        side: "B",
        do: [marks(-2), set("自己定点数", "false"), call("基金投资")],
      },
    ],
  },
};

/** One tactic, two ways to use it: for 2 commands, or as the main action. */
const tactic = (
  uses: number,
  side: "A" | "B",
  does: string,
): NonNullable<NonNullable<ModuleDef["expert"]>["actions"]> => [
  {
    id: `tactic-${uses}-quick`,
    label: `战术 ${uses}${side} · ${does}（快速行动：付 2 指令）`,
    timing: "quick",
    when: "me.expertMarks >= 2",
    uses,
    side,
    do: [marks(-2), call(`战术${uses}${side}`)],
  },
  {
    id: `tactic-${uses}-main`,
    label: `战术 ${uses}${side} · ${does}（特殊行动：另得 10 金券）`,
    timing: "main",
    uses,
    side,
    do: [{ do: "gain", res: { cash: 10 } }, call(`战术${uses}${side}`)],
  },
];
const commands = (count: number): Block[] => [
  set("数量", String(count)),
  call("获得指令"),
];
const MOST =
  "all(others, p => count(influence(p)) < count(influence('self'))) ? 2 : 0 - 1";
const agnes: ModuleDef = {
  id: "agnes",
  kind: "entrepreneur",
  name: "艾格尼丝·史密斯",
  note: "官方企业家的积木版：指令是企业家牌上的标记；一个战术写成一段，快速行动、特殊行动和收尾都用它。",
  formulas: {
    最多能拿: "side(3) == null ? me.stock : min(me.stock, me.cash / 2)",
    没用过的战术: "filter([1, 3, 5], r => ready(r))",
  },
  parts: {
    获得指令: [
      {
        do: "choose",
        title: "选择获得的指令数量",
        options: [
          {
            each: "range(0, min(数量, 最多能拿))",
            as: "n",
            when: "side(3) == null",
            label: "{n} 指令",
            then: [marks("n")],
          },
          {
            each: "range(0, min(数量, 最多能拿))",
            as: "n",
            when: "side(3) != null",
            label: "{n} 指令 · 支付 {n * 2} 金券",
            then: [{ do: "pay", res: { cash: "n * 2" } }, marks("n")],
          },
        ],
      },
    ],
    战术1A: [{ do: "place" }, { do: "gain", res: { cash: 5 } }],
    战术1B: [
      { do: "place", count: 2 },
      {
        do: "later",
        body: [{ do: "remove", whose: "self", source: "第 1 回合战术" }],
      },
    ],
    战术3A: [
      { do: "placeOrRemove", source: "第 3 回合战术" },
      { do: "allocate", count: 1 },
    ],
    战术3B: [
      {
        do: "choose",
        title: "可选：支付 2 源石，移除一个影响力，再放置一个影响力",
        options: [
          {
            label: "执行",
            when: "me.ore >= 2",
            then: [
              { do: "pay", res: { ore: 2 } },
              { do: "remove" },
              { do: "place" },
            ],
          },
          { label: "跳过", idle: true, then: [] },
        ],
      },
    ],
    战术5B: [
      {
        do: "choose",
        title: "选择移动或移除影响力",
        options: [
          { label: "移动一次", then: [shift] },
          { label: "移除一次", then: [{ do: "remove" }] },
        ],
      },
      ...commands(1),
    ],
  },
  expert: {
    id: "agnes",
    name: "艾格尼丝·史密斯",
    image: art("1397"),
    counter: {
      label: "指令",
      note: "获得时从玩家标记里拿出来放在这里；支付 2 指令，可以把一项战术当作快速行动执行。",
    },
    cityInfluence: "side(7) == 'B' ? 2 : 0",
    winsTies: "side(7) == 'A'",
    dilemmas: [
      {
        image: art("1406"),
        a: "获得 2 指令。每回合盖放角色牌前，获得 1 指令。战术行动：放置 1 个影响力，获得 5 金券。",
        b: "获得 2 指令。每回合盖放角色牌前，获得 1 指令。战术行动：放置 2 个影响力，收尾时移除 1 个自己的影响力。",
        marked: ["A", "B"],
      },
      {
        image: art("1400"),
        a: "失去 1 分，进行一次干员特派。以后每获得 1 指令要支付 2 金券。自己的影响力被移除或替换时，获得 1 指令。战术行动：放置或移除 1 个影响力，再选 1 个基础资源获得。",
        b: "失去 1 分，进行一次干员特派。获得 4 指令，选择 1 家企业提升 2 级。以后每获得 1 指令要支付 2 金券。战术行动：支付 2 源石，移除 1 个影响力，放置 1 个影响力。",
        marked: ["A", "B"],
      },
      {
        image: art("1399"),
        a: "获得 2 指令。移动城市后，获得 2 源石，移动一次影响力。终局：场上影响力最多（不含平局）得 2 分，否则失去 1 分。",
        b: "每次收尾一次：支付 1 指令，执行 1 项未使用的战术行动。战术行动：移动或移除 1 个影响力，获得 1 指令。终局：场上影响力最多（不含平局）得 2 分，否则失去 1 分。",
        marked: ["B"],
      },
      {
        image: art("1398"),
        a: "获得 1 分。终局：区块里和别人同样最多时由你控制，这些区块的分数 -2。每控制 1 个区块再得 1 分。",
        b: "获得 4 至纯源石。终局：移动城市算作的影响力 +2。特殊行动：支付 1 至纯源石，连续执行 2 次免费移动城市（这一轮不能使用角色牌）。",
        marked: ["B"],
      },
    ],
    on: {
      dilemma: [
        once(1, "A", commands(2)),
        once(1, "B", commands(2)),
        once(3, "A", [{ do: "pay", res: { score: 1 } }, { do: "operative" }]),
        once(3, "B", [
          { do: "pay", res: { score: 1 } },
          { do: "operative" },
          ...commands(4),
          { do: "upgrade", count: 2 },
        ]),
        once(5, "A", commands(2)),
        once(7, "A", [{ do: "gain", res: { score: 1 } }]),
        once(7, "B", [{ do: "gain", res: { prime: 4 } }]),
      ],
      round: [since(1, "A", commands(1)), since(1, "B", commands(1))],
      lost: [since(3, "A", commands(1))],
      cityMoved: [since(5, "A", [{ do: "gain", res: { ore: 2 } }, shift])],
      cleanup: [
        since(5, "B", [
          {
            do: "choose",
            title: "企业家收尾",
            options: [
              { label: "完成企业家收尾", idle: true, then: [] },
              {
                label: "支付 1 指令，执行一项未使用的战术行动",
                when: "me.expertMarks >= 1 && any(没用过的战术)",
                then: [
                  {
                    do: "choose",
                    title: "选择尚未使用的战术行动",
                    options: [
                      {
                        each: "没用过的战术",
                        as: "r",
                        label: "第 {r} 回合战术",
                        then: [
                          marks(-1),
                          { do: "dilemmaUsed", round: "r" },
                          {
                            do: "call",
                            when: "r == 1 && side(1) == 'A'",
                            name: "战术1A",
                          },
                          {
                            do: "if",
                            // It is the cleanup already.
                            if: "r == 1 && side(1) == 'B'",
                            then: [
                              { do: "place", count: 2 },
                              {
                                do: "remove",
                                whose: "self",
                                source: "第 1 回合战术",
                              },
                            ],
                          },
                          {
                            do: "call",
                            when: "r == 3 && side(3) == 'A'",
                            name: "战术3A",
                          },
                          {
                            do: "call",
                            when: "r == 3 && side(3) == 'B'",
                            name: "战术3B",
                          },
                          { do: "call", when: "r == 5", name: "战术5B" },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ]),
      ],
    },
    actions: [
      ...tactic(1, "A", "放置 1 个影响力，得 5 金券"),
      ...tactic(1, "B", "放置 2 个影响力，收尾移除 1 个"),
      ...tactic(3, "A", "放置或移除 1 个影响力，得 1 个基础资源"),
      ...tactic(3, "B", "付 2 源石，移除并放置 1 个影响力"),
      ...tactic(5, "B", "移动或移除影响力，得 1 指令"),
      {
        id: "march",
        label: "企业家 · 连续城市移动",
        timing: "main",
        when: "me.prime >= 1 && !me.roleUsed",
        uses: 7,
        side: "B",
        do: [
          { do: "flag", set: "roleBlocked" },
          { do: "pay", res: { prime: 1 } },
          { do: "city", free: true },
          { do: "city", free: true },
        ],
      },
    ],
    scores: [
      { name: "影响力优势", when: "side(5) == 'A'", points: MOST },
      { name: "影响力优势", when: "side(5) == 'B'", points: MOST },
      {
        name: "区块治理",
        when: "side(7) == 'A'",
        points: "count(filter(regions, r => r.controller == me))",
      },
    ],
  },
};

const pioneer: ModuleDef = {
  id: "pioneer",
  kind: "entrepreneur",
  name: "拓荒企业家",
  note: "官方企业家的积木版：标记开局就有 2 个，自己的影响力被移除时可以存上来，收尾时每 3 个换一次。",
  expert: {
    id: "pioneer",
    name: "拓荒企业家",
    image: art("1402"),
    counter: {
      label: "标记",
      note: "自己的影响力被移除或替换时，可以存到这里；收尾时每 3 个换 1 至纯源石或放置 1 个影响力。",
      start: 2,
      keepsRemoved: true,
    },
    dilemmas: [
      {
        image: art("1393"),
        a: "获得 1 至纯源石。",
        b: "放置 1 个影响力。",
      },
      {
        image: art("1392"),
        a: "获得 1 至纯源石，所有玩家提升 1 级企业。",
        b: "获得 18 金券，所有玩家提升 1 级企业。",
      },
      {
        image: art("1391"),
        a: "失去 2 分，进行一次干员特派。移除 1 个自己的影响力，获得 2 至纯源石。",
        b: "失去 2 分，进行一次干员特派。放置 2 个影响力。",
      },
      {
        image: art("1390"),
        a: "获得 1 至纯源石。终局：每有 4 至纯源石，额外得 1 分。",
        b: "放置 2 个影响力。终局：每控制 1 个区块得 2 分。",
      },
    ],
    on: {
      dilemma: [
        once(1, "A", [{ do: "gain", res: { prime: 1 } }]),
        once(1, "B", [{ do: "place" }]),
        once(3, "A", [
          { do: "gain", res: { prime: 1 } },
          { do: "upgrade", all: true },
        ]),
        once(3, "B", [
          { do: "gain", res: { cash: 18 } },
          { do: "upgrade", all: true },
        ]),
        once(5, "A", [
          { do: "pay", res: { score: 2 } },
          { do: "operative" },
          pick("移除一个自己的影响力以支付费用", "influence('self')", [
            { do: "removeAt", slot: "slot" },
            { do: "gain", res: { prime: 2 } },
          ]),
        ]),
        once(5, "B", [
          { do: "pay", res: { score: 2 } },
          { do: "operative" },
          { do: "place", count: 2 },
        ]),
        once(7, "A", [{ do: "gain", res: { prime: 1 } }]),
        once(7, "B", [{ do: "place", count: 2 }]),
      ],
      cleanup: [
        {
          do: "while",
          while: "me.expertMarks >= 3",
          body: [
            {
              do: "choose",
              title: "企业家收尾",
              options: [
                {
                  label: "完成企业家收尾",
                  idle: true,
                  then: [{ do: "break" }],
                },
                {
                  label: "支付 3 标记，获得 1 至纯源石",
                  then: [marks(-3), { do: "gain", res: { prime: 1 } }],
                },
                {
                  label: "支付 3 标记，放置一个影响力",
                  then: [marks(-3), { do: "place" }],
                },
              ],
            },
          ],
        },
      ],
    },
    scores: [
      {
        name: "至纯源石储备",
        when: "side(7) == 'A'",
        points: "me.prime / 4",
      },
      {
        name: "荒野管辖",
        when: "side(7) == 'B'",
        points: "count(filter(regions, r => r.controller == me)) * 2",
      },
    ],
  },
};

export const OFFICIAL_EXAMPLES: Record<string, ModuleDef> = {
  thiago,
  agnes,
  paul,
  martin,
  pioneer,
};
