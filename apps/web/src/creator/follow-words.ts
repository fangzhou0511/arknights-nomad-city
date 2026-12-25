/**
 * Keeps the text on a card up with its skills. A sentence that says what a
 * skill did before a change says what it does afterwards; one the author put
 * in words of their own is left alone, and 「刷新牌面」 writes it anew.
 */
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import {
  dilemmaPath,
  settledAt,
  sideBlocks,
  SIDES,
  type SideOf,
} from "./dilemma.ts";
import { answerGroups } from "./fields.tsx";
import { at, put } from "./model.ts";
import {
  follows,
  linksOf,
  readText,
  sameBlocks,
  UNWRITTEN,
} from "./read-text.ts";
import { cardTemplates } from "../../../../packages/shared/card-templates.ts";
import { clumsy, sayBlocks, skillLine } from "./say-card.ts";
import { askedIn, everyIn, keysOf, skillsOf, type Skill } from "./skills.ts";
import { RULES, termAt } from "./standing.ts";
import { companiesIn, nameCompanies, nameParts } from "./words.ts";

/** Questions of the card by their words, for sentences with 「如果」. */
export const asksOf = (def: ModuleDef, path: string) => {
  const gone = settledAt(def, path);
  return new Map(
    answerGroups(def).flatMap((g) =>
      g.items
        .filter((i) => !gone.has(i.text))
        .map((i) => [i.label, i.text] as [string, string]),
    ),
  );
};
export const textPath = ({ round, half }: SideOf) =>
  `${dilemmaPath(round)}.${half}`;
/** One sentence, and whether it began a line. */
type Part = { text: string; line: boolean };
const partsOf = (text: string): Part[] =>
  text.split("\n").flatMap((line) =>
    line
      .split(/(?<=。)/)
      .filter((v) => v.trim())
      .map((v, i) => ({ text: v.trim(), line: !i })),
  );
const joined = (parts: Part[]) =>
  parts.map((v, i) => (i && v.line ? "\n" : "") + v.text).join("");

const LABELLED =
  /^(?:立即|剩余游戏|快速行动|特殊行动|主要行动|战术行动|不占行动|分数结算时|整局一次)[：:]|^你每/;
/**
 * Sentences for the skills of the official entrepreneurs: what is printed on
 * their cards reads better than anything made from the blocks.
 */
let book: Map<string, string> | undefined;
const pageOf = (type: string, blocks: unknown, when?: unknown) =>
  JSON.stringify([type, blocks, when ?? ""]);
function official(): Map<string, string> {
  if (book) return book;
  book = new Map();
  const pages = book;
  for (const { card } of cardTemplates().entrepreneur) {
    if (!card.expert) continue;
    for (const side of SIDES) {
      const path = textPath(side);
      const parts = partsOf(String(at(card, path) ?? ""));
      const asks = asksOf(card, path);
      const all = plainlyKnown(card, side);
      const write = (v: Known, text: string) => {
        if (!pages.has(v.page)) pages.set(v.page, text);
      };
      const spot = (v: Known) => {
        const found = find(parts, v, asks);
        return found.length ? found : worded(parts, v, all, asks);
      };
      // One line for both ways of doing the same.
      const both = parts.findIndex((v) => /^战术行动/.test(v.text));
      for (const v of all) {
        if (!v.line) continue;
        const own = spot(v);
        if (own.length) write(v, joined(own.map((i) => parts[i])));
        else if (both >= 0 && v.type === "quick")
          write(v, joined(run(parts, both, new Set()).map((i) => parts[i])));
        else if (both >= 0 && v.type === "main") write(v, "");
      }
    }
  }
  return book;
}
type Known = {
  page: string;
  key: string;
  type: Skill["type"];
  line: string;
  blocks: unknown;
  /** What a lasting skill asks besides the side. */
  asked: string;
  every: unknown;
};
const plainlyKnown = (def: ModuleDef, side: SideOf): Known[] => {
  const all = skillsOf(def, side);
  const keys = keysOf(def, all);
  return all.map((v, i) => {
    const own = v.type === "now" ? sideBlocks(def, side) : at(def, v.tab);
    const swap = v.type === "swap" && at(def, v.tab.replace(/\.do$/, ""));
    const blocks = swap
      ? { ...swap, name: undefined }
      : v.type.startsWith("rule.")
        ? { rest: termAt(def, v.tab)!.term.rest }
        : v.type === "score"
          ? { points: own.points, others: own.others }
          : v.type.startsWith("extra.")
            ? { rest: at(def, v.tab.replace(/\.do$/, "")) }
            : own;
    const asked = /^(?:on|extra)\./.test(v.type) ? askedIn(def, side, v) : "";
    const every = everyIn(def, v);
    const when = /\.do$/.test(v.tab)
      ? at(def, v.tab.replace(/do$/, "when"))
      : asked;
    return {
      asked,
      every,
      key: keys[i],
      type: v.type,
      line: skillLine(def, side, v),
      blocks,
      page: pageOf(v.type, blocks, every ? [when, every] : when),
    };
  });
};
const knownOf = (def: ModuleDef, side: SideOf): Known[] =>
  plainlyKnown(def, side).map((v) => ({
    ...v,
    line: v.line && (official().get(v.page) ?? v.line),
  }));
