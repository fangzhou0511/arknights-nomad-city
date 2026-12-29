/** From the settings of a card to the pictures of all its sides. */
import type {
  CompanyDef,
  FaceStyle,
  ModuleDef,
  RoleDef,
} from "../../../../../packages/rules/src/mods/compile.ts";
import type { CardPack } from "../../../../../packages/rules/src/mods/pack.ts";
import { resolveDesign } from "../../../../../packages/rules/src/mods/design.ts";
import { RESOURCE_NAMES } from "../../../../../packages/rules/src/data.ts";
import { assetUrl } from "../../resource-media.ts";
import { describe, plain } from "../words.ts";
import { alsoHere, sideBlocks, type SideOf } from "../dilemma.ts";
import { isStamped, skillsOf } from "../skills.ts";
import type { FaceKind, Painting } from "./draw.ts";
import type { SkillKind, Track } from "./skill-text.ts";

/** One side of a card that can be drawn. */
export type Side = {
  /** Path of what it belongs to inside the card, such as `roles.0`. */
  path: string;
  /** Path of the picture shown instead when the author has a whole one. */
  image: string;
  /** Which half of a dilemma. */
  half?: "a" | "b";
  kind: FaceKind;
  /** What the author calls it. */
  label: string;
  /** Name for a drawn picture. */
  key: string;
  /** The whole picture in use, if there is one. */
  whole?: string;
  painting: Painting;
};
export const addressOf = (
  images: Record<string, string>,
  key: string | undefined,
) => (!key ? undefined : key.startsWith("/") ? assetUrl(key) : images[key]);

export function withLayout(
  p: Painting,
  images: Record<string, string>,
  layout = p.style.layout,
): Painting {
  if (!layout) return p;
  return {
    ...p,
    style: { ...p.style, layout },
    frames: layout.layers.map((l) =>
      l.field === "image" ? addressOf(images, l.image) : undefined,
    ),
  };
}

/** The author's own picture for the background; the built ones have names. */
export type { FaceKind };
/** The side of a dilemma a face is of. */
export const sideOf = (path: string, half?: "a" | "b"): SideOf | undefined => {
  const i = /^expert\.dilemmas\.(\d)$/.exec(path)?.[1];
  return i === undefined
    ? undefined
    : { round: Number(i) * 2 + 1, half: half ?? "a" };
};
const sceneOf = ({ scene }: FaceStyle) =>
  scene && !/^(dossier|desk|view-[a-z]+)$/.test(scene) ? scene : undefined;
const has = (blocks: unknown, what: string) =>
  JSON.stringify(blocks ?? "").includes(`"do":"${what}"`);
/** What becomes of the card after its tactic, shown beside the skill. */
export const endingOf = (r: RoleDef): "use" | "stay" | "once" =>
  r.tactic === "original"
    ? /放回游戏盒|移出游戏|一次性/.test(r.tacticText)
      ? "once"
      : /持续留场|留在场上|留场|此牌上/.test(r.tacticText)
        ? "stay"
        : "use"
    : has(r.tactic, "stay")
      ? "stay"
      : has(r.tactic, "retire")
        ? "once"
        : "use";
const inWords = (blocks: unknown) =>
  Array.isArray(blocks)
    ? describe(blocks, "")
        .map((v) => v.text)
        .join("\n")
    : "";
/** The text for every level, taken apart from the one for the whole board. */
export function levelsOf(c: CompanyDef) {
  const found: { effect: string[]; reward: string[] }[] = Array.from(
    { length: 5 },
    () => ({ effect: [], reward: [] }),
  );
  let open: number[] = [];
  let gift = false;
  for (const line of c.text.split("\n")) {
    const head =
      /^\s*([1-5](?:\s*[、,，–~-]\s*[1-5])*)\s*级\s*(解锁特效|升级奖励|奖励|特效)?\s*[：:]\s*(.*)$/.exec(
        line,
      );
    if (head) {
      const [a, b] = head[1].split(/[–~-]/).map((v) => Number(v));
      open = b
        ? Array.from({ length: b - a + 1 }, (_, i) => a + i)
        : head[1].split(/[、,，]/).map(Number);
      gift = !!head[2]?.includes("奖励");
    }
    const text = (head ? head[3] : line).trim();
    if (text)
      for (const n of open)
        found[n - 1]?.[gift ? "reward" : "effect"].push(text);
  }
  return found.map(({ effect, reward }, i) => {
    const level = String(i + 1);
    if (!effect.length) {
      const words = inWords(c.effects?.[level]);
      if (words) effect.push(words);
    }
    if (!reward.length) {
      const deck = c.decks?.[level];
      const words = deck
        ? `从「${deck.label}」抽 1 张角色牌`
        : inWords(c.rewards?.[level]);
      if (words) reward.push(words);
    }
    const both = effect.length > 0 && reward.length > 0;
    return {
      special: effect.length > 0,
      text: [
        ...effect,
        ...(both ? [`升级奖励：${reward.join("\n")}`] : reward),
      ].join("\n"),
    };
  });
}
const amounts = (v: Record<string, number> | undefined) =>
  Object.entries(v ?? {})
    .filter(([, n]) => n)
    .map(([k, n]) => `${n} ${RESOURCE_NAMES[k as "rock"] ?? k}`)
    .join("、");
