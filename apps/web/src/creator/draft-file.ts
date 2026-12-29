/** Files a draft is kept in or sent as, and reading whatever is brought. */
import {
  LIMITS,
  readPack,
  type CardPack,
} from "../../../../packages/rules/src/mods/pack.ts";
import type { SavedTest } from "./bench.ts";
import {
  checkDraft,
  isRecord,
  withoutMarks,
} from "../../../../packages/rules/src/mods/draft.ts";
import { CLIP_FORMAT, type Clip, type Favourite } from "./clip.ts";
import { newId, withoutSpare } from "./model.ts";
import { withFaces, withoutDrawn } from "./pictures.ts";
import { checkVersionCount, mark, type DraftHistory } from "./versions.ts";

export { checkDraft };
export const DRAFT_FORMAT = "nomad-draft/1";
export type Brought = {
  pack: CardPack;
  tests: SavedTest[];
  history?: DraftHistory;
  /** A draft may be unfinished; a finished pack is not. */
  draft: boolean;
};
export type Reading = {
  packs: Brought[];
  favourites: Favourite[];
  clip?: Clip;
  /** What could not be opened, while the rest could. */
  wrong: string[];
};
export const MAX_BACKUP_BYTES = 200 * 1024 * 1024;

/** The pack as others get it: drawn faces, no marks, nothing unused. */
export const finishDraft = async (pack: CardPack): Promise<CardPack> =>
  readPack(withoutSpare(await withFaces(withoutMarks(pack))));

/** Drafts just as they are: with mistakes, tests and remarks. */
export const draftFile = (
  drafts: { pack: CardPack; tests?: SavedTest[]; history?: DraftHistory }[],
  mine: readonly Favourite[] = [],
) =>
  JSON.stringify({
    format: DRAFT_FORMAT,
    saved: Date.now(),
    drafts: drafts.map(({ pack, tests, history }) => ({
      pack,
      ...(tests?.length ? { tests } : {}),
      ...(history ? { history } : {}),
    })),
    ...(mine.length ? { favourites: mine } : {}),
  });

/** Mistakes an author can put right on the desk are fine, others are not. */
export function looseDraft(value: unknown): CardPack {
  const broken = new Error("草稿内容不完整，打不开");
  if (
    !isRecord(value) ||
    !isRecord(value.images) ||
    !Array.isArray(value.cards) ||
    typeof value.name !== "string"
  )
    throw broken;
  const pack = value as CardPack;
  let problems;
  try {
    problems = checkDraft(pack);
  } catch {
    throw broken;
  }
  const bad = problems.find(
    ({ at, text }) =>
      // Too much is for the author to thin out.
      !/最多|太大/.test(text) &&
      (/^(format|images|sounds)?(\.|$)/.test(at) ||
        /^应为一组|不是卡$|^没有这种卡$|^这张卡还没有内容$/.test(text)),
  );
  if (bad) throw new Error(`草稿打不开：${bad.text}`);
  return pack;
}
const tidyTests = (v: unknown): SavedTest[] =>
  (Array.isArray(v) ? v : []).filter(
    (t) =>
      isRecord(t) &&
      typeof t.name === "string" &&
      typeof t.card === "string" &&
      typeof t.hash === "string" &&
      isRecord(t.setup) &&
      Array.isArray(t.moves) &&
      Array.isArray(t.expect),
  );