/** The sentences that say what a skill does. */
function find(
  parts: Part[],
  skill: Known,
  asks: Map<string, string>,
): number[] {
  if (!skill.line) return [];
  const said = partsOf(skill.line);
  const exact = parts.findIndex((_, i) =>
    said.every((v, n) => parts[i + n]?.text === v.text),
  );
  if (exact >= 0) return said.map((_, n) => exact + n);
  if (/^(?:score$|swap$|rule\.)/.test(skill.type)) return [];
  const read = parts.map((v) => readText(v.text, { sided: true, asks }));
  if (skill.type === "now") {
    const own = read.flatMap((v, i) =>
      v.blocks.length && !v.unread.length && !v.skills.length ? [i] : [],
    );
    return sameBlocks(
      own.flatMap((i) => read[i].blocks),
      skill.blocks,
    )
      ? own
      : [];
  }
  const one = read.findIndex((v) =>
    v.skills.some(
      (s) =>
        s.every === skill.every &&
        ((s.asked ?? "") === skill.asked
          ? sameBlocks(s.blocks, skill.blocks)
          : // An older card asks it in a block of its own.
            !skill.asked &&
            sameBlocks(
              [{ do: "if", if: s.asked, then: s.blocks }],
              skill.blocks,
            )),
    ),
  );
  return one < 0 ? [] : [one];
}
const LABELS: Record<string, RegExp> = {
  now: /^立即/,
  quick: /^(?:快速行动|整局一次)/,
  main: /^(?:特殊行动|主要行动)/,
  free: /^不占行动/,
  score: /^分数结算时(?![：:]结算区块控制时：(?:和别人|移动城市))|^你每/,
  swap: /^剩余游戏[：:].{0,8}建设.{0,14}时.*(?:代替|替代|抵|少付)/,
  "rule.subsidy": /^剩余游戏[：:].{0,4}对手建设/,
  "rule.winsTies": /^分数结算时[：:].*(?:同样最多|平局)/,
  "rule.cityInfluence": /^分数结算时[：:].*移动城市/,
  "rule.blocksCity": /^剩余游戏[：:].*(?:移动城市|城市).*不能/,
  "rule.banTactic": /^剩余游戏[：:].*计谋/,
  "rule.keepOnce": /^剩余游戏[：:].*一次性/,
  "on.cleanup": /^剩余游戏[：:].{0,6}收尾/,
  "on.round": /^剩余游戏[：:]每(?:个|.{0,8}个)?回合/,
  "on.cover": /^剩余游戏[：:].{0,12}盖放/,
  "on.lost": /^剩余游戏[：:].{0,12}被(?:移除|替换)/,
  "on.cityMoved": /^剩余游戏[：:].{0,6}移动/,
  "on.upgraded": /^剩余游戏[：:].{0,6}提升/,
  "on.triggered": /^剩余游戏[：:].{0,6}触发/,
  "on.declared": /^剩余游戏[：:].{0,6}宣告/,
  // The same moments of oneself and of the others, told apart by the word.
  ...Object.fromEntries(
    (
      [
        ["ownMoved", "Moved", "(?:移动|调度).{0,8}影响力"],
        ["ownActed", "Acted", "执行"],
        ["ownTurn", "Turn", "轮到"],
        ["", "Covered", "盖放"],
        ["built", "Built", "建设"],
        ["harvested", "Harvested", "采集"],
        ["removed", "Removed", "移除"],
        ["placed", "Placed", "放置"],
        ["explored", "Explored", "探索"],
        ["ownUpgraded", "Upgraded", "提升"],
        ["ownTriggered", "Triggered", "触发"],
        ["ownDeclared", "Declared", "宣告"],
        ["gained", "Gained", "(?:得到|获得)"],
        ["paid", "Paid", "(?:支付|失去|付出)"],
        ["", "CityMoved", "移动"],
        ["skill", "Skill", "用.{0,6}(?:技能|角色)"],
      ] as const
    ).flatMap(([mine, theirs, word]) => [
      ...(mine
        ? [
            [
              `on.${mine}`,
              new RegExp(`^剩余游戏[：:](?!.{0,5}对手).{0,6}${word}`),
            ] as const,
          ]
        : []),
      [
        `on.rival${theirs}`,
        new RegExp(`^剩余游戏[：:].{0,5}对手.{0,6}${word}`),
      ] as const,
      [
        `on.any${theirs}`,
        new RegExp(`^剩余游戏[：:].{0,5}(?:有人|任何人|玩家).{0,6}${word}`),
      ] as const,
    ]),
  ),
};
/**
 * Where a skill stands in words of the author's own, told by the label. Two
 * buttons of one kind cannot be told apart, except by their order.
 */