const ROUND = ["一", "三", "五", "七"];
/** The labels a side's skills are printed with, and the markers they need. */
function skillsAt(
  def: ModuleDef,
  at: SideOf,
): { skills: SkillKind[]; tracks: Track[] } {
  const found = new Set<SkillKind>();
  const tracks: Track[] = [];
  const seen: Partial<Record<SkillKind, number>> = {};
  /** The marker of the side itself, which several may share. */
  let shared: Track | undefined;
  // It belongs to the rules; the face shows what is so.
  const marked = !!def.expert!.dilemmas[(at.round - 1) / 2].marked?.includes(
    at.half.toUpperCase() as "A",
  );
  const timing = {
    quick: "快速行动",
    main: "特殊行动",
    free: "不占行动",
  } as const;
  for (const { type, tab } of skillsOf(def, at)) {
    if (type === "now") {
      if (
        sideBlocks(def, at).some((b) => !b.off) ||
        alsoHere(def, at).some((v) => v.sure)
      )
        found.add("立即");
    } else if (type === "score") found.add("分数结算时");
    else if (!tab.startsWith("expert.actions.")) found.add("剩余游戏");
    else {
      const a = def.expert!.actions![Number(tab.split(".")[2])];
      const skill = timing[a.timing];
      found.add(skill);
      const nth = (seen[skill] = (seen[skill] ?? -1) + 1);
      if (!isStamped(a) || (!a.own && !marked)) continue;
      const kind = a.once ? "once" : "round";
      if (!a.own && shared) {
        delete shared.skill;
        if (kind === "round") shared.kind = kind;
        continue;
      }
      const track: Track = { kind, skill, nth };
      if (!a.own) shared = track;
      tracks.push(track);
    }
  }
  if (marked && !shared) tracks.unshift({ kind: "round" });
  return { skills: [...found], tracks };
}

