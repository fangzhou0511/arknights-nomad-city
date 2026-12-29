import { useEffect, useMemo, useRef, useState } from "react";
import {
  checkLayout,
  layerFields,
  MAX_LAYERS,
  FACE_THEMES,
  type FaceTheme,
  type FreeLayout,
  type LayoutLayer as Layer,
} from "../../../../../packages/rules/src/mods/faces.ts";
import { Modal } from "../../components/Modal.tsx";
import { useEditing } from "../fields.tsx";
import { at, put } from "../model.ts";
import { needs, sidesOf, withLayout, type Side } from "./card.ts";
import { LAYOUT, lookOf, paint } from "./draw.ts";
import { isImage, layerSource, layerText, layerColor } from "./layout.ts";
import { picture, prepare } from "./kit.ts";
import {
  batchPick,
  bounds,
  duplicate,
  guides,
  nextGroup,
  translate,
  type Guide,
} from "./layout-tools.ts";
import "./layout.css";

const key = "creator.face.templates.v1";
type Saved = { name: string; layout: FreeLayout };
function saved(): Saved[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(list)) return [];
    return list.filter((item) => {
      if (!item || typeof item.name !== "string") return false;
      let valid = true;
      checkLayout(
        item.layout,
        "",
        () => {
          valid = false;
        },
        (v) => {
          if (
            typeof v !== "string" ||
            !v ||
            (v.startsWith("/") &&
              !/^\/assets\/(?!.*\.\.)[A-Za-z0-9/_.-]+$/.test(v))
          )
            valid = false;
        },
      );
      return valid;
    });
  } catch {
    return [];
  }
}
function starter(art: boolean): FreeLayout {
  return {
    background: "#193133",
    layers: [
      ...(art ? [{ field: "art" as const, x: 0, y: 0, w: 100, h: 47 }] : []),
      {
        field: "panel",
        x: 0,
        y: art ? 35 : 0,
        w: 100,
        h: art ? 15 : 26,
        color: "#193133",
        tone: "background",
      },
      {
        field: "title",
        x: 6,
        y: art ? 36 : 5,
        w: 88,
        h: art ? 11 : 16,
        color: "#ffedce",
        tone: "ink",
        size: 78,
        bold: true,
        font: "serif",
      },
      {
        field: "panel",
        x: 6,
        y: art ? 48 : 24,
        w: 15,
        h: 1,
        color: "#ee9757",
        tone: "accent",
      },
      {
        field: "panel",
        x: 4,
        y: art ? 51 : 28,
        w: 92,
        h: art ? 42 : 65,
        color: "#fff6e3",
        tone: "ink",
      },
      {
        field: "rules",
        x: 8,
        y: art ? 53 : 31,
        w: 84,
        h: art ? 38 : 59,
        color: "#182d31",
        tone: "background",
        rich: true,
        size: 43,
      },
      {
        field: "text",
        text: "同人自制卡 · 非官方",
        x: 6,
        y: 94,
        w: 88,
        h: 5,
        color: "#efdcbc",
        tone: "ink",
        size: 24,
        align: "right",
      },
    ],
  };
}
type Target = { path: string; side: Side; label: string };
const layoutPath = (s: Side) =>
  s.path + ".face.layout" + (s.half?.toUpperCase() ?? "");