function worded(
  parts: Part[],
  skill: Known,
  all: Known[],
  asks: Map<string, string>,
): number[] {
  const kindOf = (v: Known) =>
    /^快速行动/.test(v.line)
      ? "quick"
      : /^特殊行动/.test(v.line)
        ? "main"
        : /^不占行动/.test(v.line)
          ? "free"
          : v.type;
  const kind = kindOf(skill);
  const label = LABELS[kind];
  if (!skill.line || !label) return [];
  const taken = new Set(all.flatMap((v) => find(parts, v, asks)));
  const strays = strayed(parts, all, kindOf, taken, asks);
  const own = strays.get(skill.key);
  for (const i of strays.values()) taken.add(i);
  if (own !== undefined) return run(parts, own, taken);
  const heads = parts.flatMap((v, i) =>
    !taken.has(i) && label.test(v.text) ? [i] : [],
  );
  // Words without any label tell what choosing the side does.
  if (kind === "now" && !heads.length)
    return parts.length && !LABELLED.test(parts[0].text) && !taken.has(0)
      ? run(parts, 0, taken)
      : [];
  if (kind === "now") return heads.flatMap((i) => run(parts, i, taken));
  const alike = all.filter(
    (v) => v.line && kindOf(v) === kind && !find(parts, v, asks).length,
  );
  const mine = heads[alike.indexOf(skill)];
  return mine === undefined ? [] : run(parts, mine, taken);
}
/**
 * Paragraphs that lost their label to the author. With as many of them as
 * there are skills without a place, each stands for the next skill.
 */
function strayed(
  parts: Part[],
  all: Known[],
  kindOf: (v: Known) => string,
  taken: Set<number>,
  asks: Map<string, string>,
): Map<string, number> {
  const lost = all.filter(
    (v) =>
      v.line &&
      LABELS[kindOf(v)] &&
      !find(parts, v, asks).length &&
      !parts.some((p, i) => !taken.has(i) && LABELS[kindOf(v)].test(p.text)),
  );
  const free = parts.flatMap((v, i) =>
    (v.line || !i) && !taken.has(i) && !LABELLED.test(v.text) ? [i] : [],
  );
  return lost.length === free.length
    ? new Map(lost.map((v, i) => [v.key, free[i]]))
    : new Map();
}
const run = (parts: Part[], i: number, taken: Set<number>) =>
  Array.from({ length: endOf(parts, i, taken) - i + 1 }, (_, n) => i + n);
/** Lines below a sentence that go on with it. */
function endOf(parts: Part[], i: number, taken: Set<number>): number {
  while (
    i + 1 < parts.length &&
    !taken.has(i + 1) &&
    !LABELLED.test(parts[i + 1].text)
  )
    i++;
  return i;
}
/** The paragraph of a skill in the place of some sentences. */
const swap = (parts: Part[], [first, ...rest]: number[], text: string) =>
  parts.flatMap((v, i) =>
    rest.includes(i)
      ? []
      : i !== first
        ? // What comes behind it begins a paragraph of its own.
          [i === Math.max(first, ...rest) + 1 ? { ...v, line: true } : v]
        : partsOf(text),
  );

