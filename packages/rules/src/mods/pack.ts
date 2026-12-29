/**
 * A card pack: a file with cards written as data. It is checked here before
 * anything else sees it, and named by its own contents, so two tables with
 * the same name for a pack never mix up two different ones.
 */
import { EVENTS, FACILITY_BY_ID, PATTERN_BY_ID, ROLE_BY_ID } from "../data.ts";
import { checkDesign } from "./design.ts";
import { expertFace, checkLayout } from "./faces.ts";
import { EXPERT_EVENTS } from "./moments.ts";
import { replaceable } from "./originals.ts";
import { inspectMap, MAP_LIMITS } from "../board-map.ts";
import { evenTeams, inspectRules } from "../scenario.ts";
import { BLOCKS, type Block, type FieldDef } from "./blocks.ts";
import {
  MOMENTS,
  PHASE_CHOICES,
  PHASE_LAPS,
  PHASE_TIMES,
  type ModuleDef,
  type ScenarioDef,
} from "./compile.ts";
import { formula, PackError, template, walk, type Ast } from "./formula.ts";
import { checkQuests } from "./quests.ts";
import { checkStatuses } from "./status.ts";
import { checkReactions } from "./reactions.ts";
import { checkCampaign } from "./campaign.ts";
import { checkStrategy } from "./strategy.ts";
import { checkOverrides } from "./overrides.ts";
import { checkArguments, checkComponents } from "./components.ts";
import { declarations, checkTriggers } from "./signals.ts";
import { checkCommands } from "./commands.ts";
import { checkEntities } from "./entities.ts";
import { checkDecks } from "./decks.ts";
import { checkPanel } from "./panel.ts";
import { checkEconomy, economyGoods } from "./economy.ts";
import {
  keyError,
  literalValue,
  variableOps,
  variableFields,
  schemaError,
  writeError,
  safeKey,
} from "./variable-data.ts";
import { sharedSpec, variableError, valueError } from "./variables.ts";
import { FUNCS, LATER, PROPS, VALUES } from "./library.ts";

export const PACK_FORMAT = "nomad-diy/2";
export type CardPack = {
  design?: import("./design.ts").Design;
  campaign?: import("./campaign.ts").CampaignDef;
  format: typeof PACK_FORMAT;
  name: string;
  author?: string;
  note?: string;
  /** Pictures by name, as `data:image/...;base64,` addresses. */
  images: Record<string, string>;
  /** Sounds by name, as `data:audio/...;base64,` addresses. */
  sounds?: Record<string, string>;
  cards: ModuleDef[];
  /** Author-only reusable skills. Removed along with editor marks before play. */
  skillBook?: unknown;
  /** Draft-only growth settings and generated baselines, never part of a game. */
  series?: unknown;
};
/** Something to put right, with where it is. */
export type Problem = { at: string; text: string };

export const LIMITS = {
  bytes: 8 * 1024 * 1024,
  image: 1024 * 1024,
  images: 200,
  sound: 400 * 1024,
  sounds: 20,
  goods: 4,
  pieces: 4,
  phases: 6,
  cards: 40,
  blocks: 3000,
  depth: 24,
};
const NAME = /^[a-z][a-z0-9-]{0,31}$/;
const IMAGE = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
const SOUND =
  /^data:audio\/(mpeg|mp3|ogg|wav|x-wav|wave|webm|mp4|x-m4a|aac)(;codecs=[a-z0-9.]+)?;base64,[A-Za-z0-9+/]+={0,2}$/;
/** What a sound may be called: said in blocks, shown in the journal. */
export const SOUND_NAME = /^[\p{L}\p{N}_-]{1,16}$/u;
/** Parts of a face that may be worded in another way than the rule text. */
const PRINTED = [
  ...["strategy", "tactic", "text", "1", "2", "3", "4", "5", "a", "b"],
  ...["titleA", "titleB", "storyA", "storyB", "sub", "story"],
  ...["o0", "o1", "o2", "o3", "o4", "o5"],
];
const OWN_PICTURE = /^\/assets\/(?!.*\.\.)[A-Za-z0-9/_.-]+$/;
const isRecord = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === "object" && !Array.isArray(v);
/** Names a formula may use because the game sets them, by where it stands. */
const GIVEN = [
  "param",
  "args",
  "eventData",
  "eventSource",
  "eventName",
  "eventActor",
  "eventEffect",
  "commandTarget",
  "commandTargets",
  "commandOwner",
  "commandOwners",
  "commandSite",
  "commandSites",
  "commandKind",
  "commandCard",
  "commandCards",
  "commandHosts",
  "commandTargetHost",
  "commandHost",
  "commandId",
  "entity",
  "entitySite",
  "entityOwner",
  "entityAmount",
  "statusHost",
  "statusSource",
  "statusName",
  "lap",
  "marks",
  "marker",
  "how",
  "guests",
  "stored",
  "markers",
  "cell",
  "company",
  "level",
  "round",
  "count",
  "role",
  "actor",
  "action",
  "cardId",
  "shown",
  "mode",
  "round",
  "owner",
  "host",
  "gang",
  "reward",
  "place",
  "pattern",
  "old",
  "slot",
  "from",
  "to",
  "taker",
  "stacked",
  "above",
  "below",
  "n",
  "free",
  "spent",
  "gained",
  "side",
  "facility",
  "built",
  "red",
  "yellow",
  "blue",
  "wild",
  "wildKinds",
  "rock",
  "ore",
  "iron",
  "prime",
  "cash",
  "score",
];
const COLORS = ["red", "yellow", "blue", "wild"];
const RES = ["rock", "ore", "iron", "prime", "cash", "score"];
export const ROLE_EVENTS = {
  built: "建设了设施",
  placed: "放置了影响力",
  removed: "移除或替换了影响力",
  upgraded: "提升了企业等级",
  triggered: "触发了企业特效",
  "quick-used": "执行了其他快速行动",
  "role-used": "用了一张角色牌",
  "other-built": "别人建设了设施",
  lost: "自己的影响力被移除了",
  covered: "盖放了本回合的角色牌",
} as const;
export { EXPERT_EVENTS };

/** What a special influence may do something about. */
export const PIECE_EVENTS = {
  placed: "放到地图上时",
  moved: "被移动后",
  removed: "被移除后",
} as const;

type Shape = Record<
  string,
  | "text"
  | "long"
  | "num"
  | "flag"
  | "field"
  | "image"
  | "name"
  | "blocks"
  | "effect"
  | "reward"
  | ((v: any, at: string) => void)
>;