function Preview({
  side,
  layout,
  selected,
  pick,
  drag,
  snap,
  actual,
  single,
}: {
  side: Side;
  layout: FreeLayout;
  selected: number[];
  pick: (i: number) => void;
  drag?: (items: Layer[], ids: number[]) => void;
  snap: boolean;
  actual: boolean;
  single: boolean;
}) {
  const { pack } = useEditing();
  const ref = useRef<HTMLCanvasElement>(null);
  const [warning, warn] = useState("");
  const [w, h, scale] = LAYOUT[side.kind];
  const start = useRef<{
    x: number;
    y: number;
    id: number;
    ids: number[];
    last?: Guide;
  } | null>(null);
  const [guide, mark] = useState<Guide>();
  const hit = (box: DOMRect, cx: number, cy: number) => {
    const x = ((cx - box.left) * 100) / box.width,
      y = ((cy - box.top) * 100) / box.height;
    for (let i = layout.layers.length - 1; i >= 0; i--) {
      const l = layout.layers[i];
      if (!l.lock && x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h)
        return i;
    }
    return -1;
  };
  const ghost =
    guide && start.current
      ? bounds(start.current.ids.map((i) => layout.layers[i]))
      : undefined;
  const suppress = useRef(false);
  useEffect(() => {
    let open = true;
    const painting = withLayout(side.painting, pack.images, layout);
    void prepare(needs({ ...side, painting }))
      .then(() => {
        const el = ref.current;
        if (!el || !open) return;
        const drawn = paint(painting);
        el.width = drawn.width;
        el.height = drawn.height;
        el.getContext("2d")?.drawImage(drawn, 0, 0);
        const messages = (lookOf(drawn)?.tight ?? []).map(
          (t) => (t.cut ? "文字截断" : "字号缩小") + "「" + t.words + "」",
        );
        layout.layers.forEach((l, i) => {
          if (
            isImage(l)
              ? !picture(layerSource(painting, l, i))
              : l.field !== "panel" && !layerText(painting, l)
          )
            messages.push(
              "第 " + (i + 1) + " 层没有" + (isImage(l) ? "可用图片" : "内容"),
            );
        });
        warn(messages.join(" · "));
      })
      .catch(() => {
        if (open) warn("预览失败，请检查图层和图片");
      });
    return () => {
      open = false;
    };
  }, [side, layout, pack.images]);
  return (
    <>
      <button
        type="button"
        className="free-canvas"
        data-actual={actual}
        style={
          actual
            ? { width: Math.round(w * scale), height: Math.round(h * scale) }
            : {
                touchAction: drag ? "none" : "auto",
                aspectRatio: w + "/" + h,
                width: "min(100%, " + (w / h) * 100 + "cqh)",
              }
        }
        aria-label="点选预览中的图层"
        onPointerDown={(e) => {
          suppress.current = false;
          if (!drag || !e.isPrimary || e.button !== 0) return;
          const i = hit(
            e.currentTarget.getBoundingClientRect(),
            e.clientX,
            e.clientY,
          );
          if (i < 0) return;
          const ids = selected.includes(i)
            ? selected
            : batchPick(layout.layers, i, single);
          if (ids.some((i) => layout.layers[i].lock)) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, ids };
        }}
        onPointerMove={(e) => {
          const initial = start.current;
          if (!initial || initial.id !== e.pointerId || !drag) return;
          const x = e.clientX - initial.x,
            y = e.clientY - initial.y;
          if (!initial.last && Math.hypot(x, y) < 4) return;
          const box = e.currentTarget.getBoundingClientRect();
          const next = guides(
            layout.layers,
            initial.ids,
            (x * 100) / box.width,
            (y * 100) / box.height,
            snap && !e.altKey,
          );
          if (
            (next.x !== undefined && next.x !== initial.last?.x) ||
            (next.y !== undefined && next.y !== initial.last?.y)
          )
            e.currentTarget.dispatchEvent(
              new CustomEvent("creator-snap", { bubbles: true }),
            );
          initial.last = next;
          mark(next);
        }}
        onPointerUp={(e) => {
          const initial = start.current;
          if (!initial || initial.id !== e.pointerId) return;
          if (initial.last && drag) {
            suppress.current = true;
            drag(
              translate(layout.layers, initial.ids, initial.last),
              initial.ids,
            );
          }
          start.current = null;
          mark(undefined);
        }}
        onLostPointerCapture={() => {
          start.current = null;
          mark(undefined);
        }}
        onClick={(e) => {
          if (suppress.current) return;
          const i = hit(
            e.currentTarget.getBoundingClientRect(),
            e.clientX,
            e.clientY,
          );
          if (i >= 0) pick(i);
        }}
      >
        <canvas ref={ref} />
        {guide && ghost && (
          <>
            <i
              className="free-ghost"
              style={{
                top: ghost.y + guide.dy + "%",
                left: ghost.x + guide.dx + "%",
                width: ghost.w + "%",
                height: ghost.h + "%",
              }}
            />
            {guide.x !== undefined && (
              <i className="free-vertical" style={{ left: guide.x + "%" }} />
            )}
            {guide.y !== undefined && (
              <i className="free-horizontal" style={{ top: guide.y + "%" }} />
            )}
          </>
        )}
        {selected.map((i) => {
          const l = layout.layers[i];
          return (
            l && (
              <span
                key={i}
                style={{
                  top: l.y + "%",
                  left: l.x + "%",
                  width: l.w + "%",
                  height: l.h + "%",
                }}
              />
            )
          );
        })}
      </button>
      {warning && <small role="status">{warning}</small>}
    </>
  );
}
export function LayoutButton({ side }: { side: Side }) {
  const [open, show] = useState(false);
  return (
    <div className="free-open">
      <button type="button" className="mk-red" onClick={() => show(true)}>
        {side.painting.style.layout ? "编辑自由排版" : "自由排版"}
      </button>
      <small>
        {side.painting.style.layout
          ? "正在使用自由排版。下方的文字、插画可供图层引用，预设版式设置保留。"
          : "制作图文模板并批量套用"}
      </small>
      {open && <LayoutEditor side={side} close={() => show(false)} />}
    </div>
  );
}
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
function NumberBox({
  label,
  value,
  min = 0,
  max,
  change,
}: {
  label: string;
  value: number;
  min?: number;
  max: number;
  change: (v: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        key={value}
        type="number"
        inputMode="decimal"
        step="any"
        min={min}
        max={max}
        defaultValue={value}
        onBlur={(e) => {
          const n = e.target.valueAsNumber;
          const v = Number.isFinite(n) ? clamp(n, min, max) : value;
          e.target.value = String(v);
          change(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </label>
  );
}

function LayoutEditor({ side, close }: { side: Side; close: () => void }) {
  const { pack, base, change } = useEditing();
  const own = base + "." + layoutPath(side);
  const shared = base + "." + side.path + ".face.layout";
  function resetLayout() {
    let next = pack;
    if (side.half && !at(pack, own)) {
      // The original format shared one layout. Preserve the other side exactly.
      const sibling = shared + (side.half === "a" ? "B" : "A");
      if (!at(pack, sibling)) next = put(next, sibling, at(pack, shared));
      next = put(next, shared, undefined);
    } else next = put(next, own, undefined);
    change(
      next,
      "还原排版",
      side.half && at(next, shared)
        ? "本面已恢复共享排版"
        : "当前面已恢复预设版式",
    );
    close();
  }
  const targets = useMemo<Target[]>(
    () =>
      pack.cards.flatMap((card, i) =>
        sidesOf(pack, card)
          .filter((s) => !s.whole)
          .map((s) => ({
            path: "cards." + i + "." + layoutPath(s),
            side: s,
            label: i + 1 + " · " + card.name + " / " + s.label,
          })),
      ),
    [pack],
  );
  const [view, preview] = useState(() =>
    targets.findIndex((t) => t.path === own && t.side.half === side.half),
  );
  const [chosen, choose] = useState([own]);
  const [layout, setLayout] = useState<FreeLayout>(
    () => side.painting.style.layout ?? starter(!!side.painting.art),
  );
  const [selected, select] = useState<number[]>([]);
  const [before, undo] = useState<FreeLayout[]>([]);
  const [after, redo] = useState<FreeLayout[]>([]);
  const [snap, enableSnap] = useState(true);
  const [actual, realSize] = useState(false);
  const [single, oneLayer] = useState(false);
  const theme = layout.theme && FACE_THEMES[layout.theme];
  const update = (v: FreeLayout) => {
    if (JSON.stringify(v) === JSON.stringify(layout)) return;
    undo([...before.slice(-39), layout]);
    redo([]);
    setLayout(v);
  };
  const restore = (forward: boolean) => {
    const items = forward ? after : before;
    if (!items.length) return;
    setLayout(items[items.length - 1]);
    select([]);
    undo(forward ? [...before, layout] : before.slice(0, -1));
    redo(forward ? after.slice(0, -1) : [...after, layout]);
  };
  const [multi, setMulti] = useState(false);
  const [batch, setBatch] = useState(false);
  const [templates, setTemplates] = useState(saved);
  const [name, setName] = useState("");
  const [message, notify] = useState("");
  const { layers } = layout;
  const images = Object.keys(pack.images).filter((k) => !k.startsWith("auto-"));
  const invalid = layers.some(
    (l) =>
      l.field === "image" &&
      (!l.image || (!l.image.startsWith("/") && !images.includes(l.image))),
  );
  const active = selected[0];
  const current = layers[active];
  const indices = selected.some((i) => layers[i]?.lock) ? [] : selected;
  const setLayers = (list: Layer[]) => update({ ...layout, layers: list });
  const modify = (fn: (l: Layer) => Layer) =>
    setLayers(layers.map((l, i) => (indices.includes(i) ? fn(l) : l)));
  const edit = (values: Partial<Layer>) => modify((l) => ({ ...l, ...values }));
  function pick(i: number) {
    const ids = batchPick(layers, i, single);
    const rest = selected.filter((n) => !ids.includes(n));
    select(!multi ? ids : selected.includes(i) ? rest : [...ids, ...rest]);
  }
  function add(items: Layer[]) {
    setLayers([...layers, ...items]);
    select(items.map((_, i) => layers.length + i));
  }
  function load(v: FreeLayout) {
    update(v);
    select([]);
    notify("已载入模板，点击应用后才写入牌面");
  }
  function save(list: Saved[]) {
    try {
      localStorage.setItem(key, JSON.stringify(list));
      setTemplates(list);
      notify("本机模板已更新");
    } catch {
      notify("设备存储空间不足或不允许保存模板");
    }
  }
  function apply() {
    let next = pack;
    for (const path of chosen) next = put(next, path, layout);
    change(
      next,
      "应用自由排版",
      "已更新 " + chosen.length + " 个牌面，可一次撤销",
    );
    close();
  }
  function move(step: number) {
    const order = layers.map((_, i) => i);
    for (const i of [...indices].sort((a, b) => step * (b - a))) {
      const j = i + step;
      if (!layers[j] || layers[j].lock || indices.includes(order[j])) continue;
      [order[i], order[j]] = [order[j], order[i]];
    }
    setLayers(order.map((i) => layers[i]));
    select(selected.map((i) => order.indexOf(i)));
  }
  function shift(x: number, y: number) {
    const list = indices.map((i) => layers[i]);
    const dx = clamp(
      x,
      Math.max(...list.map((l) => -l.x)),
      Math.min(...list.map((l) => 100 - l.x - l.w)),
    );
    const dy = clamp(
      y,
      Math.max(...list.map((l) => -l.y)),
      Math.min(...list.map((l) => 100 - l.y - l.h)),
    );
    modify((l) => ({ ...l, x: l.x + dx, y: l.y + dy }));
  }

  function align(i: number) {
    if (
      indices.length > 1 &&
      current.group &&
      indices.every((n) => layers[n].group === current.group)
    ) {
      const b = bounds(indices.map((n) => layers[n]));
      shift(
        i < 3 ? ((100 - b.w) * i) / 2 - b.x : 0,
        i >= 3 ? ((100 - b.h) * (i - 3)) / 2 - b.y : 0,
      );
    } else
      modify((l) =>
        i < 3
          ? { ...l, x: ((100 - l.w) * i) / 2 }
          : { ...l, y: ((100 - l.h) * (i - 3)) / 2 },
      );
  }
  const target = targets[view];
  const [pw, ph, ratio] = LAYOUT[target?.side.kind ?? side.kind];
  const missing = layers.length === 0 || invalid;
  return (
    <Modal
      title="自由排版"
      className="dossier-window mk-window mk-free"
      paged={false}
      onClose={close}
    >
      <div className="free-body">
        <section className="free-left">
          <select
            aria-label="预览目标"
            value={view}
            onChange={(e) => preview(+e.target.value)}
          >
            {targets.map((t, i) => (
              <option value={i} key={i}>
                {chosen.includes(t.path) ? "✓ " : ""}
                {t.label}
              </option>
            ))}
          </select>
          <div className="free-stage-bar">
            <button
              type="button"
              aria-pressed={actual}
              onClick={() => realSize(!actual)}
            >
              {actual ? "适应窗口" : "原尺寸"} · {Math.round(pw * ratio)}×
              {Math.round(ph * ratio)}
            </button>
            {!batch && (
              <button
                type="button"
                aria-pressed={snap}
                onClick={() => enableSnap(!snap)}
              >
                {snap ? "吸附开" : "吸附关"}
              </button>
            )}
          </div>
          <div className={"free-stage" + (actual ? " actual" : "")}>
            <Preview
              side={target?.side ?? side}
              layout={layout}
              selected={batch || actual ? [] : selected}
              single={single}
              actual={actual}
              snap={snap}
              drag={
                batch || actual || multi
                  ? undefined
                  : (items, ids) => {
                      setLayers(items);
                      select(ids);
                    }
              }
              pick={(i) => {
                if (!batch && !actual) pick(i);
              }}
            />
          </div>
        </section>
        <section className="free-tools">
          {batch ? (
            <>
              <h4>批量预览 · 已选 {chosen.length} 面</h4>
              <small>
                逐面点“预览”核对文字和插画。仅覆盖勾选的面，可一次撤销。抉择
                A、B 可独立选取，已有整张牌图的面不变。
              </small>
              <div>
                <button type="button" onClick={() => choose([own])}>
                  仅当前牌
                </button>
                <button
                  type="button"
                  onClick={() =>
                    choose(
                      targets
                        .filter((t) => t.side.kind === side.kind)
                        .map((t) => t.path),
                    )
                  }
                >
                  同类全选
                </button>
                <button
                  type="button"
                  onClick={() => choose(targets.map((t) => t.path))}
                >
                  全部可编辑牌
                </button>
              </div>
              {targets.map((t) => (
                <div key={t.path}>
                  <label>
                    <input
                      type="checkbox"
                      checked={chosen.includes(t.path)}
                      onChange={(e) =>
                        choose(
                          e.target.checked
                            ? [...chosen, t.path]
                            : chosen.filter((p) => p !== t.path),
                        )
                      }
                    />
                    {t.label}
                  </label>
                  <button
                    type="button"
                    aria-pressed={view === targets.indexOf(t)}
                    onClick={() => preview(targets.indexOf(t))}
                  >
                    预览
                  </button>
                </div>
              ))}
            </>
          ) : (
            <>
              <div className="free-bar">
                <label>
                  主题
                  <select
                    value={layout.theme ?? ""}
                    onChange={(e) =>
                      update({
                        ...layout,
                        theme: (e.target.value || undefined) as
                          FaceTheme | undefined,
                      })
                    }
                  >
                    <option value="">自定配色</option>
                    {Object.entries(FACE_THEMES).map(([k, t]) => (
                      <option key={k} value={k}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                {theme && (
                  <>
                    {[
                      theme.background,
                      theme.ink,
                      theme.accent,
                      theme.border,
                    ].map((color) => (
                      <i key={color} style={{ background: color }} />
                    ))}
                    {layout.fixedBackground && (
                      <button
                        type="button"
                        onClick={() =>
                          update({ ...layout, fixedBackground: undefined })
                        }
                      >
                        恢复主题底色
                      </button>
                    )}
                  </>
                )}
                <label>
                  星级
                  <select
                    value={layout.rarity ?? 0}
                    onChange={(e) =>
                      update({
                        ...layout,
                        rarity: Number(e.target.value) || undefined,
                      })
                    }
                  >
                    {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n ? "★".repeat(n) : "无装饰"}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {side.half && (
                <small>
                  应用只改 {side.half.toUpperCase()}{" "}
                  面。删除本面覆盖后，回到共享版式或预设。
                </small>
              )}
              <details>
                <summary>模板 · 新建、保存和复用</summary>
                <div>
                  <button type="button" onClick={() => load(starter(true))}>
                    图文版
                  </button>
                  <button type="button" onClick={() => load(starter(false))}>
                    文字版
                  </button>
                  <button
                    type="button"
                    onClick={() => load({ background: "#193133", layers: [] })}
                  >
                    空白
                  </button>
                </div>
                <select
                  value=""
                  aria-label="复用包内排版"
                  onChange={(e) => {
                    const plan =
                      targets[+e.target.value]?.side.painting.style.layout;
                    if (plan) load(plan);
                  }}
                >
                  <option disabled value="">
                    复用包内自由排版…
                  </option>
                  {targets.map(
                    (t, i) =>
                      t.side.painting.style.layout && (
                        <option value={i} key={i}>
                          {t.label}
                        </option>
                      ),
                  )}
                </select>
                <small>
                  本机模板保存文字、位置和图片编号，不含图片。换包后请检查图片是否对应。
                </small>
                <div>
                  <input
                    placeholder="本机模板名"
                    maxLength={32}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <button
                    type="button"
                    disabled={!name.trim() || missing}
                    onClick={() =>
                      save([
                        { name: name.trim(), layout },
                        ...templates.filter((t) => t.name !== name.trim()),
                      ])
                    }
                  >
                    {templates.some((t) => t.name === name.trim())
                      ? "覆盖同名"
                      : "另存模板"}
                  </button>
                </div>
                {templates.map((t, i) => (
                  <div key={i}>
                    {t.name}
                    <button
                      type="button"
                      onClick={() => {
                        setName(t.name);
                        load(t.layout);
                      }}
                    >
                      载入
                    </button>
                    <button
                      type="button"
                      onClick={() => save(templates.filter((v) => v !== t))}
                    >
                      删除
                    </button>
                  </div>
                ))}
                <small role="status">{message}</small>
              </details>
              <div>
                <label>
                  底色
                  <input
                    type="color"
                    value={
                      theme && !layout.fixedBackground
                        ? theme.background
                        : layout.background
                    }
                    onChange={(e) =>
                      update({
                        ...layout,
                        background: e.target.value,
                        fixedBackground: true,
                      })
                    }
                  />
                </label>
                {(["text", "art", "panel"] as const).map((field) => (
                  <button
                    type="button"
                    key={field}
                    disabled={layers.length >= MAX_LAYERS}
                    onClick={() =>
                      add([
                        {
                          field,
                          x: 10,
                          y: 25,
                          w: 80,
                          h: field === "text" ? 15 : 40,
                          ...(field === "text"
                            ? { text: "新文字", tone: "ink" }
                            : field === "panel"
                              ? { tone: "accent" }
                              : {}),
                        },
                      ])
                    }
                  >
                    +{" "}
                    {field === "text"
                      ? "文字"
                      : field === "art"
                        ? "图片"
                        : "色块"}
                  </button>
                ))}
              </div>
              <div>
                <b>
                  图层 {layers.length}/{MAX_LAYERS}
                </b>
                <label>
                  <input
                    type="checkbox"
                    checked={multi}
                    onChange={(e) => {
                      setMulti(e.target.checked);
                      if (!e.target.checked && current)
                        select(batchPick(layers, active, single));
                    }}
                  />
                  多选
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={single}
                    onChange={(e) => {
                      oneLayer(e.target.checked);
                      if (current)
                        select(batchPick(layers, active, e.target.checked));
                    }}
                  />
                  单独编辑组内层
                </label>
                <small>
                  点选或拖动图层，按住 Alt
                  可暂时关闭吸附。多选后也可用下方微调。
                </small>
              </div>
              <div className="free-list">
                {layers
                  .map((l, i) => (
                    <button
                      type="button"
                      key={i}
                      aria-pressed={selected.includes(i)}
                      onClick={() => pick(i)}
                    >
                      {l.group ? "组" + l.group + " · " : ""}
                      {l.lock ? "锁 " : ""}
                      {i + 1}{" "}
                      {l.field === "text"
                        ? l.text?.slice(0, 8) || "文字"
                        : layerFields[l.field]}
                    </button>
                  ))
                  .reverse()}
              </div>
              {current && (
                <>
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        setLayers(
                          layers.map((l, i) =>
                            selected.includes(i)
                              ? { ...l, lock: !current.lock }
                              : l,
                          ),
                        )
                      }
                    >
                      {current.lock ? "解锁" : "锁定"}
                    </button>
                    <button
                      type="button"
                      disabled={indices.length < 2 || !nextGroup(layers)}
                      onClick={() => {
                        edit({ group: nextGroup(layers) });
                        oneLayer(false);
                        setMulti(false);
                      }}
                    >
                      编组
                    </button>
                    <button
                      type="button"
                      disabled={!indices.some((i) => layers[i].group)}
                      onClick={() => edit({ group: undefined })}
                    >
                      解除分组
                    </button>
                    <button
                      type="button"
                      disabled={!indices.length}
                      onClick={() => move(1)}
                    >
                      上移一层
                    </button>
                    <button
                      type="button"
                      disabled={!indices.length}
                      onClick={() => move(-1)}
                    >
                      下移一层
                    </button>
                    <button
                      type="button"
                      disabled={
                        !indices.length ||
                        indices.length + layers.length > MAX_LAYERS
                      }
                      onClick={() => add(duplicate(layers, indices))}
                    >
                      复制
                    </button>
                    <button
                      type="button"
                      disabled={!indices.length}
                      onClick={() => {
                        setLayers(
                          layers.filter((_, i) => !indices.includes(i)),
                        );
                        select([]);
                      }}
                    >
                      删除
                    </button>
                  </div>
                  {indices.length > 0 && (
                    <>
                      <div>
                        {(["左", "中", "右", "上", "居中", "下"] as const).map(
                          (name, i) => (
                            <button
                              type="button"
                              key={i}
                              onClick={() => align(i)}
                            >
                              {i === 1
                                ? "水平居中"
                                : i === 4
                                  ? "垂直居中"
                                  : name + "对齐"}
                            </button>
                          ),
                        )}
                      </div>
                      <div>
                        微调 1%
                        {["←", "→", "↑", "↓"].map((a, i) => (
                          <button
                            key={a}
                            type="button"
                            onClick={() =>
                              shift([-1, 1, 0, 0][i], [0, 0, -1, 1][i])
                            }
                          >
                            {a}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {selected.length === 1 && !current.lock && (
                    <>
                      <div>
                        {(["x", "y", "w", "h"] as const).map((k, i) => (
                          <NumberBox
                            key={k}
                            label={["左%", "上%", "宽%", "高%"][i]}
                            min={i < 2 ? 0 : 1}
                            max={
                              100 -
                              [current.w, current.h, current.x, current.y][i]
                            }
                            value={current[k]}
                            change={(v) => edit({ [k]: v })}
                          />
                        ))}
                      </div>
                      <div>
                        <label>
                          内容
                          <select
                            value={current.field}
                            onChange={(e) => {
                              const field = e.target.value as Layer["field"];
                              const next = { ...current, field };
                              if (field === "image") next.image = images[0];
                              else delete next.image;
                              if (field !== "text") delete next.text;
                              if (!isImage(next) && field !== "panel")
                                delete next.mask;
                              modify(() => next);
                            }}
                          >
                            {Object.entries(layerFields).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </label>
                        {isImage(current) && (
                          <button
                            type="button"
                            onClick={() => {
                              setLayers([
                                {
                                  ...current,
                                  fit: "cover",
                                  x: 0,
                                  y: 0,
                                  w: 100,
                                  h: 100,
                                },
                                ...layers.filter((_, i) => i !== active),
                              ]);
                              select([0]);
                            }}
                          >
                            铺作背景
                          </button>
                        )}
                        {current.field === "image" && (
                          <select
                            aria-label="包内图片"
                            value={current.image ?? ""}
                            onChange={(e) => edit({ image: e.target.value })}
                          >
                            <option value="" disabled>
                              请先添加图片
                            </option>
                            {images.map((k) => (
                              <option key={k}>{k}</option>
                            ))}
                          </select>
                        )}
                        {isImage(current) ? (
                          <select
                            aria-label="图片填充"
                            value={current.fit ?? "cover"}
                            onChange={(e) =>
                              edit({ fit: e.target.value as Layer["fit"] })
                            }
                          >
                            <option value="cover">铺满裁切</option>
                            <option value="contain">完整显示</option>
                          </select>
                        ) : (
                          <label>
                            颜色
                            <input
                              type="color"
                              value={layerColor(layout, current)}
                              onChange={(e) =>
                                edit({ color: e.target.value, tone: undefined })
                              }
                            />
                          </label>
                        )}
                      </div>
                      {!isImage(current) && (
                        <div>
                          <label>
                            跟随主题
                            <select
                              value={current.tone ?? ""}
                              onChange={(e) =>
                                edit({
                                  tone: (e.target.value ||
                                    undefined) as Layer["tone"],
                                })
                              }
                            >
                              <option value="">固定颜色</option>
                              <option value="ink">文字</option>
                              <option value="background">底色</option>
                              <option value="accent">强调</option>
                              <option value="border">边框</option>
                            </select>
                          </label>
                          {current.field === "panel" ? (
                            <>
                              <button
                                type="button"
                                aria-pressed={!!current.gradient}
                                onClick={() =>
                                  edit({
                                    gradient: current.gradient
                                      ? undefined
                                      : (theme?.accent ?? "#d5ac6c"),
                                  })
                                }
                              >
                                渐变
                              </button>
                              {current.gradient && (
                                <input
                                  type="color"
                                  aria-label="渐变终点"
                                  value={current.gradient}
                                  onChange={(e) =>
                                    edit({ gradient: e.target.value })
                                  }
                                />
                              )}
                            </>
                          ) : (
                            <button
                              type="button"
                              aria-pressed={!!current.rich}
                              onClick={() => edit({ rich: !current.rich })}
                            >
                              富文本与资源图标
                            </button>
                          )}
                        </div>
                      )}
                      {isImage(current) && current.fit !== "contain" && (
                        <div>
                          <NumberBox
                            label="裁剪倍数"
                            min={1}
                            max={5}
                            value={current.zoom ?? 1}
                            change={(zoom) => edit({ zoom })}
                          />
                          <NumberBox
                            label="横移%"
                            min={-400}
                            max={400}
                            value={current.cropX ?? 0}
                            change={(cropX) => edit({ cropX })}
                          />
                          <NumberBox
                            label="纵移%"
                            min={-400}
                            max={400}
                            value={current.cropY ?? 0}
                            change={(cropY) => edit({ cropY })}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              edit({
                                zoom: undefined,
                                cropX: undefined,
                                cropY: undefined,
                              })
                            }
                          >
                            还原取景
                          </button>
                        </div>
                      )}
                      {current.field === "text" && (
                        <textarea
                          aria-label="文字内容"
                          rows={3}
                          maxLength={1000}
                          value={current.text ?? ""}
                          onChange={(e) => edit({ text: e.target.value })}
                        />
                      )}
                      {current.rich && current.field === "text" && (
                        <div>
                          <small>插入图标</small>
                          {[
                            "金券",
                            "源岩",
                            "异铁",
                            "源石",
                            "至纯源石",
                            "1分",
                            "箭头",
                            ...(side.painting.goods ?? []).map((v) => v.name),
                          ].map((s, i) => (
                            <button
                              type="button"
                              key={i}
                              disabled={
                                (current.text ?? "").length + s.length + 2 >
                                1000
                              }
                              onClick={() =>
                                edit({
                                  text: (current.text ?? "") + "[" + s + "]",
                                })
                              }
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      )}
                      {!isImage(current) && current.field !== "panel" && (
                        <div>
                          <select
                            aria-label="字体"
                            value={current.font ?? "sans"}
                            onChange={(e) =>
                              edit({ font: e.target.value as Layer["font"] })
                            }
                          >
                            <option value="sans">黑体</option>
                            <option value="serif">宋体</option>
                            <option value="mono">等宽</option>
                          </select>
                          <NumberBox
                            label="字号"
                            value={current.size ?? 40}
                            min={12}
                            max={200}
                            change={(size) => edit({ size })}
                          />
                          <button
                            type="button"
                            aria-pressed={!!current.bold}
                            onClick={() => edit({ bold: !current.bold })}
                          >
                            粗体
                          </button>
                          <select
                            aria-label="文字对齐"
                            value={current.align ?? "left"}
                            onChange={(e) =>
                              edit({ align: e.target.value as Layer["align"] })
                            }
                          >
                            <option value="left">左对齐</option>
                            <option value="center">居中</option>
                            <option value="right">右对齐</option>
                          </select>
                        </div>
                      )}
                      <div>
                        {(isImage(current) || current.field === "panel") && (
                          <label>
                            蒙版
                            <select
                              value={current.mask ?? ""}
                              onChange={(e) =>
                                edit({
                                  mask: (e.target.value ||
                                    undefined) as Layer["mask"],
                                })
                              }
                            >
                              <option value="">矩形</option>
                              <option value="round">圆角</option>
                              <option value="cut">切角</option>
                              <option value="ellipse">椭圆</option>
                            </select>
                          </label>
                        )}
                        <NumberBox
                          label="不透明度%"
                          max={100}
                          value={current.opacity ?? 100}
                          change={(opacity) => edit({ opacity })}
                        />
                        <NumberBox
                          label="阴影"
                          max={36}
                          value={current.shadow ?? 0}
                          change={(shadow) => edit({ shadow })}
                        />
                        <NumberBox
                          label="描边"
                          value={current.outline ?? 0}
                          max={16}
                          change={(outline) => edit({ outline })}
                        />
                        <input
                          aria-label="描边颜色"
                          type="color"
                          value={current.stroke ?? "#000000"}
                          onChange={(e) => edit({ stroke: e.target.value })}
                        />
                      </div>
                    </>
                  )}
                </>
              )}
              <small>
                文字按框内空间自动缩小。富文本支持 **加粗** 和 [金券]
                等图标。自定颜色会保留，选择“跟随主题”可以让图层自动换色。
              </small>
            </>
          )}
        </section>
      </div>
      <div className="free-actions">
        {invalid && <span>请重新指定缺失的包内图片</span>}
        {!batch && side.painting.style.layout && (
          <button type="button" onClick={resetLayout}>
            {side.half
              ? at(pack, own)
                ? "移除本面覆盖"
                : "还原本面"
              : "还原当前牌"}
          </button>
        )}
        {!batch && (
          <>
            <button
              type="button"
              disabled={!before.length}
              onClick={() => restore(false)}
            >
              撤销
            </button>
            <button
              type="button"
              disabled={!after.length}
              onClick={() => restore(true)}
            >
              重做
            </button>
          </>
        )}
        <button type="button" onClick={close}>
          取消
        </button>
        <button
          type="button"
          onClick={() => {
            setBatch(!batch);
            if (batch) choose([own]);
            else preview(targets.findIndex((t) => t.path === own));
          }}
        >
          {batch ? "返回编辑" : "批量预览"}
        </button>
        <button
          type="button"
          className="mk-red"
          disabled={!chosen.length || missing}
          onClick={apply}
        >
          应用到 {chosen.length} 面
        </button>
      </div>
    </Modal>
  );
}
