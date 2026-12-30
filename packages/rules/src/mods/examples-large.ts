/** The larger fan cards put together from blocks: a company and four entrepreneurs. */
import type { Block, Choice } from "./blocks.ts";
import type { FacilityDef, ModuleDef, RoleDef } from "./compile.ts";

const art = (file: string) => `/assets/fan/${file}.webp`;
const skip = (label = "跳过", then: Block[] = []): Choice => ({
  id: "skip",
  label,
  idle: true,
  then,
});

const FUTURES = "[card('future-0'), card('future-1'), card('future-2')]";
const future = (
  i: number,
  name: string,
  text: string,
  entry: Block[],
): FacilityDef => ({
  id: `future-${i}`,
  name: `未来 · ${name}`,
  image: art(String(137 + i)),
  color: "wild",
  special: true,
  copies: 0,
  points: 1,
  cost: { rock: 1, ore: 1, iron: 1 },
  cashCost: 10,
  note: "阿米娅专属设施，不能用于宣告城市样式。",
  text,
  entry,
});
/** Everyone in turn does one thing, and I do it once more if anyone else did. */
const roundTable = (possible: string, act: Block): Block[] => [
  { do: "set", name: "success", to: "false" },
  {
    do: "each",
    in: "fromMe",
    as: "p",
    body: [
      { do: "set", name: "possible", to: possible },
      { ...act, when: "possible", who: "p", source: "未尽之事" },
      {
        do: "set",
        name: "success",
        to: "success || (possible && p != me)",
      },
    ],
  },
  { ...act, when: "success" },
];
const babelRoles: RoleDef[] = [
  {
    id: "babel-ines",
    name: "伊内丝",
    image: art("156"),
    strategyText: "获得合计3个基础资源，触发一次企业特效。",
    tacticText: "每回合首次放置或替换影响力时获得8金券。",
    skills: ["独影归途", "暗夜无明"],
    strategy: [{ do: "allocate", count: 3 }, { do: "trigger" }],
    tactic: [{ do: "stay" }],
    lasting: {
      status: "每回合首次放置或替换获得8金券",
      on: {
        placed: [
          {
            do: "if",
            if: "inPlay(self) && !usedThisRound(self)",
            then: [{ do: "oncePerRound" }, { do: "gain", res: { cash: 8 } }],
          },
        ],
      },
    },
  },
  {
    id: "babel-ascalon",
    name: "阿斯卡纶",
    image: art("157"),
    strategyText: "放置两个影响力，移动自己的一个影响力。",
    tacticText:
      "放至多3个标记。每收尾一次，移除至多3个标记，移除本回合移除或替换过你影响力的一名对手等量影响力。",
    skills: ["死亡拘审", "血债血偿"],
    strategy: [{ do: "place", count: 2 }, { do: "shift" }],
    tactic: [{ do: "stay", marks: 3 }],
    lasting: {
      cap: 3,
      discardAtZero: true,
      status: "反击剩余 {marks}",
      cleanupText: "血债血偿 · 反击",
      cleanup: [
        {
          do: "choose",
          when: "inPlay(self)",
          title: "血债血偿 · 选择反击对象与数量",
          kind: "fan-revenge",
          options: [
            {
              each: "filter(players, p => p in me.removedBy)",
              as: "p",
              options: [
                {
                  each: "range(1, min(3, marks(self), count(influence(p))))",
                  as: "n",
                  id: "{p}:{n - 1}",
                  label: "移除 {p.name} 的 {n} 个影响力",
                  then: [
                    { do: "marks", add: "-n" },
                    { do: "remove", whose: "p", count: "n" },
                  ],
                },
              ],
            },
            skip("保留标记"),
          ],
        },
      ],
    },
  },
  {
    id: "babel-ghost",
    name: "恶灵",
    image: art("154-7"),
    strategyText:
      "放置一个影响力，选择至多3个指示物不同的资源点，各移除自己的一个影响力，获得指示物两倍资源。",
    tacticText:
      "入场时收回角色弃牌。每收尾可公开移出手牌或弃牌中的一张角色，放置一个影响力。",
    skills: ["蹈锋饮血", "济河焚舟"],
    strategy: [
      { do: "place" },
      { do: "set", name: "seen", to: "[]" },
      {
        do: "repeat",
        times: 3,
        body: [
          {
            do: "choose",
            title: "蹈锋饮血 · 选择不同指示物的资源点",
            kind: "fan-loot",
            options: [
              {
                each: "filter(influence('self', nodes), k => k.site.resource != null && !(token(k.site) in seen))",
                as: "slot",
                target: "slot.site",
                label: "{slot.slotText} · 双倍收益",
                then: [
                  { do: "removeAt", slot: "slot" },
                  {
                    do: "gain",
                    res: "some(slot.site.resource, slot.site.amount * 2)",
                  },
                  {
                    do: "set",
                    name: "seen",
                    to: "seen + [token(slot.site)]",
                  },
                ],
              },
              {
                id: "done",
                label: "结束",
                idle: true,
                then: [{ do: "break" }],
              },
            ],
            none: [{ do: "break" }],
          },
        ],
      },
    ],
    tactic: [
      { do: "stay" },
      {
        do: "each",
        in: "me.recallable",
        as: "role",
        body: [{ do: "moveRole", role: "role", from: "discard", to: "hand" }],
      },
    ],
    lasting: {
      status: "收尾可公开退役角色，放置影响力",
      cleanupText: "济河焚舟 · 退役并放置",
      cleanup: [
        {
          do: "choose",
          when: "any(emptySlots())",
          title: "济河焚舟 · 公开移出一张角色",
          kind: "fan-offer",
          secret: true,
          options: [
            {
              each: "filter(me.hand + me.recallable, r => r.canRetire)",
              as: "role",
              label: "{role.roleName}",
              image: "role.roleImage",
              then: [{ do: "retire", role: "role" }, { do: "place" }],
            },
            skip("不移出"),
          ],
        },
      ],
    },
  },
  {
    id: "babel-hoederer",
    name: "赫德雷",
    image: art("158"),
    strategyText: "获得10金券和1分。",
    tacticText:
      "支付10金券放置4个标记。每回合一次，其他玩家建设非彩色非专属设施结算入场后，可移除2个标记复制入场效果。",
    skills: ["余烬重荷", "死境硝烟"],
    strategy: [{ do: "gain", res: { cash: 10, score: 1 } }],
    canTactic: "me.stock >= 4 && canPay({cash: 10}) && !inPlay(self)",
    tactic: [
      {
        do: "if",
        if: "me.stock >= 4 && canPay({cash: 10}) && !inPlay(self)",
        then: [
          { do: "pay", res: { cash: 10 } },
          { do: "stay", marks: 4, fixed: true },
        ],
      },
    ],
    lasting: {
      cap: 4,
      discardAtZero: true,
      status: "剩余 {marks} 个标记",
      on: {
        "other-built": [
          {
            do: "choose",
            when: "marks(self) >= 2 && !usedThisRound(self) && !cardId.exclusive && cardId.color != 'wild' && cardId.hasEntry",
            title:
              "死境硝烟 · 消耗2个标记复制{cardId.facilityName}的入场效果？",
            kind: "fan-imitate",
            options: [
              {
                id: "yes",
                label: "复制入场效果",
                image: "cardId.facilityImage",
                then: [
                  { do: "oncePerRound" },
                  { do: "marks", add: -2 },
                  { do: "entry", facility: "cardId", cell: "cell" },
                ],
              },
              skip("等待下一次"),
            ],
          },
        ],
      },
    },
  },
  {
    id: "babel-logos",
    name: "逻各斯",
    image: art("155"),
    strategyText: "结算供应区或自己城市一张黄色或蓝色设施的分数和入场效果。",
    tacticText:
      "选择影响力不少于每个对手的区块，收尾清除该区块对手影响力。一次性。",
    skills: ["语汇演化", "沦殁亡灭"],
    strategy: [
      {
        do: "choose",
        title: "语汇演化 · 结算分数与入场效果",
        kind: "fan-copy",
        options: [
          {
            each: "market",
            as: "f",
            id: "{fNo}",
            when: "f.color in ['yellow', 'blue'] && !f.exclusive",
            label: "供应区 · {f.facilityName}",
            image: "f.facilityImage",
            then: [
              { do: "gain", res: { score: "f.points" } },
              { do: "entry", facility: "f" },
            ],
          },
          {
            each: "me.cells",
            as: "spot",
            options: [
              {
                each: "[facilityAt(spot)]",
                as: "f",
                id: "{count(market) + spotNo}",
                when: "f.color in ['yellow', 'blue'] && !f.exclusive",
                label: "城市 {spot * 1 + 1} · {f.facilityName}",
                image: "f.facilityImage",
                then: [
                  { do: "gain", res: { score: "f.points" } },
                  { do: "entry", facility: "f", cell: "spot" },
                ],
              },
            ],
          },
        ],
      },
    ],
    tactic: [
      {
        do: "choose",
        title: "沦殁亡灭 · 选择收尾清除的区块",
        kind: "fan-region",
        options: [
          {
            each: "filter(regions, a => me in a.leaders && any(enemies(a)))",
            as: "area",
            label: "{area} 区",
            then: [
              { do: "warnRegion", region: "area" },
              {
                do: "later",
                body: [
                  { do: "warnRegion" },
                  {
                    do: "each",
                    in: "enemies(area)",
                    as: "slot",
                    body: [{ do: "removeAt", slot: "slot" }],
                  },
                ],
              },
              { do: "retire" },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "babel-amiya",
    name: "阿米娅·巴别塔",
    image: art("154-2"),
    strategyText:
      "从你开始，每人放置一次影响力，再每人提升一家企业。每项有对手成功时，你额外执行一次。获得合计4个基础资源。",
    tacticText: "选择并建设一张未来，不可用于宣告城市样式。一次性。",
    skills: ["未尽之事", "未完童话"],
    details: ["future-0", "future-1", "future-2"],
    canTactic: `canBuild({cards: ${FUTURES}, marketOnly: true})`,
    strategy: [
      ...roundTable("any(emptySlots(p))", { do: "place" }),
      ...roundTable("any(canUpgrade(p))", { do: "upgrade" }),
      { do: "allocate", count: 4 },
    ],
    tactic: [
      {
        do: "if",
        if: `canBuild({cards: ${FUTURES}, marketOnly: true})`,
        then: [
          {
            do: "buildChoose",
            title: "未完童话 · 选择未来、位置及费用",
            from: `[{cards: ${FUTURES}, marketOnly: true}]`,
          },
          { do: "retire" },
        ],
      },
    ],
  },
  {
    id: "babel-theresa",
    name: "特蕾西娅",
    image: art("152"),
    strategyText:
      "从其他区块移动2个自己的影响力到城市所在资源点。至少移入1个才可额外执行主要行动或采集该点两次。收尾移除自己的1个影响力。",
    tacticText:
      "从牌堆或供应区建设一张设施，供应区可减免合计2个基础资源。洗混牌堆。一次性。",
    skills: ["争斗止歇", "筚路蓝缕"],
    canStrategy: "any(movable)",
    strategy: [
      { do: "set", name: "n", to: "0" },
      {
        do: "repeat",
        times: 2,
        body: [
          {
            do: "choose",
            title: "争斗止歇 · 至少移入1个，最多2个 · 已移入{n}",
            kind: "fan-move",
            options: [
              {
                each: "movable",
                as: "from",
                label: "{from.slotText} → {seatIn(from).slotText}",
                then: [
                  { do: "shiftAt", from: "from", to: "seatIn(from)" },
                  { do: "set", name: "n", to: "n + 1" },
                ],
              },
            ],
            none: [{ do: "break" }],
          },
        ],
      },
      { do: "stop", when: "n == 0 || me.city == null" },
      {
        do: "later",
        body: [{ do: "remove", whose: "self", source: "争斗止歇" }],
      },
      {
        do: "choose",
        title: "争斗止歇 · 选择收益",
        kind: "fan-reward",
        options: [
          {
            id: "main",
            label: "额外一次主要行动",
            then: [{ do: "extraMain" }],
          },
          {
            id: "harvest",
            label: "采集 {me.city} 两次",
            when: "me.city.resource != null",
            then: [
              {
                do: "repeat",
                times: 2,
                body: [
                  {
                    do: "gain",
                    harvest: true,
                    res: "some(me.city.resource, me.city.amount)",
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    tactic: [
      {
        do: "buildChoose",
        title: "筚路蓝缕 · 供应区减免2资源，牌堆原价",
        from: "[{marketOnly: true, basicDiscount: 2}, {source: 'deck'}]",
        secret: true,
      },
      { do: "shuffleDeck" },
      { do: "retire" },
    ],
  },
  {
    id: "babel-wisadel",
    name: "维什戴尔",
    image: art("153"),
    strategyText: "放置或移除影响力，执行3次。",
    tacticText:
      "移除自己城市附近任意数量的己方影响力，在一名对手城市附近移除该对手等量加3个影响力。一次性。",
    skills: ["定点清算", "祖宗发射"],
    strategy: [{ do: "placeOrRemove", count: 3, source: "定点清算" }],
    canTactic: "me.city != null && any(others, p => p.city != null)",
    tactic: [
      { do: "set", name: "n", to: "0" },
      {
        do: "while",
        while: "me.city != null",
        body: [
          {
            do: "choose",
            title: "祖宗发射 · 已移除 {n} 个，选对手移除至多 {n + 3} 个",
            kind: "fan-blast",
            options: [
              {
                each: "influence('self', nearby(me.city))",
                as: "slot",
                label: "移除 {slot.slotText}",
                then: [
                  { do: "removeAt", slot: "slot" },
                  { do: "set", name: "n", to: "n + 1" },
                ],
              },
              {
                each: "filter(others, p => p.city != null)",
                as: "p",
                label: "选定 {p.name}",
                then: [
                  {
                    do: "remove",
                    whose: "p",
                    count: "n + 3",
                    at: "nearby(p.city)",
                  },
                  { do: "retire" },
                  { do: "stop" },
                ],
              },
            ],
            none: [{ do: "stop" }],
          },
        ],
      },
    ],
  },
];
const babel: ModuleDef = {
  id: "company-babel",
  kind: "company",
  name: "巴别塔",
  formulas: {
    token: "place => place.resource + ':' + place.amount",
    enemies:
      "area => filter(influence('opponent', area.regionSites), k => !k.security)",
    nearby:
      "place => unique([place] + flat(filter(roads, r => place in r.ends), r => [r] + r.ends))",
    seatIn: "slot => first(filter(moveTargets(slot), t => t.site == me.city))",
    movable:
      "me.city == null ? [] : filter(influence('self', filter(sites, v => v.region != me.city.region)), k => seatIn(k) != null)",
  },
  company: {
    id: "babel",
    name: "巴别塔",
    image: art("103"),
    text: "1 级：每回合解锁一级合作上限，最高 5 级。\n2 级：选择一家企业（包括自身）提升一级。\n3 级：支付 1 至纯源石，获得 30 金券。\n4 级升级奖励：永续技干员特派，抽二选一。\n5 级升级奖励：限定技干员特派，抽二选一。",
    limit: "max(1, min(round, 5))",
    effects: {
      2: [{ do: "upgrade", source: "巴别塔" }],
      3: [
        {
          do: "choose",
          title: "可选：支付 1 至纯源石，获得 30 金券",
          kind: "optional",
          options: [
            {
              id: "yes",
              label: "执行",
              when: "me.prime >= 1",
              then: [
                { do: "pay", res: { prime: 1 } },
                { do: "gain", res: { cash: 30 } },
              ],
            },
            {
              id: "no",
              label: "{me.prime >= 1 ? '跳过' : '资源不足，跳过'}",
              then: [],
            },
          ],
        },
      ],
    },
    decks: {
      4: {
        label: "永续技干员特派",
        roles: ["babel-ines", "babel-ascalon", "babel-ghost", "babel-hoederer"],
      },
      5: {
        label: "限定技干员特派",
        roles: ["babel-logos", "babel-amiya", "babel-theresa", "babel-wisadel"],
      },
    },
  },
  roles: babelRoles,
  facilities: [
    future(0, "建设", "建设一次。", [{ do: "build" }]),
    future(
      1,
      "影响力",
      "放置或移除影响力两次，本回合收尾移动自己的一个影响力。",
      [
        { do: "placeOrRemove", count: 2, source: "未来" },
        { do: "later", body: [{ do: "shift", source: "未来" }] },
      ],
    ),
    future(2, "企业合作", "触发一家企业特效，本回合收尾提升一家企业。", [
      { do: "trigger" },
      { do: "later", body: [{ do: "upgrade", source: "未来" }] },
    ]),
  ],
};

const emma: ModuleDef = {
  id: "entrepreneur-emma",
  kind: "entrepreneur",
  name: "艾玛·霍普金斯",
  zones: {
    partner: {
      label: "企业合作",
      start: false,
      note: "持有艾玛的企业合作标记，可参与收尾收益；珠璧联合生效后共享企业特效。",
    },
    exclusive: { start: null, note: "专属合作企业" },
    converted: { start: false, round: true },
  },
  formulas: {
    mine: "note('exclusive')",
    partners: "filter(others, p => note('partner', p))",
    landmarks:
      "count(filter(me.facilities, f => f != 'core' && f.unique && f.color == 'wild'))",
  },
  parts: {
    grant: [
      {
        do: "choose",
        title: "艾玛 · 发放企业合作标记",
        kind: "fan-partner",
        options: [
          {
            each: "filter(players, p => !note('partner', p) && (!others_only || p != me))",
            as: "p",
            label: "{p.name}",
            then: [
              { do: "note", name: "partner", who: "p", to: "true" },
              { do: "log", who: "p", text: "获得企业合作标记" },
            ],
          },
        ],
      },
    ],
  },
  expert: {
    id: "emma",
    name: "艾玛·霍普金斯",
    image: art("330"),
    avatar: art("entrepreneur-emma-avatar"),
    bust: art("entrepreneur-emma-bust"),
    dilemmas: [
      {
        image: art("329"),
        back: art("508"),
        a: "深化合作 · 专属企业提升并触发。每升一级专属企业你得三种基础资源各1，对手每升一级普通企业自选1资源。",
        b: "互利共赢 · 专属企业提升两级，所有对手从0级开始合作。",
      },
      {
        image: art("328"),
        back: art("507"),
        a: "源岩电铲 · 获得8源岩，发放合作标记。每次收尾你和持有标记的对手可各付2源岩放置1影响力。",
        b: "异铁制备 · 获得6异铁，发放合作标记。每次收尾你和持有标记的对手可各付3异铁得1至纯源石。",
      },
      {
        image: art("327"),
        back: art("506"),
        a: "源石科技 · 每回合一次可付1至纯源石将特殊行动改为快速行动。特殊行动支付1至纯源石，执行普通主要行动并提升一家企业。",
        b: "联盟革新 · 专属企业每次被触发，自选3个基础资源。特殊行动触发专属企业。",
        marked: ["A", "B"],
      },
      {
        image: art("326"),
        back: art("505"),
        a: "珠璧联合 · 提升一家企业并授予对手合作标记。双方共享特效选择，快速行动互相触发。每家满级普通企业得2分。",
        b: "产业集群 · 每张唯一设施得1分。特殊行动降低专属企业一级，每张核心指挥塔以外的彩色唯一设施得三种基础资源各1。",
        marked: ["A", "B"],
      },
    ],
    convert: {
      label: "源石科技 · 支付1至纯源石将特殊行动改为快速行动",
      when: "side(5) == 'A' && !note('converted')",
      required: 1,
      do: [
        { do: "note", name: "converted", to: "true" },
        { do: "pay", res: { prime: 1 } },
      ],
    },
    sharedLevel:
      "side(7) != 'A' ? 0 : actor == me ? max([0] + map(partners, p => level(company, p))) : note('partner', actor) && company == mine ? level(company) : 0",
    scores: [
      {
        name: "珠璧联合",
        when: "side(7) == 'A'",
        points: "2 * count(filter(companies, c => c != mine && level(c) == 5))",
      },
      {
        name: "产业集群",
        when: "side(7) == 'B'",
        points: "count(filter(me.facilities, f => f.unique))",
      },
    ],
    actions: [
      {
        id: "dilemma:5:main",
        label: "源石科技 · 支付1至纯源石，执行主要行动并提升企业",
        timing: "main",
        uses: 5,
        side: "A",
        when: "mine != null && me.prime > 0",
        do: [
          { do: "pay", res: { prime: 1 } },
          { do: "actNow" },
          { do: "upgrade" },
        ],
      },
      {
        id: "dilemma:5:main",
        label: "联盟革新 · 触发专属企业",
        timing: "main",
        uses: 5,
        side: "B",
        when: "mine != null && level(mine) > 0",
        do: [{ do: "trigger", company: "mine" }],
      },
      {
        id: "dilemma:7:quick",
        label: "珠璧联合 · 双方各触发一个特效",
        timing: "quick",
        uses: 7,
        side: "A",
        when: "mine != null && any(partners)",
        do: [
          {
            do: "choose",
            title: "珠璧联合 · 选择合作对手",
            kind: "fan-share",
            options: [
              {
                each: "partners",
                as: "p",
                label: "{p.name}",
                then: [
                  {
                    do: "trigger",
                    borrow: "p",
                    source: "珠璧联合 · {p.name}",
                  },
                  {
                    do: "trigger",
                    who: "p",
                    borrow: "me",
                    company: "mine",
                    source: "珠璧联合 · 专属企业",
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        id: "dilemma:7:main",
        label: "产业集群 · 专属企业降一级，按彩色唯一设施获得资源",
        timing: "main",
        uses: 7,
        side: "B",
        when: "mine != null && level(mine) > 0",
        do: [
          { do: "downgrade", company: "mine" },
          {
            do: "gain",
            when: "landmarks > 0",
            res: { rock: "landmarks", ore: "landmarks", iron: "landmarks" },
          },
        ],
      },
    ],
    on: {
      companies: [
        {
          do: "choose",
          title: "艾玛 · 从未入场的企业中选择专属合作企业",
          kind: "fan-exclusive",
          options: [
            {
              each: "without(allCompanies, companies)",
              as: "c",
              label: "{c.companyName}",
              image: "c.companyImage",
              then: [
                { do: "note", name: "exclusive", to: "c" },
                { do: "log", text: "专属合作企业 · {c.companyName}" },
                { do: "joinCompany", company: "c" },
              ],
            },
          ],
        },
      ],
      dilemma: [
        {
          do: "openCompany",
          when: "round == 1 && side == 'B'",
          company: "mine",
          who: "players",
        },
        {
          do: "upgradeAt",
          when: "round == 1",
          company: "mine",
          count: "side == 'A' ? 1 : 2",
        },
        {
          do: "trigger",
          when: "round == 1 && side == 'A'",
          company: "mine",
        },
        { do: "set", name: "others_only", to: "round == 7" },
        {
          do: "gain",
          when: "round == 3",
          res: "side == 'A' ? {rock: 8} : {iron: 6}",
        },
        { do: "upgrade", when: "round == 7 && side == 'A'" },
        {
          do: "call",
          when: "round == 3 || (round == 7 && side == 'A')",
          name: "grant",
        },
      ],
      upgraded: [
        {
          do: "gain",
          when: "side(1) == 'A' && actor == me && company == mine",
          res: { rock: "count", ore: "count", iron: "count" },
        },
        {
          do: "allocate",
          when: "side(1) == 'A' && actor != me && company != mine",
          who: "actor",
          count: "count",
        },
      ],
      triggered: [
        {
          do: "allocate",
          when: "side(5) == 'B' && company == mine",
          count: 3,
        },
      ],
      cleanup: [
        {
          do: "each",
          when: "side(3) != null",
          in: "[me] + partners",
          as: "p",
          body: [
            {
              do: "choose",
              when: "side(3) == 'A' ? canPay({rock: 2}, p) && any(emptySlots(p)) : canPay({iron: 3}, p)",
              who: "p",
              title:
                "{side(3) == 'A' ? '源岩电铲 · 支付2源岩放置1影响力' : '异铁制备 · 支付3异铁获得1至纯源石'}",
              kind: "fan-partner-offer",
              options: [
                {
                  id: "accept",
                  label: "支付并发动",
                  then: [
                    {
                      do: "pay",
                      who: "p",
                      res: "side(3) == 'A' ? {rock: 2} : {iron: 3}",
                    },
                    { do: "place", when: "side(3) == 'A'", who: "p" },
                    {
                      do: "gain",
                      when: "side(3) == 'B'",
                      who: "p",
                      res: { prime: 1 },
                    },
                  ],
                },
                skip(),
              ],
            },
          ],
        },
      ],
    },
  },
};

const PREDICT =
  "[{id: 'deploy', name: '部署'}, {id: 'shift', name: '调度'}, {id: 'explore', name: '探索'}, {id: 'city', name: '城市移动'}, {id: 'build', name: '建设'}, {id: 'special', name: '使用城市样式'}, {id: 'expert', name: '企业家主要行动'}]";
const exchangeOptions: Choice[] = [
  {
    id: "cash",
    label: "1 情报换 3 金券",
    when: "me.expertMarks > 0",
    then: [
      { do: "expertMarks", add: -1 },
      { do: "gain", res: { cash: 3 } },
    ],
  },
  {
    id: "basic",
    label: "1 情报换 1 个基础资源",
    when: "me.expertMarks > 0",
    then: [
      { do: "expertMarks", add: -1 },
      { do: "allocate", count: 1 },
    ],
  },
];
const exchangeMany = {
  label: "兑换情报",
  unit: "情报",
  count: "me.expertMarks",
  rates: { cash: 3, rock: 1, ore: 1, iron: 1 },
  replaces: ["cash", "basic"],
  body: [
    { do: "log", text: "兑换资源，支付 {spent} 情报" },
    { do: "expertMarks", add: "-spent" },
    { do: "gain", res: "gained" },
  ],
};
const intel = (count: number | string): Block[] => [
  { do: "set", name: "wanted", to: String(count) },
  { do: "call", name: "intel" },
];
const send = (cash: number): Block[] => [
  { do: "set", name: "cash", to: String(cash) },
  { do: "call", name: "send" },
];
const optionalPay = (cost: string, when: string, then: Block[]): Block => ({
  do: "choose",
  title: cost,
  kind: "optional",
  options: [
    { id: "yes", label: "执行", when, then },
    {
      id: "no",
      label: `{${when} ? '跳过' : '资源不足，跳过'}`,
      then: [],
    },
  ],
});
const casterAgent: ModuleDef = {
  id: "entrepreneur-caster-agent",
  kind: "entrepreneur",
  name: "开斯特公爵代理人",
  zones: {
    guess: { start: null, see: "self", round: true },
    shown: {
      label: "预言",
      start: null,
      round: true,
      note: "已公开，每次命中可获得 1 情报",
    },
  },
  formulas: {
    hats: "filter([card('hat-1'), card('hat-2'), card('hat-3')], r => !(r in me.removed))",
    isHat: "r => r in [card('hat-1'), card('hat-2'), card('hat-3')]",
    discount: "side(7) == 'B' ? 1 : 0",
    rate: "(side(3) == 'A' ? 6 : 8) - discount",
    predictions: PREDICT,
    nameOf: "key => first(filter(predictions, v => v.id == key)).name",
  },
  parts: {
    intel: [
      { do: "set", name: "most", to: "min(me.stock, wanted)" },
      {
        do: "if",
        if: "most <= 0",
        then: [{ do: "log", text: "没有可用玩家标记，无法获得情报" }],
        else: [
          {
            do: "choose",
            title: "现有 {me.expertMarks} 情报，可获得至多 {most} 情报",
            kind: "fan-intel",
            options: [
              {
                each: "map(range(0, most), i => most - i)",
                as: "n",
                label: "{n > 0 ? '获得 ' + n + ' 情报' : '不获得情报'}",
                then: [{ do: "expertMarks", when: "n > 0", add: "n" }],
              },
            ],
          },
        ],
      },
    ],
    send: [
      {
        do: "choose",
        when: "any(me.hand, r => isHat(r)) && canPay({cash: cash})",
        title:
          "{cash == 5 ? '老总 · ' : ''}支付 {cash} 金券，给一名对手额外盖放灰礼帽",
        kind: "fan-send",
        secret: true,
        options: [
          {
            each: "filter(others, p => !any(p.discard, r => isHat(r)))",
            as: "p",
            label: "{p.name}",
            then: [
              {
                do: "choose",
                title: "给{p.name}盖放哪张灰礼帽？",
                kind: "fan-hat",
                secret: true,
                options: [
                  {
                    each: "filter(me.hand, r => isHat(r))",
                    as: "role",
                    label: "{role.roleName}",
                    image: "role.roleImage",
                    then: [
                      { do: "pay", res: { cash: "cash" } },
                      { do: "log", text: "为{p.name}额外盖放一张灰礼帽" },
                      {
                        do: "log",
                        text: "盖放的是{role.roleName}",
                        only: "[me, p]",
                      },
                      {
                        do: "moveRole",
                        role: "role",
                        from: "hand",
                        to: "covered",
                        toWho: "p",
                      },
                    ],
                  },
                  skip("不盖放"),
                ],
              },
            ],
          },
          skip("不盖放"),
        ],
      },
    ],
  },
  roles: [
    {
      id: "hat-1",
      name: "灰礼帽之一",
      image: art("404"),
      strategyText: "获得 10 金券。",
      tacticText: "获得合计 3 个基础资源。",
      skills: ["获得金券", "获得基础资源"],
      strategy: [{ do: "gain", res: { cash: 10 } }],
      tactic: [{ do: "allocate", count: 3 }],
    },
    {
      id: "hat-2",
      name: "灰礼帽之二",
      image: art("403"),
      strategyText: "放置 1 个影响力。",
      tacticText: "移除 1 个影响力。",
      skills: ["放置影响力", "移除影响力"],
      strategy: [{ do: "place" }],
      tactic: [{ do: "remove" }],
    },
    {
      id: "hat-3",
      name: "灰礼帽之三",
      image: art("402"),
      strategyText: "选择一家企业提升合作等级。",
      tacticText: "支付 5 金券，获得 1 分。",
      skills: ["提升合作等级", "支付金券得分"],
      strategy: [{ do: "upgrade" }],
      tactic: [
        optionalPay("可选：支付 5 金券，获得 1 分数", "me.cash >= 5", [
          { do: "pay", res: { cash: 5 } },
          { do: "gain", res: { score: 1 } },
        ]),
      ],
    },
  ],
  expert: {
    id: "caster-agent",
    name: "开斯特公爵代理人",
    image: art("405"),
    avatar: art("entrepreneur-caster-agent-avatar"),
    bust: art("entrepreneur-caster-agent-bust"),
    dilemmas: [
      {
        image: art("410"),
        back: art("524"),
        a: "锅匠 · 获得 3 情报，盖牌时可付 2 金券送出灰礼帽。快速行动支付 2 情报放置影响力",
        b: "裁缝 · 获得 3 情报，盖牌时可付 2 金券送出灰礼帽。快速行动支付 2 情报提升一家企业",
        marked: ["A", "B"],
      },
      {
        image: art("409"),
        back: art("523"),
        a: "士兵 · 收尾每 5 情报换 1 至纯源石。快速行动支付 6 情报触发企业特效",
        b: "水手 · 收尾每 5 情报换 1 分。快速行动支付 8 情报额外执行主要行动",
        marked: ["A", "B"],
      },
      {
        image: art("408"),
        back: art("522"),
        a: "老总 · 盖牌时可再付 5 金券送出一张灰礼帽",
        b: "乞丐 · 盖牌时可支付 1 个基础资源获得 3 情报",
      },
      {
        image: art("407"),
        back: art("521"),
        a: "邦德 · 每次盖牌可查看一名收到灰礼帽的对手的原盖牌，可付 1 情报公示。每次收尾可将一张灰礼帽放回游戏盒，执行策略和计谋，再获得至多 2 情报。可先兑换，结束收尾将放弃本次机会。",
        b: "博士 · 盖牌时获得 2 情报，士兵或水手每次少付 1 情报",
      },
    ],
    attached: ["hat-1", "hat-2", "hat-3"],
    back: { label: "灰礼帽" },
    handLabel: "开斯特公爵",
    counter: {
      label: "情报",
      note: "每点情报占用一个玩家标记。自己行动或收尾时，1 情报可换 3 金券或 1 个基础资源。",
    },
    attachedReturn: "剩余灰礼帽均已弃置，收回 {count} 张灰礼帽",
    onMain: {
      when: "actor != me && note('guess') == action",
      do: [
        { do: "note", name: "shown", to: "nameOf(action)" },
        {
          do: "log",
          text: "预言命中 · {actor.name}执行了{nameOf(action)}",
        },
        ...intel(1),
      ],
    },
    actions: [
      {
        id: "exchange",
        label: "兑换情报 · 1 情报换 3 金券或 1 个基础资源",
        timing: "free",
        when: "me.expertMarks > 0",
        do: [
          {
            do: "choose",
            title: "选择情报兑换方式",
            kind: "fan-exchange",
            options: exchangeOptions,
            exchange: exchangeMany,
          },
        ],
      },
      {
        id: "dilemma:1:quick",
        label:
          "{side(1) == 'A' ? '锅匠 · 放置影响力' : '裁缝 · 提升合作等级'} · 2 情报",
        timing: "quick",
        uses: 1,
        when: "me.expertMarks >= 2",
        do: [
          { do: "expertMarks", add: -2 },
          { do: "place", when: "side(1) == 'A'" },
          { do: "upgrade", when: "side(1) == 'B'" },
        ],
      },
      {
        id: "dilemma:3:quick",
        label:
          "{side(3) == 'A' ? '士兵 · 触发企业特效' : '水手 · 额外执行主要行动'} · {rate} 情报",
        timing: "quick",
        uses: 3,
        when: "me.expertMarks >= rate",
        do: [
          { do: "expertMarks", add: "-rate" },
          { do: "trigger", when: "side(3) == 'A'" },
          { do: "actNow", when: "side(3) == 'B'", special: true },
        ],
      },
    ],
    on: {
      dilemma: [{ do: "if", if: "round == 1", then: intel(3) }],
      cover: [
        {
          do: "choose",
          title: "秘密预言一项主要行动 · 首次命中后公开",
          kind: "fan-predict",
          secret: true,
          options: [
            {
              each: "predictions",
              as: "v",
              id: "{v.id}",
              label: "{v.name}",
              then: [{ do: "note", name: "guess", to: "v.id" }],
            },
          ],
        },
        ...send(2),
        { do: "if", if: "side(5) == 'A'", then: send(5) },
        {
          do: "choose",
          when: "side(5) == 'B' && me.basicTotal >= 1 && me.stock >= 1",
          title: "乞丐 · 支付 1 个基础资源获得至多 3 情报",
          kind: "fan-beggar",
          options: [
            {
              id: "pay",
              label: "支付",
              then: [{ do: "payBasic", count: 1 }, ...intel(3)],
            },
            skip(),
          ],
        },
        {
          do: "choose",
          when: "side(7) == 'A'",
          title: "邦德 · 查看一名收到灰礼帽的对手的盖牌",
          kind: "fan-inspect",
          secret: true,
          options: [
            {
              each: "filter(others, p => p.selected != null && any(p.covered, r => isHat(r)))",
              as: "p",
              label: "{p.name}",
              then: [
                {
                  do: "choose",
                  title: "邦德 · {p.name}盖放了{p.selected.roleName}",
                  kind: "fan-peek",
                  secret: true,
                  options: [
                    {
                      id: "skip",
                      label: "保持秘密",
                      image: "p.selected.roleImage",
                      then: [],
                    },
                    {
                      id: "show",
                      label: "支付 1 情报公示",
                      when: "me.expertMarks > 0",
                      then: [
                        { do: "expertMarks", add: -1 },
                        { do: "flag", set: "revealed", who: "p" },
                        {
                          do: "log",
                          text: "邦德公示了{p.name}的盖牌 · {p.selected.roleName}",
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
        { do: "if", if: "side(7) == 'B'", then: intel(2) },
      ],
      flip: intel(1),
      copy: [
        {
          do: "log",
          text: "跟随触发{role.roleName}的{mode == 'strategy' ? '策略' : '计谋'}",
        },
        { do: "cause", text: "跟随触发{role.roleName}" },
        { do: "roleEffect", role: "role", side: "mode" },
      ],
      unused: [
        {
          do: "while",
          while: "any(others, p => any(p.covered, r => isHat(r)))",
          body: [
            {
              do: "set",
              name: "p",
              to: "first(filter(others, p => any(p.covered, r => isHat(r))))",
            },
            {
              do: "set",
              name: "role",
              to: "first(filter(p.covered, r => isHat(r)))",
            },
            {
              do: "log",
              text: "{p.name}未使用{role.roleName}，翻开并弃置",
            },
            {
              do: "moveRole",
              role: "role",
              who: "p",
              from: "covered",
              to: "discard",
            },
            ...intel(1),
            ...intel(4),
          ],
        },
      ],
      cleanup: [
        { do: "set", name: "used", to: "false" },
        {
          do: "while",
          while: "true",
          body: [
            {
              do: "choose",
              title: "代理人收尾 · 现有 {me.expertMarks} 情报",
              kind: "fan-cleanup",
              options: [
                ...exchangeOptions,
                {
                  id: "convert",
                  label:
                    "{5 - discount} 情报换 1 {side(3) == 'A' ? '至纯源石' : '分'}",
                  when: "side(3) != null && me.expertMarks >= 5 - discount",
                  then: [
                    { do: "expertMarks", add: "discount - 5" },
                    {
                      do: "gain",
                      res: "side(3) == 'A' ? {prime: 1} : {score: 1}",
                    },
                  ],
                },
                {
                  each: "!used && side(7) == 'A' ? hats : []",
                  as: "role",
                  label:
                    "邦德 · 移出{role.roleName}，执行策略与计谋，获得至多 2 情报",
                  image: "role.roleImage",
                  then: [
                    { do: "set", name: "used", to: "true" },
                    { do: "log", text: "邦德将{role.roleName}放回游戏盒" },
                    { do: "boxRole", role: "role" },
                    { do: "cause", text: "邦德 · {role.roleName}" },
                    { do: "roleEffect", role: "role", side: "'strategy'" },
                    { do: "roleEffect", role: "role", side: "'tactic'" },
                    ...intel(2),
                  ],
                },
                {
                  id: "skip",
                  label: "结束兑换",
                  idle: true,
                  then: [{ do: "stop" }],
                },
              ],
              none: [{ do: "stop" }],
              exchange: exchangeMany,
            },
          ],
        },
      ],
    },
  },
};

const move = (from: string, to: string, n: number | string): Block[] => [
  { do: "set", name: "from", to: from },
  { do: "set", name: "to", to },
  { do: "set", name: "n", to: String(n) },
  { do: "call", name: "transfer" },
];
const pay = (method: string, actor: string, forced = false): Block[] => [
  { do: "set", name: "method", to: `'${method}'` },
  { do: "set", name: "actor", to: actor },
  { do: "set", name: "forced", to: String(forced) },
  { do: "call", name: "payments" },
];
const ivan: ModuleDef = {
  id: "entrepreneur-ivan",
  kind: "entrepreneur",
  name: "伊万杰利斯塔十一世",
  zones: {
    revelation: {
      label: "启示",
      start: 0,
      note: "13个专用标记。支付3个发动初始角色或4个发动任意角色的一个技能。",
    },
    used: { start: false },
    quick: { start: false, round: true },
  },
  formulas: {
    has: "p => note('revelation', p)",
    supply: "13 - sum(players, p => has(p))",
    pool: "p => map(p.hand, r => {role: r, zone: 'hand'}) + (side(5) == 'A' ? map(p.discard, r => {role: r, zone: 'discard'}) : []) + (side(5) == 'B' ? map(p.field, r => {role: r, zone: 'field'}) : [])",
    usable:
      "(p, n) => n >= 3 && !p.turnBlocked && !(roleBlocked && activePlayer == p) && any(pool(p), v => n >= 4 || v.role.isStarting)",
    holders:
      "way => way == 'return' ? [me] : way == 'collect' ? others : players",
    total: "way => sum(holders(way), p => has(p))",
    zoneName:
      "zone => zone == 'hand' ? '手牌' : zone == 'discard' ? '弃牌' : '留场'",
  },
  parts: {
    transfer: [
      {
        do: "note",
        when: "from != null",
        name: "revelation",
        who: "from",
        to: "has(from) - n",
      },
      {
        do: "note",
        when: "to != null",
        name: "revelation",
        who: "to",
        to: "has(to) + n",
      },
      {
        do: "log",
        text: "{from == null ? '供应堆' : from.name} → {to == null ? '供应堆' : to.name} · {n}启示",
      },
    ],
    give: [
      {
        do: "repeat",
        times: "left",
        as: "k",
        body: [
          {
            do: "choose",
            title: "分配启示 · 剩 {left - k + 1} 个",
            kind: "fan-revelation",
            options: [
              {
                each: "others",
                as: "p",
                label: "{p.name} · 已有 {has(p)}",
                then: move("null", "p", 1),
              },
            ],
          },
        ],
      },
    ],
    spread: [
      { do: "set", name: "stay", to: "{}" },
      {
        do: "each",
        in: "players",
        as: "p",
        body: [{ do: "set", name: "stay", to: "put(stay, p, has(p))" }],
      },
      {
        do: "repeat",
        times: "left",
        as: "k",
        body: [
          {
            do: "choose",
            title: "移动启示 · 剩 {left - k + 1} 个",
            kind: "fan-transfer",
            options: [
              {
                each: "filter(holders(method), p => at(stay, p) > 0)",
                as: "giver",
                options: [
                  {
                    each: "filter(method == 'collect' ? [me] : players, p => p != giver)",
                    as: "taker",
                    id: "{giver}:{taker}",
                    label:
                      "{giver.name}（可移 {at(stay, giver)}） → {taker.name}",
                    then: [
                      ...move("giver", "taker", 1),
                      {
                        do: "set",
                        name: "stay",
                        to: "put(stay, giver, at(stay, giver) - 1)",
                      },
                    ],
                  },
                ],
              },
            ],
            none: [{ do: "break" }],
          },
        ],
      },
    ],
    payments: [
      {
        do: "choose",
        who: "actor",
        title: "启示箴言 · 选择费用，只发动一个技能",
        kind: "fan-sermon",
        options: [
          {
            each: "[3, 4]",
            as: "cost",
            when: "(method == 'guest' ? has(actor) : total(method)) >= cost && usable(actor, cost)",
            label:
              "{cost == 3 ? '3启示 · 初始角色 · 教宗得1分' : '4启示 · 任意角色 · 教宗得1分、4金券'}",
            then: [
              {
                do: "choose",
                who: "actor",
                title: "启示箴言 · 选择角色与一个技能",
                kind: "fan-sermon-role",
                secret: true,
                options: [
                  {
                    each: "filter(pool(actor), v => cost == 4 || v.role.isStarting)",
                    as: "v",
                    options: [
                      {
                        each: "filter(['strategy', 'tactic'], b => canPlay(v.role, b, actor) && (b == 'strategy' || !(v.role in actor.bannedTactics)))",
                        as: "b",
                        id: "{v.zone}:{v.role}:{b}",
                        label:
                          "{zoneName(v.zone)} · {v.role.roleName} · {b == 'strategy' ? '策略' : '计谋'}",
                        image: "v.role.roleImage",
                        then: [{ do: "call", name: "cast" }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    cast: [
      { do: "set", name: "guest", to: "method == 'guest'" },
      {
        do: "if",
        if: "guest || method == 'return'",
        then: move("guest ? actor : me", "guest ? me : null", "cost"),
      },
      {
        do: "note",
        when: "guest && !forced",
        name: "used",
        who: "actor",
        to: "true",
      },
      {
        do: "if",
        if: "v.zone == 'hand'",
        then: [
          {
            do: "moveRole",
            role: "v.role",
            who: "actor",
            from: "hand",
            to: "none",
          },
        ],
        else: [
          {
            do: "moveRole",
            when: "v.zone == 'discard'",
            role: "v.role",
            who: "actor",
            from: "discard",
            to: "none",
          },
        ],
      },
      { do: "flag", set: "roleUsed", who: "actor" },
      { do: "set", name: "left", to: "cost" },
      {
        do: "call",
        when: "!guest && method != 'return'",
        name: "spread",
      },
      { do: "useRole", role: "v.role", side: "b", who: "actor", finish: true },
      { do: "gain", res: { score: 1, cash: "cost == 4 ? 4 : 0" } },
      { do: "gain", when: "side(3) == 'A'", who: "actor", res: { cash: 3 } },
      { do: "gain", when: "side(3) == 'A'", res: { cash: 4 } },
      { do: "asQuick", when: "guest && !forced", who: "actor" },
    ],
    adjust: [
      {
        do: "repeat",
        times: 3,
        as: "k",
        body: [
          {
            do: "choose",
            title: "价值 · 移动标记，剩 {4 - k} 个",
            kind: "fan-adjust",
            options: [
              {
                id: "in",
                when: "supply > 0",
                label: "启示供应堆 → 自己的企业家",
                then: move("null", "me", 1),
              },
              {
                id: "out",
                when: "has(me) > 0",
                label: "自己的企业家 → 启示供应堆",
                then: move("me", "null", 1),
              },
              {
                each: "me.field",
                as: "role",
                options: [
                  {
                    id: "add:{role}",
                    when: "marks(role) < markCap(role) && me.stock > 0",
                    label: "玩家标记供应堆 → {role.roleName}",
                    then: [
                      { do: "marks", role: "role", add: 1 },
                      {
                        do: "log",
                        text: "{role.roleName} 的标记剩 {marks(role)}",
                      },
                    ],
                  },
                  {
                    id: "take:{role}",
                    when: "marks(role) > 0",
                    label: "{role.roleName} → 玩家标记供应堆",
                    then: [
                      { do: "marks", role: "role", add: -1 },
                      {
                        do: "log",
                        text: "{role.roleName} 的标记剩 {marks(role)}",
                      },
                    ],
                  },
                ],
              },
            ],
            none: [{ do: "break" }],
          },
        ],
      },
    ],
  },
  expert: {
    id: "ivan",
    name: "伊万杰利斯塔十一世",
    image: art("499"),
    avatar: art("entrepreneur-ivan-avatar"),
    bust: art("entrepreneur-ivan-bust"),
    dilemmas: [
      {
        image: art("498"),
        back: art("536"),
        a: "真实 · 先干员特派，再额外盖放一张手牌（只能用一个技能）。每发动一个角色技能，给对手1启示，再在企业家之间移动1启示。",
        b: "历法 · 先干员特派，再将一张手牌留场，不发动技能，保留持续效果。每发动一个角色技能，分配2启示给对手，不足2个不发。",
      },
      {
        image: art("497"),
        back: art("535"),
        a: "言语 · 失去1分。触发箴言时发动者得3金券，你得4金券。可强制对手支付并发动，不占主动次数。",
        b: "价值 · 失去1分。收尾每人按自己的启示得金券，最多5。快速行动归还1启示，再分别调动启示或持续牌上的玩家标记，合计3个。",
        marked: ["A", "B"],
      },
      {
        image: art("496"),
        back: art("534"),
        a: "规则 · 失去1分并从整堆挑选干员。箴言可用自己的弃牌。特殊行动归还自己企业家上的启示以发动箴言。",
        b: "意义 · 失去1分并从整堆挑选干员。箴言可用自己的留场角色，除一次性技能外保留。特殊行动从对手移入等量启示。",
        marked: ["A", "B"],
      },
      {
        image: art("495"),
        back: art("533"),
        a: "尊严 · 立即移动场上启示发动箴言。各对手每4启示得1分，你得2分；自身没有启示再得2分。快速行动归还3启示额外盖牌。",
        b: "在光明中行 · 各人向你展示一张手牌并决定留场或让你得1分。对手无需许可。自己每4启示得1分，集齐再得2分。归还5启示使下次特殊行动变为快速行动。",
        marked: ["A", "B"],
      },
    ],
    guest: {
      label:
        "启示箴言 · {side(7) == 'B' ? '支付启示发动一个技能' : '向教宗申请发动一个技能'}",
      when: "!note('used', actor) && usable(actor, has(actor))",
      do: [
        {
          do: "if",
          if: "side(7) == 'B'",
          then: pay("guest", "actor"),
          else: [
            {
              do: "choose",
              title: "{actor.name} 申请发动启示箴言",
              kind: "fan-permission",
              options: [
                { id: "yes", label: "允许", then: pay("guest", "actor") },
                { id: "no", label: "拒绝，不扣启示或次数", then: [] },
              ],
            },
          ],
        },
      ],
    },
    convert: {
      label: "在光明中行 · 快速执行特殊行动",
      when: "note('quick')",
      required: 0,
      forced: true,
      badge: "光明",
      do: [{ do: "note", name: "quick", to: "false" }],
    },
    scores: [
      {
        name: "尊严",
        when: "side(7) == 'A'",
        points: "sum(others, p => 2 * (has(p) / 4)) + (has(me) > 0 ? 0 : 2)",
      },
      {
        name: "在光明中行",
        when: "side(7) == 'B'",
        points: "has(me) / 4 + (has(me) == 13 ? 2 : 0)",
      },
      {
        name: "尊严 · 启示",
        when: "side(7) == 'A'",
        points: "has(actor) / 4",
        others: true,
      },
    ],
    actions: [
      {
        id: "dilemma:3:quick",
        label: "言语 · 强制对手发动箴言（不占主动次数）",
        timing: "quick",
        uses: 3,
        side: "A",
        when: "any(others, p => usable(p, has(p)))",
        do: [
          {
            do: "choose",
            title: "言语 · 强制发动，不占对手主动次数",
            kind: "fan-force",
            options: [
              {
                each: "filter(others, p => usable(p, has(p)))",
                as: "p",
                label: "{p.name}",
                then: pay("guest", "p", true),
              },
            ],
          },
        ],
      },
      {
        id: "dilemma:3:quick",
        label: "价值 · 归还1启示并调动3个标记",
        timing: "quick",
        uses: 3,
        side: "B",
        when: "has(me) > 0",
        do: [...move("me", "null", 1), { do: "call", name: "adjust" }],
      },
      {
        id: "dilemma:5:main",
        label:
          "{side(5) == 'A' ? '规则 · 归还启示发动箴言' : '意义 · 从对手收取启示发动箴言'}",
        timing: "main",
        uses: 5,
        when: "usable(me, total(side(5) == 'A' ? 'return' : 'collect'))",
        do: [
          {
            do: "if",
            if: "side(5) == 'A'",
            then: pay("return", "me"),
            else: pay("collect", "me"),
          },
        ],
      },
      {
        id: "dilemma:7:quick",
        label: "尊严 · 归还3启示，额外盖放角色",
        timing: "quick",
        uses: 7,
        side: "A",
        when: "has(me) >= 3 && (any(me.hand) || any(me.discard))",
        do: [
          ...move("me", "null", 3),
          {
            do: "choose",
            title: "尊严 · 从手牌或弃牌中额外盖放一张",
            kind: "fan-cover",
            secret: true,
            options: [
              {
                each: "me.hand + me.discard",
                as: "role",
                label: "{role in me.hand ? '手牌' : '弃牌'} · {role.roleName}",
                image: "role.roleImage",
                then: [{ do: "moveRole", role: "role", to: "covered" }],
              },
            ],
          },
        ],
      },
      {
        id: "dilemma:7:quick",
        label: "在光明中行 · 归还5启示，下次特殊行动改为快速行动",
        timing: "quick",
        uses: 7,
        side: "B",
        when: "has(me) >= 5",
        do: [
          ...move("me", "null", 5),
          { do: "note", name: "quick", to: "true" },
        ],
      },
    ],
    on: {
      dilemma: [
        { do: "operative", when: "round == 1" },
        {
          do: "choose",
          when: "round == 1",
          title:
            "{side == 'A' ? '真实 · 额外盖放，只能发动一个技能' : '历法 · 留场不发动技能，持续效果保留'}",
          kind: "fan-role-pick",
          secret: true,
          options: [
            {
              each: "me.hand",
              as: "role",
              label: "{role.roleName}",
              image: "role.roleImage",
              then: [
                {
                  do: "if",
                  if: "side == 'A'",
                  then: [
                    {
                      do: "moveRole",
                      role: "role",
                      from: "hand",
                      to: "covered",
                      single: true,
                    },
                  ],
                  else: [
                    {
                      do: "log",
                      text: "{role.roleName} 留场，未发动技能，持续效果保留",
                    },
                    {
                      do: "moveRole",
                      role: "role",
                      from: "hand",
                      to: "field",
                      label: "历法角色",
                      short: "历法",
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          do: "gain",
          when: "round == 3 || round == 5",
          res: { score: -1 },
        },
        { do: "operative", when: "round == 5", select: true },
        {
          do: "if",
          if: "round == 7",
          then: [
            {
              do: "if",
              if: "side == 'A'",
              then: pay("move", "me"),
              else: [
                {
                  do: "each",
                  in: "players",
                  as: "p",
                  body: [
                    {
                      do: "choose",
                      who: "p",
                      title: "在光明中行 · 向教宗展示一张手牌",
                      kind: "fan-role-pick",
                      secret: true,
                      options: [
                        {
                          each: "p.hand",
                          as: "role",
                          label: "{role.roleName}",
                          image: "role.roleImage",
                          then: [
                            {
                              do: "log",
                              who: "p",
                              text: "向教宗展示 {role.roleName}",
                              only: "[me, p]",
                            },
                            {
                              do: "choose",
                              who: "p",
                              title: "在光明中行 · {role.roleName}",
                              kind: "fan-show",
                              secret: true,
                              options: [
                                {
                                  id: "keep",
                                  label: "留场，不发动技能，保留持续效果",
                                  then: [
                                    {
                                      do: "log",
                                      who: "p",
                                      text: "{role.roleName} 留场，未发动技能，持续效果保留",
                                    },
                                    {
                                      do: "moveRole",
                                      role: "role",
                                      who: "p",
                                      from: "hand",
                                      to: "field",
                                      label: "在光明中行",
                                      short: "光明",
                                    },
                                  ],
                                },
                                {
                                  id: "point",
                                  label: "保留手牌，教宗获得1分",
                                  then: [{ do: "gain", res: { score: 1 } }],
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
      skill: [
        {
          do: "if",
          if: "side(1) == 'A'",
          then: [
            { do: "set", name: "left", to: "1" },
            { do: "set", name: "method", to: "'move'" },
            { do: "call", when: "supply > 0", name: "give" },
            { do: "call", name: "spread" },
          ],
        },
        {
          do: "if",
          if: "side(1) == 'B' && supply >= 2",
          then: [
            { do: "set", name: "left", to: "2" },
            { do: "call", name: "give" },
          ],
        },
      ],
      cleanup: [
        {
          do: "each",
          when: "side(3) == 'B'",
          in: "filter(players, p => has(p) > 0)",
          as: "p",
          body: [{ do: "gain", who: "p", res: { cash: "min(5, has(p))" } }],
        },
      ],
      round: [{ do: "note", name: "used", who: "players", to: "false" }],
    },
  },
};

const price = "turned => {rock: 1, ore: 1, iron: turned ? 2 : 1}";
const mizuki: ModuleDef = {
  id: "entrepreneur-mizuki",
  kind: "entrepreneur",
  name: "水月",
  zones: {
    goods: { label: "犹疑 · 指示物", start: [] },
    kept: {
      label: "深蓝之籽 · 标记",
      start: [],
      markers: true,
    },
    stored: { label: "观望 · 盖牌", start: [], see: "self" },
    watch: { label: "观望 · 标记", start: [], markers: true },
    heart: {
      label: "深蓝之心 · 设施",
      start: [],
      facilities: true,
    },
    spent: { start: [] },
    company: { start: null },
    pattern: { start: null },
    light: { label: "人之光辉 · 标记", start: [], markers: true },
    away: { label: "移动城市离图", start: false },
    banned: { label: "禁用计谋的角色", start: [] },
    frozen: { label: "分数冻结", start: false, round: true },
    tracking: { start: false },
    placed: { start: [] },
    previous: { start: [] },
    totals: { start: {} },
  },
  formulas: {
    price,
    targets:
      "filter(range(0, count(note('heart')) - 1), i => (at(note('heart'), i).turned || !(at(note('heart'), i).color in note('spent'))) && canPay(price(at(note('heart'), i).turned)))",
    colorName:
      "c => c == 'yellow' ? '黄' : c == 'blue' ? '蓝' : c == 'red' ? '红' : '彩'",
    here: "area => influence('self', area.regionSites)",
    docks:
      "filter(regions, a => count(here(a)) >= 2 && any(nodes, n => n.region == a && canDock(n)))",
    fed: "n => n == 1 ? any(note('kept')) || any(note('goods')) : n == 3 ? any(note('watch')) || any(note('stored')) || any(note('heart')) : n == 5 ? note('company') != null || note('pattern') != null : any(note('light')) || note('away')",
    rivals: "filter(others, p => level(note('company'), p) < 5)",
    noFix: "note('company') == null",
  },
  parts: {
    giveBack: [
      { do: "set", name: "pool", to: "note('kept')" },
      {
        do: "repeat",
        times: "cost",
        as: "k",
        body: [
          {
            do: "choose",
            title: "深蓝之籽 · 选择归还的标记，剩 {cost - k + 1} 个",
            kind: "fan-return",
            options: [
              {
                each: "unique(pool)",
                as: "p",
                label: "{p.name} · {tally(pool, p)} 个",
                then: [{ do: "set", name: "pool", to: "without(pool, p)" }],
              },
            ],
          },
        ],
      },
      { do: "note", name: "kept", to: "pool" },
    ],
    adjust: [
      {
        do: "repeat",
        times: 2,
        as: "k",
        body: [
          {
            do: "choose",
            title: "深蓝之树 · {note('pattern').patternName} · 剩 {3 - k} 次",
            kind: "fan-adjust",
            options: [
              {
                id: "add",
                label: "放置自己的标记",
                when: "me.stock > 0",
                then: [
                  {
                    do: "claim",
                    pattern: "note('pattern')",
                    add: "add",
                  },
                ],
              },
              {
                each: "filter(players, p => note('pattern') in p.claims)",
                as: "p",
                id: "remove:{p}",
                label: "移除{p.name}的标记",
                then: [
                  {
                    do: "claim",
                    pattern: "note('pattern')",
                    add: "remove",
                    who: "p",
                  },
                  { do: "call", when: "me.stock > 0", name: "receive" },
                ],
              },
              {
                id: "skip",
                label: "停止",
                idle: true,
                then: [{ do: "break" }],
              },
            ],
            none: [{ do: "break" }],
          },
        ],
      },
    ],
    receive: [
      {
        do: "choose",
        title: "深蓝之树 · 可将自己的一个标记放到指令卡",
        kind: "fan-transfer",
        options: [
          {
            id: "1",
            label: "深蓝之籽",
            when: "side(1) == 'B'",
            then: [{ do: "note", name: "kept", to: "old + [me]" }],
          },
          {
            id: "3",
            label: "观望",
            when: "side(3) == 'A'",
            then: [{ do: "note", name: "watch", to: "old + [me]" }],
          },
          {
            id: "7",
            label: "人之光辉",
            when: "side(7) == 'A'",
            then: [{ do: "note", name: "light", to: "old + [me]" }],
          },
          skip("不放置"),
        ],
      },
    ],
  },
  expert: {
    id: "mizuki",
    name: "水月",
    image: art("504"),
    avatar: art("entrepreneur-mizuki-avatar"),
    bust: art("entrepreneur-mizuki-bust"),
    dilemmas: [
      {
        image: art("503"),
        back: art("540"),
        a: "犹疑 · 同种资源采集满 3 个留指示物，收尾可取回一个。快速行动付回合数两倍金券采集一个区块",
        b: "深蓝之籽 · 收存被移除的标记，收尾用两个放置或三个替换、改公路",
        marked: ["A"],
      },
      {
        image: art("502"),
        back: art("539"),
        a: "观望 · 一次性计谋用后禁用该面并留标记。可盖放手牌，快速行动发动一面",
        b: "深蓝之心 · 失去 1 分并建设。指令卡可放设施，每回合每色限倒置一张得 1 分，可跨回合移出倒置设施触发入场",
        marked: ["A"],
      },
      {
        image: art("501"),
        back: art("538"),
        a: "决心 · 提升两级，选择五级企业进食。收尾帮助对手并触发企业特效",
        b: "深蓝之树 · 建设并可宣告，选择已宣告样式进食，保留原有标记和效果",
      },
      {
        image: art("500"),
        back: art("537"),
        a: "人之光辉 · 每三个标记得 4 分。快速行动放一个标记，冻结分数并将得分转成标记",
        b: "如星空般湛蓝 · 城市离图并放置三次。移除同区两个己方影响力后停靠，再移动或移除两次",
        marked: ["A", "B"],
      },
    ],
    keepOnce: "side(3) == 'A'",
    banTactic: "role in note('banned')",
    tracksHarvest: "side(1) == 'A'",
    blocksCity:
      "note('away') && place.region != null && count(here(place.region)) == max(map(regions, a => count(here(a))))",
    extraSite: {
      when: "side(3) == 'B'",
      zone: "heart",
      name: "指令卡",
      label: "深蓝之心 · 建在指令卡上",
      hint: "正常得分和入场，不参与城市样式",
    },
    patternNote: {
      when: "shown == pattern",
      label: "进食样式",
      source: "水月 · 深蓝之树",
      lines: [
        "水月选中的样式，直接宣告时照常得分。",
        "对手宣告其他同级样式时，可在此放 1 个标记，额外宣告本样式。效果照常触发，改得 8 金券，不得分。",
        "水月宣告后，可在此增减最多 2 个标记。",
      ],
    },
    scoreChange: {
      when: "note('frozen')",
      do: [
        {
          do: "note",
          name: "light",
          to: "old + copies(me, max(0, min(free, n)))",
        },
      ],
      text: "{n > 0 ? '分数冻结，' + n + ' 分改放 ' + max(0, min(free, n)) + ' 个标记' : '分数冻结，不失分'}",
    },
    scores: [
      {
        name: "指令卡进食",
        points:
          "min(3, sum(filter([1, 3, 5, 7], n => side(n) != null), n => fed(n) ? 1 : -1))",
      },
      {
        name: "人之光辉",
        when: "side(7) == 'A'",
        points: "count(note('light')) / 3 * 4",
      },
    ],
    actions: [
      {
        id: "dilemma:1:quick",
        label: "犹疑 · 支付 {2 * round} 金券采集一个区块",
        timing: "quick",
        uses: 1,
        side: "A",
        when: "me.city != null && me.cash >= 2 * round",
        do: [
          {
            do: "choose",
            title: "犹疑 · 选择一个区块，按正常路费采集",
            kind: "fan-region",
            options: [
              {
                each: "unique(map(filter(nodes, n => n.resource != null && (n == me.city || me in n.owners)), n => n.region))",
                as: "area",
                label: "{area} 区",
                then: [
                  { do: "pay", res: { cash: "round * 2" } },
                  { do: "harvest", region: "area" },
                ],
              },
            ],
          },
        ],
      },
      {
        id: "dilemma:3:quick",
        label: "深蓝之心 · 倒置得分或移出倒置设施触发入场",
        timing: "quick",
        uses: 3,
        side: "B",
        again: true,
        when: "any(targets)",
        do: [
          {
            do: "choose",
            title: "深蓝之心 · 每回合每种颜色限倒置一张，可移出任意倒置设施",
            kind: "fan-facility",
            options: [
              {
                each: "targets",
                as: "i",
                options: [
                  {
                    each: "[at(note('heart'), i)]",
                    as: "f",
                    id: "{i}",
                    label:
                      "{colorName(f.color)} · {f.id.facilityName}{f.turned ? ' · 支付 1 源岩、1 源石、2 异铁移出并触发入场' : ' · 支付 1 源岩、1 源石、1 异铁倒置并得 1 分'}",
                    image: "f.id.facilityImage",
                    then: [
                      { do: "pay", res: "price(f.turned)" },
                      {
                        do: "if",
                        if: "f.turned",
                        then: [
                          {
                            do: "note",
                            name: "heart",
                            to: "map(filter(range(0, count(old) - 1), k => k != i), k => at(old, k))",
                          },
                          {
                            do: "entry",
                            facility: "f.id",
                            cell: "'instruction'",
                          },
                        ],
                        else: [
                          {
                            do: "note",
                            name: "heart",
                            to: "put(old, i, put(f, 'turned', true))",
                          },
                          {
                            do: "note",
                            name: "spent",
                            to: "old + [f.color]",
                          },
                          { do: "gain", res: { score: 1 } },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        id: "dilemma:3:quick",
        label: "观望 · 发动一张盖牌的一个技能",
        timing: "quick",
        uses: 3,
        side: "A",
        when: "any(note('stored')) && !roleBlocked",
        do: [
          {
            do: "choose",
            title: "观望 · 选择一张盖牌的一个技能",
            kind: "fan-use",
            secret: true,
            options: [
              {
                each: "note('stored')",
                as: "role",
                options: [
                  {
                    each: "role in note('banned') ? ['strategy'] : ['strategy', 'tactic']",
                    as: "b",
                    id: "{role}:{b}",
                    label:
                      "{role.roleName}{b == 'strategy' ? ' · 策略' : ' · 计谋'}",
                    image: "role.roleImage",
                    then: [
                      {
                        do: "note",
                        name: "stored",
                        to: "without(old, role)",
                      },
                      { do: "flag", set: "roleUsed" },
                      { do: "useRole", role: "role", side: "b" },
                      {
                        do: "moveRole",
                        when: "!(role in me.hand + me.discard + me.field + me.removed)",
                        role: "role",
                        from: "none",
                        to: "discard",
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        id: "dilemma:7:quick",
        label: "人之光辉 · 放置标记并冻结分数",
        timing: "quick",
        uses: 7,
        side: "A",
        when: "me.stock > 0",
        do: [
          { do: "note", name: "light", to: "old + [me]" },
          { do: "note", name: "frozen", to: "true" },
        ],
      },
      {
        id: "dilemma:7:quick",
        label: "如星空般湛蓝 · 移除两个影响力并重新停靠",
        timing: "quick",
        uses: 7,
        side: "B",
        when: "note('away') && any(docks)",
        do: [
          {
            do: "choose",
            title: "选择停靠区块，移除该区两个自己的影响力",
            kind: "fan-dock",
            options: [
              {
                each: "docks",
                as: "area",
                label: "{area} 区 · {count(here(area))} 个影响力",
                then: [
                  {
                    do: "repeat",
                    times: 2,
                    as: "k",
                    body: [
                      {
                        do: "choose",
                        title: "移除{area} 区的己方影响力 · 剩 {3 - k} 个",
                        kind: "remove",
                        options: [
                          {
                            each: "here(area)",
                            as: "slot",
                            label: "{slot.slotText}",
                            target: "slot.site",
                            then: [{ do: "removeAt", slot: "slot" }],
                          },
                        ],
                      },
                    ],
                  },
                  {
                    do: "choose",
                    title: "选择重新停靠的资源点",
                    kind: "fan-land",
                    options: [
                      {
                        each: "filter(nodes, n => n.region == area && canDock(n))",
                        as: "place",
                        label: "{place}",
                        target: "place",
                        then: [
                          { do: "note", name: "away", to: "false" },
                          { do: "dock", to: "place" },
                          {
                            do: "repeat",
                            times: 2,
                            body: [
                              {
                                do: "choose",
                                title: "如星空般湛蓝 · 移动或移除一次",
                                kind: "fan-after",
                                options: [
                                  {
                                    id: "shift",
                                    label: "移动影响力",
                                    when: "canMove()",
                                    then: [{ do: "shift" }],
                                  },
                                  {
                                    id: "remove",
                                    label: "移除影响力",
                                    when: "any(influence())",
                                    then: [{ do: "remove" }],
                                  },
                                ],
                              },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    on: {
      dilemma: [
        {
          do: "if",
          if: "round == 3 && side == 'B'",
          then: [{ do: "pay", res: { score: 1 } }, { do: "build" }],
        },
        {
          do: "if",
          if: "round == 5 && side == 'A'",
          then: [
            { do: "upgrade", count: 2 },
            {
              do: "choose",
              title: "决心 · 选择一家五级企业进食",
              kind: "fan-company",
              options: [
                {
                  each: "filter(companies, c => level(c) == 5)",
                  as: "c",
                  label: "{c.companyName}",
                  image: "c.companyImage",
                  then: [{ do: "note", name: "company", to: "c" }],
                },
              ],
            },
          ],
        },
        {
          do: "if",
          if: "round == 5 && side == 'B'",
          then: [
            { do: "build" },
            {
              do: "choose",
              when: "me.stock > 0",
              title: "深蓝之树 · 可宣告一个城市样式",
              kind: "fan-declare",
              options: [
                {
                  each: "filter(patterns, v => canDeclare(v))",
                  as: "v",
                  label: "{v.patternName}",
                  image: "v.patternImage",
                  then: [{ do: "declare", pattern: "v" }],
                },
                skip(),
              ],
            },
            {
              do: "choose",
              title: "深蓝之树 · 选择一个已宣告的样式进食",
              kind: "fan-pattern",
              options: [
                {
                  each: "unique(me.claims)",
                  as: "v",
                  label: "{v.patternName}",
                  image: "v.patternImage",
                  then: [{ do: "note", name: "pattern", to: "v" }],
                },
              ],
            },
          ],
        },
      ],
      round: [
        { do: "note", when: "side(3) == 'B'", name: "spent", to: "[]" },
        {
          do: "if",
          if: "side(1) == 'A'",
          then: [
            { do: "note", name: "tracking", to: "true" },
            { do: "note", name: "previous", to: "note('placed')" },
            { do: "note", name: "placed", to: "[]" },
            { do: "note", name: "totals", to: "{}" },
          ],
        },
        {
          do: "choose",
          when: "side(3) == 'A' && count(me.discard) < count(me.hand)",
          title: "观望 · 可将一张手牌秘密盖在指令卡上",
          kind: "fan-store",
          secret: true,
          options: [
            {
              each: "me.hand",
              as: "role",
              label: "{role.roleName}",
              image: "role.roleImage",
              then: [
                { do: "log", text: "观望 · 秘密盖放一张角色牌" },
                { do: "note", name: "stored", to: "old + [role]" },
                { do: "moveRole", role: "role", from: "hand", to: "none" },
              ],
            },
            skip("不盖放"),
          ],
        },
        {
          do: "if",
          if: "side(7) == 'B' && me.city != null",
          then: [
            { do: "note", name: "away", to: "true" },
            {
              do: "log",
              text: "城市离开地图，停靠前无法采集、探索和移动城市",
            },
            { do: "leaveMap" },
            { do: "place", count: 3 },
          ],
        },
      ],
      harvested: [
        {
          do: "each",
          when: "note('tracking')",
          in: "filter(['rock', 'ore', 'iron', 'prime', 'cash', 'score'], k => at(reward, k) != null)",
          as: "k",
          body: [
            {
              do: "note",
              name: "totals",
              to: "put(old, k, (at(old, k) || 0) + at(reward, k))",
            },
            {
              do: "if",
              if: "at(note('totals'), k) >= 3 && !(k in note('previous')) && !(k in note('placed'))",
              then: [
                { do: "log", text: "犹疑 · 放置一个{k.resourceName}指示物" },
                { do: "note", name: "placed", to: "old + [k]" },
                { do: "note", name: "goods", to: "old + [k]" },
              ],
            },
          ],
        },
      ],
      removed: [
        {
          do: "choose",
          when: "side(1) == 'B' && owner.stock > 0 && (owner == me || tally(note('kept'), owner) < 2)",
          title:
            "{gang ? '深蓝之籽 · 帮派影响力归还' + owner.name + '，收存其 1 个普通标记？' : '深蓝之籽 · 收存' + owner.name + '被移除的标记？'}",
          kind: "fan-keep",
          options: [
            {
              id: "keep",
              label: "{gang ? '从其供应堆收存 1 个普通标记' : '放在指令卡上'}",
              then: [{ do: "note", name: "kept", to: "old + [owner]" }],
            },
            skip("{gang ? '不收存' : '归还'}"),
          ],
        },
      ],
      cleanup: [
        { do: "set", name: "taken", to: "false" },
        { do: "set", name: "helped", to: "false" },
        { do: "set", name: "triggered", to: "false" },
        {
          do: "while",
          while: "true",
          body: [
            {
              do: "choose",
              title: "水月 · 选择指令卡收尾效果",
              kind: "fan-feed-cleanup",
              options: [
                {
                  each: "taken ? [] : unique(note('goods'))",
                  as: "k",
                  label: "犹疑 · 取回 1 {k.resourceName}",
                  then: [
                    { do: "set", name: "taken", to: "true" },
                    { do: "note", name: "goods", to: "without(old, k)" },
                    { do: "gain", res: "some(k, 1)" },
                  ],
                },
                {
                  id: "place",
                  label: "深蓝之籽 · 归还 2 个标记，放置",
                  when: "count(note('kept')) >= 2",
                  then: [
                    { do: "set", name: "cost", to: "2" },
                    { do: "call", name: "giveBack" },
                    { do: "place" },
                  ],
                },
                {
                  id: "replace",
                  label: "深蓝之籽 · 归还 3 个标记，替换",
                  when: "count(note('kept')) >= 3 && any(influence())",
                  then: [
                    { do: "set", name: "cost", to: "3" },
                    { do: "call", name: "giveBack" },
                    { do: "replace" },
                  ],
                },
                {
                  id: "road",
                  label: "深蓝之籽 · 归还 3 个标记，建公路",
                  when: "count(note('kept')) >= 3 && any(roads, r => !r.publicRoad)",
                  then: [
                    { do: "set", name: "cost", to: "3" },
                    { do: "call", name: "giveBack" },
                    {
                      do: "choose",
                      title: "深蓝之籽 · 选择航道改公路",
                      kind: "public-road",
                      options: [
                        {
                          each: "filter(roads, r => !r.publicRoad)",
                          as: "r",
                          label: "{r}",
                          target: "r",
                          then: [
                            {
                              do: "publicRoad",
                              road: "r",
                              noCompensation: true,
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  id: "help",
                  label: "决心 · 帮助一位对手",
                  when: "!noFix && !helped",
                  then: [
                    { do: "set", name: "helped", to: "true" },
                    { do: "set", name: "low", to: "rivals" },
                    {
                      do: "choose",
                      title:
                        "决心 · 选择一名对手{any(low) ? '提升' : '触发'}{note('company').companyName}",
                      kind: "fan-help",
                      options: [
                        {
                          each: "any(low) ? low : others",
                          as: "p",
                          label: "{p.name}",
                          then: [
                            {
                              do: "if",
                              if: "any(low)",
                              then: [
                                {
                                  do: "upgradeAt",
                                  who: "p",
                                  company: "note('company')",
                                },
                              ],
                              else: [
                                {
                                  do: "trigger",
                                  who: "p",
                                  company: "note('company')",
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  id: "trigger",
                  label: "决心 · 触发{note('company').companyName}",
                  when: "!noFix && !triggered",
                  then: [
                    { do: "set", name: "triggered", to: "true" },
                    { do: "trigger", company: "note('company')" },
                  ],
                },
                {
                  id: "done",
                  label: "完成收尾",
                  when: "noFix || (helped && triggered)",
                  idle: true,
                  then: [{ do: "stop" }],
                },
              ],
              none: [{ do: "stop" }],
            },
          ],
        },
      ],
      declared: [
        { do: "stop", when: "note('pattern') == null" },
        {
          do: "if",
          if: "actor == me",
          then: [{ do: "call", name: "adjust" }],
          else: [
            {
              do: "choose",
              when: "note('pattern') != pattern && note('pattern').patternLevel == pattern.patternLevel && actor.stock > 0",
              who: "actor",
              title: "深蓝之树 · 是否额外宣告{note('pattern').patternName}？",
              kind: "fan-extra",
              options: [
                {
                  id: "extra",
                  label: "放置一个标记，结算宣告效果并获得 8 金券",
                  then: [
                    {
                      do: "declareFree",
                      who: "actor",
                      pattern: "note('pattern')",
                      cash: 8,
                    },
                  ],
                },
                skip("不宣告"),
              ],
            },
          ],
        },
      ],
      disable: [
        {
          do: "if",
          if: "!(role in note('banned'))",
          then: [
            {
              do: "log",
              text: "观望 · {role.roleName}的计谋本局不能再使用",
            },
            {
              do: "note",
              when: "me.stock > 0",
              name: "watch",
              to: "old + [me]",
            },
            { do: "note", name: "banned", to: "old + [role]" },
          ],
        },
      ],
    },
  },
};

export const LARGE_EXAMPLES: Record<string, ModuleDef> = Object.fromEntries(
  [babel, emma, casterAgent, ivan, mizuki].map((v) => [v.id, v]),
);
