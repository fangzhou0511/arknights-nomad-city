import { useState } from "react";
import { TraceInspector } from "./TraceInspector.tsx";
import { Modal } from "../components/Modal.tsx";
import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import type { GameState } from "../../../../packages/rules/src/types.ts";
import type { Entry } from "../../../../packages/rules/src/mods/trace.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import { BLOCKS } from "../../../../packages/rules/src/mods/blocks.ts";
import { variableText } from "../../../../packages/rules/src/mods/variable-data.ts";
import { moduleId } from "../../../../packages/rules/src/mods/register.ts";
import {
  readVariable,
  holder,
  variableHome,
} from "../../../../packages/rules/src/mods/variables.ts";
import { at, slotAt, slotsOf } from "./model.ts";
import "./debug-action.css";

type Values = Map<string, string>;
/** Local previews keep only public counters, never hands, decisions, or private records. */
export function publicCounters(game: GameState, card: ModuleDef, hash: string) {
  const out: Values = new Map();
  const module = moduleId(hash, card.id);
  for (const p of game.players) {
    for (const key of RESOURCES)
      out.set(p.name + " · " + RESOURCE_NAMES[key], String(p.wallet[key]));
    for (const [site, data] of Object.entries(game.sites)) {
      const n = data.slots.filter((id) => id === p.id).length;
      if (n) out.set(p.name + " · 影响力（" + site + "）", String(n));
    }
    for (const [id, z] of Object.entries(card.zones ?? {})) {
      const v = z.variable;
      if (!v || z.see === "self" || holder(game, p, v) !== p) continue;
      const val = readVariable(
        game,
        z,
        p.fanState?.[variableHome(game, module, id, v)]?.[id],
        module,
      );
      out.set(
        (v.scope === "table" ? "全桌" : p.name) +
          " · " +
          (z.label || id) +
          " [" +
          id +
          "]",
        variableText(val),
      );
    }
  }
  return out;
}
export type Snapshot = { row: Entry; before: Values };
export type Preview = {
  frames: Snapshot[];
  end: Values;
  cursor: number;
  apply: () => void;
  fork: (
    index: number,
    patch: (game: GameState) => void,
  ) => {
    frames: Snapshot[];
    end: Values;
    note: string;
  };
};
function deltas(before: Values, after: Values) {
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((k) => before.get(k) !== after.get(k))
    .map(
      (k) => k + "　" + (before.get(k) ?? "0") + " → " + (after.get(k) ?? "0"),
    );
}
export function debugBlocks(card: ModuleDef) {
  const paths = new Map<string, string>();
  for (const slot of slotsOf(card)) {
    function visit(v: unknown, path: string) {
      if (!v || typeof v !== "object") return;
      if ("do" in v && typeof v.do === "string")
        paths.set(
          path,
          [slot.group, slot.label, BLOCKS[v.do]?.label ?? v.do, path]
            .filter(Boolean)
            .join(" · "),
        );
      for (const [key, child] of Object.entries(v))
        visit(child, path + "." + key);
    }
    visit(at(card, slot.path), slot.path);
  }
  return [...paths];
}
export function DebugControls({
  blocks,
  each,
  setEach,
  stops,
  toggle,
}: {
  blocks: string[][];
  each: boolean;
  setEach: (on: boolean) => void;
  stops: string[];
  toggle: (path: string) => void;
}) {
  const [query, search] = useState("");
  return (
    <details className="mk-debug">
      <summary>
        逐块调试{each ? " · 开" : ""}
        {stops.length ? " · " + stops.length + " 个断点" : ""}
      </summary>
      <label>
        <input
          type="checkbox"
          checked={each}
          onChange={(e) => setEach(e.target.checked)}
        />{" "}
        每次行动逐块查看
      </label>
      <small>
        选中断点后，执行到该积木的行动会先停在预览，确认后再更新试玩桌。
      </small>
      {blocks.length > 6 && (
        <input
          type="search"
          placeholder="查找断点"
          aria-label="查找断点"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      <div>
        {blocks
          .filter(
            ([path, text]) =>
              stops.includes(path) || text.includes(query.trim()),
          )
          .map(([path, text]) => (
            <label key={path}>
              <input
                type="checkbox"
                checked={stops.includes(path)}
                onChange={() => toggle(path)}
              />{" "}
              {text}
            </label>
          ))}
      </div>
      {!blocks.length && <small>这张卡没有可设置断点的积木。</small>}
    </details>
  );
}
export function DebugAction({
  preview,
  def,
  hash,
  stops,
  cancel,
  onLocate,
}: {
  preview: Preview;
  def: ModuleDef;
  hash: string;
  stops: string[];
  cancel: () => void;
  onLocate: (path: string) => void;
}) {
  const [i, seek] = useState(preview.cursor);
  const [fork, compare] = useState<ReturnType<Preview["fork"]>>();
  const { frames, end } = fork ?? preview;
  const { row, before } = frames[i];
  const changes = deltas(before, frames[i + 1]?.before ?? end);
  const local = row.module
    ? row.module === moduleId(hash, def.id)
    : row.card === def.name;
  const slot = local ? slotAt(def, row.path) : undefined;
  const next = frames.findIndex(
    ({ row: r }, j) =>
      j > i &&
      (r.module ? r.module === moduleId(hash, def.id) : r.card === def.name) &&
      stops.includes(r.path),
  );
  return (
    <Modal
      title="逐块调试"
      className="dossier-window mk-window mk-check"
      paged={false}
      onClose={cancel}
    >
      <div className="mk-setup-body">
        <strong>
          {i + 1} / {frames.length}　
          {local && stops.includes(row.path) ? "● 断点　" : ""}
          {row.actor} · {slot?.label} · {BLOCKS[row.block]?.label ?? row.block}
        </strong>
        <p>
          {row.path}　{row.comparisons?.join("，")}　{row.note}
        </p>
        <div className="mk-bench-row">
          <button disabled={!i} onClick={() => seek(i - 1)}>
            上一块
          </button>
          <button disabled={next < 0} onClick={() => seek(next)}>
            下一断点
          </button>
          <button disabled={!local} onClick={() => onLocate(row.path)}>
            回到积木
          </button>
        </div>
        <TraceInspector
          {...{ preview, hash, def, fork, compare, i, seek, local }}
        />
        <b>到下一块或行动结束时的变化</b>
        {changes.length ? (
          changes.map((t) => <div key={t}>{t}</div>)
        ) : (
          <p>公开资源、影响力、变量没有变化。</p>
        )}
        <small>
          本次行动已在副本结算。变化可包含连带效果，私密变量不显示。
          {frames.length >= 200 ? "只显示前 200 条。" : ""}
        </small>
        <div className="mk-bench-row">
          <button onClick={cancel}>取消本次行动</button>
          <button className="mk-red" disabled={!!fork} onClick={preview.apply}>
            完成本次行动
          </button>
        </div>
      </div>
    </Modal>
  );
}
export function MissingTriggers({
  def,
  rows,
  onLocate,
}: {
  def: ModuleDef;
  rows: Entry[];
  onLocate: (path: string) => void;
}) {
  const slots = slotsOf(def).filter((s) => at(def, s.path)?.length);
  const unused = slots.filter(
    (s) =>
      !rows.some((r) => r.card === def.name && r.path.startsWith(s.path + ".")),
  );
  if (!unused.length) return null;
  return (
    <details className="mk-debug">
      <summary>最近 50 步未进入的技能 · {unused.length}</summary>
      <small>
        未进入表示没有对应记录。请核对时机、持有者和触发对象，超出记录上限也可能缺失。
      </small>
      {unused.map((s) => (
        <button key={s.path} onClick={() => onLocate(s.path + ".0")}>
          {s.group} · {s.label}　{s.hint || "查看第一块"}
        </button>
      ))}
    </details>
  );
}