/** Reads a pack and lists everything wrong with it; none means it can be used. */
export function inspect(value: unknown): Problem[] {
  const problems: Problem[] = [];
  const say = (at: string, text: string) => {
    if (problems.length < 200) problems.push({ at, text });
  };
  if (!isRecord(value)) return [{ at: "", text: "这不是卡包文件" }];
  const pack = value as unknown as CardPack;
  if (pack.format !== PACK_FORMAT)
    return [{ at: "format", text: `格式应为 ${PACK_FORMAT}` }];
  let blocks = 0;
  const images = isRecord(pack.images) ? pack.images : {};

  const text = (v: unknown, at: string, most: number, must = false) => {
    if (v === undefined && !must) return;
    if (typeof v !== "string") return say(at, "应为文字");
    if (must && !v.trim()) say(at, "还没有填写");
    if (v.length > most) say(at, `最多 ${most} 个字`);
    if (/[\p{Cc}\p{Cf}]/u.test(v.replace(/\n/g, "")))
      say(at, "有看不见的特殊字符");
  };
  const number = (v: unknown, at: string, low: number, high: number) => {
    if (typeof v !== "number" || !Number.isInteger(v) || v < low || v > high)
      say(at, `应为 ${low} 到 ${high} 的整数`);
  };
  const reward = (v: unknown, at: string) => {
    if (!isRecord(v)) return say(at, "应为资源和数量");
    for (const [key, n] of Object.entries(v))
      if (!RES.includes(key)) say(at, `没有「${key}」这种资源`);
      else number(n, `${at}.${key}`, 0, 999);
  };
  const picture = (v: unknown, at: string) => {
    if (typeof v !== "string" || !v) return say(at, "还没有选图片");
    if (!OWN_PICTURE.test(v) && !Object.hasOwn(images, v))
      say(at, `找不到图片「${v}」`);
  };
  const keys = (v: Record<string, any>, at: string, allowed: string[]) => {
    for (const key of Object.keys(v))
      if (!allowed.includes(key)) say(at, `多出了「${key}」`);
  };

  text(pack.name, "name", 32, true);
  text(pack.author, "author", 32);
  text(pack.note, "note", 600);
  if (pack.design !== undefined) checkDesign(pack.design, "design", say, picture);
  keys(pack as any, "", [
    "design",
    "format",
    "name",
    "author",
    "note",
    "images",
    "sounds",
    "cards",
    "campaign",
  ]);
  if (!isRecord(pack.images)) say("images", "应为图片表");
  const pictures = Object.entries(images);
  if (pictures.length > LIMITS.images)
    say("images", `图片最多 ${LIMITS.images} 张`);
  for (const [key, data] of pictures) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(key))
      say(`images.${key}`, "图片名只能用字母、数字、- 和 _");
    if (typeof data !== "string" || data.length > LIMITS.image * 1.4)
      say(`images.${key}`, "图片太大，请压缩到 1 MB 以内");
    else if (!IMAGE.test(data))
      say(`images.${key}`, "只支持 WebP、PNG 和 JPEG 图片");
  }
  const sounds = isRecord(pack.sounds) ? pack.sounds : {};
  if (pack.sounds !== undefined && !isRecord(pack.sounds))
    say("sounds", "应为音效表");
  if (Object.keys(sounds).length > LIMITS.sounds)
    say("sounds", `音效最多 ${LIMITS.sounds} 个`);
  for (const [key, data] of Object.entries(sounds)) {
    if (!SOUND_NAME.test(key))
      say(`sounds.${key}`, "音效名只能用文字、数字、- 和 _，最多 16 个字");
    if (typeof data !== "string" || data.length > LIMITS.sound * 1.4)
      say(`sounds.${key}`, "音效太大，请压缩到 400 KB 以内");
    else if (!SOUND.test(data))
      say(`sounds.${key}`, "只支持 MP3、OGG、WAV、WebM 和 M4A");
  }
  if (!Array.isArray(pack.cards) || !pack.cards.length)
    return [...problems, { at: "cards", text: "卡包里还没有卡" }];
  if (pack.cards.length > LIMITS.cards)
    say("cards", `一个卡包最多 ${LIMITS.cards} 项`);

  // Any card of the pack may use what its scenario brings.
  const goods = pack.cards.flatMap((card) =>
    Array.isArray(card?.scenario?.goods)
      ? card.scenario.goods.flatMap((v) =>
          typeof v?.id === "string" ? [v.id] : [],
        )
      : [],
  );
  pack.cards.forEach((card, i) => {
    if (!card?.economy) return;
    for (const id of economyGoods(card)) {
      if (goods.includes(id))
        say("cards." + i + ".economy", "资源编号重复「" + id + "」");
      goods.push(id);
    }
  });
  const companies = pack.cards.map((card) => card?.company?.id);
  const taken = new Set<string>();
  const swapped = new Set<string>();
  const signals = declarations(pack.cards.slice(0, LIMITS.cards), say);
  const sharedVariables = new Map<string, string>();
  pack.cards
    .slice(0, LIMITS.cards)
    .forEach((card, i) => module(card, `cards.${i}`));
  if (pack.campaign !== undefined) checkCampaign(pack, say);
  return problems;

  function module(def: ModuleDef, base: string) {
    if (!isRecord(def)) return say(base, "这一项不是卡");
    keys(def, base, [
      "id",
      "kind",
      "name",
      "note",
      "image",
      "replaces",
      "roles",
      "facilities",
      "patterns",
      "company",
      "expert",
      "scenario",
      "parts",
      "listen",
      "components",
      "signals",
      "triggers",
      "statuses",
      "reactions",
      "decks",
      "overrides",
      "strategy",
      "commands",
      "entities",
      "panel",
      "economy",
      "zones",
      "pieces",
      "formulas",
    ]);

    if (def.statuses !== undefined) checkStatuses(def, base, say);
    if (def.reactions !== undefined) checkReactions(def, base, say);
    checkDecks(def, base, say, picture);
    checkEntities(def, base, say);
    if (def.overrides !== undefined) checkOverrides(def, base, say);
    if (def.strategy !== undefined) checkStrategy(def, base, say);
    if (def.commands !== undefined) checkCommands(def, base, say);
    checkPanel(def, base, say, picture);
    checkEconomy(def, base, say);
    text(def.name, `${base}.name`, 32, true);
    text(def.note, `${base}.note`, 200);
    if (typeof def.id !== "string" || !NAME.test(def.id))
      say(`${base}.id`, "编号只能用小写字母、数字和 -，以字母开头，最多 32 个");
    else if (taken.has(`#${def.id}`)) say(`${base}.id`, "编号重复了");
    else taken.add(`#${def.id}`);
    if (def.image !== undefined) picture(def.image, `${base}.image`);
    const list = <T>(v: T[] | undefined, at: string): T[] => {
      if (v === undefined) return [];
      if (!Array.isArray(v)) {
        say(at, "应为一组");
        return [];
      }
      if (v.length > 40) say(at, "最多 40 张");
      return v.slice(0, 40).filter((x, i) => {
        if (isRecord(x)) return true;
        say(`${at}.${i}`, "这一项不是卡");
        return false;
      });
    };
    const roles = list(def.roles, `${base}.roles`);
    const facilities = list(def.facilities, `${base}.facilities`);
    const patterns = list(def.patterns, `${base}.patterns`);
    const company = isRecord(def.company) ? def.company : undefined;
    const expert = isRecord(def.expert) ? def.expert : undefined;
    const scenario = isRecord(def.scenario) ? def.scenario : undefined;
    const events = list(
      scenario?.events?.cards,
      `${base}.scenario.events.cards`,
    );
    const awards = list(
      scenario?.awards?.cards,
      `${base}.scenario.awards.cards`,
    );
    list(scenario?.goods, `${base}.scenario.goods`);
    const main = {
      role: roles.length,
      facility: facilities.length,
      pattern: patterns.length,
      company: company ? 1 : 0,
      entrepreneur: expert ? 1 : 0,
      scenario: scenario ? 1 : 0,
    } as Record<string, number>;
    if (!Object.hasOwn(main, def.kind)) say(`${base}.kind`, "没有这种卡");
    else if (!main[def.kind]) say(base, "这张卡还没有内容");

    const cards = new Set<string>();
    for (const [at, item] of [
      ...roles.map((v, i) => [`roles.${i}`, v] as const),
      ...facilities.map((v, i) => [`facilities.${i}`, v] as const),
      ...patterns.map((v, i) => [`patterns.${i}`, v] as const),
      ...(company ? [["company", company] as const] : []),
      ...(expert ? [["expert", expert] as const] : []),
      ...events.map((v, i) => [`scenario.events.cards.${i}`, v] as const),
      ...awards.map((v, i) => [`scenario.awards.cards.${i}`, v] as const),
    ]) {
      const { id } = item as { id: string };
      if (typeof id !== "string" || !NAME.test(id))
        say(`${base}.${at}.id`, "编号只能用小写字母、数字和 -，以字母开头");
      else if (taken.has(id)) say(`${base}.${at}.id`, "编号重复了");
      else {
        taken.add(id);
        cards.add(id);
      }
    }
    const zones = isRecord(def.zones) ? def.zones : {};
    const parts = isRecord(def.parts) ? def.parts : {};
    const formulas = isRecord(def.formulas) ? def.formulas : {};
    const pieces = isRecord(def.pieces) ? def.pieces : {};
    // Names given anywhere in this card, so a typing mistake stands out.
    const names = new Set(GIVEN);
    if (def.listen !== undefined) {
      if (
        !Array.isArray(def.listen) ||
        def.listen.length > 16 ||
        new Set(def.listen).size !== def.listen.length
      )
        say(base + ".listen", "最多监听 16 个不重名事件");
      else
        for (const name of def.listen)
          if (
            typeof name !== "string" ||
            !/^[\p{L}\p{N}_-]{1,24}$/u.test(name) ||
            !Object.hasOwn(parts, name)
          )
            say(base + ".listen", "每个监听事件都需要同名段落");
    }
    const fields = new Set([...RES, "id", "turned", "hidden"]);
    for (const { signal } of signals.values())
      if (Array.isArray(signal.args))
        for (const arg of signal.args)
          if (safeKey(arg?.name)) fields.add(arg.name);
    // Zone schemas are excluded from the block walk below. Include declared
    // object fields for note('武器').耐久 and object items inside loops.
    for (const zone of Object.values(zones)) {
      const v = zone?.variable;
      const schema =
        v?.type === "list" || v?.type === "dict"
          ? v.item
          : v?.type === "object"
            ? v
            : undefined;
      if (schema && typeof schema === "object" && Array.isArray(schema.fields))
        for (const field of schema.fields)
          if (safeKey(field?.name)) fields.add(field.name);
    }
    const gather = (v: unknown, depth = 0) => {
      if (depth > 60) return;
      if (Array.isArray(v)) return v.forEach((x) => gather(x, depth + 1));
      if (!isRecord(v)) {
        if (typeof v === "string" && v.includes("{") && v.length <= 2000)
          for (const m of v.matchAll(/[{,]\s*([\p{L}_$][\p{L}\p{N}_$]*)\s*:/gu))
            fields.add(m[1]);
        return;
      }
      if (v.do === "set" && v.name) names.add(String(v.name));
      if (typeof v.as === "string" && v.as) names.add(v.as).add(`${v.as}No`);
      else if (v.do === "dice") names.add("die");
      else if (v.do === "together") names.add("answers");
      if (v.do === "auction")
        names.add(String(v.winner || "winner")).add(String(v.price || "price"));
      else if (v.do === "repeat") names.add("time").add("timeNo");
      if (v.each !== undefined && !v.as) names.add("x").add("xNo");
      if (v.do === "each" && !v.as) names.add("x").add("xNo");
      Object.values(v).forEach((x) => gather(x, depth + 1));
    };
    gather({ ...def, zones: undefined });
    const used = (ast: Ast, at: string) =>
      walk(ast, (node, known) => {
        if (node[0] === "id") {
          if (
            !known.includes(node[1]) &&
            !names.has(node[1]) &&
            !Object.hasOwn(formulas, node[1]) &&
            !Object.hasOwn(VALUES, node[1])
          )
            say(at, `不认识「${node[1]}」${near(node[1])}`);
        } else if (node[0] === "get") {
          if (
            !Object.hasOwn(PROPS, node[2]) &&
            !fields.has(node[2]) &&
            !["count", "length"].includes(node[2])
          )
            say(at, `没有叫「${node[2]}」的属性${near(node[2], PROPS)}`);
        } else if (node[0] === "call") {
          if (
            !Object.hasOwn(FUNCS, node[1]) &&
            !Object.hasOwn(formulas, node[1])
          )
            say(at, `没有叫「${node[1]}」的算法${near(node[1], FUNCS)}`);
          const [first] = node[2];
          if (first?.[0] === "lit") {
            const name = String(first[1]);
            if (!Object.hasOwn(formulas, node[1])) {
              if (
                node[1] === "stacks" &&
                (!Array.isArray(def.statuses) ||
                  !def.statuses.some((d) => d?.name === name))
              )
                say(at, "本卡未定义状态「" + name + "」");
              if (
                (node[1] === "entityCount" || node[1] === "entityIds") &&
                (!Array.isArray(def.entities) || !def.entities.some((v) => v?.id === name))
              )
                say(at, "本卡未定义实体「" + name + "」");
              if (node[1] === "deckCount" || node[1] === "deckHeld") {
                const deck = Array.isArray(def.decks)
                  ? def.decks.find((d) => d?.id === name)
                  : undefined;
                const card = node[2][1];
                if (!deck) say(at, "本卡未定义牌堆「" + name + "」");
                else if (
                  node[1] === "deckHeld" &&
                  card?.[0] === "lit" &&
                  (!Array.isArray(deck.cards) ||
                    !deck.cards.some((c) => c?.id === card[1]))
                )
                  say(at, "牌堆中没有这张牌");
              }
            }
            if (node[1] === "note" && !Object.hasOwn(zones, name))
              say(at, `没有叫「${name}」的记录`);
            if (
              ["pieces", "piecesLeft"].includes(node[1]) &&
              !Object.hasOwn(formulas, node[1]) &&
              !Object.hasOwn(pieces, name)
            )
              say(at, `没有叫「${name}」的特殊影响力`);
            if (
              node[1] === "goods" &&
              !Object.hasOwn(formulas, "goods") &&
              !goods.includes(name)
            )
              say(at, `卡包中没有编号「${name}」的资源`);
            if (
              node[1] === "card" &&
              !cards.has(name) &&
              !companies.includes(name)
            )
              say(at, `这张卡里没有叫「${name}」的牌，卡包里也没有这家企业`);
          }
        }
      });
    const attempt = (at: string, run: () => void) => {
      try {
        run();
      } catch (error) {
        say(at, error instanceof PackError ? error.message : "看不懂");
      }
    };
    const field = (v: unknown, at: string) => {
      if (v === null || typeof v === "number" || typeof v === "boolean") return;
      if (typeof v !== "string") return say(at, "应为数或式子");
      if (v.trim()) attempt(at, () => used(formula(v), at));
    };
    checkComponents(def, base, fields, field, say);
    checkTriggers(def, base, signals, field, say);
    const words = (v: unknown, at: string, most = 400) => {
      if (typeof v !== "string") return say(at, "应为文字");
      if (v.length > most) say(at, `最多 ${most} 个字`);
      attempt(at, () => {
        for (const part of template(v))
          if (typeof part !== "string") used(part, at);
      });
    };
    const run = (v: unknown, at: string, depth = 0) => {
      if (v === undefined) return;
      if (!Array.isArray(v)) return say(at, "应为一组积木");
      if (depth > LIMITS.depth) return say(at, "积木套得太深");
      v.forEach((block: Block, i) => {
        const here = `${at}.${i}`;
        if (++blocks > LIMITS.blocks) {
          if (blocks === LIMITS.blocks + 1) say(here, "积木太多");
          return;
        }
        if (!isRecord(block) || !Object.hasOwn(BLOCKS, String(block.do)))
          return say(
            here,
            `没有「${isRecord(block) ? block.do : ""}」这种积木`,
          );
        const known = BLOCKS[block.do];
        for (const [key, value] of Object.entries(block)) {
          if (key === "do") continue;
          if (key === "when") field(value, `${here}.when`);
          else if (Object.hasOwn(known.fields, key))
            one(known.fields[key], value, `${here}.${key}`, depth);
          else if (block.do === "choose" && key === "exchange")
            deal(value, `${here}.exchange`, depth);
          else say(here, `「${known.label}」没有「${key}」`);
        }
        for (const [key, need] of Object.entries(known.fields))
          if (
            !need.optional &&
            need.type !== "blocks" &&
            need.type !== "flag" &&
            (block[key] === undefined || block[key] === "")
          )
            say(
              `${here}.${key}`,
              `「${known.label}」还没有填「${need.label}」`,
            );
        if (known.group === "图纸" || block.from === "plans")
          if (!expert) say(here, "图纸只有企业家能用");
        if (
          (block.do === "signal" || block.do === "call") &&
          (typeof block.argument === "boolean" ||
            (typeof block.argument === "number" &&
              !Number.isSafeInteger(block.argument)))
        ) {
          say(here + ".argument", "传入的参数需要整数");
        }
        if (
          block.do === "ruleSwitch" &&
          (!Array.isArray(def.overrides) ||
            !def.overrides.some((v) => v?.flag && v.flag === block.flag))
        )
          say(here + ".flag", "请先在本卡规则覆盖中设置这个开关");
        if (
          block.do === "gearEntity" &&
          block.mode !== "off" &&
          (!Array.isArray(def.entities) ||
            !def.entities.some((d) =>
              Array.isArray(d?.tactics?.gear) &&
              d.tactics.gear.some((g) => g?.name === block.gear),
            ))
        )
          say(here + ".gear", "请先在本卡实体战术中定义装备");
        if (!block.name) return;
        if (
          (block.do === "addStatus" || block.do === "dispelStatus") &&
          (!Array.isArray(def.statuses) ||
            !def.statuses.some((v) => v?.name === block.name))
        )
          say(here + ".name", "本卡未定义这个状态");
        if (
          block.do === "signal" &&
          (typeof block.name !== "string" ||
            !/^[\p{L}\p{N}_-]{1,24}$/u.test(block.name))
        )
          say(
            here + ".name",
            "事件名需要 1 到 24 个文字、数字、下划线或短横线",
          );
        if (block.do === "signal") {
          const event = signals.get(block.name);
          if (event?.signal.private && event.card !== def)
            say(here + ".name", "不能发送其他卡的私有事件");
          if (!event && block.payload !== undefined && block.payload !== "")
            say(here + ".payload", "请先声明这个事件的参数");
          if (event)
            attempt(here + ".payload", () =>
              checkArguments(event.signal.args, block.payload, here + ".payload", say),
            );
        }
        if (block.do === "invoke") {
          const component = def.components?.[block.name];
          if (!component || !Object.hasOwn(def.components ?? {}, block.name))
            say(here + ".name", "找不到这个逻辑组件");
          else {
            if (block.as && (!component.output || !safeKey(block.as) ||
                !/^[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*$/.test(block.as)))
              say(here + ".as", "组件需要输出，且结果名称应为可用的式子名称");
            attempt(here + ".args", () =>
              checkArguments(component.args, block.args, here + ".args", say),
            );
          }
        }
        if (block.do === "call" && !Object.hasOwn(parts, String(block.name)))
          say(`${here}.name`, `没有叫「${block.name}」的一段`);
        const zone = zones[String(block.name)];
        if (block.do === "note" && zone?.variable)
          say(here, "请用「改变变量」修改变量");
        if (block.do === "variable") {
          const v = zone?.variable;
          if (!v)
            return say(here + ".name", "没有叫「" + block.name + "」的变量");
          if (v.scope === "table" && block.who)
            say(here + ".who", "全桌共用的变量不用选玩家");
          if (schemaError(v)) return;
          if (!variableOps(v).includes(block.op))
            say(
              here + ".op",
              v.type === "bool" ? "开关不能增减" : "请按变量类型选择操作",
            );
          let literalKey: unknown;
          if (block.op === "put" || block.op === "remove") {
            if (block.key == null || String(block.key).trim() === "")
              say(here + ".key", "请填下标或键名");
            else
              attempt(here + ".key", () => {
                literalKey =
                  typeof block.key === "string"
                    ? literalValue(formula(block.key))
                    : block.key;
                if (literalKey === undefined) return;
                const error = keyError(v, literalKey);
                if (error) say(here + ".key", error);
              });
          } else if (block.key !== undefined)
            say(here + ".key", "此操作不需要下标或键名");
          if (block.op !== "reset" && block.op !== "remove") {
            if (
              block.to === undefined ||
              block.to === null ||
              String(block.to).trim() === ""
            )
              say(here + ".to", "还没有填写变量的值");
            else
              attempt(here + ".to", () => {
                const literal =
                  typeof block.to === "string"
                    ? literalValue(formula(block.to))
                    : block.to;
                if (literal === undefined) return;
                const error =
                  block.op === "set"
                    ? valueError(v, literal)
                    : writeError(v, block.op, literal, literalKey);
                if (error) say(here + ".to", error);
              });
          }
        }
        if (block.do === "note" && !Object.hasOwn(zones, String(block.name)))
          say(`${here}.name`, `没有叫「${block.name}」的记录`);
      });
    };
    const deal = (v: unknown, at: string, depth: number) => {
      if (!isRecord(v)) return say(at, "成批兑换没有写完");
      keys(v, at, ["label", "unit", "count", "rates", "replaces", "body"]);
      words(v.label, `${at}.label`);
      words(v.unit, `${at}.unit`);
      field(v.count, `${at}.count`);
      costs(v.rates, `${at}.rates`);
      run(v.body, `${at}.body`, depth + 1);
      if (
        v.replaces !== undefined &&
        (!Array.isArray(v.replaces) ||
          v.replaces.some((x: unknown) => typeof x !== "string"))
      )
        say(`${at}.replaces`, "应为一组选项编号");
    };
    const costs = (v: unknown, at: string) => {
      if (typeof v === "string") return field(v, at);
      if (!isRecord(v)) return say(at, "应为资源和数量");
      for (const [key, n] of Object.entries(v))
        if (!RES.includes(key)) say(at, `没有「${key}」这种资源`);
        else field(n, `${at}.${key}`);
    };
    const choices = (v: unknown, at: string, depth: number) => {
      if (!Array.isArray(v) || !v.length) return say(at, "还没有选项");
      if (depth > LIMITS.depth) return say(at, "积木套得太深");
      v.forEach((c, i) => {
        const here = `${at}.${i}`;
        if (++blocks > LIMITS.blocks) return;
        if (!isRecord(c)) return say(here, "这个选项没有写完");
        keys(c, here, [
          "id",
          "label",
          "when",
          "each",
          "as",
          "image",
          "target",
          "idle",
          "then",
          "options",
        ]);
        if (c.id !== undefined) words(c.id, `${here}.id`, 200);
        if (c.label !== undefined) words(c.label, `${here}.label`);
        if (!c.options && !c.label) say(`${here}.label`, "选项还没有写文字");
        for (const key of ["when", "each", "image", "target"])
          if (c[key] !== undefined) field(c[key], `${here}.${key}`);
        if (c.options) choices(c.options, `${here}.options`, depth + 1);
        run(c.then, `${here}.then`, depth + 1);
      });
    };
    const answers = (v: unknown, at: string) => {
      if (!Array.isArray(v) || !v.length) return say(at, "还没有选项");
      v.forEach((c, i) => {
        const here = `${at}.${i}`;
        if (!isRecord(c)) return say(here, "选项写得不对");
        keys(c, here, ["label", "when", "each", "as", "image", "value"]);
        if (c.label) words(c.label, `${here}.label`);
        else say(`${here}.label`, "选项还没有写文字");
        for (const key of ["when", "each", "image", "value"])
          if (c[key] !== undefined) field(c[key], `${here}.${key}`);
      });
    };
    const one = (def: FieldDef, v: unknown, at: string, depth: number) => {
      if (v === undefined || (v === "" && def.optional)) return;
      switch (def.type) {
        case "blocks":
          return run(v, at, depth + 1);
        case "choices":
          return choices(v, at, depth + 1);
        case "answers":
          return answers(v, at);
        case "sound":
          if (typeof v !== "string" || !Object.hasOwn(sounds, v))
            say(at, `没有叫「${v}」的音效`);
          return;
        case "coin":
          if (RES.includes(String(v)) && v !== "score") return;
          if (!goods.includes(v as string)) say(at, "没有这种资源");
          return;
        case "piece":
          if (!Object.hasOwn(pieces, String(v)))
            say(
              at,
              v === "" ? "还没有选特殊影响力" : `没有叫「${v}」的特殊影响力`,
            );
          return;
        case "good":
          if (!goods.includes(v as string)) say(at, "卡包中没有这种自定资源");
          return;
        case "text":
          return words(v, at);
        case "res":
          return costs(v, at);
        case "flag":
          if (typeof v !== "boolean") say(at, "应为是或否");
          return;
        case "name":
          if (typeof v !== "string" || v.length > 24) say(at, "名字不对");
          return;
        case "enum":
          if (def.options!.some(([id]) => id === v)) return;
          // A formula that names one player is as good as a fixed choice.
          if (def.label === "谁的影响力") return field(v, at);
          return say(at, "没有这个选项");
        default:
          return field(v, at);
      }
    };
    const effect = (v: unknown, at: string) =>
      v === "original"
        ? def.replaces
          ? undefined
          : say(at, "只有替换原卡时才能沿用原效果")
        : run(v, at);
    const shape = (v: Record<string, any>, at: string, plan: Shape) => {
      keys(v, at, Object.keys(plan));
      for (const [key, kind] of Object.entries(plan)) {
        const x = v[key];
        const here = `${at}.${key}`;
        if (x === undefined) continue;
        if (typeof kind === "function") kind(x, here);
        else if (kind === "text") text(x, here, 32);
        else if (kind === "long") text(x, here, 600);
        else if (kind === "num") number(x, here, -99, 999);
        else if (kind === "flag") {
          if (typeof x !== "boolean") say(here, "应为是或否");
        } else if (kind === "field") field(x, here);
        else if (kind === "image") picture(x, here);
        else if (kind === "blocks") run(x, here);
        else if (kind === "effect") effect(x, here);
        else if (kind === "reward") reward(x, here);
      }
    };
    /** How a card is drawn; it changes nothing in play. */
    const style = (v: any, at: string) => {
      if (!isRecord(v)) return say(at, "牌面样式写得不对");
      shape(v, at, {
        design: (x, h) => checkDesign(x, h, say, picture),
        layout: (x, h) => checkLayout(x, h, say, picture),
        layoutA: (x, h) => checkLayout(x, h, say, picture),
        layoutB: (x, h) => checkLayout(x, h, say, picture),
        art: "image",
        figure: (x, h) => {
          if (!/^[a-z-]{1,24}$/.test(String(x))) say(h, "没有这个剪影");
        },
        tint: (x, h) => {
          if (!/^#[0-9a-f]{6}$/.test(String(x))) say(h, "颜色写得不对");
        },
        ink: (x, h) => {
          if (!/^#[0-9a-f]{6}$/.test(String(x))) say(h, "颜色写得不对");
        },
        fit: (x, h) => {
          if (!isRecord(x)) return say(h, "图片位置写得不对");
          const share = (low: number, high: number) => (n: any, at: string) => {
            if (typeof n !== "number" || !(n >= low && n <= high))
              say(at, `应为 ${low} 到 ${high} 的数`);
          };
          shape(x, h, {
            x: share(-8, 8),
            y: share(-8, 8),
            zoom: share(0.3, 4),
            flip: "flag",
          });
        },
        sub: (x, h) => text(x, h, 60),
        story: (x, h) => text(x, h, 200),
        scene: (x, h) => {
          if (!/^(dossier|desk|view-[a-z]{1,16})$/.test(String(x)))
            picture(x, h);
        },
        place: (x, h) => {
          if (!isRecord(x)) return say(h, "牌面上的位置写得不对");
          const spot = (last: number) => (v: any, at: string) => {
            const most = [1200, 1700, last];
            if (
              !Array.isArray(v) ||
              v.length !== 3 ||
              v.some(
                (n, i) => typeof n !== "number" || !(n >= 0 && n <= most[i]),
              )
            )
              say(at, `应为 3 个数：左、上、大小，牌面宽 1200、高 1700`);
          };
          const side = (v: any, at: string) => {
            if (!isRecord(v)) return say(at, "牌面上的位置写得不对");
            shape(v, at, {
              head: spot(700),
              story: spot(1200),
              paper: (n, at) => number(n, at, 400, 1300),
            });
          };
          shape(x, h, { A: side, B: side });
        },
        order: (x, h) => {
          if (!isRecord(x)) return say(h, "技能的顺序写得不对");
          const list = (v: any, at: string) => {
            if (
              !Array.isArray(v) ||
              v.length > 40 ||
              v.some((k) => typeof k !== "string" || k.length > 60)
            )
              say(at, "应为一组技能");
          };
          shape(x, h, { A: list, B: list, own: list });
        },
        badge: (x, h) => text(x, h, 3),
        mark: (x, h) => text(x, h, 16),
        align: (x, h) => {
          if (x !== "left" && x !== "center") say(h, "文字只能靠左或居中");
        },
        plain: "flag",
        print: (x, h) => {
          if (!isRecord(x)) return say(h, "牌面文字写得不对");
          for (const [key, words] of Object.entries(x))
            if (!PRINTED.includes(key)) say(h, `牌面上没有「${key}」`);
            else if (typeof words === "string") {
              // The marks for sizes and colours do not count as words.
              const seen = words.replace(/<\/?[a-z]+(?: +[#\w]+)?>|\*\*/g, "");
              text(seen, `${h}.${key}`, 400);
              text(words, `${h}.${key}`, 4000);
            } else text(words, `${h}.${key}`, 400);
        },
      });
    };
    const face = (v: any, at: string) => {
      text(v.name, `${at}.name`, 24, true);
      picture(v.image, `${at}.image`);
    };
    const group =
      (allowed: readonly string[], what: string) => (v: any, at: string) => {
        if (!isRecord(v)) return say(at, "应为一组效果");
        for (const [key, value] of Object.entries(v))
          if (!allowed.includes(key)) say(at, `没有「${key}」这个${what}`);
          else effect(value, `${at}.${key}`);
      };
    const names_ = (v: any, at: string) => {
      if (!Array.isArray(v)) return say(at, "应为一组");
      for (const name of v)
        if (!cards.has(name) && !Object.hasOwn(ROLE_BY_ID, name))
          say(at, `这张卡里没有叫「${name}」的牌`);
    };

    roles.forEach((r, i) => {
      const at = `${base}.roles.${i}`;
      face(r, at);
      text(r.strategyText, `${at}.strategyText`, 300, true);
      text(r.tacticText, `${at}.tacticText`, 300, true);
      for (const side of ["strategy", "tactic"] as const)
        if (r[side] === undefined) say(`${at}.${side}`, "还没有写效果");
      shape(r, at, {
        id: () => {},
        name: "text",
        image: "image",
        face: style,
        strategyText: "long",
        tacticText: "long",
        skills: (v, here) => {
          if (!Array.isArray(v) || v.length !== 2) say(here, "应为两个技能名");
          else v.forEach((x, n) => text(x, `${here}.${n}`, 16, true));
        },
        strategy: "effect",
        tactic: "effect",
        canStrategy: "field",
        canTactic: "field",
        details: names_,
        extra: "flag",
        dice: (v, here) => {
          if (
            !isRecord(v) ||
            typeof v.text !== "string" ||
            !["strategy", "tactic"].includes(v.side)
          )
            say(here, "骰子的写法不对");
        },
        lasting: (v, here) => {
          if (!isRecord(v)) return say(here, "留场的写法不对");
          shape(v, here, {
            status: (x, a) => words(x, a),
            cap: "num",
            discardAtZero: "flag",
            paysBasics: "num",
            dual: "flag",
            cleanup: "blocks",
            cleanupText: "text",
            on: group(Object.keys(ROLE_EVENTS), "时机"),
            cityMove: (x, a) => {
              if (
                !isRecord(x) ||
                typeof x.oreDiscount !== "number" ||
                typeof x.placeRoad !== "boolean"
              )
                say(a, "移动城市的修正写得不对");
            },
          });
        },
      });
    });
    facilities.forEach((f, i) => {
      const at = `${base}.facilities.${i}`;
      face(f, at);
      if (!COLORS.includes(f.color)) say(`${at}.color`, "没有这种颜色");
      for (const [key, low, high] of [
        ["cashCost", 0, 99],
        ["points", -5, 20],
        ["copies", f.special ? 0 : 1, 8],
      ] as const)
        number(f[key], `${at}.${key}`, low, high);
      if (f.cost === undefined) say(`${at}.cost`, "还没有写造价");
      shape(f, at, {
        id: () => {},
        name: "text",
        image: "image",
        face: style,
        color: () => {},
        cost: "reward",
        cashCost: "num",
        points: "num",
        copies: "num",
        unique: "flag",
        special: "flag",
        text: "long",
        note: "long",
        entry: "effect",
        price: costs,
        used: "blocks",
      });
    });
    patterns.forEach((p, i) => {
      const at = `${base}.patterns.${i}`;
      face(p, at);
      text(p.description, `${at}.description`, 300, true);
      if (p.level !== 1 && p.level !== 2) say(`${at}.level`, "等级是 1 或 2");
      number(p.score, `${at}.score`, 0, 30);
      if (
        !Array.isArray(p.shape) ||
        !p.shape.length ||
        p.shape.length > 9 ||
        p.shape.some(
          (v) =>
            !Array.isArray(v) ||
            v.length !== 3 ||
            !Number.isInteger(v[0]) ||
            !Number.isInteger(v[1]) ||
            v[0] < 0 ||
            v[1] < 0 ||
            v[0] > 3 ||
            v[1] > 3 ||
            !String(v[2])
              .split("|")
              .every((c) => COLORS.includes(c)),
        ) ||
        new Set(p.shape.map((v) => `${v[0]}:${v[1]}`)).size !== p.shape.length
      )
        say(`${at}.shape`, "图形要在 4×4 以内，至少 1 格，最多 9 格");
      shape(p, at, {
        id: () => {},
        name: "text",
        image: "image",
        face: style,
        level: () => {},
        score: "num",
        shape: () => {},
        description: "long",
        cost: "reward",
        special: "effect",
        specialText: (v, a) => words(v, a),
        declaredText: (v, a) => words(v, a),
        afterCityMove: "blocks",
        declared: "blocks",
        keepsRoles: "flag",
      });
    });
    if (company) {
      const at = `${base}.company`;
      face(company, at);
      text(company.text, `${at}.text`, 600, true);
      const levels = ["1", "2", "3", "4", "5"];
      shape(company, at, {
        id: () => {},
        name: "text",
        image: "image",
        face: style,
        text: "long",
        limit: "field",
        effects: group(levels, "等级"),
        rewards: group(levels, "等级"),
        decks: (v, here) => {
          if (!isRecord(v)) return say(here, "奖励牌堆写得不对");
          for (const [level, deck] of Object.entries(v)) {
            if (!levels.includes(level) || !isRecord(deck)) {
              say(here, "奖励牌堆写得不对");
              continue;
            }
            text(deck.label, `${here}.${level}.label`, 24, true);
            if (!deck.roles?.length)
              say(`${here}.${level}.roles`, "牌堆里还没有牌");
            names_(deck.roles ?? [], `${here}.${level}.roles`);
          }
        },
      });
      for (const level of levels)
        if (company.rewards?.[level]?.length && company.decks?.[level])
          say(`${at}.rewards.${level}`, "这一级已经有奖励牌堆了");
    } else if (def.company !== undefined)
      say(`${base}.company`, "企业写得不对");
    if (expert) checkExpert(expert, `${base}.expert`);
    else if (def.expert !== undefined) say(`${base}.expert`, "企业家写得不对");
    if (scenario) checkScenario(scenario, `${base}.scenario`);
    else if (def.scenario !== undefined)
      say(`${base}.scenario`, "剧本写得不对");

    for (const [name, list] of Object.entries(parts)) {
      if (!/^[^.\s]{1,24}$/.test(name))
        say(`${base}.parts`, `「${name}」不能当名字`);
      run(list, `${base}.parts.${name}`);
    }
    for (const [name, text] of Object.entries(formulas)) {
      const at = `${base}.formulas.${name}`;
      if (!/^[\p{L}_][\p{L}\p{N}_]{0,23}$/u.test(name))
        say(at, "名字只能用文字和数字");
      else if (
        !LATER.has(name) &&
        (Object.hasOwn(VALUES, name) || Object.hasOwn(FUNCS, name))
      )
        say(at, "和游戏自带的名字重复了");
      field(text, at);
    }
    if (def.pieces !== undefined && !isRecord(def.pieces))
      say(`${base}.pieces`, "写得不对");
    if (Object.keys(pieces).length > LIMITS.pieces)
      say(`${base}.pieces`, `特殊影响力最多 ${LIMITS.pieces} 种`);
    for (const [name, v] of Object.entries(pieces)) {
      const at = `${base}.pieces.${name}`;
      if (!NAME.test(name)) say(at, "编号只能用小写字母、数字和 -，以字母开头");
      if (!isRecord(v)) {
        say(at, "特殊影响力写得不对");
        continue;
      }
      text(v.label, `${at}.label`, 8, true);
      number(v.cap, `${at}.cap`, 1, 12);
      if (v.color === undefined) say(`${at}.color`, "还没有选颜色");
      shape(v, at, {
        label: () => {},
        note: (x, h) => text(x, h, 200),
        color: (x, h) => {
          if (!/^#[0-9a-f]{6}$/i.test(String(x))) say(h, "颜色写得不对");
        },
        sign: (x, h) => {
          if (typeof x !== "string" || !/^[\p{L}\p{N}]$/u.test(x))
            say(h, "棋子上只能写一个字");
        },
        cap: () => {},
        marker: "flag",
        neutral: "flag",
        weight: (x, h) => number(x, h, 0, 9),
        offered: "field",
        only: "field",
        free: "field",
        safe: "field",
        fixed: "field",
        regionBonus: "field",
        regionPoints: "field",
        on: group(Object.keys(PIECE_EVENTS), "时机"),
      });
      if (v.neutral)
        for (const [key, what] of [
          ["marker", "用掉玩家标记"],
          ["offered", "平时放置时可以选它"],
          ["only", "平时放置时只能用它"],
          ["free", "采集免路费"],
          ["regionBonus", "区块加成"],
          ["regionPoints", "区块加分"],
        ] as const)
          if (v[key]) say(`${at}.${key}`, `不属于任何人的棋子不能「${what}」`);
      if (v.only && !v.offered)
        say(`${at}.only`, "先写上平时放置时什么情况下可以选它");
    }
    for (const [name, zone] of Object.entries(zones)) {
      const at = `${base}.zones.${name}`;
      if (!/^[^.\s'"]{1,24}$/.test(name) || name === "__proto__")
        say(at, "名字里不能有空格、点和引号");
      if (!isRecord(zone)) {
        say(at, "记录写得不对");
        continue;
      }
      keys(zone, at, [
        "label",
        "start",
        "see",
        "markers",
        "facilities",
        "round",
        "note",
        "variable",
      ]);
      if (zone.variable !== undefined) {
        if (!safeKey(name))
          say(at, "变量编号只能用文字、数字、下划线和短横线，不能用保留字");
        if (isRecord(zone.variable))
          keys(zone.variable, at + ".variable", [
            "type",
            "scope",
            "life",
            "shared",
            "countdown",
            "meter",
            ...variableFields(zone.variable.type),
          ]);
        const error = variableError(zone);
        if (error) say(at, error);
        else if (zone.variable?.shared) {
          const spec = sharedSpec(zone)!;
          if (sharedVariables.has(name) && sharedVariables.get(name) !== spec)
            say(
              at,
              "同名跨卡变量的结构、类型、作用域、范围、初值、保留方式、倒计时和进度条设置需要一致",
            );
          else sharedVariables.set(name, spec);
        }
      }
      text(zone.label, `${at}.label`, 16);
      text(zone.note, `${at}.note`, 120);
      if (JSON.stringify(zone.start ?? 0).length > 2000)
        say(at, "开始时放的东西太多");
    }

    if (def.replaces !== undefined) {
      const at = `${base}.replaces`;
      const found = replaceable(def.kind, def.replaces);
      if (!found) say(at, "这张官方卡不能替换");
      else if (swapped.has(def.replaces)) say(at, "同一张官方卡替换了两次");
      swapped.add(def.replaces);
      if (
        def.kind === "role" ||
        def.kind === "facility" ||
        def.kind === "pattern"
      )
        // Cards dealt by its effects, as 流形, come along.
        if (main[def.kind] - roles.filter((r) => r?.extra).length !== 1)
          say(at, "替换原卡时只能做一张");
      if (found && def.kind === "pattern")
        if (
          patterns[0] &&
          patterns[0].level !== PATTERN_BY_ID[def.replaces].level
        )
          say(at, "等级要和原来的样式一样");
      if (found)
        for (const [where, original] of inherited(def))
          if (found.fixed?.includes(original))
            say(`${base}.${where}`, "这部分写死在原卡上，要自己拼一遍");
    }

    function checkScenario(e: ScenarioDef, at: string) {
      const kinds = ["roles", "facilities", "patterns", "company", "expert"];
      if (def.kind !== "scenario" || kinds.some((key) => key in def))
        say(at, "剧本要单独做成一项，卡放在卡包的其他项里");
      const each = (most: number, run: (v: any, at: string) => void) =>
        ((v: any, here: string) => {
          if (!Array.isArray(v)) return say(here, "应为一组");
          if (v.length > most) say(here, `最多 ${most} 项`);
          v.slice(0, most).forEach((x, i) =>
            isRecord(x)
              ? run(x, `${here}.${i}`)
              : say(`${here}.${i}`, "这一项写得不对"),
          );
        }) satisfies Shape[string];
      const among =
        (allowed: readonly string[], what: string) =>
        (v: any, here: string) => {
          if (!allowed.includes(v)) say(here, `没有这种${what}`);
        };
      const between = (low: number, high: number) => (v: any, here: string) =>
        number(v, here, low, high);
      const must = (v: any, here: string, keys: string[]) => {
        for (const key of keys)
          if (v[key] === undefined || v[key] === "")
            say(`${here}.${key}`, "还没有填写");
      };
      const unique = (v: any, key: string, here: string) => {
        if (!Array.isArray(v)) return;
        const all = v.map((x) => x?.[key]);
        all.forEach((x, i) => {
          if (all.indexOf(x) < i) say(`${here}.${i}.${key}`, "重复了");
        });
      };
      const stock = (v: any, here: string) => {
        if (!isRecord(v)) return say(here, "应为资源和数量");
        for (const [key, n] of Object.entries(v))
          if (!goods.includes(key)) say(here, `没有「${key}」这种资源`);
          else number(n, `${here}.${key}`, 0, 20);
      };
      shape(e, at, {
        quests: (v, here) => checkQuests(v, here, parts, field, say),
        teams: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          must(v, here, ["count"]);
          shape(v, here, {
            count: between(1, 3),
            names: (x, h) => {
              if (!Array.isArray(x) || x.length > 3)
                return say(h, "应为一组队名");
              x.forEach((name, i) => text(name, `${h}.${i}`, 8));
            },
            score: among(["sum", "lowest"], "算法"),
            goal: (x, h) => {
              if (!isRecord(x)) return say(h, "写得不对");
              must(x, h, ["when", "text"]);
              shape(x, h, { when: "field", text: "long" });
            },
            roads: "flag",
            safe: "flag",
            regions: "flag",
          });
          if (v.count === 1 && !v.goal)
            say(`${here}.goal`, "全员合作要写一个共同目标");
          if (v.count !== 1 && v.goal)
            say(`${here}.goal`, "分队对抗时没有共同目标");
          if (v.count > 1 && Array.isArray(e.maps))
            if (
              !e.maps.some(
                (m) =>
                  Array.isArray(m?.seats) &&
                  m.seats.some((n) => evenTeams(n, v.count)),
              )
            )
              say(`${here}.count`, `地图的人数都没法平分成 ${v.count} 队`);
          if (v.count === 3 && !e.maps)
            say(`${here}.count`, "分 3 队要有 6 人用的自制地图");
        },
        goods: (list_, spot) => {
          unique(list_, "id", spot);
          unique(list_, "name", spot);
          each(LIMITS.goods, (v, here) => {
            must(v, here, ["id", "name"]);
            if (
              !NAME.test(String(v.id)) ||
              RES.includes(v.id) ||
              v.id === "constructor"
            )
              say(
                `${here}.id`,
                "编号用小写字母、数字和 -，以字母开头，不能和原有的资源重复",
              );
            shape(v, here, {
              id: () => {},
              name: (x, h) => text(x, h, 6),
              color: (x, h) => {
                if (!/^#[0-9a-f]{6}$/i.test(String(x))) say(h, "颜色写得不对");
              },
              image: "image",
              icon: (x, h) => {
                if (
                  typeof x !== "string" ||
                  x.length > 8 ||
                  Array.from(x).length > 2 ||
                  !x.trim() ||
                  /[\p{Cc}\p{Cf}]/u.test(x)
                )
                  say(h, "图标用一到两个可见字符");
              },
              start: between(0, 99),
              max: between(1, 999),
              rate: between(0, 99),
            });
          })(list_, spot);
        },
        rules: (v, here) => {
          for (const p of inspectRules(v))
            say([here, p.at].filter(Boolean).join("."), p.text);
        },
        harvest: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          must(v, here, ["times", "text"]);
          shape(v, here, { times: "field", text: "long" });
        },
        phases: (list_, spot) => {
          unique(list_, "name", spot);
          const part = (x: unknown, where: string) => {
            if (typeof x !== "string" || !Object.hasOwn(parts, x))
              say(where, "请选择本剧本的段落");
          };
          each(LIMITS.phases, (v, here) => {
            must(v, here, ["name", "at", "how", "text"]);
            shape(v, here, {
              name: (x, h) => text(x, h, 10),
              note: (x, h) => text(x, h, 20),
              at: among(Object.keys(PHASE_TIMES), "时机"),
              when: "field",
              how: among(["turns", "once", "together"], "做法"),
              enter: part,
              exit: part,
              until: "field",
              commands: "flag",
              choices: (items, at) => {
                unique(items, "label", at);
                each(PHASE_CHOICES, (choice, path) => {
                  must(choice, path, ["label", "part"]);
                  shape(choice, path, { label: "text", part, when: "field" });
                })(items, at);
              },
              laps: between(1, PHASE_LAPS),
              pass: "flag",
              join: "field",
              text: "long",
              do: "blocks",
            });
          })(list_, spot);
        },
        moments: each(20, (v, here) => {
          must(v, here, ["name", "at", "text"]);
          shape(v, here, {
            name: "text",
            at: among(Object.keys(MOMENTS), "时机"),
            once: "flag",
            when: "field",
            text: "long",
            do: "blocks",
          });
        }),
        actions: (list_, spot) => {
          unique(list_, "id", spot);
          each(12, (v, here) => {
            must(v, here, ["id", "label", "timing", "text"]);
            if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(String(v.id)))
              say(`${here}.id`, "编号只能用小写字母、数字和 -");
            shape(v, here, {
              id: () => {},
              label: (x, h) => words(x, h, 80),
              timing: among(["main", "quick", "free"], "行动"),
              when: "field",
              limit: between(1, 20),
              per: among(["turn", "round", "game"], "次数算法"),
              text: "long",
              do: "blocks",
            });
          })(list_, spot);
        },
        scores: (list_, spot) => {
          unique(list_, "name", spot);
          each(12, (v, here) => {
            must(v, here, ["name", "points", "text"]);
            shape(v, here, {
              name: "text",
              points: "field",
              when: "field",
              text: "long",
            });
          })(list_, spot);
        },
        end: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          must(v, here, ["when", "text"]);
          shape(v, here, { when: "field", text: "long" });
        },
        events: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          must(v, here, ["cards"]);
          shape(v, here, {
            only: "flag",
            cards: each(40, (card, spot) => {
              must(card, spot, ["name", "tier", "resource", "amount"]);
              if (!card.options?.length)
                say(`${spot}.options`, "至少要有一个选项");
              shape(card, spot, {
                id: () => {},
                name: "text",
                tier: among(["green", "yellow", "red"], "颜色"),
                resource: among(["rock", "ore", "iron", "prime"], "资源"),
                amount: between(1, 5),
                copies: between(1, 8),
                fourOnly: "flag",
                goods: stock,
                image: "image",
                face: style,
                options: each(6, (o, h) => {
                  text(o.label, `${h}.label`, 60, true);
                  shape(o, h, {
                    label: () => {},
                    when: "field",
                    cost: "reward",
                    gain: "reward",
                    do: "blocks",
                  });
                }),
              });
            }),
          });
        },
        awards: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          must(v, here, ["cards"]);
          shape(v, here, {
            only: "flag",
            cards: each(12, (card, spot) => {
              must(card, spot, ["name", "text"]);
              shape(card, spot, {
                id: () => {},
                name: "text",
                text: "long",
                image: "image",
                face: style,
                take: "blocks",
                cleanup: "blocks",
                use: (x, h) => {
                  if (!isRecord(x)) return say(h, "写得不对");
                  must(x, h, ["label"]);
                  shape(x, h, { label: "text", when: "field", do: "blocks" });
                },
                points: "field",
              });
            }),
          });
        },
        maps: (v, here) => {
          if (!Array.isArray(v)) return say(here, "应为一组");
          if (v.length > MAP_LIMITS.maps)
            say(here, `最多 ${MAP_LIMITS.maps} 张地图`);
          const seats = new Set<unknown>();
          v.slice(0, MAP_LIMITS.maps).forEach((map, i) => {
            const spot = `${here}.${i}`;
            inspectMap(map, (p, words_) =>
              say([spot, p].filter(Boolean).join("."), words_),
            );
            if (!isRecord(map)) return;
            text(map.name, `${spot}.name`, 16);
            if (map.image !== undefined) picture(map.image, `${spot}.image`);
            if (Array.isArray(map.props))
              map.props.slice(0, MAP_LIMITS.props).forEach((p, n) => {
                if (isRecord(p) && typeof p.image === "string")
                  picture(p.image, `${spot}.props.${n}.image`);
              });
            if (Array.isArray(map.seats))
              for (const n of map.seats) {
                if (seats.has(n))
                  say(`${spot}.seats`, `${n} 人局已经有一张地图了`);
                seats.add(n);
              }
            if (!Array.isArray(map.nodes)) return;
            const own = isRecord(e.events) ? e.events : undefined;
            for (const [tier, name] of [
              ["green", "绿色"],
              ["yellow", "黄色"],
              ["red", "红色"],
            ]) {
              const places = map.nodes.filter((n) => n?.tier === tier).length;
              // The printed events come in twice when only five or six play.
              const twice =
                Array.isArray(map.seats) &&
                map.seats.every((n) => Number(n) > 4);
              const cards =
                (own?.only
                  ? 0
                  : EVENTS.filter((c) => c.tier === tier).length *
                    (twice ? 2 : 1)) +
                events
                  .filter((c) => c.tier === tier)
                  .reduce((n, c) => n + (Number(c.copies ?? 1) || 0), 0);
              if (cards < places)
                say(
                  `${spot}.nodes`,
                  `${name}资源点有 ${places} 个，探索事件只有 ${cards} 张，少放几个点或多写几张事件`,
                );
            }
          });
        },
      });
      if (!Object.values(e).some((v) => v !== undefined))
        say(at, "剧本还没有内容");
    }
    function checkExpert(e: NonNullable<ModuleDef["expert"]>, at: string) {
      face(e, at);
      const expertImage = (v: any, here: string) => {
        picture(v, here);
        if (typeof v === "string" && OWN_PICTURE.test(v) && !expertFace(v))
          say(here, "企业家要用自己上传的图，或官方企业家的图");
      };
      expertImage(e.image, `${at}.image`);
      if (!Array.isArray(e.dilemmas) || e.dilemmas.length !== 4)
        say(`${at}.dilemmas`, "应有 4 张抉择牌");
      const whenDo = (v: any, here: string) => {
        if (!isRecord(v)) return say(here, "写得不对");
        shape(v, here, { when: "field", do: "blocks" });
      };
      shape(e, at, {
        id: () => {},
        name: "text",
        image: "image",
        avatar: "image",
        bust: "image",
        face: style,
        dilemmas: (v, here) => {
          if (Array.isArray(v))
            v.forEach((d, i) => {
              if (!isRecord(d)) return say(`${here}.${i}`, "抉择写得不对");
              shape(d, `${here}.${i}`, {
                image: expertImage,
                back: expertImage,
                face: style,
                a: "long",
                b: "long",
                marked: (m, a) => {
                  if (
                    !Array.isArray(m) ||
                    m.some((x) => x !== "A" && x !== "B")
                  )
                    say(a, "应为 A 或 B");
                },
              });
              for (const side of ["a", "b"])
                if (!d[side]) say(`${here}.${i}.${side}`, "还没有写抉择内容");
            });
        },
        actions: (v, here) => {
          if (!Array.isArray(v)) return say(here, "应为一组行动");
          const seen = new Set<string>();
          v.forEach((a, i) => {
            const spot = `${here}.${i}`;
            if (!isRecord(a)) return say(spot, "行动写得不对");
            if (
              typeof a.id !== "string" ||
              !/^[a-z0-9][a-z0-9:-]{0,30}$/.test(a.id)
            )
              say(`${spot}.id`, "编号只能用小写字母、数字和 -");
            if (seen.has(`${a.id}${a.side ?? ""}`))
              say(`${spot}.id`, "编号重复了");
            seen.add(`${a.id}${a.side ?? ""}`);
            if (a.stamp && (!a.own || !a.uses || a.again))
              say(
                `${spot}.stamp`,
                "自己的标识要和「抉择的回合」「自己算次数」一起写",
              );
            if (!["main", "quick", "free"].includes(a.timing))
              say(`${spot}.timing`, "没有这种行动");
            shape(a, spot, {
              id: () => {},
              label: (x, h) => words(x, h, 80),
              timing: () => {},
              when: "field",
              uses: "num",
              side: (x, h) => {
                if (x !== "A" && x !== "B") say(h, "应为 A 或 B");
              },
              who: (x, h) => {
                if (x !== "opponent" && x !== "any") say(h, "没有这种人");
              },
              again: "flag",
              own: "flag",
              stamp: "flag",
              once: "flag",
              turns: (x, h) => {
                if (!Array.isArray(x) || x.length > 6)
                  return say(h, "最多写 6 种变化");
                x.forEach((v, n) => {
                  if (!isRecord(v)) return say(`${h}.${n}`, "写得不对");
                  if (!["main", "quick", "free"].includes(v.timing))
                    say(`${h}.${n}.timing`, "没有这种行动");
                  if (v.when === undefined || v.when === "")
                    say(`${h}.${n}.when`, "还没有写条件");
                  shape(v, `${h}.${n}`, { when: "field", timing: () => {} });
                });
              },
              do: "blocks",
            });
          });
        },
        on: group(Object.keys(EXPERT_EVENTS), "时机"),
        guest: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          shape(v, here, {
            label: (x, h) => words(x, h, 80),
            when: "field",
            do: "blocks",
          });
        },
        convert: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          shape(v, here, {
            label: "text",
            when: "field",
            required: "num",
            forced: "flag",
            badge: "text",
            do: "blocks",
          });
        },
        onMain: whenDo,
        sharedLevel: "field",
        scores: (v, here) => {
          if (!Array.isArray(v)) return say(here, "应为一组计分");
          v.forEach((x, i) =>
            isRecord(x)
              ? shape(x, `${here}.${i}`, {
                  name: "text",
                  points: "field",
                  when: "field",
                  others: "flag",
                })
              : say(`${here}.${i}`, "计分写得不对"),
          );
        },
        scoreChange: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          shape(v, here, {
            when: "field",
            do: "blocks",
            text: (x, h) => words(x, h),
          });
        },
        banTactic: "field",
        keepOnce: "field",
        blocksCity: "field",
        cityInfluence: "field",
        winsTies: "field",
        tracksHarvest: "field",
        extraSite: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          shape(v, here, {
            when: "field",
            zone: (x, h) => {
              if (!Object.hasOwn(zones, x)) say(h, `没有叫「${x}」的记录`);
              else if (zones[x]?.variable) say(h, "变量不能存放影响力");
            },
            name: "text",
            label: "text",
            hint: "long",
          });
        },
        patternNote: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          shape(v, here, {
            when: "field",
            label: "text",
            source: "text",
            lines: (x, h) => {
              if (!Array.isArray(x)) say(h, "应为一组文字");
              else x.forEach((y, n) => text(y, `${h}.${n}`, 200));
            },
          });
        },
        attached: names_,
        plans: (v, here) => {
          if (!Array.isArray(v) || v.length > 12)
            return say(here, "应为一组图纸，最多 12 种");
          v.forEach((x, i) => {
            const spot = `${here}.${i}`;
            if (!isRecord(x)) return say(spot, "图纸写得不对");
            shape(x, spot, {
              card: (id, h) => {
                if (
                  !facilities.some((f) => f.id === id) &&
                  (!Object.hasOwn(FACILITY_BY_ID, String(id)) ||
                    /^(fan-|extension-|core$)/.test(String(id)))
                )
                  say(h, "没有这张设施");
              },
              copies: (n, h) => number(n, h, 1, 9),
            });
            for (const key of ["card", "copies"])
              if (x[key] === undefined) say(`${spot}.${key}`, "还没有填写");
          });
        },
        stack: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          if (!["more", "same", "any"].includes(v.points))
            say(`${here}.points`, "没有这种要求");
          shape(v, here, {
            when: "field",
            points: () => {},
            influence: "flag",
          });
        },
        subsidy: "field",
        swaps: (v, here) => {
          if (!Array.isArray(v) || v.length > 12)
            return say(here, "应为一组付法，最多 12 种");
          const parts = v.flatMap((x) => (isRecord(x) && x.also) || []);
          if (v.length + parts.length > 12) say(here, "付法最多 12 种");
          const part = (x: any, spot: string, more = {}) => {
            if (!isRecord(x)) return say(spot, "付法写得不对");
            const some = (extra: string[]) => (r: any, h: string) => {
              if (!isRecord(r)) return say(h, "应为资源和数量");
              for (const [key, n] of Object.entries(r))
                if (![...RES, ...extra].includes(key))
                  say(h, `没有「${key}」这种资源`);
                else number(n, `${h}.${key}`, 0, 99);
            };
            if (x.pay === undefined) say(`${spot}.pay`, "还没有写付什么");
            if (!isRecord(x.for) || !Object.values(x.for).some(Boolean))
              say(`${spot}.for`, "还没有写代替什么");
            shape(x, spot, {
              pay: some([]),
              for: some(["basic"]),
              most: (n, h) => number(n, h, 1, 20),
              toOwner: "flag",
              do: "blocks",
              ...more,
            });
          };
          v.forEach((x, i) =>
            part(x, `${here}.${i}`, {
              name: "text",
              who: (w: any, h: string) => {
                if (!["opponent", "self", "any"].includes(w))
                  say(h, "没有这种人");
              },
              when: "field",
              also: (list: any, h: string) => {
                if (!Array.isArray(list)) return say(h, "应为一组付法");
                list.forEach((y, n) => part(y, `${h}.${n}`));
              },
              after: "blocks",
            }),
          );
        },
        back: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          shape(v, here, { label: "text" });
        },
        handLabel: "text",
        counter: (v, here) => {
          if (!isRecord(v)) return say(here, "写得不对");
          shape(v, here, {
            label: "text",
            note: "long",
            start: (n, h) => number(n, h, 0, 9),
            keepsRemoved: "flag",
          });
        },
        attachedReturn: (v, here) => words(v, here),
      });
    }
  }
}
/** Where a card keeps an official effect, and which one. */
function inherited(def: ModuleDef): [string, string][] {
  const out: [string, string][] = [];
  def.roles?.forEach((r, i) => {
    if (r.strategy === "original")
      out.push([`roles.${i}.strategy`, "strategy"]);
    if (r.tactic === "original") out.push([`roles.${i}.tactic`, "tactic"]);
  });
  def.facilities?.forEach((f, i) => {
    if (f.entry === "original") out.push([`facilities.${i}.entry`, "entry"]);
  });
  def.patterns?.forEach((p, i) => {
    if (p.special === "original")
      out.push([`patterns.${i}.special`, "special"]);
  });
  for (const part of ["effects", "rewards"] as const)
    for (const [level, v] of Object.entries(def.company?.[part] ?? {}))
      if (v === "original") out.push([`company.${part}.${level}`, level]);
  return out;
}
/** The word a mistyped name was probably meant to be. */
/** How many letters are missing, added, changed or swapped. */
function slips(a: string, b: string) {
  const row = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i && j ? 0 : i + j)),
  );
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      row[i][j] = Math.min(
        row[i - 1][j] + 1,
        row[i][j - 1] + 1,
        row[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[i][j] = Math.min(row[i][j], row[i - 2][j - 2] + 1);
    }
  return row[a.length][b.length];
}
function near(name: string, among: object = { ...VALUES, ...FUNCS }) {
  const all = Object.keys(among);
  const small = name.slice(0, 40).toLowerCase();
  const most = Math.floor(small.length / 3);
  const hit =
    all.find((v) => v.toLowerCase() === small || v.startsWith(name)) ??
    all.find((v) => slips(v.toLowerCase(), small) <= most);
  return hit ? `，是不是「${hit}」` : "";
}

