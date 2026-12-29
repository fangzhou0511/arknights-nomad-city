/** Author-only preferences. Only built-in identifiers, never draft content. */
import { BLOCKS } from "../../../../packages/rules/src/mods/blocks.ts";
import type { Layout } from "./combos.ts";

const aliases: Record<string, string> = {
  gain: "奖励 加钱 赚钱 收入 加分 得分 获取金券 获得金券 拿钱 发钱 领取 zq hdzy",
  pay: "花钱 付钱 扣钱 扣费 费用 支出 扣分 消耗金券 失去金券 减少 zf kf",
  payBasic: "基础费用 任意基础资源",
  payBasket: "组合扣费 多种费用",
  exchange: "交换 换钱 兑换 交易",
  choose: "提问 二选一 三选一 选项 分支 选择目标 xzmb",
  together: "投票 同时选择 表决",
  if: "条件 判断 分支 不满足 累计 计数 每几次 支付条件 费用检查 tj pd",
  repeat: "多次 循环 次数 cf xh",
  each: "遍历 每个人 循环",
  while: "循环 直到",
  break: "停止循环 跳出",
  stop: "中止 结束 停止",
  variable: "读写 加一 减一 计数 进度 开关 赋值 写变量 修改变量 bl",
  set: "读取变量 读变量 临时变量 保存结果 记住",
  createEntity: "创建实体 生成实体 召唤 生成单位 cjst cjdtst",
  moveEntity: "移动实体 实体移动 移动单位 ydst yddtst",
  editEntity: "修改属性 实体属性 调整属性 增减属性 stsx",
  damageEntity: "攻击实体 伤害 扣血",
  destroyEntity: "销毁实体 移除实体",
  cargoEntity: "货仓 装货 卸货",
  deckDraw: "抽卡 摸牌 抽牌",
  addStatus: "添加状态 增益",
  dispelStatus: "移除状态 净化",
  letDo: "指定玩家 让目标执行",
  note: "记录 标记 记住",
  call: "复用 公共段落 执行段落",
  place: "放棋子 部署 占领",
  remove: "拿回棋子 撤回",
  build: "建造 盖房子",
  upgrade: "升级 提升",
  trigger: "发动 激活",
  dice: "随机 抽签 掷骰子",
  sound: "播放声音",
};
// Chinese sorting is supplied by the host. Only a few widely used shortcuts
// above are needed on devices that do not ship a Chinese collation table.
const collator =
  typeof Intl === "undefined" ||
  !Intl.Collator?.supportedLocalesOf("zh-CN").length
    ? undefined
    : new Intl.Collator("zh-CN-u-co-pinyin");
// 妸 is the E collation boundary, never a visible label in the table font.
const boundaries = Array.from(
  "阿八嚓哒" + String.fromCodePoint(0x59b8) + "发旮哈击喀垃妈拿哦趴七然撒他挖昔压匝",
);
const letters = "abcdefghjklmnopqrstwxyz";
const initials = new Map<string, string>();
function first(c: string) {
  if (!collator) return c;
  if (initials.has(c)) return initials.get(c)!;
  let i = boundaries.length - 1;
  while (i > 0 && collator.compare(c, boundaries[i]) < 0) i--;
  initials.set(c, letters[i]);
  return letters[i];
}
export function searchable(text: string) {
  const short = text
    .replace(/重复/g, "cf")
    .replace(/角色/g, "js")
    .replace(/调整/g, "tz")
    .replace(/重抽/g, "cc")
    .replace(/[\u4e00-\u9fff]/g, first)
    .replace(/[.…，、]/g, "");
  return text + " " + short;
}
const keywords = new Map<string, string>();
export function blockKeywords(id: string) {
  const cached = keywords.get(id);
  if (cached) return cached;
  const value = searchable(
    [
      id,
      BLOCKS[id]?.label,
      BLOCKS[id]?.group,
      aliases[id],
      ...Object.values(BLOCKS[id]?.fields ?? {}).map((f) => f.label),
    ].join(" "),
  );
  keywords.set(id, value);
  return value;
}

/** Ignore damaged ordering preferences without writing back during render. */
export function paletteLayout(raw: Layout): Layout {
  const ids = (v: unknown) =>
    Array.isArray(v)
      ? [...new Set(v.filter((id): id is string => typeof id === "string"))]
      : [];
  const main = ids(raw?.main);
  return {
    main,
    more: ids(raw?.more).filter((id) => !main.includes(id)),
    blocks: Object.fromEntries(
      Object.entries(raw?.blocks ?? {}).map(([g, v]) => [g, ids(v)]),
    ),
  };
}

const key = "nomad:creator:recent-blocks:1";
export function recentBlocks(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(ids)
      ? [
          ...new Set(
            ids.filter(
              (id): id is string =>
                typeof id === "string" && Object.hasOwn(BLOCKS, id),
            ),
          ),
        ].slice(0, 8)
      : [];
  } catch {
    return [];
  }
}
export function rememberBlocks(ids: string[]) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify(
        [...new Set([...ids].reverse().concat(recentBlocks()))].slice(0, 8),
      ),
    );
  } catch {
    /* Optional on devices without storage. */
  }
}