/** History addresses data by content. Never trust imported database keys. */
function readHistory(raw: unknown): DraftHistory {
  const bad = Error("历史版本格式不完整");
  if (!isRecord(raw) || !Array.isArray(raw.versions) || !isRecord(raw.media))
    throw bad;
  const { versions, media } = raw;
  checkVersionCount(versions);
  const used: Record<string, string> = {};
  const times = new Set<number>();
  const checked = versions.map((v) => {
    if (
      !isRecord(v) ||
      !Number.isSafeInteger(v.at) ||
      v.at <= 0 ||
      v.at >= 1e15 ||
      times.has(v.at) ||
      typeof v.name !== "string" ||
      (v.auto !== undefined && typeof v.auto !== "boolean") ||
      !isRecord(v.pack) ||
      !Array.isArray(v.tests)
    )
      throw bad;
    times.add(v.at);
    const tests = tidyTests(v.tests);
    if (tests.length !== v.tests.length) throw Error("历史版本里的测试有损坏");
    let bytes = 0;
    const expand = (files: unknown) => {
      if (!isRecord(files)) throw bad;
      return Object.fromEntries(
        Object.entries(files).map(([name, ref]) => {
          if (typeof ref !== "string" || !Object.hasOwn(media, ref))
            throw Error("历史版本缺少图片或音效");
          const data = media[ref];
          if (!Object.hasOwn(used, ref)) {
            if (typeof data !== "string" || mark(data) !== ref)
              throw Error("历史版本里的图片或音效有损坏");
            used[ref] = data;
          }
          bytes += data.length;
          if (bytes > MAX_BACKUP_BYTES) throw Error("历史版本展开后太大");
          return [name, data];
        }),
      );
    };
    const { pack } = v;
    looseDraft({
      ...pack,
      images: expand(pack.images),
      ...(pack.sounds !== undefined ? { sounds: expand(pack.sounds) } : {}),
    });
    return {
      at: v.at,
      name: v.name,
      ...(v.auto ? { auto: true } : {}),
      pack: pack as CardPack,
      tests,
    };
  });
  return { versions: checked, media: used };
}
function readClip(v: Record<string, any>): Clip {
  const { format: _, ...clip } = v;
  const files = (list: unknown) =>
    isRecord(list) &&
    Object.values(list).every(
      (data) => typeof data === "string" && /^data:(image|audio)\//.test(data),
    );
  const good =
    clip.kind === "cards"
      ? Array.isArray(clip.cards) && files(clip.images) && files(clip.sounds)
      : clip.kind === "skill"
        ? isRecord(clip.skill) &&
          typeof clip.skill.type === "string" &&
          files(clip.sounds)
        : clip.kind === "blocks" &&
          Array.isArray(clip.blocks) &&
          clip.blocks.every((b: unknown) => isRecord(b) && !!b.do) &&
          files(clip.sounds);
  if (!good) throw new Error("复制的内容不完整");
  return clip as Clip;
}
/** Reads a pack, a draft, a backup, several packs, or something copied. */
export function readBrought(text: string): Reading {
  if (text.length > MAX_BACKUP_BYTES) throw new Error("文件太大");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("这不是卡包或草稿文件");
  }
  const out: Reading = { packs: [], favourites: [], wrong: [] };
  for (const item of Array.isArray(value) ? value : [value]) {
    if (!isRecord(item)) throw new Error("这不是卡包或草稿文件");
    if (item.format === CLIP_FORMAT) out.clip = readClip(item);
    else if (item.format === DRAFT_FORMAT) {
      const drafts = Array.isArray(item.drafts) ? item.drafts : [];
      for (const draft of drafts)
        try {
          const brought: Brought = {
            pack: withoutDrawn(looseDraft(draft?.pack)),
            tests: tidyTests(draft?.tests),
            draft: true,
          };
          if (
            draft.tests !== undefined &&
            (!Array.isArray(draft.tests) ||
              draft.tests.length !== brought.tests.length)
          )
            out.wrong.push(`${brought.pack.name}：损坏的测试没有恢复`);
          if (draft.history !== undefined)
            try {
              brought.history = readHistory(draft.history);
            } catch (e) {
              out.wrong.push(
                `${brought.pack.name}：${(e as Error).message}，历史版本未恢复`,
              );
            }
          out.packs.push(brought);
        } catch (e) {
          // One broken draft must not cost a whole backup.
          if (drafts.length === 1) throw e;
          out.wrong.push(
            `${draft?.pack?.name ?? "一份草稿"}：${(e as Error).message}`,
          );
        }
      for (const v of Array.isArray(item.favourites) ? item.favourites : [])
        if (isRecord(v) && typeof v.name === "string" && isRecord(v.clip)) {
          const clip = readClip(v.clip);
          if (clip.kind !== "cards")
            out.favourites.push({
              id: newId(),
              name: v.name.slice(0, 24),
              clip,
            });
        }
    } else if (item.format === "nomad-diy/1")
      throw new Error("这是同人卡的模组清单，请在工坊里导入");
    else {
      if (text.length > LIMITS.bytes * 1.4)
        throw new Error("卡包太大，最多 8 MB");
      // Drawn again from their settings, so everything can still be changed.
      out.packs.push({
        pack: withoutDrawn(readPack(item)),
        tests: [],
        draft: false,
      });
    }
  }
  if (!out.packs.length && out.wrong.length) throw new Error(out.wrong[0]);
  if (!out.packs.length && !out.clip && !out.favourites.length)
    throw new Error("文件里什么也没有");
  return out;
}
export const fileDate = (at = new Date()) =>
  [at.getFullYear(), at.getMonth() + 1, at.getDate()]
    .map((v) => String(v).padStart(2, "0"))
    .join("-");
