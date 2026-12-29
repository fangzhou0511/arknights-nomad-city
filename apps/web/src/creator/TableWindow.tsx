/** All cards of one kind side by side, to change numbers and texts quickly. */
import { useRef, useState } from "react";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { SeriesWindow } from "./SeriesWindow.tsx";
import { Modal } from "../components/Modal.tsx";
import { at, KINDS, kindName, type Kind } from "./model.ts";
import { saveFile } from "./save-file.ts";
import {
  fill,
  parseCells,
  readTable,
  removeRows,
  rowsOf,
  setCell,
  show,
  TABLES,
  understand,
  writeCells,
  type Column,
  type Filled,
} from "./table.ts";

const told = ({ changed, added, skipped }: Filled) =>
  [
    changed || added
      ? [added && `新增 ${added} 项`, changed && `改了 ${changed} 格`]
          .filter(Boolean)
          .join("，")
      : "没有要改的",
    ...skipped.slice(0, 4),
    ...(skipped.length > 4 ? [`还有 ${skipped.length - 4} 处没有用上`] : []),
  ].join("；");

export function TableWindow({
  pack,
  first,
  onChange,
  onUndo,
  onGo,
  onClose,
}: {
  pack: CardPack;
  first: Kind;
  onChange: (next: CardPack, path: string) => void;
  /** Left out while there is nothing to take back. */
  onUndo?: () => void;
  onGo: (card: number) => void;
  onClose: () => void;
}) {
  const kinds = KINDS.filter((k) => TABLES[k.id]);
  const [kind, setKind] = useState<Kind>(TABLES[first] ? first : "role");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [series, showSeries] = useState(false);
  const [status, setStatus] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTableElement>(null);
  const { columns } = TABLES[kind]!;
  const rows = rowsOf(pack, kind);
  const chosen = new Set(rows.map((r) => r.id).filter((id) => ticked.has(id)));
  const take = (done: Filled) => {
    if (done.pack !== pack) onChange(done.pack, "table");
    setStatus(told(done));
  };
  const attempt = (run: () => Filled) => {
    try {
      take(run());
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "读不懂");
    }
  };
  const cell = (row: number, column: number) =>
    body.current?.querySelector<HTMLElement>(`[data-cell="${row}-${column}"]`);
  function keys(e: React.KeyboardEvent, row: number, column: number) {
    const el = e.target as HTMLInputElement;
    const down = e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing;
    if (!down && !(e.key.startsWith("Arrow") && el.tagName === "INPUT")) return;
    const step =
      down || e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    const next = cell(row + step, column);
    if (!next) return;
    e.preventDefault();
    next.focus();
    (next as HTMLInputElement).select?.();
  }
  function paste(e: React.ClipboardEvent, row: number, column: number) {
    const text = e.clipboardData.getData("text/plain");
    // One word goes into its field as usual.
    if (!/\t|\n./.test(text)) return;
    const cells = parseCells(text);
    if (cells.length < 2 && cells[0]?.length < 2) return;
    e.preventDefault();
    attempt(() => fill(pack, kind, row, columns.slice(column), cells));
  }
  return (
    <Modal
      title="表格"
      className="dossier-window mk-window mk-table"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-table-body">
        <div className="mk-bar">
          <div className="mk-seg" role="group" aria-label="看哪种卡">
            {kinds.map((k) => (
              <button
                type="button"
                key={k.id}
                aria-pressed={k.id === kind}
                onClick={() => {
                  setKind(k.id);
                  setTicked(new Set());
                  setStatus("");
                }}
              >
                {k.name} {rowsOf(pack, k.id).length || ""}
              </button>
            ))}
          </div>
          <span className="mk-gap-wide" />
          <button
            type="button"
            className="mk-red"
            disabled={!rows.length && !pack.series}
            onClick={() => showSeries(true)}
          >
            系列制卡
          </button>
          <button type="button" disabled={!onUndo} onClick={onUndo}>
            ↶ 撤销
          </button>
          <button
            type="button"
            disabled={!rows.length}
            onClick={() =>
              setStatus(
                saveFile(
                  `${pack.name}-${kindName(kind)}.csv`,
                  // Excel only takes it for UTF-8 with this mark in front.
                  `\ufeff${writeCells(pack, kind)}`,
                  "text/csv",
                ),
              )
            }
          >
            导出 CSV
          </button>
          <button type="button" onClick={() => file.current?.click()}>
            读入 CSV
          </button>
          <input
            hidden
            ref={file}
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              e.target.value = "";
              void picked?.arrayBuffer().then((data) => {
                let text: string;
                try {
                  text = new TextDecoder("utf-8", { fatal: true }).decode(data);
                } catch {
                  // What Excel writes on a Chinese system by default.
                  text = new TextDecoder("gb18030").decode(data);
                }
                attempt(() => readTable(pack, kind, text));
              });
            }}
          />
        </div>
        <p role="status">
          {status ||
            "可以从 Excel 复制一片格子贴进来，行数不够会自动新增。回车到下一行。"}
        </p>
        <div className="mk-table-view">
          <table ref={body}>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="全选"
                    checked={rows.length > 0 && chosen.size === rows.length}
                    onChange={(e) =>
                      setTicked(
                        new Set(e.target.checked ? rows.map((r) => r.id) : []),
                      )
                    }
                  />
                </th>
                {columns.map((c) => (
                  <th key={c.key}>{c.name}</th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, y) => (
                <tr key={r.id} className={chosen.has(r.id) ? "chosen" : ""}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`选中第 ${y + 1} 行`}
                      checked={chosen.has(r.id)}
                      onChange={(e) => {
                        const next = new Set(chosen);
                        if (e.target.checked) next.add(r.id);
                        else next.delete(r.id);
                        setTicked(next);
                      }}
                    />
                  </td>
                  {columns.map((c, x) => (
                    <td key={c.key} className={`t-${c.type}`}>
                      <Cell
                        column={c}
                        value={at(pack, `${r.path}.${c.key}`)}
                        label={`第 ${y + 1} 行${c.name}`}
                        spot={`${y}-${x}`}
                        onKey={(e) => keys(e, y, x)}
                        onPaste={(e) => paste(e, y, x)}
                        onChange={(v) =>
                          onChange(
                            setCell(pack, r, c, v),
                            `table.${r.id}.${c.key}`,
                          )
                        }
                      />
                    </td>
                  ))}
                  <td>
                    <button
                      type="button"
                      className="mk-link"
                      onClick={() => onGo(r.card)}
                    >
                      打开
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p>还没有{kindName(kind)}。</p>}
        </div>
        <div className="mk-bar">
          <button
            type="button"
            className="mk-red"
            onClick={() =>
              attempt(() =>
                fill(pack, kind, rows.length, columns, [
                  [`新${kindName(kind)} ${rows.length + 1}`],
                ]),
              )
            }
          >
            ＋ 新增一行
          </button>
          {chosen.size > 0 && (
            <button
              type="button"
              className="mk-del"
              onClick={() => {
                onChange(removeRows(pack, kind, chosen), "table");
                setTicked(new Set());
                setStatus(`删了 ${chosen.size} 项，点「撤销」可以拿回来`);
              }}
            >
              删除选中的 {chosen.size} 项
            </button>
          )}
        </div>
      </div>
      {series && (
        <SeriesWindow
          pack={pack}
          kind={kind}
          selected={rows.find((r) => chosen.has(r.id))?.card}
          close={() => showSeries(false)}
          open={onGo}
          apply={(next, message) => {
            onChange(next, "table.series");
            setStatus(message);
            setTicked(new Set());
            showSeries(false);
          }}
        />
      )}
    </Modal>
  );
}
function Cell({
  column: c,
  value,
  label,
  spot,
  onKey,
  onPaste,
  onChange,
}: {
  column: Column;
  value: unknown;
  label: string;
  spot: string;
  onKey: (e: React.KeyboardEvent) => void;
  onPaste: (e: React.ClipboardEvent) => void;
  onChange: (v: unknown) => void;
}) {
  /** What is being typed, kept while it is no number yet. */
  const [typed, setTyped] = useState<string | null>(null);
  const props = { "aria-label": label, "data-cell": spot, onKeyDown: onKey };
  if (c.type === "pick")
    return (
      <select
        {...props}
        value={String(value)}
        onPaste={onPaste}
        onChange={(e) =>
          onChange(c.options!.find(([id]) => String(id) === e.target.value)![0])
        }
      >
        {c.options!.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    );
  if (c.type === "flag")
    return (
      <input
        {...props}
        type="checkbox"
        checked={!!value}
        onChange={(e) => onChange(e.target.checked)}
      />
    );
  const input = {
    ...props,
    onPaste,
    value: typed ?? show(c, value),
    maxLength: c.most,
    onBlur: () => setTyped(null),
  };
  if (c.type === "long")
    return (
      <textarea
        {...input}
        rows={2}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  const wrong = typed !== null && understand(c, typed) === undefined;
  return (
    <input
      {...input}
      className={wrong ? "bad" : ""}
      title={c.type === "num" ? `${c.min} 到 ${c.max} 的整数` : undefined}
      inputMode={c.type === "num" ? "numeric" : undefined}
      onChange={(e) => {
        if (c.type === "text") return onChange(e.target.value);
        setTyped(e.target.value);
        const v = understand(c, e.target.value);
        if (v !== undefined && e.target.value.trim()) onChange(v);
      }}
    />
  );
}
