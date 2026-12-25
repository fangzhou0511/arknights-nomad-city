/**
 * Rules an entrepreneur can have once each: points become something else, a
 * special action is changed for another. A pack keeps every one of them in a
 * field of its own; to an author they are blocks of a lasting skill.
 */
import type { ExpertDef } from "../../../../packages/rules/src/mods/compile.ts";

type Kind = "text" | "long" | "words" | "num" | "flag";
export type Extra = {
  key: keyof ExpertDef &
    (
      | "guest"
      | "convert"
      | "onMain"
      | "scoreChange"
      | "stack"
      | "extraSite"
      | "patternNote"
      | "sharedLevel"
    );
  label: string;
  hint: string;
  start: unknown;
  /** What its blocks wait for; without it there are none. */
  inside?: string;
  /** Names its condition may use; left out where it has none. */
  given?: string[];
  rows?: [string, string, Kind, string?][];
  /** Names its words may use. */
  names?: string[];
  /** Another way to say it is offered instead; older cards may have it. */
  old?: boolean;
};
export const EXTRAS: Extra[] = [
  {
    key: "scoreChange",
    label: "得分失分换成别的",
    hint: "满足条件时，分数不动，改成做里面的积木",
    start: { when: "true", do: [], text: "分数变化改为其他效果" },
    inside: "分数不动，改成：",
    given: [],
    rows: [["text", "对局记录里怎么说", "words", "{n} 是这次几分"]],
    names: ["n"],
  },
  {
    key: "onMain",
    label: "主要行动之前先做",
    hint: "有人做主要行动，还没开始时，先做里面的积木",
    start: { when: "true", do: [] },
    inside: "他行动之前，我先：",
    given: ["actor", "action"],
  },
  {
    key: "convert",
    label: "特殊行动换成别的",
    hint: "发动城市样式的特殊行动时，可以改做里面的积木",
    start: { label: "转换特殊行动", when: "true", required: 1, do: [] },
    inside: "换成做这些：",
    given: [],
    rows: [
      ["label", "名字", "text"],
      ["required", "要用掉几个标记", "num"],
      ["forced", "只能换，不能不换", "flag"],
      ["badge", "小标签", "text"],
    ],
  },
  {
    key: "guest",
    label: "给对手开放的行动",
    hint: "对手在自己的回合可以用它",
    start: { label: "使用企业家的行动", do: [] },
    inside: "对手用的时候，做这些：",
    given: ["actor"],
    rows: [["label", "行动名字", "words"]],
    names: ["actor"],
    old: true,
  },
  {
    key: "stack",
    label: "可以叠建",
    hint: "把设施建在自己已有的设施上面",
    start: { points: "more" },
    given: ["above", "below"],
  },
  {
    key: "extraSite",
    label: "可以建在专属区域",
    hint: "城市以外多一个放设施的地方",
    start: {
      when: "true",
      zone: "",
      name: "专属区域",
      label: "专属",
      hint: "",
    },
    given: [],
    rows: [
      ["name", "名字", "text"],
      ["label", "短名字", "text"],
      ["hint", "说明", "long"],
    ],
  },
  {
    key: "patternNote",
    label: "在城市样式上加说明",
    hint: "提醒大家这张样式的规则有变",
    start: { when: "true", label: "规则有变", source: "企业家", lines: [""] },
    given: ["pattern"],
    rows: [
      ["label", "标签", "text"],
      ["source", "来源", "text"],
      ["lines.0", "第一行", "text"],
      ["lines.1", "第二行", "text"],
    ],
  },
  {
    key: "sharedLevel",
    label: "企业等级按别的算",
    hint: "看一家企业合作到几级时，不看自己的，按这里算",
    start: "level(company, actor)",
  },
];
export const extraOf = (type: string) =>
  EXTRAS.find((v) => `extra.${v.key}` === type);