/** Every side of a card, in the order they are shown to the author. */
export function sidesOf(pack: CardPack, def: ModuleDef): Side[] {
  const out: Side[] = [];
  const goods = pack.cards.flatMap((c) =>
    (c.scenario?.goods ?? []).map((v) => ({
      name: v.name,
      color: v.color,
      src: addressOf(pack.images, v.image),
    })),
  );
  const start = (
    v: { id: string; name: string; image?: string; face?: FaceStyle },
    path: string,
    label: string,
  ) => {
    const style = v.face ?? {};
    return {
      side: { path, image: `${path}.image`, label, key: v.id, whole: v.image },
      common: {
        name: v.name,
        seed: v.id,
        style,
        art: addressOf(pack.images, style.art),
        scene: addressOf(pack.images, sceneOf(style)),
        goods,
      },
      print: (key: string, own: string | undefined) =>
        style.print?.[key] ?? own ?? "",
      printed: (key: string) => style.print?.[key] !== undefined,
    };
  };
  const add = (
    side: Omit<Side, "painting" | "kind">,
    painting: Painting,
  ): void => {
    // Paint from a copy. Keep authored styles separate from inherited defaults.
    const design = resolveDesign(pack.design, painting.style.design);
    if (design) {
      const backdrop = addressOf(pack.images, design.backdrop);
      painting = {
        ...painting,
        style: {
          ...painting.style,
          design,
          tint: painting.style.tint ?? design.accent,
          ink: painting.style.ink ?? design.ink,
        },
        scene: painting.style.scene
          ? painting.scene
          : (backdrop ?? painting.scene),
        logo: addressOf(pack.images, design.icon),
        backdrop,
      };
    }
    out.push({
      ...side,
      kind: painting.kind,
      painting: withLayout(painting, pack.images),
    });
  };

  const e = def.expert;
  if (e) {
    const { side, common, print, printed } = start(e, "expert", "企业家牌");
    const raw = (key: string) => (printed(key) ? { raw: true } : {});
    add(side, {
      ...common,
      ...raw("text"),
      kind: "expert",
      text: print("text", def.note),
    });
    const face = addressOf(pack.images, e.avatar);
    e.dilemmas.forEach((d, i) => {
      for (const half of ["a", "b"] as const) {
        const S = half.toUpperCase() as "A" | "B";
        const place = d.face?.place?.[S];
        const { skills, tracks } = skillsAt(def, { round: i * 2 + 1, half });
        const words = d.face?.print ?? {};
        const story = words[`story${S}`];
        add(
          {
            path: `expert.dilemmas.${i}`,
            image: `expert.dilemmas.${i}.${half === "a" ? "image" : "back"}`,
            half,
            label: `第 ${i * 2 + 1} 回合 ${S}`,
            key: `${e.id}-${i * 2 + 1}${half}`,
            // One picture of the author's own counts for both halves.
            whole: half === "a" ? d.image : d.back || d.image,
          },
          {
            ...common,
            kind: "dilemma",
            name: `第${ROUND[i]}回合 · ${words[`title${S}`] || (half === "a" ? "抉择一" : "抉择二")}`,
            style: {
              tint: common.style.tint,
              badge: common.style.badge,
              align: common.style.align,
              figure: common.style.figure,
              scene: common.style.scene,
              ...d.face,
              layout:
                (half === "a" ? d.face?.layoutA : d.face?.layoutB) ??
                d.face?.layout,
              ...(story ? { print: { story } } : {}),
            },
            avatar:
              face ??
              (e.image && !e.image.startsWith("/") ? undefined : common.art),
            scene: d.face?.scene
              ? addressOf(pack.images, sceneOf(d.face))
              : common.scene,
            letter: S,
            skills,
            place,
            ...(tracks.length ? { tracks } : {}),
            text: words[half] ?? d[half],
            raw: words[half] !== undefined,
          },
        );
      }
    });
  }
  const c = def.company;
  if (c) {
    const { side, common, printed, print } = start(c, "company", "企业板");
    add(side, {
      ...common,
      kind: "company",
      levels: levelsOf(c).map((v, i) => ({
        ...v,
        text: print(String(i + 1), v.text),
        raw: printed(String(i + 1)),
      })),
    });
  }
  def.roles?.forEach((r, i) => {
    const { side, common, print, printed } = start(r, `roles.${i}`, r.name);
    add(side, {
      ...common,
      kind: "role",
      skills: r.skills,
      strategy: print("strategy", r.strategyText),
      tactic: print("tactic", r.tacticText),
      rawStrategy: printed("strategy"),
      rawTactic: printed("tactic"),
      ending: endingOf(r),
    });
  });
  def.facilities?.forEach((f, i) => {
    const at = `facilities.${i}`;
    const { side, common, print, printed } = start(f, at, f.name);
    add(side, {
      ...common,
      kind: "facility",
      color: f.color,
      cost: f.cost ?? {},
      cash: f.cashCost,
      points: f.points,
      unique: f.unique,
      text: print("text", f.text || inWords(f.entry)),
      raw: printed("text"),
      entry: f.entry === "original" || !!f.entry?.length,
    });
  });
  def.patterns?.forEach((p, i) => {
    const at = `patterns.${i}`;
    const { side, common, print, printed } = start(p, at, p.name);
    add(side, {
      ...common,
      kind: "pattern",
      level: p.level,
      score: p.score,
      shape: p.shape,
      text: print("text", p.description),
      raw: printed("text"),
      special: p.special === "original" || !!p.special?.length,
    });
  });
  def.scenario?.events?.cards.forEach((v, i) => {
    const at = `scenario.events.cards.${i}`;
    const { side, common, print } = start(v, at, `探索 · ${v.name}`);
    add(side, {
      ...common,
      kind: "event",
      tier: v.tier,
      resource: v.resource,
      amount: v.amount,
      options: v.options.map((o, n) => {
        const own = plain(o.label);
        const [pay, gain] = [amounts(o.cost), amounts(o.gain)];
        const deal = [pay && `支付 ${pay}`, gain && `获得 ${gain}`]
          .filter(Boolean)
          .join("，");
        return print(
          `o${n}`,
          deal && !/\d/.test(own) ? `${own}：${deal}` : own,
        );
      }),
      raw: v.options.map((_, n) => common.style.print?.[`o${n}`] !== undefined),
    });
  });
  def.scenario?.awards?.cards.forEach((v, i) => {
    const at = `scenario.awards.cards.${i}`;
    const { side, common, print, printed } = start(v, at, `授勋 · ${v.name}`);
    const when = [
      v.take?.length && "立即",
      v.use && "快速行动",
      v.points !== undefined && v.points !== "" && "分数结算时",
      v.cleanup?.length && "",
    ].filter((x) => x !== undefined && x !== false && x !== 0);
    const tag =
      when.length === 1 &&
      when[0] &&
      !/^(立即|快速行动|分数结算|拿到|留着|每|终局)/.test(v.text)
        ? `${when[0]}：`
        : "";
    add(side, {
      ...common,
      kind: "award",
      text: print("text", tag + v.text),
      raw: printed("text"),
    });
  });
  return out;
}
/** What has to be loaded before a side can be drawn. */
export const needs = ({ painting: p }: Side) =>
  [
    p.art,
    p.scene,
    p.logo,
    p.backdrop,
    p.kind === "dilemma" ? p.avatar : undefined,
    ...(p.goods ?? []).map((v) => v.src),
    ...(p.frames ?? []),
  ].filter((v): v is string => !!v);
