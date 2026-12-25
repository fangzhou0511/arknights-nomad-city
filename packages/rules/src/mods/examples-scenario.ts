/** Scenarios to start from, and to show what one can do. */
import type { MapNode, MapRoad } from "../types.ts";
import type { ModuleDef } from "./compile.ts";

const race: ModuleDef = {
  id: "race",
  kind: "scenario",
  name: "竞速拓荒",
  note: "有人先到 40 分，这个回合打完就结束。",
  scenario: {
    end: {
      when: "any(players, p => p.score >= 40)",
      text: "有人的分数达到 40 分",
    },
  },
};

const fair: ModuleDef = {
  id: "fair",
  kind: "scenario",
  name: "荒野集市",
  note: "每回合有集市补给和投票，多了探索事件、授勋和计分。",
  zones: {
    投票: { start: "", see: "self", round: true },
  },
  scenario: {
    rules: { ties: "half" },
    moments: [
      {
        name: "集市补给",
        at: "round",
        when: "me.cash < 6",
        text: "回合开始时，金券不足 6 的玩家获得 3 金券。",
        do: [{ do: "gain", res: { cash: 3 } }],
      },
      {
        name: "集市议会",
        at: "round",
        once: true,
        when: "round % 3 == 0",
        text: "第 3、6 回合开始时每人投一票：「减税」每人得 4 金券，「修路」每人得 2 源岩。平票算减税。",
        do: [
          {
            do: "each",
            in: "turnOrder",
            as: "voter",
            body: [
              {
                do: "choose",
                who: "voter",
                secret: true,
                title: "集市议会 · 投一票",
                options: [
                  {
                    label: "减税 · 每人获得 4 金券",
                    then: [
                      { do: "note", name: "投票", to: "'税'", who: "voter" },
                    ],
                  },
                  {
                    label: "修路 · 每人获得 2 源岩",
                    then: [
                      { do: "note", name: "投票", to: "'路'", who: "voter" },
                    ],
                  },
                ],
              },
            ],
          },
          {
            do: "set",
            name: "road",
            to: "filter(players, p => note('投票', p) == '路').count",
          },
          {
            do: "if",
            if: "road * 2 > playerCount",
            then: [
              { do: "log", text: "集市议会决定修路（{road} 票）" },
              { do: "gain", res: { rock: 2 }, who: "turnOrder" },
            ],
            else: [
              { do: "log", text: "集市议会决定减税" },
              { do: "gain", res: { cash: 4 }, who: "turnOrder" },
            ],
          },
        ],
      },
      {
        name: "夜市",
        at: "end",
        when: "me.cash >= 20",
        text: "回合结束时，金券有 20 以上的玩家可以支付 6 金券换 1 分。",
        do: [
          {
            do: "choose",
            title: "夜市：是否支付 6 金券换 1 分？",
            options: [
              {
                label: "支付 6 金券，获得 1 分",
                then: [
                  { do: "pay", res: { cash: 6 } },
                  { do: "gain", res: { score: 1 } },
                ],
              },
              { label: "不换", idle: true, then: [] },
            ],
          },
        ],
      },
    ],
    actions: [
      {
        id: "stall",
        label: "摆摊 · 2 个基础资源换 5 金券",
        timing: "quick",
        when: "me.basicTotal >= 2",
        limit: 1,
        per: "round",
        text: "每回合一次：支付任意 2 个基础资源，获得 5 金券。",
        do: [
          { do: "payBasic", count: 2 },
          { do: "gain", res: { cash: 5 } },
        ],
      },
      {
        id: "caravan",
        label: "派商队 · 放置并移动影响力",
        timing: "main",
        when: "me.cash >= 4 && me.stock > 0",
        text: "支付 4 金券，放置 1 个影响力，再移动 1 个自己的影响力。",
        do: [
          { do: "pay", res: { cash: 4 } },
          { do: "place" },
          { do: "shift", whose: "self" },
        ],
      },
    ],
    scores: [
      {
        name: "商队名声",
        points:
          "sum(regions, r => influence(me, r.regionSites).count >= 3 ? 1 : 0)",
        text: "每个有自己 3 个以上影响力的区块得 1 分。",
      },
    ],
    events: {
      cards: [
        {
          id: "caravan-camp",
          name: "商队营地",
          tier: "yellow",
          resource: "ore",
          amount: 2,
          options: [
            { label: "获得 9 金券", gain: { cash: 9 } },
            {
              label: "支付 3 金券，在这里放置影响力",
              cost: { cash: 3 },
              do: [{ do: "place", at: "[place]" }],
            },
          ],
        },
        {
          id: "buried-cache",
          name: "埋藏的货箱",
          tier: "green",
          resource: "rock",
          amount: 1,
          options: [
            { label: "获得 2 源石、2 源岩", gain: { ore: 2, rock: 2 } },
            {
              label: "掷骰：4 点以上获得 1 至纯源石，否则 3 金券",
              do: [
                { do: "dice", sides: 6, as: "die", log: "掷出 {die}" },
                {
                  do: "if",
                  if: "die >= 4",
                  then: [{ do: "gain", res: { prime: 1 } }],
                  else: [{ do: "gain", res: { cash: 3 } }],
                },
              ],
            },
          ],
        },
      ],
    },
    awards: {
      cards: [
        {
          id: "market-medal",
          name: "集市奖章",
          text: "拿到时获得 5 金券。留着时每次收尾获得 1 金券，终局得 1 分。",
          take: [{ do: "gain", res: { cash: 5 } }],
          cleanup: [{ do: "gain", res: { cash: 1 } }],
          points: 1,
        },
        {
          id: "road-permit",
          name: "通行证",
          text: "一次性：作为快速行动弃掉它，放置 1 个影响力。",
          use: { label: "用通行证放置影响力", do: [{ do: "place" }] },
        },
      ],
    },
  },
};
/** A place or a road of a map, in the order one writes them down. */
const node = (
  id: string,
  tier: MapNode["tier"],
  x: number,
  y: number,
  start?: MapNode["start"],
): MapNode => ({ id, tier, x, y, slots: 2, ...(start ? { start } : {}) });
const road = (
  id: string,
  nodes: string,
  x: number,
  y: number,
  slots: number,
): MapRoad => ({ id, nodes: nodes.split(" "), x, y, slots });
const island: ModuleDef = {
  id: "island",
  kind: "scenario",
  name: "孤岛矿区",
  note: "12 个资源点的小地图，火山口值 5 分，适合 2 到 3 人快打。",
  scenario: {
    rules: { rounds: 6, redZone: { 2: 4, 3: 4 }, regionPoints: { E: 5 } },
    maps: [
      {
        name: "孤岛矿区",
        seats: [2, 3],
        regions: {
          A: { name: "北岸", ground: "snow" },
          B: { name: "东崖", ground: "sand" },
          C: { name: "南湾", ground: "grass" },
          D: { name: "西滩", ground: "crystal" },
          E: { name: "火山口", color: "#b8322e", ground: "lava" },
          R: { name: "环岛路" },
        },
        around: "sea",
        decor: 2,
        props: [
          // A works between the two southern towns.
          { kind: "storage", x: 524, y: 796 },
          { kind: "belt", look: 3, x: 549, y: 796 },
          { kind: "refinery", x: 574, y: 796 },
          { kind: "tank", look: 2, x: 602, y: 794 },
          { kind: "vehicle", x: 541, y: 822, turn: 90 },
          { kind: "vehicle", look: 1, x: 566, y: 823, turn: 75 },
          // The northern outpost.
          { kind: "core", x: 226, y: 344, size: 90 },
          { kind: "power", x: 262, y: 352 },
          { kind: "pad", x: 226, y: 384 },
          { kind: "vehicle", look: 3, x: 226, y: 384, turn: 40, size: 130 },
          // Sun and wind over the desert.
          { kind: "power", look: 3, x: 598, y: 251 },
          { kind: "power", look: 3, x: 624, y: 251 },
          { kind: "outpost", x: 606, y: 226 },
          // Digging for originium in the west.
          { kind: "miner", x: 128, y: 850 },
          { kind: "miner", look: 1, x: 158, y: 906, turn: 20 },
          { kind: "tank", x: 196, y: 908 },
          { kind: "ship", x: 360, y: 640, turn: 60 },
          { kind: "rig", x: 560, y: 330 },
        ],
        nodes: [
          node("A-01", "green", 200, 170),
          node("A-02", "yellow", 430, 150),
          node("A-03", "yellow", 160, 370),
          node("B-01", "green", 690, 180),
          node("B-02", "yellow", 850, 330),
          node("C-01", "green", 850, 620),
          node("C-02", "green", 700, 840, { gain: { cash: 4 }, closed: [2] }),
          node("C-03", "yellow", 470, 850),
          node("D-01", "yellow", 210, 800),
          node("D-02", "red", 170, 560),
          node("E-01", "red", 380, 400),
          node("E-02", "red", 560, 520),
        ],
        roads: [
          road("A-1", "A-01 A-02", 295, 160, 1),
          road("A-2", "A-01 A-03", 165, 264, 1),
          road("B-1", "A-02 B-01", 540, 160, 1),
          road("B-2", "B-01 B-02", 770, 246, 1),
          road("C-1", "B-02 C-01", 830, 470, 2),
          road("C-2", "C-01 C-02", 800, 730, 1),
          road("C-3", "C-02 C-03", 565, 860, 1),
          road("D-1", "C-03 D-01", 320, 850, 2),
          road("D-2", "D-01 D-02", 180, 674, 1),
          road("D-3", "A-03 D-02", 140, 460, 1),
          road("E-1", "A-02 A-03 E-01", 280, 290, 2),
          road("E-2", "E-01 E-02", 455, 480, 1),
          road("E-3", "B-01 B-02 E-02", 690, 380, 2),
          road("E-4", "C-01 C-02 E-02", 680, 640, 2),
          road("R-1", "D-02 E-01", 270, 500, 1),
          road("R-2", "D-01 C-03 E-02", 370, 690, 2),
        ],
      },
    ],
  },
};
const guild: ModuleDef = {
  id: "guild",
  kind: "scenario",
  name: "商会竞标",
  note: "每回合拍卖一份好处，多一种资源「信用」，还有同时投票。",
  scenario: {
    goods: [
      {
        id: "credit",
        name: "信用",
        color: "#6aa7c9",
        start: 2,
        max: 12,
        rate: 3,
      },
    ],
    moments: [
      {
        name: "商会暗拍",
        at: "round",
        once: true,
        when: "round % 2 == 1",
        text: "单数回合开始时，用金券暗拍 1 至纯源石和 1 信用：同时出价，最高的付钱拿走，一样高时顺位在前的赢。",
        do: [
          {
            do: "auction",
            title: "商会暗拍：1 至纯源石和 1 信用",
            style: "sealed",
            coin: "cash",
            min: 2,
            winner: "winner",
            price: "price",
            won: [
              { do: "gain", res: { prime: 1 }, who: "winner" },
              { do: "gainGood", good: "credit", count: 1, who: "winner" },
            ],
            none: [{ do: "log", text: "这批货退回了商会" }],
          },
        ],
      },
      {
        name: "信用明拍",
        at: "round",
        once: true,
        when: "round % 2 == 0",
        text: "双数回合开始时，用信用明拍一次建设机会：轮流加价，放弃就退出。",
        do: [
          {
            do: "auction",
            title: "信用明拍：2 源岩、2 源石、2 异铁",
            style: "open",
            coin: "credit",
            min: 1,
            winner: "winner",
            price: "price",
            won: [
              {
                do: "gain",
                res: { rock: 2, ore: 2, iron: 2 },
                who: "winner",
              },
            ],
          },
        ],
      },
      {
        name: "商会表决",
        at: "end",
        once: true,
        when: "round % 3 == 0",
        text: "第 3、6 回合结束时同时投票：「分红」每人得 4 金券，「授信」每人得 2 信用。平票算分红。",
        do: [
          {
            do: "together",
            title: "商会表决",
            options: [
              { label: "分红 · 每人 4 金券", value: "'分红'" },
              { label: "授信 · 每人 2 信用", value: "'授信'" },
            ],
            as: "answers",
          },
          {
            do: "if",
            if: "count(chose(answers, '授信')) * 2 > playerCount",
            then: [
              { do: "gainGood", good: "credit", count: 2, who: "turnOrder" },
            ],
            else: [{ do: "gain", res: { cash: 4 }, who: "turnOrder" }],
          },
        ],
      },
    ],
    actions: [
      {
        id: "pledge",
        label: "抵押信用 · 2 信用换 6 金券",
        timing: "quick",
        when: "goods('credit') >= 2",
        limit: 1,
        per: "round",
        text: "每回合一次：支付 2 信用，获得 6 金券。",
        do: [
          { do: "payGood", good: "credit", count: 2 },
          { do: "gain", res: { cash: 6 } },
        ],
      },
    ],
    events: {
      cards: [
        {
          id: "guild-hall",
          name: "商会会馆",
          tier: "yellow",
          resource: "rock",
          amount: 1,
          goods: { credit: 1 },
          copies: 2,
          options: [
            { label: "获得 6 金券", gain: { cash: 6 } },
            {
              label: "支付 2 金券，获得 2 信用",
              cost: { cash: 2 },
              do: [{ do: "gainGood", good: "credit", count: 2 }],
            },
          ],
        },
      ],
    },
  },
};
const fairSeason: ModuleDef = {
  id: "season",
  kind: "scenario",
  name: "互市季",
  note: "行动前玩家之间买卖资源，收尾后给金券最少的人补钱。抉择改在第 2、4、6、8 回合，第 4、8 回合采集两次。",
  scenario: {
    rules: { dilemmas: [2, 4, 6, 8], toll: 3 },
    harvest: {
      times: "round % 4 == 0 ? 2 : 1",
      text: "第 4、8 回合每人连着采集 2 次。",
    },
    phases: [
      {
        name: "交易阶段",
        note: "玩家之间买卖资源",
        at: "covered",
        how: "turns",
        laps: 2,
        pass: true,
        join: "me.cash >= 4",
        text: "有 4 金券以上的玩家轮流向别人买 1 个基础资源，对方可以不卖。",
        do: [
          {
            do: "choose",
            title: "交易阶段 · 出 4 金券买什么？",
            options: [
              {
                each: "filter(others, p => p.rock > 0)",
                as: "seller",
                label: "向 {seller.name} 买 1 源岩",
                then: [
                  {
                    do: "choose",
                    who: "seller",
                    title: "{me.name} 出 4 金券，买你 1 源岩",
                    options: [
                      {
                        label: "卖 · 得到 4 金券",
                        then: [
                          { do: "pay", res: { cash: 4 } },
                          { do: "gain", res: { rock: 1 } },
                          { do: "pay", res: { rock: 1 }, who: "seller" },
                          { do: "gain", res: { cash: 4 }, who: "seller" },
                        ],
                      },
                      {
                        label: "不卖",
                        then: [{ do: "log", text: "{seller.name} 不卖" }],
                      },
                    ],
                  },
                ],
              },
              {
                each: "filter(others, p => p.ore > 0)",
                as: "seller",
                label: "向 {seller.name} 买 1 源石",
                then: [
                  {
                    do: "choose",
                    who: "seller",
                    title: "{me.name} 出 4 金券，买你 1 源石",
                    options: [
                      {
                        label: "卖 · 得到 4 金券",
                        then: [
                          { do: "pay", res: { cash: 4 } },
                          { do: "gain", res: { ore: 1 } },
                          { do: "pay", res: { ore: 1 }, who: "seller" },
                          { do: "gain", res: { cash: 4 }, who: "seller" },
                        ],
                      },
                      {
                        label: "不卖",
                        then: [{ do: "log", text: "{seller.name} 不卖" }],
                      },
                    ],
                  },
                ],
              },
              {
                each: "filter(others, p => p.iron > 0)",
                as: "seller",
                label: "向 {seller.name} 买 1 异铁",
                then: [
                  {
                    do: "choose",
                    who: "seller",
                    title: "{me.name} 出 4 金券，买你 1 异铁",
                    options: [
                      {
                        label: "卖 · 得到 4 金券",
                        then: [
                          { do: "pay", res: { cash: 4 } },
                          { do: "gain", res: { iron: 1 } },
                          { do: "pay", res: { iron: 1 }, who: "seller" },
                          { do: "gain", res: { cash: 4 }, who: "seller" },
                        ],
                      },
                      {
                        label: "不卖",
                        then: [{ do: "log", text: "{seller.name} 不卖" }],
                      },
                    ],
                  },
                ],
              },
              { label: "什么也不买", idle: true, then: [] },
            ],
          },
        ],
      },
      {
        name: "救济阶段",
        note: "给金券最少的人补钱",
        at: "end",
        how: "once",
        when: "round < totalRounds",
        text: "最后一回合除外，金券最少的玩家每人得 3 金券。",
        do: [
          {
            do: "gain",
            res: { cash: 3 },
            who: "filter(turnOrder, p => all(players, q => q.cash >= p.cash))",
          },
        ],
      },
    ],
  },
};
const duel: ModuleDef = {
  id: "duel",
  kind: "scenario",
  name: "双队争霸",
  note: "4 人分成两队，路费互免、区块合算，全队分数相加。",
  scenario: {
    teams: {
      count: 2,
      names: ["铁锚", "长风"],
      score: "sum",
      roads: true,
      safe: true,
      regions: true,
    },
    actions: [
      {
        id: "support",
        label: "接济队友 · 交给队友 4 金券",
        timing: "quick",
        when: "me.cash >= 4",
        limit: 1,
        per: "round",
        text: "每回合一次：交给一名队友 4 金券。",
        do: [
          {
            do: "choose",
            title: "交给哪名队友？",
            options: [
              {
                each: "teammates",
                as: "mate",
                label: "{mate.name}",
                then: [
                  { do: "pay", res: { cash: 4 } },
                  { do: "gain", res: { cash: 4 }, who: "mate" },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
};
const storm: ModuleDef = {
  id: "storm",
  kind: "scenario",
  name: "合作抗灾",
  note: "全员合作：每回合有天灾，终局时每个人都要有 25 分以上。",
  scenario: {
    teams: {
      count: 1,
      goal: {
        when: "all(players, p => p.total >= 25)",
        text: "每名玩家的终局总分都达到 25 分",
      },
      roads: true,
      safe: true,
    },
    moments: [
      {
        name: "天灾",
        at: "end",
        once: true,
        when: "round >= 2",
        text: "第 2 回合起，回合结束时掷骰：每人失去这么多金券，不够就付完。掷出 6 时改为每人获得 3 金券。",
        do: [
          { do: "dice", sides: 6, as: "die", log: "天灾：掷出 {die}" },
          {
            do: "if",
            if: "die == 6",
            then: [{ do: "gain", res: { cash: 3 }, who: "turnOrder" }],
            else: [
              {
                do: "each",
                in: "turnOrder",
                as: "p",
                body: [
                  {
                    do: "pay",
                    when: "p.cash > 0",
                    res: { cash: "min(p.cash, die)" },
                    who: "p",
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    actions: [
      {
        id: "relief",
        label: "救援 · 送出 1 份资源",
        timing: "quick",
        when: "me.cash >= 3",
        limit: 2,
        per: "round",
        text: "每回合两次：交给一名队友 3 金券。",
        do: [
          {
            do: "choose",
            title: "救援谁？",
            options: [
              {
                each: "teammates",
                as: "mate",
                label: "{mate.name}（{mate.score} 分，{mate.cash} 金券）",
                then: [
                  { do: "pay", res: { cash: 3 } },
                  { do: "gain", res: { cash: 3 }, who: "mate" },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
};
const plains: ModuleDef = {
  id: "plains",
  kind: "scenario",
  name: "六人大会战",
  note: "25 个资源点的大地图，给 5 到 6 人玩，共 6 回合。",
  scenario: {
    rules: { rounds: 6 },
    maps: [
      {
        name: "大平原",
        seats: [5, 6],
        regions: {
          A: { name: "西北高地", ground: "rock" },
          B: { name: "东北林区", ground: "forest" },
          C: { name: "东南盐滩", ground: "sand" },
          D: { name: "西南旧矿", ground: "crystal" },
          E: { name: "中央裂谷", color: "#b8322e", ground: "lava" },
          F: { name: "四方关口", color: "#7b6fb0", ground: "grass" },
          R: { name: "平原路" },
        },
        decor: 2,
        nodes: [
          node("A-01", "green", 130, 140),
          node("A-02", "yellow", 320, 160),
          node("A-03", "yellow", 150, 320),
          node("A-04", "yellow", 335, 335),
          node("B-01", "yellow", 695, 160),
          node("B-02", "green", 880, 140),
          node("B-03", "yellow", 700, 340),
          node("B-04", "yellow", 885, 325),
          node("C-01", "yellow", 700, 700),
          node("C-02", "yellow", 885, 690),
          node("C-03", "yellow", 695, 885),
          node("C-04", "green", 880, 870),
          node("D-01", "yellow", 150, 690),
          node("D-02", "yellow", 335, 700),
          node("D-03", "green", 130, 875),
          node("D-04", "yellow", 320, 880),
          node("E-01", "red", 520, 315),
          node("E-02", "red", 315, 515),
          node("E-03", "red", 505, 500),
          node("E-04", "red", 690, 520),
          node("E-05", "red", 515, 685),
          node("F-01", "green", 505, 172),
          node("F-02", "green", 125, 500),
          node("F-03", "green", 880, 505),
          node("F-04", "green", 505, 865),
        ],
        roads: [
          road("A-1", "A-01 A-02", 225, 150, 1),
          road("A-2", "A-01 A-03", 140, 225, 1),
          road("R-1", "A-02 F-01", 412, 166, 1),
          road("A-3", "A-02 A-04", 328, 243, 1),
          road("R-2", "F-01 B-01", 600, 166, 1),
          road("R-3", "F-01 E-01", 512, 243, 2),
          road("B-1", "B-01 B-02", 788, 150, 1),
          road("B-2", "B-01 B-03", 698, 245, 1),
          road("B-3", "B-02 B-04", 882, 227, 1),
          road("A-4", "A-03 A-04", 242, 328, 1),
          road("R-4", "A-03 F-02", 138, 405, 2),
          road("R-5", "A-04 E-01", 428, 325, 1),
          road("E-1", "E-01 E-03", 512, 403, 1),
          road("B-4", "B-03 B-04", 792, 332, 1),
          road("R-6", "B-03 E-04", 695, 425, 2),
          road("R-7", "B-04 F-03", 882, 410, 2),
          road("R-8", "F-02 E-02", 220, 508, 1),
          road("R-9", "F-02 D-01", 138, 590, 2),
          road("E-2", "E-02 E-03", 410, 508, 1),
          road("R-10", "E-02 D-02", 325, 603, 2),
          road("E-3", "E-03 E-04", 598, 510, 1),
          road("E-4", "E-03 E-05", 510, 587, 1),
          road("R-11", "E-04 F-03", 785, 512, 1),
          road("R-12", "F-03 C-02", 882, 593, 2),
          road("D-1", "D-01 D-02", 242, 695, 1),
          road("D-2", "D-01 D-03", 140, 777, 1),
          road("D-3", "D-02 D-04", 328, 785, 1),
          road("R-13", "E-05 C-01", 608, 692, 1),
          road("R-14", "E-05 F-04", 510, 770, 2),
          road("C-1", "C-01 C-02", 792, 695, 1),
          road("C-2", "C-01 C-03", 698, 787, 1),
          road("C-3", "C-02 C-04", 882, 775, 1),
          road("D-4", "D-03 D-04", 225, 878, 1),
          road("R-15", "D-04 F-04", 412, 872, 1),
          road("R-16", "F-04 C-03", 600, 875, 1),
          road("C-4", "C-03 C-04", 788, 878, 1),
        ],
      },
    ],
  },
};
export const SCENARIO_EXAMPLES: Record<string, ModuleDef> = {
  race,
  fair,
  island,
  guild,
  season: fairSeason,
  duel,
  storm,
  plains,
};