/** The text of one side after something about its skills has changed. */
function follow(
  before: ModuleDef,
  after: ModuleDef,
  side: SideOf,
): string | undefined {
  const path = textPath(side);
  const text = String(at(after, path) ?? "");
  const [was, now] = [knownOf(before, side), knownOf(after, side)];
  if (JSON.stringify(was) === JSON.stringify(now)) return undefined;
  const asks = asksOf(after, path);
  let parts = UNWRITTEN.test(text) ? [] : partsOf(text);
  const fresh = UNWRITTEN.test(text) || !parts.length;
  const spots = () => {
    const taken = new Map<string, number[]>();
    for (const v of now) {
      const spot = find(parts, v, asks);
      taken.set(v.key, spot.length ? spot : worded(parts, v, now, asks));
    }
    return taken;
  };
  const left = was.filter((v) => !now.some((n) => n.key === v.key));
  for (const skill of now) {
    // A skill that became another kind is the one gone missing.
    const old = was.find((v) => v.key === skill.key) ?? left.shift();
    if (
      old &&
      !fresh &&
      old.line === skill.line &&
      sameBlocks(old.blocks, skill.blocks)
    )
      continue;
    if (find(parts, skill, asks).length) continue;
    let spot = old && !fresh ? find(parts, old, asks) : [];
    if (!spot.length && old?.line && !fresh) {
      // In the author's own words, which say something else now.
      if (old.line === skill.line) continue;
      // Nothing tells where the author speaks of it.
      if (skill.type.startsWith("extra.")) continue;
      spot = worded(parts, old, was, asks);
      if (spot.length && skill.line && clumsy(skill.line)) continue;
    }
    if (spot.length) {
      parts = swap(parts, spot, skill.line);
      continue;
    }
    if (!skill.line) continue;
    const taken = spots();
    const place = new Set([...taken.values()].flat());
    const mine = now.indexOf(skill);
    let to = parts.length;
    const ends = mine === now.length - 1;
    for (const v of ends ? [] : now.slice(0, mine).reverse()) {
      const last = taken.get(v.key)!.at(-1);
      if (last === undefined) continue;
      to = endOf(parts, last, place) + 1;
      break;
    }
    if (to === parts.length)
      for (const v of now.slice(mine + 1)) {
        const [next] = taken.get(v.key)!;
        if (next === undefined) continue;
        to = next;
        break;
      }
    const after_ = parts[to];
    parts = [
      ...parts.slice(0, to),
      ...partsOf(skill.line),
      ...(after_ ? [{ ...after_, line: true }] : []),
      ...parts.slice(to + 1),
    ];
  }
  for (const old of left) {
    const spot = find(parts, old, asks);
    parts = parts.filter((_, i) => !spot.includes(i));
  }
  // Dragged into another order.
  const both = (list: Known[], other: Known[]) =>
    list.map((v) => v.key).filter((k) => other.some((v) => v.key === k));
  if (`${both(was, now)}` !== `${both(now, was)}`) {
    const taken = spots();
    const place = new Set([...taken.values()].flat());
    const runs = [...place].map((i) => ({ i, end: endOf(parts, i, place) }));
    const moved = new Set(
      runs.flatMap(({ i, end }) =>
        Array.from({ length: end - i + 1 }, (_, n) => i + n),
      ),
    );
    parts = [
      ...parts.filter((_, i) => !moved.has(i)),
      ...now.flatMap((v) =>
        taken
          .get(v.key)!
          .flatMap((i, n) =>
            parts
              .slice(i, runs.find((r) => r.i === i)!.end + 1)
              .map((p, m) => (n || m ? p : { ...p, line: true })),
          ),
      ),
    ];
  }
  const said = joined(parts);
  return said === text || said.length > 600 ? undefined : said;
}
/**
 * The text of a side as its skills are now. Rules that are no skills keep
 * their lines, and so does a skill no sentence could be made of; `kept` tells
 * of those.
 */
