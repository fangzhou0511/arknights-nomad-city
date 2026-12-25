/**
 * Cards on their way between the creator and an AI of the player's own:
 * reading what an AI wrote, however it wrapped it, and saying in plain words
 * what a card does, so that it can be held against what was asked for.
 */
import { faceFaults } from "./face-text.ts";
import { RESOURCE_NAMES } from "../rules/src/data.ts";
import type { ModuleDef } from "../rules/src/mods/compile.ts";
import { BLOCKS } from "../rules/src/mods/blocks.ts";
import {
  checkDraft,
  isBlock,
  isRecord,
  withoutSpare,
} from "../rules/src/mods/draft.ts";
import {
  inspect,
  PACK_FORMAT,
  type CardPack,
  type Problem,
} from "../rules/src/mods/pack.ts";
import { slotsOf } from "../rules/src/mods/slots.ts";
import {
  describe,
  explainField,
  nameGoods,
  nameCompanies,
  nameParts,
} from "../rules/src/mods/words.ts";

/** Stands for a picture or sound the reader need not see. */
export const KEPT = "（已保存，照原样留着）";
export const CARD_ID = /^c[0-9a-f]{8}$/;

/** A JSON value starting at `from`, cut out of the text around it. */
function cutOut(text: string, from: number): string | null {
  let depth = 0;
  let quoted = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{" || c === "[") depth++;
    else if ((c === "}" || c === "]") && --depth === 0)
      return text.slice(from, i + 1);
  }
  return null;
}
const holdsCards = (v: unknown): boolean =>
  Array.isArray(v)
    ? v.length > 0 && v.every((x) => isRecord(x) && typeof x.kind === "string")
    : isRecord(v) &&
      (Array.isArray(v.cards) ||
        typeof v.kind === "string" ||
        isRecord(v.pack));
/** The pack in an AI's whole answer: bare, in a code box, amid its words. */
export function readAnswer(answer: string): CardPack {
  const text = answer.replace(/^\uFEFF/, "").trim();
  if (!text) throw new Error("还没有内容");
  const starts = [...text.matchAll(/[{[]/g)].map((m) => m.index);
  let best: { value: unknown; size: number } | undefined;
  let wrong: string | undefined;
  let open = false;
  let done = 0;
  for (const at of starts) {
    if (at < done) continue;
    const piece = cutOut(text, at);
    if (!piece) {
      // Prose may hold a lone bracket; only one before cards means a cut.
      open ||= /"(cards|kind|do)"\s*:/.test(text.slice(at));
      continue;
    }
    if (piece.length < 20) continue;
    try {
      const value: unknown = JSON.parse(piece);
      done = at + piece.length;
      if (holdsCards(value) && piece.length > (best?.size ?? 0))
        best = { value, size: piece.length };
    } catch (error) {
      if (/"(cards|kind)"\s*:/.test(piece) && !wrong) {
        wrong = whereWrong(piece, error);
        done = at + piece.length;
      }
    }
  }
  if (best) return tidyPack(best.value);
  if (wrong) throw new Error(`JSON 写错了，${wrong}`);
  if (open) throw new Error("内容没有写完，让 AI 把完整的 JSON 重发一遍");
  throw new Error("里面没有找到卡，请把 AI 给的 JSON 整段复制过来");
}
function whereWrong(text: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const at = Number(/position (\d+)/.exec(message)?.[1] ?? NaN);
  if (!Number.isFinite(at)) return message;
  const before = text.slice(0, at);
  const line = before.split("\n").length;
  const near = text.slice(Math.max(0, at - 24), at + 16).replace(/\s+/g, " ");
  return `第 ${line} 行，「${near}」附近`;
}

/** Fields nobody means anything special by leaving out. */
const PLAIN: Record<string, string[]> = {
  gainGood: ["count"],
  payGood: ["count"],
  dice: ["sides", "as", "log"],
  together: ["as"],
  auction: ["style", "coin", "winner", "price"],
};
function fillBlocks(v: unknown, depth = 0) {
  if (!v || typeof v !== "object" || depth > 80) return;
  if (isBlock(v) && Object.hasOwn(PLAIN, v.do))
    for (const key of PLAIN[v.do]) v[key] ??= BLOCKS[v.do].fields[key].start;
  for (const x of Object.values(v)) fillBlocks(x, depth + 1);
}
/**
 * Fills in what has only one sensible value, so that an AI need not be asked
 * again for it. Whatever else is missing is left for the checks to name.
 */
export function tidyPack(given: unknown): CardPack {
  let value = given;
  if (isRecord(value) && isRecord(value.pack)) value = value.pack;
  if (Array.isArray(value)) value = { cards: value };
  if (!isRecord(value)) throw new Error("应为一个卡包，见说明「文件」一节");
  if (value.kind && !value.cards) value = { cards: [value] };
  const { pack: _, ...rest } = structuredClone(value) as Record<string, any>;
  const cards: unknown[] = Array.isArray(rest.cards) ? rest.cards : [];
  const first = cards.find(isRecord);
  const pack = {
    ...rest,
    format: rest.format ?? PACK_FORMAT,
    name: rest.name || first?.name || "没有名字的卡包",
    images: rest.images ?? {},
    cards,
  } as unknown as CardPack;
  cards.forEach((card, i) => {
    if (!isRecord(card)) return;
    card.id ??= `${String(card.kind ?? "card")}-${i + 1}`;
    const main = [
      card.roles?.[0],
      card.facilities?.[0],
      card.patterns?.[0],
      card.company,
      card.expert,
    ].find(isRecord);
    card.name ??= main?.name;
    if (main) {
      main.id ??= card.id;
      main.name ??= card.name;
    }
    const faces = [
      ...(Array.isArray(card.roles) ? card.roles : []),
      ...(Array.isArray(card.facilities) ? card.facilities : []),
      ...(Array.isArray(card.patterns) ? card.patterns : []),
      card.company,
      card.expert,
      ...(Array.isArray(card.expert?.dilemmas) ? card.expert.dilemmas : []),
    ];
    // An empty one is drawn by the game from `face`.
    for (const v of faces) if (isRecord(v)) v.image ??= "";
  });
  fillBlocks(cards);
  return pack;
}
/** Chinese that went through the wrong code page on its way here. */
export function mangled(pack: CardPack): boolean {
  const text = JSON.stringify(pack.cards) + pack.name;
  return text.includes("\uFFFD") || /\?{3,}/.test(text);
}
/** Marks for the layout of a face that are not closed or do not exist. */
function layoutFaults(pack: CardPack): Problem[] {
  const out: Problem[] = [];
  const look = (v: unknown, at: string) => {
    if (Array.isArray(v)) v.forEach((x, i) => look(x, `${at}.${i}`));
    else if (isRecord(v))
      for (const [key, x] of Object.entries(v))
        if (key === "face" && isRecord(x)) {
          const all = { ...(isRecord(x.print) ? x.print : {}) };
          for (const [name, words] of Object.entries(all))
            if (typeof words === "string")
              for (const text of faceFaults(words))
                out.push({ at: `${at}.face.print.${name}`, text });
        } else look(x, `${at}.${key}`);
  };
  look(pack.cards, "cards");
  return out;
}
/** Problems of a pack that may be written wrong in any way at all. */
export function problemsOf(pack: CardPack): Problem[] {
  try {
    return [...checkDraft(pack), ...layoutFaults(pack)];
  } catch {
    const found = inspect(pack);
    return found.length ? found : [{ at: "", text: "内容不完整" }];
  }
}

const short = (all: Record<string, string>) =>
  Object.fromEntries(Object.keys(all).map((key) => [key, KEPT]));
/** The pack without what fills pages and says nothing to a reader. */
export const withoutFiles = (pack: CardPack): CardPack => ({
  ...pack,
  images: short(pack.images),
  ...(pack.sounds ? { sounds: short(pack.sounds) } : {}),
});
/** Puts pictures and sounds back that the writer only passed on or left out. */
export function withFiles(pack: CardPack, old: CardPack): CardPack {
  const text = JSON.stringify(pack.cards ?? []);
  const fill = (
    now: Record<string, string> | undefined,
    was: Record<string, string> = {},
  ) => {
    const out: Record<string, string> = {};
    for (const [key, data] of Object.entries(isRecord(now) ? now : {}))
      if (data !== KEPT) out[key] = data;
      else if (Object.hasOwn(was, key)) out[key] = was[key];
    for (const [key, data] of Object.entries(was))
      if (!Object.hasOwn(out, key) && text.includes(JSON.stringify(key)))
        out[key] = data;
    return out;
  };
  const sounds = fill(pack.sounds, old.sounds);
  const { sounds: _, ...rest } = pack;
  return withoutSpare({
    ...rest,
    images: fill(pack.images, old.images),
    ...(Object.keys(sounds).length ? { sounds } : {}),
  } as CardPack);
}

/** What a card does, line by line, the way the creator says it. */
export function cardWords(pack: CardPack, def: ModuleDef): string[] {
  nameGoods(
    Object.fromEntries(
      pack.cards.flatMap((c) =>
        (c.scenario?.goods ?? []).map((v) => [v.id, v.name]),
      ),
    ),
  );
  nameCompanies(pack.cards);
  nameParts(def);
  const at = (path: string) =>
    path
      .split(".")
      .reduce<any>((v, key) => (v === undefined ? v : v?.[key]), def);
  const out: string[] = [];
  const tell = (title: string, blocks: unknown) => {
    const lines = describe(blocks, "", 0, true);
    if (!lines.length) return;
    out.push(`【${title}】`);
    for (const { depth, text } of lines)
      out.push("  ".repeat(depth + 1) + text);
  };
  for (const slot of slotsOf(def)) {
    const title = [slot.group, slot.label].filter(Boolean).join(" · ");
    tell(title, at(slot.path));
  }
  for (const e of def.scenario?.events?.cards ?? [])
    for (const o of e.options)
      if (o.cost || o.gain)
        out.push(
          `【事件 · ${e.name} · ${o.label} · 收付】${[
            o.cost && `支付 ${prices(o.cost)}`,
            o.gain && `获得 ${prices(o.gain)}`,
          ]
            .filter(Boolean)
            .join("，")}`,
        );
  for (const [name, blocks] of Object.entries(def.parts ?? {}))
    tell(`共用的一段 · ${name}`, blocks);
  for (const f of def.facilities ?? [])
    out.push(
      `【${f.name} · 造价】${prices(f.cost)}，或 ${f.cashCost} 金券；${f.points} 分，${f.copies} 张`,
    );
  for (const a of def.expert?.actions ?? [])
    out.push(
      `【${a.label} · 什么时候能用】${[
        a.uses
          ? `第 ${a.uses} 回合的抉择选了${a.side ? ` ${a.side} 面` : "任意一面"}`
          : "一直都能用",
        a.once
          ? "整局一次"
          : a.again
            ? "不限次数"
            : a.uses || a.own
              ? "每回合一次"
              : "不限次数",
        ...(a.when ? [`${explainField(a.when)}`] : []),
      ].join("；")}`,
    );
  for (const s of [
    ...(def.expert?.scores ?? []),
    ...(def.scenario?.scores ?? []),
  ])
    out.push(
      `【终局计分 · ${s.name}】${explainField(s.points)}${s.when ? `（${explainField(s.when)}时）` : ""}`,
    );
  return out;
}
const prices = (v: Partial<Record<string, number>>) =>
  Object.entries(v ?? {})
    .filter(([, n]) => n)
    .map(([k, n]) => `${n} ${RESOURCE_NAMES[k as "rock"] ?? k}`)
    .join("、") || "不用资源";
export const packWords = (pack: CardPack) =>
  pack.cards.map((def) => ({ card: def.name, words: cardWords(pack, def) }));
