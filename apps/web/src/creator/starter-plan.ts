/** Assemble ordinary editable cards in memory. Only a complete plan is handed
 * to the desk, where the existing change history records one operation. */
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { PanelItem } from "../../../../packages/rules/src/mods/panel.ts";
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import { newCard } from "./model.ts";
import { guard } from "./skill-book.ts";
import { makePlaybook, templates } from "./playbook-plan.ts";
import { plan as placeAsset, type Asset } from "./asset-transfer.ts";

export const systems = {
  shop: ["经济", "全桌共享的限量商店"],
  tech: ["科技", "勘探、研究和持续产出"],
  convoy: ["单位", "商队移动、装备与货舱"],
  quest: ["任务", "交付金券并结算一次奖励"],
  weather: ["天气", "抽取全桌天气并影响采集"],
  survive: ["补给", "每回合消耗补给，可付费补货"],
  deck: ["构筑", "自选入手、使用和洗回牌堆"],
  craft: ["合成", "源岩与异铁合成至纯源石"],
} as const;
export type System = keyof typeof systems;
type Preset = { title: string; hint: string; starts: System[] };
export const starts: Record<string, Preset> = {
  base: {
    title: "原版扩展",
    hint: "新建可单独启用的角色，不替换原版。勾选系统还会生成配套剧本。",
    starts: [],
  },
  trade: {
    title: "经营",
    hint: "从商店进货，推进科技并合成货物。",
    starts: ["shop", "tech", "craft"],
  },
  survive: {
    title: "生存",
    hint: "派商队赚金券，购买补给，留意天气和每回合的消耗。",
    starts: ["survive", "convoy", "weather"],
  },
  teams: {
    title: "阵营战",
    hint: "按席位分为两队，队友共享道路，商队可交战。",
    starts: ["convoy", "quest", "shop"],
  },
  campaign: {
    title: "战役",
    hint: "两章连续作战。序章结算后保留金券，进入决战。",
    starts: ["quest", "convoy"],
  },
  deck: {
    title: "构筑",
    hint: "每回合选补给牌入手，通过使用和回收形成自己的组合。",
    starts: ["deck", "shop"],
  },
  sandbox: {
    title: "沙盒",
    hint: "自由组合，随时回到段落、触发器或自定义行动调整规则。",
    starts: ["tech", "weather", "quest"],
  },
};
export type Starter = {
  kind: string;
  title: string;
  prefix: string;
  systems: System[];
  cost: number;
  reward: number;
  count: number;
  index: number;
  asset?: Asset;
};
const rewardBlock = (key: string, n: number | string): Block => ({
  do: "gain",
  res: { [key]: n },
});
function namespace(pack: CardPack, base: string) {
  if (!/^[a-z][a-z0-9]{0,5}$/.test(base))
    throw Error("前缀为 1～6 位小写字母或数字，首位用字母");
  const used = new Set<string>();
  const reserve = (s?: string) => {
    if (s) used.add(s.split("-")[0]);
  };
  for (const c of pack.cards) {
    for (const table of [c.parts, c.zones, c.components, c.formulas, c.pieces])
      Object.keys(table ?? {}).forEach(reserve);
    for (const list of [
      c.decks,
      c.commands,
      c.entities,
      c.scenario?.actions,
      c.scenario?.quests,
    ])
      for (const row of list ?? []) reserve(row.id);
    for (const v of c.signals ?? []) reserve(v.name);
    for (const v of c.overrides ?? []) reserve(v.flag);
    for (const v of c.listen ?? []) reserve(v);
  }
  let key = base;
  for (let n = 2; used.has(key); n++) key = base + n;
  if (key.length > 10) throw Error("该前缀已用尽，请更换前缀");
  return key;
}
function convoy(
  card: ModuleDef,
  p: string,
  o: Starter,
  panel: PanelItem[],
  changes: string[],
  wet: string | undefined,
) {
  const scenario = card.scenario!;
  const unit = p + "-car",
    arrive = p + "-arrive",
    part = p + "-income",
    move = p + "-move",
    bonus = p + "-rate";
  (card.entities ??= []).push({
    id: unit,
    name: "拓荒商队",
    kind: "convoy",
    hp: 6,
    cap: 12,
    capacity: o.count,
    tactics: {
      order: "hold",
      ap: 3,
      attack: 2,
      range: 1,
      shield: 1,
      bag: 2,
      gear: [{ name: "轻轮", ap: 1, attack: 0, range: 0 }],
    },
  });
  (scenario.moments ??= []).push({
    name: "商队集结",
    at: "covered",
    when: "me.city != null && entityCount('" + unit + "', me) == 0",
    text: "盖放角色后，若没有商队则在己方城市获得一支配有轻轮的商队。",
    do: [
      { do: "createEntity", entity: unit, as: "entity" },
      { do: "gearEntity", target: "entity", mode: "take", gear: "轻轮" },
      { do: "gearEntity", target: "entity", mode: "wear", gear: "轻轮" },
    ],
  });
  const parts: Record<string, Block[]> = (card.parts ??= {});
  parts[bonus] = [{ do: "set", name: "payment", to: "max(0, args.基础)" }];
  (card.components ??= {})[bonus] = {
    summary: "计算抵达奖励，不低于零",
    version: 1,
    args: [{ name: "基础", type: "int", initial: o.reward }],
    output: { type: "int", value: "payment" },
  };
  (card.signals ??= []).push({
    name: arrive,
    private: true,
    args: [{ name: "地点", type: "site" }],
  });
  (card.triggers ??= []).push({
    event: arrive,
    part,
    limit: 1,
    phase: "after",
  });
  parts[move] = [
    { do: "signal", name: arrive, payload: "{地点: commandSite}" },
  ];
  parts[part] = [
    { do: "invoke", name: bonus, as: "income" },
    rewardBlock("cash", "income"),
  ];
  const commands: NonNullable<ModuleDef["commands"]> = (card.commands ??= []);
  const common = {
    entity: unit,
    timing: "quick",
    per: "round",
    visible: "explain",
  } as const;
  commands.push({
    ...common,
    id: move,
    label: "商队移动",
    unitOrder: "move",
    selector: { kind: "node" },
    limit: 4,
    part: move,
  });
  for (const mode of ["load", "unload"] as const) {
    const key = p + "-" + mode;
    parts[key] = [
      {
        do: "if",
        if:
          mode === "load"
            ? "me.rock > 0 && entityCargo(entity) < " + o.count
            : "entityCargo(entity, 'rock') > 0",
        then: [
          { do: "cargoEntity", target: "entity", mode, good: "rock", count: 1 },
        ],
        else: [
          {
            do: "log",
            text: mode === "load" ? "需要一份源岩和剩余舱位" : "舱内没有源岩",
            only: "[me]",
          },
        ],
      },
    ];
    commands.push({
      ...common,
      id: key,
      label: mode === "load" ? "装入源岩" : "卸下源岩",
      limit: o.count,
      part: key,
    });
  }
  if (o.kind === "teams") {
    const hit = p + "-hit";
    parts[hit] = [{ do: "log", text: "商队交战结束" }];
    commands.push({
      ...common,
      id: hit,
      label: "商队交战",
      unitOrder: "strike",
      selector: { kind: "entity", template: unit, relation: "enemy" },
      part: hit,
      limit: 2,
    });
  }
  if (wet) {
    const flag = p + "-rain";
    (card.overrides ??= []).push({
      key: "unitAP",
      mode: "add",
      priority: 1,
      type: unit,
      source: "暴雨减速",
      flag,
      value: -1,
    });
    parts[wet + "-rare"].push({
      do: "ruleSwitch",
      mode: "on",
      flag,
      rounds: 1,
    });
    changes.push("联动 · 暴雨时商队行动力上限降低 1，持续本回合");
  }
  panel.push(
    { type: "entity", label: "我的商队", source: "entity:" + unit },
    { type: "action", label: "商队移动", source: "command:" + move },
  );
  changes.push(
    "新增商队 · 轻轮、移动和装卸，货舱 " + o.count + " 格",
    "依赖 · 移动发出抵达事件，每人每回合首次抵达调用奖励组件，获得 " +
      o.reward +
      " 金券",
  );
}
function buildDeck(
  card: ModuleDef,
  p: string,
  o: Starter,
  panel: PanelItem[],
  changes: string[],
) {
  const deck = p + "-stock",
    first = p + "-iron",
    second = p + "-cash";
  const parts: Record<string, Block[]> = (card.parts ??= {});
  parts[first] = [rewardBlock("iron", o.reward)];
  parts[second] = [rewardBlock("cash", o.reward + 1)];
  (card.decks ??= []).push({
    id: deck,
    name: "补给计划",
    scope: "player",
    see: "self",
    order: "random",
    recycle: true,
    cards: [
      {
        id: "iron",
        name: "矿场",
        copies: 3,
        use: first,
        text: "获得 " + o.reward + " 异铁",
      },
      {
        id: "cash",
        name: "集市",
        copies: 3,
        use: second,
        text: "获得 " + (o.reward + 1) + " 金券",
      },
    ],
  });
  const held = "deckCount('" + deck + "')";
  const pick = p + "-pick",
    use = p + "-use";
  (card.scenario!.actions ??= []).push(
    {
      id: pick,
      timing: "free",
      per: "round",
      limit: 1,
      label: "补给计划 · 选牌",
      when: held + " < 4",
      text: "弃牌洗回后选择一张入手，最多持有四张。",
      do: [
        { do: "deckRecycle", deck },
        { do: "deckSearch", deck },
      ],
    },
    {
      id: use,
      timing: "quick",
      per: "round",
      limit: 2,
      label: "补给计划 · 用牌",
      when: held + " > 0",
      text: "选一张牌使用并弃掉。",
      do: [{ do: "deckUse", deck }],
    },
  );
  panel.push(
    { type: "cards", label: "补给计划", source: "deck:" + deck },
    { type: "action", label: "选牌", source: "table:" + pick },
    { type: "action", label: "用牌", source: "table:" + use },
  );
  changes.push(
    "新增个人牌堆 · 2 种共 6 张。每回合可检索 1 张，使用最多 2 张，持有上限 4 张",
  );
}

