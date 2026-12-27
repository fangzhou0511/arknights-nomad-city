import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { BranchEditor } from "./BranchEditor.tsx";
import { Modal } from "../components/Modal.tsx";
import { useEditing } from "./fields.tsx";
import { placeWords } from "./model.ts";
import {
  diagrams,
  projectGraph,
  type Diagram,
  type Point,
} from "./project-graph.ts";
import "./project-graph.css";

type Visit = { id: string; page: number };
const count = 4;
const size = 40;
const hints: Record<Diagram, string> = {
  技能流程: "显示可能经过的分支和循环，实际结算以试玩为准。",
  卡牌依赖: "从定义卡指向资产，再连到使用卡。动态引用请在试玩时核对。",
  剧情分支: "按任务前置、互斥组和结局查看。隐藏标记仅供编辑时查看。",
};
const nodeKinds = (point: Point) =>
  point.note
    ? "warn"
    : ["时机", "卡牌", "剧本", "段落"].includes(point.kind)
      ? "base"
      : ["任务", "条件", "循环", "选择"].includes(point.kind)
        ? "logic"
        : "item";

export function ProjectGraph({ close }: { close: () => void }) {
  const { pack, base, goTo } = useEditing();
  const here = Number(base.split(".")[1]);
  const [writing, write] = useState(false);
  const [mode, view] = useState<Diagram>(diagrams[0]);
  const [card, choose] = useState(here);
  const [kind, filter] = useState("");
  const [term, search] = useState("");
  const [zoom, scale] = useState(100);
  const [list, toggle] = useState(false);
  const [trail, visit] = useState<Visit[]>([]);
  const [page, flip] = useState(0);
  const [menu, jump] = useState(0);
  const desk = useRef<HTMLDivElement>(null);
  const scope = mode === "技能流程" ? card : -1;
  const { nodes, message } = useMemo(
    () => projectGraph(pack, mode, scope),
    [pack, mode, scope],
  );
  const eligible = useMemo(
    () =>
      [...nodes.values()]
        .filter((n) => {
          if (card < 0 || n.card === card) return true;
          return (
            mode === "卡牌依赖" &&
            [n.before, n.after].some((edges) =>
              edges.some((e) => nodes.get(e.other)?.card === card),
            )
          );
        })
        .sort((a, b) => Number(b.kind === "时机") - Number(a.kind === "时机")),
    [nodes, card, mode],
  );
  const kinds = [...new Set(eligible.map((n) => n.kind))];
  const options = eligible.filter(
    (n) =>
      (!kind || n.kind === kind) &&
      (!term.trim() ||
        [n.label, n.kind, n.detail, n.note, n.path, pack.cards[n.card]?.name]
          .join(" ")
          .toLowerCase()
          .includes(term.trim().toLowerCase())),
  );
  const menuPage = Math.max(
    0,
    Math.min(Math.ceil(options.length / size) - 1, menu),
  );
  const start = menuPage * size;
  const focus = nodes.get(trail.at(-1)?.id ?? "") ?? options[start];
  const total = focus
    ? Math.max(
        1,
        Math.ceil(Math.max(focus.before.length, focus.after.length) / count),
      )
    : 1;
  const now = Math.min(total - 1, page);
  const left = focus?.before.slice(now * count, (now + 1) * count) ?? [];
  const right = focus?.after.slice(now * count, (now + 1) * count) ?? [];
  const links = [...left, ...right];
  const center = () => {
    requestAnimationFrame(() => {
      const scroll = desk.current;
      if (!scroll) return;
      scroll.scrollLeft = (scroll.scrollWidth - scroll.clientWidth) / 2;
      scroll.scrollTop = 0;
    });
  };
  useLayoutEffect(() => {
    center();
  }, [list, zoom, focus?.id]);
  function reset() {
    jump(0);
    flip(0);
    visit([]);
    center();
  }
  function pick(id: string) {
    if (!focus || id === focus.id) return;
    const entry = { id: focus.id, page: now };
    visit([
      ...(trail.length ? trail.slice(-28, -1) : []),
      entry,
      { id, page: 0 },
    ]);
    flip(0);
    center();
  }
  function back() {
    const last = trail.at(-2);
    if (!last) return;
    visit(trail.slice(0, -1));
    flip(last.page);
    center();
  }
  function edit(path?: string) {
    if (!goTo || !path?.startsWith("cards.")) return;
    close();
    goTo(path);
  }
  function title(point: Point) {
    return [pack.cards[point.card]?.name, point.kind, point.label, point.note]
      .filter(Boolean)
      .join(" · ");
  }
  function where(path: string) {
    try {
      return placeWords(pack, path) || path;
    } catch {
      return path;
    }
  }
  function tile(point: Point, tag: string) {
    return (
      <>
        <small>
          {tag} {point.note && <strong> · {point.note}</strong>}
        </small>
        <b>{point.label}</b>
        <span>
          {pack.cards[point.card]?.name ?? "卡包"} · {point.kind}
        </span>
      </>
    );
  }
  function side(entries: typeof links) {
    return (
      <div className="mk-graph-rail">
        {entries.map((e, i) => {
          const item = nodes.get(e.other)!;
          return (
            <button
              type="button"
              key={i}
              data-tone={nodeKinds(item)}
              onClick={() => pick(item.id)}
              title={title(item)}
            >
              {tile(item, e.via)}
            </button>
          );
        })}
      </div>
    );
  }
  const lines = Math.max(1, left.length, right.length);
  const height = lines * 106;
  function connectors(entries: typeof links, prev: boolean) {
    return (
      <svg
        aria-hidden="true"
        viewBox={"0 0 48 " + height}
        width="48"
        height={height}
      >
        {entries.map((e, i) => {
          const mid = height / 2,
            tip = mid + (i - (entries.length - 1) / 2) * 106;
          const from = prev ? tip : mid,
            to = prev ? mid : tip;
          return (
            <g key={i} className={nodes.get(e.other)?.note ? "alert" : ""}>
              <path
                d={"M0 " + from + " C26 " + from + " 22 " + to + " 47 " + to}
              />
              <path d={"M39 " + (to - 4) + " L47 " + to + " 39 " + (to + 4)} />
            </g>
          );
        })}
      </svg>
    );
  }
  const cards = pack.cards
    .map((c, i) => ({ i, c }))
    .filter(({ c }) => mode !== "剧情分支" || c.scenario);
  if (writing)
    return <BranchEditor key={base} back={() => write(false)} go={edit} />;
  return (
    <Modal
      title="关系图"
      className="dossier-window mk-window mk-graph"
      paged={false}
      onBack={trail.length > 1 ? back : undefined}
      onClose={close}
    >
      <div className="mk-graph-main">
        <div className="mk-graph-tabs">
          <button
            type="button"
            title="编辑当前卡的任务、科技与事件"
            onClick={() => write(true)}
          >
            编辑本卡分支
          </button>
          {diagrams.map((m) => (
            <button
              type="button"
              key={m}
              aria-pressed={mode === m}
              onClick={() => {
                view(m);
                choose(
                  m === "剧情分支" && !pack.cards[here]?.scenario ? -1 : here,
                );
                filter("");
                search("");
                reset();
              }}
            >
              {m}
            </button>
          ))}
          <button
            type="button"
            className="mk-graph-switch"
            onClick={() => {
              toggle(!list);
              center();
            }}
          >
            {list ? "关系图" : "列表模式"}
          </button>
        </div>
        <div className="mk-graph-tools">
          <select
            aria-label="选择卡或剧本"
            value={card}
            onChange={(e) => {
              choose(+e.target.value);
              filter("");
              reset();
            }}
          >
            <option value={-1}>整个卡包</option>
            {cards.map(({ i, c }) => (
              <option key={c.id} value={i}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="筛选节点类型"
            value={kind}
            onChange={(e) => {
              filter(e.target.value);
              reset();
            }}
          >
            <option value="">全部类型</option>
            {kinds.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <input
            type="search"
            aria-label="搜索关系节点"
            value={term}
            placeholder="找名称、引用、位置…"
            onChange={(e) => {
              search(e.target.value);
              reset();
            }}
          />
          <button type="button" disabled={trail.length < 2} onClick={back}>
            ← 上一步
          </button>
          {!list && (
            <div className="mk-graph-zoom">
              <button
                type="button"
                aria-label="缩小"
                disabled={zoom <= 70}
                onClick={() => {
                  scale(zoom - 10);
                  center();
                }}
              >
                −
              </button>
              <button
                type="button"
                aria-label="恢复原大小"
                onClick={() => {
                  scale(100);
                  center();
                }}
              >
                {zoom}%
              </button>
              <button
                type="button"
                aria-label="放大"
                disabled={zoom >= 150}
                onClick={() => {
                  scale(zoom + 10);
                  center();
                }}
              >
                ＋
              </button>
            </div>
          )}
        </div>
        {message && <p role="alert">{message}</p>}
        {!focus ? (
          <div className="mk-graph-blank">
            <b>
              {mode === "剧情分支" && !nodes.size
                ? "还没有任务"
                : mode === "技能流程" && !nodes.size
                  ? "当前范围还没有积木"
                  : "没有匹配的节点"}
            </b>
            <span>{hints[mode]}</span>
            <button
              type="button"
              onClick={() => {
                choose(-1);
                filter("");
                search("");
                reset();
              }}
            >
              查看整个卡包
            </button>
          </div>
        ) : (
          <div className="mk-graph-grid">
            <section className="mk-graph-index">
              <div className="mk-graph-pages">
                <b>节点 · {options.length}</b>
                {options.length > size && (
                  <>
                    <button
                      type="button"
                      aria-label="上一页节点"
                      disabled={!menuPage}
                      onClick={() => {
                        jump(menuPage - 1);
                        visit([]);
                        flip(0);
                        center();
                      }}
                    >
                      ‹
                    </button>
                    {menuPage + 1}/{Math.ceil(options.length / size)}
                    <button
                      type="button"
                      aria-label="下一页节点"
                      disabled={start + size >= options.length}
                      onClick={() => {
                        jump(menuPage + 1);
                        visit([]);
                        flip(0);
                        center();
                      }}
                    >
                      ›
                    </button>
                  </>
                )}
              </div>
              <div className="mk-graph-options">
                {options.slice(start, start + size).map((n) => (
                  <button
                    type="button"
                    key={n.id}
                    title={title(n)}
                    data-tone={nodeKinds(n)}
                    aria-pressed={n === focus}
                    onClick={() => pick(n.id)}
                  >
                    <small>
                      {n.note || n.kind} · {pack.cards[n.card]?.name ?? "卡包"}
                    </small>
                    <b>{n.label}</b>
                  </button>
                ))}
              </div>
            </section>
            <section className="mk-graph-view">
              <div className="mk-graph-heading" aria-live="polite">
                <div>
                  <small>
                    {focus.note && <strong>{focus.note} · </strong>}
                    {focus.kind}　{pack.cards[focus.card]?.name}
                  </small>
                  <h3>{focus.label}</h3>
                </div>
                {goTo && focus.path?.startsWith("cards.") && (
                  <button
                    type="button"
                    className="mk-red"
                    onClick={() => edit(focus.path)}
                  >
                    定位编辑 ↗
                  </button>
                )}
              </div>
              <div className="mk-graph-details">{focus.detail}</div>
              <div className="mk-graph-pages">
                <b>
                  上游 {focus.before.length}　下游 {focus.after.length}
                </b>
                {total > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label="上一页关联"
                      disabled={!now}
                      onClick={() => flip(now - 1)}
                    >
                      ‹
                    </button>
                    {now + 1} / {total}
                    <button
                      type="button"
                      aria-label="下一页关联"
                      disabled={now === total - 1}
                      onClick={() => flip(now + 1)}
                    >
                      ›
                    </button>
                  </>
                )}
              </div>
              {!list && (
                <div className="mk-graph-scroll" ref={desk}>
                  <div
                    style={{
                      height: (height * zoom) / 100,
                      width: (636 * zoom) / 100,
                      margin: "auto",
                    }}
                  >
                    <div
                      className="mk-graph-board"
                      style={{ height, transform: "scale(" + zoom / 100 + ")" }}
                    >
                      {side(left)}
                      {connectors(left, true)}
                      <div className="mk-graph-core">
                        {tile(focus, "当前节点")}
                      </div>
                      {connectors(right, false)}
                      {side(right)}
                    </div>
                  </div>
                </div>
              )}
              <small>{hints[mode]} 点相邻节点可继续查看。</small>
              {!links.length ? (
                <small>该节点暂未连接其他内容。</small>
              ) : (
                <div className="mk-graph-links">
                  {links.map((e, i) => {
                    const item = nodes.get(e.other)!;
                    return (
                      <div key={i}>
                        <button type="button" onClick={() => pick(item.id)}>
                          <span>
                            {i < left.length ? "上游" : "下游"} · {e.via}
                          </span>
                          <b>{title(item)}</b>
                          {e.path && <small>{where(e.path)}</small>}
                        </button>
                        {goTo &&
                          (e.path ?? item.path)?.startsWith("cards.") && (
                            <button
                              type="button"
                              onClick={() => edit(e.path ?? item.path)}
                            >
                              定位 ↗
                            </button>
                          )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </Modal>
  );
}
