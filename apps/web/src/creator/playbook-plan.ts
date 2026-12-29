/** Keep generated rules ordinary: the wizard is never required to play or edit them. */
import type {
  ModuleDef,
  ScenarioDef,
  TableActionDef,
  MomentDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import type { PanelItem } from "../../../../packages/rules/src/mods/panel.ts";
import { newCard } from "./model.ts";
import { guard } from "./skill-book.ts";

export const templates = {
  shop: ["商店", "库存每回合补满，买一份货物获得异铁。", "库存上限"],
  tech: [
    "科技树",
    "先完成勘探，再研究机械化，研究结束后每回合产出异铁。",
    "研究回合",
  ],
  weather: [
    "天气",
    "回合开始全桌抽一张天气牌。晴天和暴雨提供不同的采集奖励。",
    "晴天权重",
  ],
  quest: ["任务", "收尾时若金券足够，自动提交一次委托并领取分数。", "截止回合"],
  lottery: [
    "抽卡",
    "付费抽补给箱，连续抽到普通箱后下一次保底获得稀有奖励。",
    "保底次数",
  ],
  craft: ["合成", "把源岩与异铁合成至纯源石，追踪完成次数。", "异铁用量"],
  fame: ["声望", "捐赠积累声望，达标后解锁每回合一次的津贴。", "目标声望"],
  upgrade: [
    "建筑升级",
    "扩建生产站，升级越多，回合结束时发的金券越多。",
    "最高等级",
  ],
  gear: [
    "装备",
    "买入工具，穿戴或卸下。装备期间在采集后获得额外源岩。",
    "耐久次数",
  ],
  fight: [
    "战斗",
    "共同进攻中立目标，按剩余生命扣减，最后一击获得分数。",
    "目标生命",
  ],
  haul: ["运输", "接单装货，下一回合起交付，按运量获得金券。", "每车载量"],
  survive: ["生存", "逐回合消耗补给，不足时扣分，可以购买补给。", "补给上限"],
} as const;
export type Recipe = keyof typeof templates;
export type Settings = {
  kind: Recipe;
  title: string;
  id: string;
  cost: number;
  reward: number;
  count: number;
};
const pay = (cost: number): Block => ({
  do: "pay",
  plain: true,
  res: { cash: cost },
});
const gain = (res: Record<string, string | number>): Block => ({
  do: "gain",
  res,
});
const set = (name: string, to: string | number): Block => ({
  do: "variable",
  op: "set",
  name,
  to,
});
const iff = (condition: string, yes: Block[], no?: Block[]): Block => ({
  do: "if",
  if: condition,
  then: yes,
  ...(no ? { else: no } : {}),
});
const note = (id: string) => "note('" + id + "')";
export function makePlaybook(
  pack: CardPack,
  index: number,
  settings: Settings,
  batch = false,
) {
  const { kind, title, id, cost, reward, count } = settings;
  if (!/^[a-z][a-z0-9-]{0,11}$/.test(id))
    throw Error("编号以小写字母开头，最多 12 位，只用小写字母、数字和短横线");
  if (!title.trim() || title.length > 14) throw Error("玩法名请填 1～14 字");
  if (
    ![cost, reward, count].every(
      (n) => Number.isInteger(n) && n >= 1 && n <= 20,
    )
  )
    throw Error("参数请用 1～20 的整数");
  const fresh = index === pack.cards.length;
  const original = fresh
    ? { ...newCard(pack, "scenario"), name: title, note: templates[kind][1] }
    : pack.cards[index];
  if (!original?.scenario) throw Error("请先选择剧本");
  const card: ModuleDef = structuredClone(original);
  const script = card.scenario as ScenarioDef;
  const items: PanelItem[] = [];
  const changes: string[] = [];
  const taken = new Set([
    ...Object.keys(card.parts ?? {}),
    ...Object.keys(card.zones ?? {}),
    ...(card.decks ?? []).map((v) => v.id),
    ...(script.actions ?? []).map((v) => v.id),
    ...(script.quests ?? []).map((v) => v.id),
  ]);
  if ([...taken].some((k) => k === id || k.startsWith(id + "-")))
    throw Error("已有同编号或前缀的内容。请改编号，不会替换原有规则");
  const key = (suffix: string) => id + "-" + suffix;
  function counter(
    name: string,
    max: number,
    start = 0,
    table = false,
    suffix = "n",
  ) {
    const code = key(suffix);
    (card.zones ??= {})[code] = {
      label: name,
      see: "all",
      start,
      variable: {
        type: "int",
        min: 0,
        max,
        life: "game",
        scope: table ? "table" : "player",
      },
    };
    items.push({
      type: "meter",
      source: "zone:" + code,
      label: title + " · " + name,
      max,
    });
    changes.push(
      (table ? "全桌" : "个人") + "变量　" + name + "　" + start + " / " + max,
    );
    return code;
  }
  function part(suffix: string, blocks: Block[]) {
    const name = key(suffix);
    (card.parts ??= {})[name] = blocks;
    changes.push("段落　" + name + " · " + blocks.length + " 块");
    return name;
  }
  function action(
    suffix: string,
    label: string,
    when: string,
    text: string,
    blocks: Block[],
    per: TableActionDef["per"] = "round",
  ) {
    const code = key(suffix);
    (script.actions ??= []).push({
      id: code,
      label: title + " · " + label,
      when,
      text,
      timing: "quick",
      limit: 1,
      per,
      do: blocks,
    });
    items.push({ type: "action", label, source: "table:" + code });
    changes.push("快速行动　" + label + " · " + text);
  }
  function moment(
    at: MomentDef["at"],
    text: string,
    blocks: Block[],
    when?: string,
    once = false,
  ) {
    (script.moments ??= []).push({
      name: title,
      at,
      text,
      do: blocks,
      ...(when ? { when } : {}),
      ...(once ? { once: true } : {}),
    });
    changes.push("触发　" + text);
  }
  const affordable = "me.cash >= " + cost;
  const k = key("n"),
    v = note(k),
    t = key("time"),
    timer = note(t);
  const earn = (resource: string) => gain({ [resource]: reward });

  switch (kind) {
    case "shop":
      counter("今日库存", count, count, true);
      moment("round", "回合开始补满库存", [set(k, count)], undefined, true);
      action(
        "buy",
        "购买",
        affordable + " && " + v + " > 0",
        "支付 " + cost + " 金券，获得 " + reward + " 异铁",
        [pay(cost), set(k, "old - 1"), earn("iron")],
        "turn",
      );
      break;
    case "tech":
      counter("勘探与机械化", 2);
      counter("研究剩余", count, 0, false, "time");
      action(
        "survey",
        "勘探",
        v + " == 0 && " + affordable,
        "支付 " + cost + " 金券解锁机械化研究",
        [pay(cost), set(k, 1)],
        "game",
      );
      action(
        "research",
        "研究",
        v + " == 1 && " + timer + " == 0 && " + affordable,
        "支付 " + cost + " 金券，研究 " + count + " 回合，含本回合",
        [pay(cost), set(t, count)],
        "game",
      );
      moment(
        "end",
        "每回合末推进研究，归零时解锁机械化",
        [set(t, "old - 1"), iff(timer + " == 0", [set(k, 2)])],
        timer + " > 0",
      );
      moment(
        "round",
        "机械化后每回合开始获得 " + reward + " 异铁",
        [earn("iron")],
        v + " == 2",
      );
      break;
    case "lottery":
    case "weather": {
      const weather = kind === "weather",
        deck = key("pile");
      const rare = part(
        "rare",
        weather ? [set(k, 2)] : [set(k, 0), earn("score")],
      );
      const common = part(
        "normal",
        weather ? [set(k, 1)] : [set(k, "old + 1"), gain({ rock: 1 })],
      );
      counter(
        weather ? "天气编号" : "连续普通箱",
        weather ? 2 : count,
        0,
        weather,
      );
      (card.decks ??= []).push({
        id: deck,
        name: title,
        scope: weather ? "table" : "player",
        order: "weighted",
        see: "all",
        recycle: true,
        cards: [
          {
            id: "common",
            name: weather ? "晴天" : "普通箱",
            copies: 1,
            weight: weather ? count : 4,
            draw: common,
          },
          {
            id: "rare",
            name: weather ? "暴雨" : "稀有箱",
            copies: 1,
            weight: 1,
            draw: rare,
          },
        ],
      });
      changes.push("牌堆　" + title + " · 抽后展示并弃置，自动回收");
      const draw: Block[] = [
        { do: "deckDraw", deck, count: 1 },
        { do: "deckDiscard", deck, auto: true },
        { do: "deckRecycle", deck },
      ];
      if (weather) {
        moment("round", "全桌随机天气，1 晴天，2 暴雨", draw, undefined, true);
        moment(
          "harvest",
          "晴天额外获得 " + reward + " 源岩，暴雨额外获得 " + cost + " 金券",
          [iff(v + " == 1", [earn("rock")], [gain({ cash: cost })])],
        );
      } else
        action(
          "draw",
          "开箱",
          affordable,
          "支付 " +
            cost +
            " 金券。最迟第 " +
            count +
            " 次获得稀有箱，重置保底并获得 " +
            reward +
            " 分",
          [
            pay(cost),
            iff(v + " >= " + (count - 1), [{ do: "call", name: rare }], draw),
          ],
          "turn",
        );
      break;
    }
    case "quest": {
      const prize = part("deliver", [pay(cost), earn("score")]);
      (script.quests ??= []).push({
        id: key("quest"),
        name: title,
        scope: "player",
        until: count,
        when: affordable,
        text:
          "第 " +
          count +
          " 回合末前支付 " +
          cost +
          " 金券，获得 " +
          reward +
          " 分",
        reward: prize,
      });
      changes.push("任务　" + title + " · 每人一次");
      items.push(
        { type: "quest", label: title, source: "quest:" + key("quest") },
        { type: "text", label: script.quests.at(-1)!.text },
      );
      break;
    }
    case "craft":
      counter("合成次数", 9999);
      action(
        "make",
        "合成",
        "me.rock >= " + cost + " && me.iron >= " + count,
        cost + " 源岩与 " + count + " 异铁合成 " + reward + " 至纯源石",
        [
          { do: "pay", plain: true, res: { rock: cost, iron: count } },
          earn("prime"),
          set(k, "old + 1"),
        ],
      );
      break;
    case "fame":
      counter("声望", count);
      action(
        "give",
        "捐赠",
        v + " < " + count + " && " + affordable,
        "支付 " + cost + " 金券增加 1 声望",
        [pay(cost), set(k, "old + 1")],
        "turn",
      );
      action(
        "take",
        "领取津贴",
        v + " >= " + count,
        "领取 " + reward + " 金券",
        [earn("cash")],
      );
      break;
    case "upgrade":
      counter("生产站等级", count);
      action(
        "level",
        "扩建",
        affordable + " && " + v + " < " + count,
        "支付 " + cost + " 金券升 1 级",
        [pay(cost), set(k, "old + 1")],
      );
      moment(
        "end",
        "回合末每级产出 " + reward + " 金券",
        [gain({ cash: v + " * " + reward })],
        v + " > 0",
      );
      break;
    case "gear":
      counter("工具耐久", count);
      counter("已穿戴", 1, 0, false, "time");
      action(
        "buy",
        "购入",
        affordable + " && " + v + " == 0",
        "支付 " + cost + " 金券获得工具",
        [pay(cost), set(k, count)],
      );
      action(
        "equip",
        "穿戴",
        v + " > 0 && " + timer + " == 0",
        "开始使用工具",
        [set(t, 1)],
      );
      action("off", "卸下", timer + " == 1", "停止使用工具", [set(t, 0)]);
      moment(
        "harvest",
        "采集后获得 " + reward + " 源岩，扣 1 耐久，用尽自动卸下",
        [earn("rock"), set(k, "old - 1"), iff(v + " == 0", [set(t, 0)])],
        timer + " == 1 && " + v + " > 0",
      );
      break;
    case "fight":
      counter("首领生命", count, count, true);
      action(
        "hit",
        "攻击",
        v + " > 0 && " + affordable,
        "支付 " + cost + " 金券造成 1 伤害，击败获得 " + reward + " 分",
        [pay(cost), set(k, "old - 1"), iff(v + " == 0", [earn("score")])],
        "turn",
      );
      break;
    case "haul":
      counter("车载货物", count);
      counter("发车回合", 9999, 0, false, "time");
      action(
        "load",
        "装货",
        affordable + " && " + v + " == 0",
        "支付 " + cost + " 金券装 " + count + " 份货物",
        [pay(cost), set(k, count), set(t, "round")],
      );
      action(
        "unload",
        "交付",
        v + " > 0 && round > " + timer,
        "每份货物获得 " + reward + " 金券，清空车厢",
        [gain({ cash: v + " * " + reward }), set(k, 0)],
      );
      break;
    case "survive":
      counter("补给", count, count);
      action(
        "buy",
        "补货",
        v + " < " + count + " && " + affordable,
        "支付 " + cost + " 金券补充 " + reward + " 份补给",
        [pay(cost), set(k, "min(" + count + ", old + " + reward + ")")],
      );
      moment("end", "回合末消耗 1 补给，不足则扣 1 分", [
        iff(
          v + " > 0",
          [set(k, "old - 1")],
          [{ do: "pay", res: { score: 1 } }],
        ),
      ]);
      break;
  }

  const act = script.actions?.find((a) => a.id.startsWith(id + "-"));
  const example =
    kind === "weather"
      ? "parts." + key("rare")
      : kind === "quest"
        ? "parts." + key("deliver")
        : kind === "lottery"
          ? "parts." + key("normal")
          : "scenario.actions." + (script.actions?.indexOf(act!) ?? 0) + ".do";
  card.panel = {
    ...card.panel,
    name: card.panel?.name ?? title,
    items: [...(card.panel?.items ?? []), ...items],
  };
  changes.push("面板　" + card.panel.name + " · 新增 " + items.length + " 项");
  const cards = pack.cards.slice();
  cards[index] = card;
  // A multi-system project validates once, after resolving the panel and all dependencies.
  const next = batch ? { ...pack, cards } : guard(pack, { ...pack, cards });
  return { card, next, changes, example, source: { id, version: 1 } };
}
