/**
 * The words of a dilemma as the printed ones set them: every skill on a line
 * of its own behind a coloured label, ruled off from the next.
 */
/** What a side can do, in the order it is asked about. */
export type SkillKind =
  "立即" | "快速行动" | "特殊行动" | "不占行动" | "剩余游戏" | "分数结算时";
/** 未使用 and 已使用 on the card, for each marker that moves between them. */
export type Track = {
  kind: "round" | "once";
  /** Whose it is, said where there are several. */
  skill?: SkillKind;
  /** Which one of the skills with that label, from 0. */
  nth?: number;
};
/** Behind which label each marker stands; -1 where the text has none for it. */
export function placed(
  tracks: readonly Track[],
  labels: readonly string[],
): number[] {
  const taken = new Set<number>();
  // One that two actions share is printed under a label for both.
  const both = labels.indexOf("战术行动");
  return tracks.map(({ skill, nth = 0 }) => {
    if (!skill && tracks.length > 1 && both >= 0 && !taken.has(both)) {
      taken.add(both);
      return both;
    }
    const same = labels.flatMap((v, i) => (v === skill ? [i] : []));
    const at =
      same[nth] !== undefined && !taken.has(same[nth])
        ? same[nth]
        : (same.find((i) => !taken.has(i)) ?? -1);
    if (at >= 0) taken.add(at);
    return at;
  });
}

const LABEL =
  /^(立即|剩余游戏|快速行动|特殊行动|主要行动|战术行动|不占行动|分数结算时)\s*[：:]\s*/;
const SCORING =
  /^(?:终局|最终(?:结算|计分)|分数结算|游戏结束)(?:时|计分)?\s*[：:，,]?\s*/;
const LASTING =
  /^(?:以后|从此|此后|每次|每回合|每个?收尾|收尾阶段|每当|[^。，：]{2,14}(?:时|后|前)[：，])/;
const ACTIONS: string[] = ["快速行动", "特殊行动", "不占行动"];

/** Labels at the start of a line, for texts whose author wrote them. */
export const tagged = (words: string) =>
  words.replace(new RegExp(LABEL.source, "gm"), "[$1]");

export function laidOut(text: string, kinds: readonly SkillKind[]): string {
  const sentences = text
    .split(/(?<=。)|\n/)
    .map((v) => v.trim())
    .filter(Boolean);
  const actions = kinds.filter((v) => ACTIONS.includes(v));
  const lasts = kinds.includes("剩余游戏");
  const groups: { label: string; lines: string[] }[] = [];
  for (const sentence of sentences) {
    const said = LABEL.exec(sentence);
    let label = said?.[1] ?? "";
    let rest = said ? sentence.slice(said[0].length) : sentence;
    const last = groups.at(-1);
    if (!label && SCORING.test(sentence)) {
      label = "分数结算时";
      rest = sentence.replace(SCORING, "");
    } else if (!label && LASTING.test(sentence) && (lasts || !kinds.length))
      label = "剩余游戏";
    else if (!label && !last)
      label = kinds.includes("立即")
        ? "立即"
        : actions.length === 1
          ? actions[0]
          : lasts
            ? "剩余游戏"
            : "";
    // 收尾阶段任意次： at the head of a skill is printed bold.
    if (label)
      rest = rest
        .replace(/^([^\s，。：[\]*]{2,14}：)(?=.)/, "**$1**")
        .replace(
          /^([^，。：[\]*]{0,8}每累计[^，。：[\]*]{2,20}：)(?=.)/,
          "**$1**",
        );
    if (label || !last) groups.push({ label, lines: [rest] });
    else if (sentences.length < 9) last.lines.push(rest);
    else last.lines[last.lines.length - 1] += rest;
  }
  return groups
    .map(({ label, lines }, i) => {
      const before = groups[i - 1]?.label;
      const rule = before && label ? "[分隔线]\n" : "";
      return `${rule}${label && `[${label}]`}${lines.join("\n")}`;
    })
    .join("\n");
}