export function refreshed(
  def: ModuleDef,
  side: SideOf,
): { text: string; kept: Skill[] } {
  const path = textPath(side);
  const old = String(at(def, path) ?? "");
  const asks = asksOf(def, path);
  const skills = skillsOf(def, side);
  const now = knownOf(def, side);
  let parts = UNWRITTEN.test(old) ? [] : partsOf(old);
  const kept: Skill[] = [];
  const own: Part[][] = now.map((skill, i) => {
    if (!skill.line) return [];
    let spot = find(parts, skill, asks);
    const labelled = spot.length > 0 && LABELLED.test(parts[spot[0]].text);
    if (!spot.length) spot = worded(parts, skill, now, asks);
    if (labelled) return spot.map((n) => parts[n]);
    if (!spot.length || !clumsy(skill.line)) return partsOf(skill.line);
    // Words of the author's own say it better; only the label is added.
    kept.push(skills[i]);
    const label = /^[^：]*：/.exec(skill.line)?.[0] ?? "";
    return spot.map((n, k) =>
      k || LABELLED.test(parts[n].text)
        ? parts[n]
        : { ...parts[n], text: label + parts[n].text },
    );
  });
  // What belongs to a skill goes where the skill is.
  const gone = new Set(
    now.flatMap((skill) => {
      const spot = find(parts, skill, asks);
      return spot.length ? spot : worded(parts, skill, now, asks);
    }),
  );
  parts = parts.filter((_, i) => !gone.has(i));
  const list = [
    ...own.flatMap((some) =>
      some.map((v, i) => (i ? v : { ...v, line: true })),
    ),
    ...parts.map((v, i) => (i ? v : { ...v, line: true })),
  ];
  return { text: joined(list), kept };
}
/** The skills in the order their text has them. */
export function printedOrder(def: ModuleDef, side: SideOf): string[] {
  const path = textPath(side);
  const parts = partsOf(String(at(def, path) ?? ""));
  const asks = asksOf(def, path);
  const known = knownOf(def, side);
  const spot = known.map((v, i) => {
    const own = find(parts, v, asks);
    const [first] = own.length ? own : worded(parts, v, known, asks);
    return v.type === "now" ? -1 : (first ?? parts.length + i);
  });
  return known
    .map((v, i) => [v.key, spot[i]] as const)
    .sort((a, b) => a[1] - b[1])
    .map(([key]) => key);
}
/** Skills of a side its text says nothing of, as far as can be told. */
export function unsaid(def: ModuleDef, side: SideOf): Skill[] {
  const path = textPath(side);
  const parts = partsOf(String(at(def, path) ?? ""));
  const asks = asksOf(def, path);
  const known = knownOf(def, side);
  return skillsOf(def, side).filter(
    (_, i) =>
      known[i].line &&
      !find(parts, known[i], asks).length &&
      !worded(parts, known[i], known, asks).length,
  );
}

/** Where a wording of the author's own hides the text of a side or card. */
const PRINTS: [RegExp, (path: string, half?: string) => [string, string][]][] =
  [
    [
      /^expert\.dilemmas\.\d$/,
      (path, half) => [[`${path}.${half}`, `${path}.face.print.${half}`]],
    ],
    [
      /^roles\.\d+$/,
      (path) =>
        ["strategy", "tactic"].map((v) => [
          `${path}.${v}Text`,
          `${path}.face.print.${v}`,
        ]),
    ],
    [
      /^facilities\.\d+$/,
      (path) => [[`${path}.text`, `${path}.face.print.text`]],
    ],
    [
      /^company$/,
      (path) => [
        [`${path}.text`, `${path}.face.print.1`],
        ...[2, 3, 4, 5].map((n): [string, string] => [
          "",
          `${path}.face.print.${n}`,
        ]),
      ],
    ],
  ];
/** The face of a card as its effects are now, written by itself again. */
export function refreshFace(
  def: ModuleDef,
  path: string,
  half?: "a" | "b",
): { def: ModuleDef; kept: Skill[]; laid: boolean } | undefined {
  const pairs = PRINTS.find(([v]) => v.test(path))?.[1](path, half);
  if (!pairs) return undefined;
  let next = def;
  let kept: Skill[] = [];
  let laid = false;
  for (const [text, print] of pairs) {
    if (at(next, print) !== undefined) {
      laid = true;
      next = put(next, print, undefined);
    }
    if (half) {
      const side: SideOf = { round: Number(path.split(".")[2]) * 2 + 1, half };
      const now = refreshed(def, side);
      kept = now.kept;
      if (now.text) next = put(next, text, now.text.slice(0, 600));
    } else if (text) {
      const [link, ...more] = linksOf(def, text, String(at(def, text) ?? ""));
      const said =
        link && [link, ...more].every((v) => follows(def, v))
          ? undefined
          : rewritten(def, text);
      if (said)
        next = put(next, text, said.slice(0, path.startsWith("r") ? 300 : 600));
    }
  }
  return { def: next, kept, laid };
}
/** Texts that stand for one effect, or for one in every line. */
const single = (def: ModuleDef) => [
  ...(def.roles ?? []).flatMap((_, i) => [
    `roles.${i}.strategyText`,
    `roles.${i}.tacticText`,
  ]),
  ...(def.facilities ?? []).map((_, i) => `facilities.${i}.text`),
  ...(def.company ? ["company.text"] : []),
];
const HEAD =
  /^\s*(?:(?:入场|建设时|策略|计谋|主要行动|快速行动|特殊行动)[：:]\s*)?/;
