/** Display preferences never change a draft, its undo stack or exported effects. */
import { useMemo, useState } from "react";
import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import {
  BLOCKS,
  type Block,
} from "../../../../packages/rules/src/mods/blocks.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { Problem } from "../../../../packages/rules/src/mods/pack.ts";
import { fields, expressionRefs, type ReadRef } from "./source-fields.ts";
import { voiceAt } from "./model.ts";
import { explainField, fieldWords, speaking } from "./words.ts";
import { sayBlocks } from "./say-card.ts";
import { useEditing } from "./fields.tsx";
import "./block-display.css";
import { InlineValue } from "./BlockGlyphs.tsx";

const density = ["紧凑", "标准", "详细"] as const;
type View = { size: (typeof density)[number]; across: boolean };
const storage = "nomad.creator.block-view.v1";
function initial(): View {
  try {
    const v = JSON.parse(localStorage.getItem(storage) ?? "null");
    if (v && density.includes(v.size) && typeof v.across === "boolean")
      return { size: v.size, across: v.across };
  } catch {
    /* Private storage can be unavailable. */
  }
  return { size: "标准", across: false };
}
export function useBlockView() {
  const [view, setView] = useState(initial);
  function update(next: View) {
    setView(next);
    try {
      localStorage.setItem(storage, JSON.stringify(next));
    } catch {
      /* Keep this editor's setting. */
    }
  }
  const controls = (
    <span className="mk-block-view" role="group" aria-label="积木显示">
      <select
        aria-label="积木密度"
        value={view.size}
        onChange={(e) =>
          update({ ...view, size: e.target.value as View["size"] })
        }
      >
        {density.map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
      </select>
      <button
        type="button"
        aria-label="并排显示条件分支"
        title="并排显示条件分支，空间不足时自动上下排列"
        aria-pressed={view.across}
        onClick={() => update({ ...view, across: !view.across })}
      >
        {view.across ? "⇆ 分支并排" : "⇅ 分支竖排"}
      </button>
    </span>
  );
  return { view, controls };
}

const marks = {
  timing: ["◷", "时机"],
  condition: ["◇", "判断"],
  resource: ["◆", "资源"],
  choice: ["☷", "选择"],
  status: ["✧", "状态"],
  map: ["⌖", "地图"],
  loop: ["↻", "循环"],
  template: ["▣", "模板"],
  record: ["≡", "记录"],
  deck: ["▤", "牌堆"],
  action: ["▷", "行动"],
} as const;
export function family(b: Block) {
  if (b.bookRef) return "template";
  if (b.do === "if") return "condition";
  if (["addStatus", "dispelStatus", "flag"].includes(b.do)) return "status";
  if (["repeat", "while", "each", "break"].includes(b.do)) return "loop";
  if (
    ["choose", "together", "auction", "buildChoose", "allocate"].includes(b.do)
  )
    return "choice";
  if (["later", "oncePerRound", "signal"].includes(b.do)) return "timing";
  if (typeof b.do === "string" && b.do.startsWith("deck")) return "deck";
  if (
    [
      "routeGate",
      "regionGate",
      "siteYield",
      "siteBuilding",
      "regionGrant",
      "publicRoad",
      "lockRegion",
      "mapMark",
      "warnRegion",
      "explore",
      "city",
      "dock",
      "leaveMap",
      "harvest",
    ].includes(b.do)
  )
    return "map";
  switch (BLOCKS[b.do]?.group) {
    case "影响力":
    case "特殊影响力":
      return "map";
    case "资源":
      return "resource";
    case "记录":
      return "record";
    default:
      return "action";
  }
}
export function Caption({
  kind,
  label,
}: {
  kind: keyof typeof marks;
  label: string;
}) {
  const [icon, category] = marks[kind];
  return (
    <i>
      <span aria-hidden="true">{icon} </span>
      {label.startsWith(category) ? label : category + " · " + label}
    </i>
  );
}

/** The sentence builder has different fallbacks for incomplete and disabled effects. */
export function foldedWords(def: ModuleDef, b: Block, path: string) {
  try {
    const text = speaking(voiceAt(def, path), () => sayBlocks(def, [b]));
    return text.length > 100 ? text.slice(0, 99) + "…" : text;
  } catch {
    return "";
  }
}

const refNames: Record<Parameters<ReadRef>[0], string> = {
  zones: "记录",
  parts: "段落",
  pieces: "特殊影响力",
  formulas: "式子",
  goods: "自定资源",
  cards: "卡牌",
  events: "事件",
  sounds: "音效",
  images: "图片",
  resources: "资源",
  statuses: "状态",
  decks: "牌堆",
  entities: "实体",
  commands: "行动",
};
/** Work on the open effect only. Associate references with their nearest block. */
export function references(def: ModuleDef, effect: unknown, path: string) {
  const links = new Map<string, Set<string>>();
  const ref: ReadRef = (kind, name, _use, field) => {
    const r = RESOURCES.find((v) => v === name);
    if (kind === "resources" && !r) return;
    if (kind === "goods" && r) kind = "resources";
    const label =
      kind === "resources" && r
        ? RESOURCE_NAMES[r]
        : kind === "zones"
          ? def.zones?.[name]?.label
          : kind === "decks" && Array.isArray(def.decks)
            ? def.decks.find((d) => d?.id === name)?.name
            : kind === "entities"
              ? def.entities?.find((d) => d.id === name)?.name
              : kind === "commands"
                ? def.commands?.find((d) => d.id === name)?.label
                : kind === "cards"
                  ? [...(def.roles ?? []), ...(def.facilities ?? [])].find(
                      (c) => c?.id === name,
                    )?.name
                  : undefined;
    let current = field;
    while (current.length > path.length) {
      const here = links.get(current);
      if (here) {
        const title =
          label && label !== name && kind !== "resources"
            ? label + " (" + name + ")"
            : label || name;
        here.add(refNames[kind] + " · " + title);
        break;
      }
      const i = current.lastIndexOf(".");
      if (i < 0) break;
      current = current.slice(0, i);
    }
  };
  try {
    fields(effect, path, {
      inactive: true,
      block(b, at) {
        const set = new Set<string>();
        links.set(at, set);
        if (b.bookRef?.id) set.add("模板 · " + b.bookRef.id);
      },
      ref,
      expression(value, at, text) {
        expressionRefs(value, text, at, def.formulas ?? {}, ref, () => {});
      },
    });
  } catch {
    /* Keep partial hints when a draft's shape is being repaired. */
  }
  return links;
}
export function PeerSelect({
  items,
  jump,
}: {
  items: Map<string, string>;
  jump: (path: string) => void;
}) {
  return (
    <label className="mk-peer">
      同一引用
      <select
        aria-label="定位有相同引用的积木"
        value=""
        onChange={(e) => {
          if (e.target.value) jump(e.target.value);
        }}
      >
        <option disabled value="">
          选择积木（{items.size}）
        </option>
        {Array.from(items, ([p, label], i) => (
          <option key={p} value={p}>
            {i + 1} · {label}
          </option>
        ))}
      </select>
    </label>
  );
}
export function ReferenceStrip({
  refs,
  onOpen,
}: {
  refs?: Set<string>;
  onOpen: () => void;
}) {
  const { pack } = useEditing();
  if (!refs?.size) return null;
  return (
    <div className="mk-link-strip">
      <button type="button" onClick={onOpen}>
        积木导航 ↗
      </button>
      {Array.from(refs, (v) => {
        const id = v.startsWith("模板 · ") ? v.slice(5) : "";
        const title =
          id &&
          Array.isArray(pack.skillBook) &&
          pack.skillBook.find((s) => s?.id === id)?.name;
        return (
          <span key={v}>
            {typeof title === "string" && title ? "模板 · " + title : v}
          </span>
        );
      })}
    </div>
  );
}

export function FieldShortcuts({
  block,
  path,
  selected,
  size,
  issues,
  edit,
}: {
  block: Block;
  path: string;
  selected: boolean;
  size: View["size"];
  issues: Problem[];
  edit: (path: string, field: string) => void;
}) {
  const { def, base, set } = useEditing();
  const params = useMemo(() => {
    const defn = BLOCKS[block.do];
    if (!defn) return [];
    const all = Object.entries(defn.fields).filter(
      ([key, f]) =>
        !["blocks", "choices", "answers"].includes(f.type) &&
        (!f.optional || block[key] !== undefined || key === "count") &&
        !(
          block.do === "variable" &&
          ["remove", "reset"].includes(block.op) &&
          key === "to"
        ),
    );
    const list = all.map(([key, f]) => {
      let text = "";
      try {
        text =
          f.type === "flag"
            ? block[key]
              ? "是"
              : "否"
            : speaking(voiceAt(def, path), () => fieldWords(block, key));
      } catch {
        /* Keep the label selectable. */
      }
      return { key, label: f.label, text, type: f.type };
    });
    if (block.when !== undefined)
      list.push({
        key: "when",
        label: "条件",
        text: speaking(voiceAt(def, path), () => explainField(block.when)),
        type: "cond",
      });
    return list;
  }, [block, path, def]);
  const shown = params.filter(
    (p) =>
      selected ||
      size === "详细" ||
      (size === "标准" && ["num", "res", "cond"].includes(p.type)),
  );
  if (!shown.length && !issues.some((p) => p.at !== base + "." + path))
    return null;
  return (
    <div className="mk-block-fields">
      {issues.map((issue, i) => {
        const sub = issue.at.slice(base.length + 1);
        if (!sub.startsWith(path + ".")) return null;
        const key = sub.slice(path.length + 1).split(".")[0];
        const label = params.find((p) => p.key === key)?.label;
        return (
          <button
            type="button"
            key={i}
            className="mk-edit-error"
            onClick={() => edit(path, sub)}
          >
            修正{label ? "「" + label + "」" : ""} · {issue.text}
          </button>
        );
      })}
      {shown.map(({ label, key, text, type }) => {
        const value = block[key];
        const resource =
          type === "res" &&
          value &&
          typeof value === "object" &&
          Object.keys(value).length === 1
            ? RESOURCES.find((r) => Number.isSafeInteger(value[r]))
            : undefined;
        const n = resource
          ? value[resource]
          : type === "num"
            ? value
            : undefined;
        const address = path + "." + key + (resource ? "." + resource : "");
        const direct =
          selected && Number.isSafeInteger(n) && n >= 0 && n <= 999;
        const name = label + (resource ? " " + RESOURCE_NAMES[resource] : "");
        return (
          <span
            className="mk-field-keys"
            key={key}
            data-problem={
              issues.some(
                (p) =>
                  p.at === base + "." + path + "." + key ||
                  p.at.startsWith(base + "." + path + "." + key + "."),
              )
                ? "true"
                : undefined
            }
          >
            {direct && (
              <button
                type="button"
                aria-label={"积木内减少" + name}
                disabled={n <= (resource ? 1 : 0)}
                onClick={() => set(address, n - 1)}
              >
                −
              </button>
            )}
            <button
              type="button"
              onClick={() => edit(path, address)}
              aria-label={"编辑" + label + (text ? " " + text : "")}
            >
              {label}
              {text && (
                <strong>
                  {text.length > 32 ? text.slice(0, 31) + "…" : text}
                </strong>
              )}
            </button>
            {direct && (
              <button
                type="button"
                aria-label={"积木内增加" + name}
                disabled={n >= 999}
                onClick={() => set(address, n + 1)}
              >
                ＋
              </button>
            )}
            {selected && !block.bookRef && (
              <InlineValue
                key={address + "|" + String(resource ? n : value)}
                path={address}
                field={key}
                type={type}
                value={resource ? n : value}
                label={name}
                block={block}
              />
            )}
          </span>
        );
      })}
    </div>
  );
}