/** Reads a file into a pack or throws with the first few things wrong. */
export function readPack(value: unknown): CardPack {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (text.length > LIMITS.bytes) throw new PackError("卡包太大，最多 8 MB");
  const pack = JSON.parse(text) as CardPack;
  const problems = inspect(pack);
  if (problems.length)
    throw new PackError(
      problems
        .slice(0, 3)
        .map((v) => (v.at ? `${v.at}：${v.text}` : v.text))
        .join("；") + (problems.length > 3 ? `……共 ${problems.length} 处` : ""),
    );
  return pack;
}

/** The same text for the same contents, whatever order they were written in. */
export function canonical(v: unknown): string {
  if (Array.isArray(v))
    return `[${v.map((x) => canonical(x ?? null)).join(",")}]`;
  if (isRecord(v))
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
      .join(",")}}`;
  return JSON.stringify(v ?? null);
}
/** A pack's name in rooms and saves, made from its contents. */
export const packHash = (pack: CardPack) =>
  sha256(canonical(pack)).slice(0, 16);

// Written out because browsers offer theirs only on https and localhost,
// and most tables are opened over a home network.
function sha256(text: string) {
  const bytes = new TextEncoder().encode(text);
  const size = ((bytes.length + 9 + 63) >> 6) << 6;
  const data = new Uint8Array(size);
  data.set(bytes);
  data[bytes.length] = 128;
  const view = new DataView(data.buffer);
  view.setUint32(size - 8, Math.floor(bytes.length / 2 ** 29));
  view.setUint32(size - 4, bytes.length << 3);
  const k: number[] = [];
  const h: number[] = [];
  const part = (x: number) => ((x - Math.floor(x)) * 2 ** 32) | 0;
  for (let n = 2; k.length < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (!prime) continue;
    if (h.length < 8) h.push(part(Math.sqrt(n)));
    k.push(part(Math.cbrt(n)));
  }
  const w = new Int32Array(64);
  const turn = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let at = 0; at < size; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(at + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15];
      const b = w[i - 2];
      w[i] =
        (w[i - 16] +
          (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) +
          w[i - 7] +
          (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10))) |
        0;
    }
    let [a, b, c, d, e, f, g, z] = h;
    for (let i = 0; i < 64; i++) {
      const one =
        (z +
          (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) +
          ((e & f) ^ (~e & g)) +
          k[i] +
          w[i]) |
        0;
      const two =
        ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) +
          ((a & b) ^ (a & c) ^ (b & c))) |
        0;
      z = g;
      g = f;
      f = e;
      e = (d + one) | 0;
      d = c;
      c = b;
      b = a;
      a = (one + two) | 0;
    }
    [a, b, c, d, e, f, g, z].forEach((v, i) => (h[i] = (h[i] + v) | 0));
  }
  return h.map((v) => (v >>> 0).toString(16).padStart(8, "0")).join("");
}
