import { useMemo, useRef, useState, type PointerEvent } from "react";
import { useEditing } from "./fields.tsx";
import { freeId, put } from "./model.ts";
import { checkDraft } from "./draft-file.ts";
import {
  addQuest,
  arrange,
  branchNodes,
  duplicateBranches,
  edgesOf,
  makePart,
  type Point,
} from "./branch-map.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import { Modal } from "../components/Modal.tsx";
import "./branch-editor.css";

function saved(key: string) {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (data && typeof data === "object" && !Array.isArray(data))
      return data as Record<string, Point>;
  } catch {
    /* Use the automatic layout. */
  }
  return {};
}
export function BranchEditor({
  back,
  go,
}: {
  back: () => void;
  go: (path: string) => void;
}) {
  const { def, base, pack, draftId, change, history } = useEditing();
  const key = "nomad:branch-map:" + JSON.stringify([draftId, def.id]);
  const [layout, save] = useState(() => saved(key));
  const [selection, pick] = useState<string[]>([]);
  const [message, tell] = useState("");
  const [list, show] = useState(false);
  const [multi, mark] = useState(false);
  const [box, draw] = useState<{ start: Point; end: Point }>();
  const drag = useRef<
    | { start: Point; id?: string; old: Record<string, Point>; moved: boolean }
    | undefined
  >(undefined);
  const board = useRef<HTMLDivElement>(null);
  const nodes = useMemo(() => branchNodes(def), [def]);
  const selected = selection.filter((k) => nodes.some((n) => n.key === k));
  const focus = nodes.find((n) => n.key === selected.at(-1)) ?? nodes[0];
  const pos = arrange(nodes, layout),
    edges = edgesOf(def, nodes);
  const width = Math.max(480, ...nodes.map((n) => pos[n.key].x + 206)),
    height = Math.max(220, ...nodes.map((n) => pos[n.key].y + 102));
  const q = focus?.key.startsWith("q:")
    ? def.scenario?.quests?.[focus.index]
    : undefined;
  const t = focus?.kind === "响应" ? def.triggers?.[focus.index] : undefined;
  const parts = Object.keys(def.parts ?? {});
  function keep(next: Record<string, Point>) {
    save(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      tell("本次布局仅在当前窗口保留");
    }
  }
  function apply(label: string, patch: (d: ModuleDef) => string[] | void) {
    try {
      const next = structuredClone(def);
      const keys = patch(next);
      const result = put(pack, base, next);
      const before = new Set(checkDraft(pack).map((p) => p.at + " " + p.text));
      const conflict = checkDraft(result).find(
        (p) => !before.has(p.at + " " + p.text),
      );
      if (conflict) throw Error(conflict.at + " · " + conflict.text);
      change(result, label, label + "，已同步原字段");
      if (keys) pick(keys);
      tell(label + "，可撤销");
    } catch (e) {
      tell(e instanceof Error ? e.message : "请核对节点配置");
    }
  }
  const choose = (k: string, more = false) => {
    if (drag.current?.moved) {
      drag.current = undefined;
      return;
    }
    pick(
      multi || more
        ? selected.includes(k)
          ? selected.filter((x) => x !== k)
          : [...selected, k]
        : [k],
    );
    tell("");
  };
  const coords = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || e.pointerType !== "mouse" || list) return;
    const id = (e.target as Element).closest<HTMLElement>("[data-branch]")
      ?.dataset.branch;
    drag.current = { id, start: coords(e), old: pos, moved: false };
  }
  function moving(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || !(e.buttons & 1)) return;
    const end = coords(e),
      dx = end.x - d.start.x,
      dy = end.y - d.start.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    d.moved = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!d.id) {
      draw({ start: d.start, end });
      return;
    }
    const next = { ...layout };
    for (const k of selected.includes(d.id) ? selected : [d.id]) {
      const p = d.old[k];
      if (p) next[k] = { x: Math.max(0, p.x + dx), y: Math.max(0, p.y + dy) };
    }
    save(next);
  }
  function release() {
    if (box) {
      const a = box.start,
        b = box.end;
      pick(
        nodes
          .filter((n) => {
            const p = pos[n.key];
            return (
              p.x + 178 >= Math.min(a.x, b.x) &&
              p.x <= Math.max(a.x, b.x) &&
              p.y + 78 >= Math.min(a.y, b.y) &&
              p.y <= Math.max(a.y, b.y)
            );
          })
          .map((n) => n.key),
      );
      draw(undefined);
    } else if (drag.current?.moved) keep(layout);
    drag.current = undefined;
  }
  function addEvent() {
    apply("创建事件", (d) => {
      const name = freeId(
        "event",
        new Set(
          pack.cards.flatMap((c) => (c.signals ?? []).map((x) => x.name)),
        ),
      );
      (d.signals ??= []).push({ name });
      return ["s:" + name];
    });
  }
  const questKeys = selected.filter((k) => k.startsWith("q:"));
  const panel = (
    <>
      <div className="mk-branch-tools">
        <button type="button" onClick={back}>
          ← 浏览关系
        </button>
        <button type="button" onClick={() => show(!list)}>
          {list ? "图形" : "列表"}
        </button>
        <button type="button" aria-pressed={multi} onClick={() => mark(!multi)}>
          多选 {selected.length}
        </button>
        <button type="button" onClick={() => keep({})}>
          自动排版
        </button>
        <button type="button" disabled={!history?.undo} onClick={history?.undo}>
          撤销
        </button>
        <button type="button" disabled={!history?.redo} onClick={history?.redo}>
          重做
        </button>
        {def.scenario &&
          [false, true].map((tech) => (
            <button
              type="button"
              key={String(tech)}
              onClick={() => apply("添加节点", (d) => [addQuest(d, tech)])}
            >
              {tech ? "＋ 科技" : "＋ 任务"}
            </button>
          ))}
        <button type="button" onClick={addEvent}>
          ＋ 事件
        </button>
        <button
          type="button"
          disabled={!selected.length}
          onClick={() =>
            apply("复制分支", (d) =>
              duplicateBranches(
                d,
                selected,
                pack.cards.flatMap(
                  (card) => card.signals?.map((s) => s.name) ?? [],
                ),
              ),
            )
          }
        >
          复制所选
        </button>
        {questKeys.length >= 2 && (
          <button
            type="button"
            onClick={() =>
              apply("设置互斥组", (d) => {
                const qs = d.scenario!.quests!;
                const group = freeId(
                  "route",
                  new Set(qs.map((x) => x.group ?? "")),
                );
                for (const x of qs)
                  if (questKeys.includes("q:" + x.id)) x.group = group;
              })
            }
          >
            互斥分组
          </button>
        )}
      </div>
      <small>
        {def.name} · {nodes.length} 个节点。
        {!def.scenario && "任务与科技请切换至剧本卡。"}
        拖空白处框选或点多选，复制分支会沿用原效果段落。位置仅保存在本机。
      </small>
      {message && <div role="status">{message}</div>}
    </>
  );
  return (
    <Modal
      title="编辑分支"
      className="dossier-window mk-window mk-graph"
      paged={false}
      onClose={back}
    >
      <div className="mk-branch-main">
        {panel}
        <div className="mk-branch-body">
          <div className="mk-branch-scroll" ref={board}>
            <div
              className={list ? "mk-branch-list" : "mk-branch-board"}
              style={list ? {} : { width, height }}
              onPointerDown={down}
              onPointerMove={moving}
              onPointerUp={release}
              onPointerCancel={release}
            >
              {!list && (
                <svg width={width} height={height} aria-hidden="true">
                  {edges.map(({ from, to, label }, i) => {
                    const a = pos[from],
                      b = pos[to];
                    if (!a || !b) return null;
                    const x = a.x + 178,
                      y = a.y + 39,
                      v = b.y + 39,
                      m = (x + b.x) / 2;
                    return (
                      <g key={i}>
                        <path
                          d={
                            "M" +
                            x +
                            " " +
                            y +
                            " C" +
                            m +
                            " " +
                            y +
                            " " +
                            m +
                            " " +
                            v +
                            " " +
                            b.x +
                            " " +
                            v
                          }
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                        />
                        <text
                          fontSize="11"
                          x={b.x - 4}
                          y={v - 6}
                          textAnchor="end"
                        >
                          {label} ›
                        </text>
                      </g>
                    );
                  })}
                  {box && (
                    <rect
                      x={Math.min(box.start.x, box.end.x)}
                      y={Math.min(box.start.y, box.end.y)}
                      width={Math.abs(box.start.x - box.end.x)}
                      height={Math.abs(box.start.y - box.end.y)}
                      fill="#43818330"
                      stroke="#438183"
                    />
                  )}
                </svg>
              )}
              {nodes.map((n) => (
                <button
                  key={n.key}
                  data-branch={n.key}
                  type="button"
                  aria-pressed={
                    selected.includes(n.key) ||
                    (!selected.length && focus === n)
                  }
                  style={list ? {} : { left: pos[n.key].x, top: pos[n.key].y }}
                  onClick={(e) => choose(n.key, e.shiftKey || e.ctrlKey)}
                >
                  <small>
                    {n.kind}{" "}
                    {n.issue
                      ? " · " + n.issue
                      : list && n.parent
                        ? " · " + n.edge + " ← " + n.parent.slice(2)
                        : ""}
                  </small>
                  <b>{n.name}</b>
                  <span>{n.detail}</span>
                </button>
              ))}
              {!nodes.length && <p>选择上方「＋」创建起点。</p>}
            </div>
          </div>
          <aside>
            {!list && !!nodes.length && (
              <svg
                className="mk-branch-map"
                viewBox={"0 0 " + width + " " + height}
                role="img"
                aria-label="分支小地图，点节点定位"
              >
                {nodes.map((n) => (
                  <rect
                    key={n.key}
                    x={pos[n.key].x}
                    y={pos[n.key].y}
                    width={178}
                    height={78}
                    fill={focus === n ? "#ad4b21" : "#498183"}
                    onClick={() => {
                      pick([n.key]);
                      board.current?.scrollTo(
                        pos[n.key].x - 12,
                        pos[n.key].y - 12,
                      );
                    }}
                  />
                ))}
              </svg>
            )}
            {focus && (
              <>
                <strong>
                  {focus.kind} · {focus.name}
                </strong>
                <button
                  type="button"
                  onClick={() => go(base + "." + focus.path)}
                >
                  打开原字段
                </button>
                {focus.kind === "事件" && (
                  <button
                    type="button"
                    onClick={() =>
                      apply("连接响应", (d) => {
                        const rows = (d.triggers ??= []);
                        rows.push({
                          event: focus.name,
                          part: makePart(d),
                          phase: "after",
                        });
                        return ["t:" + (rows.length - 1)];
                      })
                    }
                  >
                    ＋ 连接响应
                  </button>
                )}
                {(t || q) && (
                  <form
                    key={focus.key + JSON.stringify(q ?? t)}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const data = new FormData(e.currentTarget),
                        get = (k: string) => String(data.get(k) ?? "").trim();
                      apply("更新节点", (d) => {
                        const i = focus.index;
                        if (q) {
                          const node = d.scenario!.quests![i];
                          node.name = get("name");
                          node.text = get("text");
                          node.when = get("when");
                          node.after = get("after") || undefined;
                          node.via = node.after
                            ? get("via") === "failed"
                              ? "failed"
                              : "done"
                            : undefined;
                          node.failWhen = get("fail") || undefined;
                          node.group = get("group") || undefined;
                          node.reward = get("reward") || undefined;
                          node.penalty = get("penalty") || undefined;
                        } else {
                          const node = d.triggers![i];
                          node.part = get("part");
                          node.when = get("when") || undefined;
                          node.event = get("event");
                          node.phase =
                            get("phase") === "before" ? "before" : "after";
                        }
                      });
                    }}
                  >
                    {q && (
                      <>
                        <label>
                          标题
                          <input
                            name="name"
                            maxLength={24}
                            required
                            defaultValue={q.name}
                          />
                        </label>
                        <label>
                          说明
                          <textarea
                            name="text"
                            required
                            maxLength={160}
                            defaultValue={q.text}
                          />
                        </label>
                        <label>
                          前置
                          <select name="after" defaultValue={q.after ?? ""}>
                            <option value="">起点</option>
                            {def.scenario?.quests
                              ?.slice(0, focus.index)
                              .map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.name}
                                </option>
                              ))}
                          </select>
                        </label>
                        <label>
                          解锁分支
                          <select name="via" defaultValue={q.via ?? "done"}>
                            <option value="done">成功</option>
                            <option value="failed">失败</option>
                          </select>
                        </label>
                        <label>
                          互斥组
                          <input
                            name="group"
                            maxLength={24}
                            defaultValue={q.group}
                          />
                        </label>
                        <label>
                          失败条件
                          <input
                            name="fail"
                            defaultValue={String(q.failWhen ?? "")}
                          />
                        </label>
                      </>
                    )}
                    {t && (
                      <>
                        <label>
                          事件
                          <select name="event" defaultValue={t.event}>
                            {Array.from(
                              new Set([
                                t.event,
                                ...pack.cards.flatMap(
                                  (d) =>
                                    d.signals
                                      ?.filter((s) => d === def || !s.private)
                                      .map((s) => s.name) ?? [],
                                ),
                              ]),
                            ).map((id) => (
                              <option key={id}>{id}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          阶段
                          <select name="phase" defaultValue={t.phase}>
                            <option value="before">发生前</option>
                            <option value="after">发生后</option>
                          </select>
                        </label>
                      </>
                    )}
                    <label>
                      {q ? "完成条件" : "响应条件"}
                      <input
                        name="when"
                        required={!!q}
                        defaultValue={String(q?.when ?? t?.when ?? "")}
                      />
                    </label>
                    {(q ? ["reward", "penalty"] : ["part"]).map((k) => {
                      const current =
                        k === "reward"
                          ? q?.reward
                          : k === "penalty"
                            ? q?.penalty
                            : t?.part;
                      return (
                        <label key={k}>
                          {k === "reward"
                            ? "完成奖励"
                            : k === "penalty"
                              ? "失败惩罚"
                              : "处理段落"}
                          <select
                            name={k}
                            required={!q}
                            defaultValue={current ?? ""}
                          >
                            <option value="">未连接</option>
                            {parts.map((id) => (
                              <option key={id}>{id}</option>
                            ))}
                          </select>
                        </label>
                      );
                    })}
                    <button type="submit">应用节点和连线</button>
                  </form>
                )}
                {q &&
                  (["done", "failed"] as const).map((v) => (
                    <button
                      type="button"
                      key={v}
                      onClick={() =>
                        apply("添加分支", (d) => [
                          addQuest(d, focus.kind === "科技", q, v),
                        ])
                      }
                    >
                      {v === "done" ? "＋ 成功分支" : "＋ 失败分支"}
                    </button>
                  ))}
                {(t || q) && (
                  <button
                    type="button"
                    onClick={() =>
                      apply("删除节点", (d) => {
                        if (q) {
                          const qs = d.scenario!.quests!;
                          if (qs.some((n) => n.after === q.id))
                            throw Error("请先断开后续任务的前置连线");
                          qs.splice(focus.index, 1);
                          if (!qs.length) delete d.scenario!.quests;
                        } else {
                          d.triggers!.splice(focus.index, 1);
                          if (!d.triggers!.length) delete d.triggers;
                        }
                        return [];
                      })
                    }
                  >
                    删除节点，保留段落
                  </button>
                )}
              </>
            )}
          </aside>
        </div>
      </div>
    </Modal>
  );
}