export function buildProject(pack: CardPack, o: Starter) {
  const preset = starts[o.kind],
    title = o.title.trim();
  if (!preset || !title || title.length > 14)
    throw Error("请填写 1～14 字玩法名");
  if (
    ![o.count, o.reward, o.cost].every(
      (n) => Number.isInteger(n) && n >= 1 && n <= 20,
    )
  )
    throw Error("费用、奖励和规模请填 1～20 的整数");
  if (!o.systems.length && o.kind !== "base") throw Error("至少选择一套系统");
  if (o.kind === "campaign" && pack.campaign)
    throw Error("本包已有战役，不能覆盖。请改选其他方向或新建卡包");
  let next: CardPack = { ...pack, cards: [...pack.cards] };
  if (!next.cards.length && next.name === "我的卡包") next.name = title;
  const prefix = namespace(pack, o.prefix);
  const changes: string[] =
    prefix !== o.prefix ? ["编号冲突 · 改用 " + prefix + "，保留原有内容"] : [];
  let index = o.index;
  if (o.kind === "base") {
    const card = newCard(next, "role");
    const role = card.roles![0];
    role.name = card.name = title + " · 补给员";
    role.strategyText = "获得 " + o.reward + " 异铁。";
    role.strategy = [rewardBlock("iron", o.reward)];
    changes.push(
      "新增扩展角色 · " +
        card.name +
        "，战术放置影响力，策略获得 " +
        o.reward +
        " 异铁。未选图时使用文字牌面",
    );
    if (!o.systems.length)
      return {
        next: guard(pack, { ...next, cards: [...next.cards, card] }),
        changes,
        index: next.cards.length,
        tab: "face",
        prefix,
      };
    if (index === pack.cards.length) index++;
    next.cards.push(card);
  }
  const fresh = index === next.cards.length;
  if (!fresh && !next.cards[index]?.scenario) throw Error("请选择可写入的剧本");
  const original = fresh ? newCard(next, "scenario") : next.cards[index];
  const existing = original.panel?.items ?? [];
  const description = o.systems.map((k) => systems[k][0]).join("、");
  const script = structuredClone(original);
  if (fresh) {
    script.name = title;
    script.note = preset.title + "玩法。包含" + description + "。";
    changes.push("新增剧本 · " + title + " · " + script.id);
  } else changes.push("复用剧本 · " + script.name + "，保留原段落、说明和面板");
  next.cards[index] = script;
  if (o.kind === "teams") {
    const old = script.scenario!.teams;
    if (old && old.count !== 2)
      throw Error("剧本已经使用其他分队方式，请另建剧本");
    script.scenario!.teams ??= {
      count: 2,
      names: ["北线", "南线"],
      score: "sum",
      roads: true,
      safe: true,
    };
    changes.push(
      old
        ? "复用原有双阵营设置"
        : "新增双阵营 · 轮流分队，队友共享道路并保护影响力",
    );
  }
  let wet: string | undefined;
  const panel: PanelItem[] = [];
  for (const k of o.systems) {
    if (k === "convoy" || k === "deck") continue;
    const id = prefix + "-" + Object.keys(systems).indexOf(k);
    if (k === "weather") wet = id;
    const plan = makePlaybook(
      next,
      index,
      {
        kind: k,
        id,
        title: systems[k][0],
        cost: o.cost,
        reward: o.reward,
        count: o.count,
      },
      true,
    );
    next = plan.next;
    changes.push(
      "新增" + systems[k][0] + " · " + id + " · " + templates[k][1],
      ...plan.changes.filter((line) => !line.startsWith("面板")),
    );
  }
  const card = next.cards[index];
  if (o.systems.includes("convoy"))
    convoy(card, prefix, o, panel, changes, wet);
  if (o.systems.includes("deck")) buildDeck(card, prefix, o, panel, changes);
  const additions = [
    ...panel,
    ...(card.panel?.items ?? []).slice(existing.length),
  ];
  const items = [
    ...existing,
    ...additions.slice(0, Math.max(0, 12 - existing.length)),
  ];
  if (items.length)
    card.panel = { ...card.panel, name: original.panel?.name ?? title, items };
  changes.push(
    "面板 · 沿用 " +
      existing.length +
      " 项，新增 " +
      (items.length - existing.length) +
      " 项",
  );
  if (existing.length + additions.length > 12)
    changes.push(
      "面板已满 · 其余玩法可在行动窗口和卡片详情中查看，原有组件不动",
    );
  if (o.kind === "campaign") {
    const boss = makePlaybook(
      next,
      next.cards.length,
      {
        kind: "fight",
        id: prefix + "-b",
        title: "终章决战",
        cost: o.cost,
        reward: o.reward,
        count: o.count,
      },
      true,
    );
    next = boss.next;
    const quest = card.scenario?.quests?.find((q) =>
      q.id.startsWith(prefix + "-"),
    );
    next.campaign = {
      id: prefix + "-story",
      name: title,
      resources: ["cash"],
      chapters: [
        {
          id: "road",
          title: "序章 · " + title,
          scenario: card.id,
          seats: 2,
          retry: true,
          exits: [
            ...(quest
              ? [
                  {
                    label: "委托完成",
                    when: "quest" as const,
                    key: quest.id,
                    to: "final",
                  },
                ]
              : []),
            { label: "前往决战", when: "always", to: "final" },
          ],
        },
        {
          id: "final",
          title: "终章决战",
          scenario: boss.card.id,
          seats: 2,
          retry: true,
          exits: [{ label: "完成远征", when: "always", ending: "旅程结束。" }],
        },
      ],
    };
    changes.push(
      "新增战役 · 2 章双人剧本，可重试。第一章结束后继承金券，终章共同进攻首领",
    );
  }
  if (o.asset) {
    const asset = placeAsset(next, card, o.asset, false, []);
    next = asset.pack;
    changes.push(
      "独立复制素材 · " + o.asset.title + "，不自动执行",
      ...asset.lines,
      ...o.asset.notes,
    );
  }
  const tab =
    card.scenario?.actions?.findIndex((a) => a.id.startsWith(prefix + "-")) ??
    -1;
  return {
    next: guard(pack, next),
    changes,
    index,
    tab: tab >= 0 ? "scenario.actions." + tab + ".do" : "notes",
    prefix,
  };
}
