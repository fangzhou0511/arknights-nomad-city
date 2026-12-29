import { useState } from "react";
import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import {
  BLOCKS,
  type Block,
  type FieldType,
} from "../../../../packages/rules/src/mods/blocks.ts";
import { ResourceToken } from "../components/TablePieces.tsx";
import { addressOf } from "./face/card.ts";
import { useEditing } from "./fields.tsx";
import "./block-glyphs.css";

/** A computed value is never evaluated in the authoring view. */
export function Glyphs({ block: b, path }: { block: Block; path: string }) {
  const { def, pack } = useEditing();
  const fields = BLOCKS[b.do]?.fields;
  if (!fields) return null;
  const chips = Object.entries(fields).flatMap(([k, f]) => {
    const value = b[k];
    if (f.type === "res" && value && typeof value === "object")
      return RESOURCES.filter((r) => value[r] !== undefined).map((r) => (
        <span
          key={k + r}
          title={f.label + " · " + RESOURCE_NAMES[r]}
          aria-label={RESOURCE_NAMES[r] + " " + String(value[r])}
        >
          <ResourceToken type={r} />
          {typeof value[r] === "number" ? value[r] : "ƒ"}
        </span>
      ));
    if ((f.type === "coin" || f.type === "good") && RESOURCES.includes(value))
      return [
        <span key={k} title={f.label + " · " + RESOURCE_NAMES[value as "cash"]}>
          <ResourceToken type={value} />
        </span>,
      ];
    return [];
  });
  const command =
    path.startsWith("parts.") && b.target === "commandTarget"
      ? def.commands?.find(
          (d) => d.part === path.split(".")[1] && d.selector?.kind === "entity",
        )
      : undefined;
  const entity = b.entity ?? (command ? command.selector?.template : undefined);
  const unit = entity && def.entities?.find((e) => e.id === entity);
  const status = ["addStatus", "dispelStatus"].includes(b.do)
    ? def.statuses?.find((v) => v.name === b.name)
    : undefined;
  const deck = b.deck && def.decks?.find((d) => d.id === b.deck);
  const actor =
    typeof b.who === "string"
      ? b.who
      : typeof b.target === "string"
        ? b.target
        : "";
  const ref =
    typeof b.card === "string" ? b.card.replace(/^['"]|['"]$/g, "") : "";
  const card = ref
    ? [
        ...(def.roles ?? []),
        ...(def.facilities ?? []),
        ...(def.patterns ?? []),
        def.expert,
        def.company,
      ].find((c) => c?.id === ref)
    : undefined;
  const art = card ? card.face?.art || card.image : deck?.cards?.[0]?.image;
  const src = typeof art === "string" ? addressOf(pack.images, art) : undefined;
  const icon = String(unit?.icon || status?.icon || (deck ? "▤" : "⌖"));
  const name =
    unit?.name ||
    status?.name ||
    card?.name ||
    deck?.name ||
    (
      {
        me: "自己",
        others: "其他玩家",
        players: "所有玩家",
        entity: "来源实体",
        commandTarget: "行动目标",
        commandTargets: "目标组",
        commandOwner: "目标所属玩家",
      } as Record<string, string>
    )[actor];
  if (!name && !chips.length) return null;
  return (
    <span className="mk-glyphs">
      {chips}
      {typeof name === "string" && name && (
        <span title={name}>
          {src ? (
            <img
              src={src}
              alt=""
              loading="lazy"
              draggable={false}
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
            />
          ) : (
            <span aria-hidden="true">{icon}</span>
          )}
          {name.length > 14 ? name.slice(0, 13) + "…" : name}
        </span>
      )}
    </span>
  );
}

export function ChildSummary({ block }: { block: Block }) {
  const tags: string[] = [];
  for (const [k, f] of Object.entries(BLOCKS[block.do]?.fields ?? {})) {
    if (!Array.isArray(block[k])) continue;
    if (f.type === "blocks")
      tags.push(
        (block.do === "if" ? (k === "then" ? "满足" : "否则") : f.label) +
          " " +
          block[k].length,
      );
    if (f.type === "choices" || f.type === "answers")
      tags.push(block[k].length + " 个选项");
  }
  return tags.length ? (
    <span className="mk-fold-counts">{tags.join(" · ")}</span>
  ) : null;
}

/** Commit from a small local buffer. Escape and Cancel leave undo untouched. */
export function InlineValue({
  path,
  label,
  type,
  value,
  block,
  field,
}: {
  path: string;
  label: string;
  type: FieldType;
  value: unknown;
  block: Block;
  field: string;
}) {
  const { set } = useEditing();
  const [draft, write] = useState<string | null>(null);
  const meta = BLOCKS[block.do]?.fields[field];
  if (type === "text" && String(value).includes("\n")) return null;
  if (type === "flag")
    return (
      <button
        type="button"
        aria-pressed={!!value}
        onClick={() => set(path, value && meta?.optional ? undefined : !value)}
      >
        {value ? "关掉" : "开启"}
      </button>
    );
  if (type === "enum" && meta?.options && block.do !== "variable")
    return (
      <select
        aria-label={"就地修改" + label}
        value={String(value ?? "")}
        onChange={(e) => set(path, e.target.value || undefined)}
      >
        {(meta.optional || !value) && <option value="">默认</option>}
        {meta.options.map(([k, t]) => (
          <option key={k} value={k}>
            {t}
          </option>
        ))}
      </select>
    );
  if (
    !["num", "cond", "text", "value", "res", "who", "id", "list"].includes(
      type,
    ) ||
    !["string", "number"].includes(typeof value)
  )
    return null;
  if (draft === null)
    return (
      <button
        type="button"
        title="在积木上修改"
        aria-label={"就地修改" + label}
        onClick={() => write(String(value))}
      >
        ✎
      </button>
    );
  const raw = type === "text" ? draft : draft.trim();
  const integer =
    (typeof value === "number" || type === "num" || type === "res") &&
    /^-?\d+$/.test(raw);
  const valid =
    (!!raw || (meta?.optional && type !== "res")) &&
    (!integer || Number.isSafeInteger(Number(raw)));
  const save = () => {
    if (!valid) return;
    const next = integer ? Number(raw) : raw || undefined;
    if (next !== value) set(path, next);
    write(null);
  };
  return (
    <span className="mk-inline-edit" onDragStart={(e) => e.stopPropagation()}>
      <input
        autoFocus
        aria-label={"就地修改" + label}
        value={draft}
        aria-invalid={!valid}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Escape") write(null);
            else save();
          }
        }}
      />
      <button type="button" disabled={!valid} onClick={save}>
        应用
      </button>
      <button type="button" onClick={() => write(null)}>
        取消
      </button>
    </span>
  );
}