/** A text anew from its blocks, keeping what stands before the first step. */
export function rewritten(def: ModuleDef, path: string): string | undefined {
  const text = String(at(def, path) ?? "");
  if (path !== "company.text") {
    const [link] = linksOf(def, path, text);
    const said = link && sayBlocks(def, at(def, link.path));
    return said ? `${HEAD.exec(text)![0]}${said}。` : undefined;
  }
  const part = (rows: "effects" | "rewards", head: string) =>
    Object.entries(def.company![rows] ?? {}).flatMap(([level, blocks]) => {
      const said = sayBlocks(def, blocks);
      return said ? [[Number(level), `${level} 级${head}：${said}。`]] : [];
    }) as [number, string][];
  return (
    [...part("effects", ""), ...part("rewards", "升级奖励")]
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v)
      .join("\n") || undefined
  );
}
/**
 * After a company of the pack got another name: the sentences on the other
 * cards that say it, unless the author has put them in words of their own.
 */
export function keepNames(before: CardPack, after: CardPack): CardPack {
  if (before.cards === after.cards) return after;
  const old = new Map(companiesIn(before.cards).map((v) => [v.id, v.name]));
  const moved = companiesIn(after.cards).filter(
    (v) => old.has(v.id) && old.get(v.id) !== v.name,
  );
  if (!moved.length) return after;
  const cards = after.cards.map((def) => {
    const all = JSON.stringify(def.expert ?? "");
    if (!moved.some((v) => all.includes(`card('${v.id}')`))) return def;
    nameParts(def);
    const lines = (pack: CardPack) => {
      nameCompanies(pack.cards);
      return SIDES.map((side) => knownOf(def, side).map((v) => v.line));
    };
    const [was, now] = [lines(before), lines(after)];
    return SIDES.reduce((next, side, n) => {
      const path = textPath(side);
      const text = at(next, path);
      if (typeof text !== "string") return next;
      const said = was[n].reduce(
        (t, line, i) => (line ? t.replace(line, () => now[n][i]) : t),
        text,
      );
      return said === text || said.length > 600 ? next : put(next, path, said);
    }, def);
  });
  nameCompanies(after.cards);
  return { ...after, cards };
}
/** After a change to a card: its texts, as far as they followed before. */
export function followWords(before: ModuleDef, after: ModuleDef): ModuleDef {
  let next = after;
  const e = [before.expert, after.expert] as const;
  if (
    e[0] &&
    e[1] &&
    (
      ["actions", "on", "scores", "swaps", ...RULES.map((r) => r.key)] as const
    ).some((k) => e[0]![k] !== e[1]![k])
  )
    for (const side of SIDES) {
      const path = textPath(side);
      if (at(before, path) !== at(after, path)) continue;
      const said = follow(before, after, side);
      if (said !== undefined) next = put(next, path, said);
    }
  else if (e[0] && e[1])
    // Only the order may have changed, which the faces keep.
    for (const side of SIDES) {
      const order = `${dilemmaPath(side.round)}.face.order`;
      if (at(before, order) === at(after, order)) continue;
      const said = follow(before, after, side);
      if (said !== undefined) next = put(next, textPath(side), said);
    }
  for (const path of single(after)) {
    const text = at(after, path);
    const owner = path.replace(/\.\w+$/, "");
    if (at(before, owner) === at(after, owner)) continue;
    if (at(before, path) !== text || !at(before, owner)) continue;
    const words = String(text ?? "");
    const asks = asksOf(after, path);
    for (const link of linksOf(before, path, words, asks)) {
      const blocks = at(after, link.path);
      if (blocks === "original" || !Array.isArray(blocks)) continue;
      if (sameBlocks(at(before, link.path), blocks)) continue;
      if (!follows(before, link) || follows(after, link)) continue;
      const said = sayBlocks(after, blocks);
      if (!said) continue;
      const old = String(at(next, path) ?? "");
      const line = path === "company.text" ? link.text : words;
      const put_ = `${path === "company.text" ? "" : HEAD.exec(line)![0]}${said}。`;
      const at_ = line ? old.indexOf(line) : 0;
      if (at_ < 0) continue;
      const whole = old.slice(0, at_) + put_ + old.slice(at_ + line.length);
      if (whole.length <= (path.startsWith("roles.") ? 300 : 600))
        next = put(next, path, whole);
    }
  }
  return next;
}
