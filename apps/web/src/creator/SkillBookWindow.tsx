import { useRef, useState } from "react";
import { Modal } from "../components/Modal.tsx";
import { ask } from "../components/Ask.tsx";
import { BlockField, useEditing } from "./fields.tsx";
import { at, newId } from "./model.ts";
import { saveFile } from "./save-file.ts";
import { sayBlock } from "./words.ts";
import {
  entries,
  format,
  parameters,
  sourceOf,
  uses,
  saveMaster,
  guard,
  revise,
  detach,
  install,
  renderClip,
  readMaster,
  defaults,
  type Master,
} from "./skill-book.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import type { BlockClip } from "./clip.ts";
import "./skill-book.css";

function describe(clip: BlockClip) {
  try {
    return clip.blocks.map((b) => sayBlock(b) || b.do).join(" → ");
  } catch {
    return "请检查积木参数";
  }
}
export function SkillBookWindow({
  path,
  picked,
  close,
}: {
  path: string;
  picked: readonly string[];
  close: () => void;
}) {
  const { pack, def, change, goTo } = useEditing();
  const [start] = useState(pack);
  const latest = useRef(pack);
  latest.current = pack;
  const [id, choose] = useState("");
  const [editing, edit] = useState<Master>();
  const [link, bind] = useState(false);
  const [sourceTemplate, fromSource] = useState(false);
  const [values, assign] = useState<Record<string, unknown>>({});
  const [message, show] = useState("");
  const card = pack.cards.indexOf(def);
  const all = entries(pack);
  const current = all.find((s) => s.id === id) ?? all[0];
  const master = editing ?? current;
  const rows = master ? uses(pack, master.id) : [];
  const source = sourceOf(pack, card, path, picked);
  const existing = editing && all.find((v) => v.id === editing.id);
  const fields = master ? parameters(master.clip) : [];
  const transfer = (m: Master, from = false) => {
    edit(m);
    assign({});
    show("");
    fromSource(from);
    bind(from && !!source?.bindable);
  };
  const finish = (next: CardPack, note: string) => {
    if (latest.current !== start) throw Error("草稿已改变，请重新打开技能库");
    change(next, note, note);
    close();
  };
  async function run(fn: () => void | Promise<void>) {
    show("");
    try {
      await fn();
    } catch (e) {
      show(e instanceof Error ? e.message : "无法使用该模板，请检查积木和引用");
    }
  }
  function paste(asLink: boolean) {
    if (!current || !path) return;
    const end = at(def, path)?.length ?? 0;
    const u = { card, path, start: end, count: 0, changed: false, values };
    finish(
      guard(pack, install(pack, u, current, asLink)),
      asLink ? "已在末尾引用公共技能" : "已复制为独立积木",
    );
  }
  async function save() {
    if (!editing) return;
    const m = {
      ...editing,
      name: editing.name.trim(),
      clip: renderClip({ ...editing, params: fields.map((f) => f.id) }, values),
    };
    const allowed = new Set(parameters(m.clip).map((f) => f.id));
    m.params = m.params
      .map((k) => {
        const f = fields.find((p) => p.id === k);
        if (!f) return k;
        const swap = fields.find((p) => p.path === f.path && p.resource);
        if (!swap || !Object.hasOwn(values, swap.id)) return k;
        return k.replace(
          f.path,
          f.path.slice(0, f.path.lastIndexOf(".") + 1) +
            String(values[swap.id]),
        );
      })
      .filter((k) => allowed.has(k));
    let next = revise(pack, m);
    if (sourceTemplate && link && source?.bindable && !existing)
      next = guard(pack, install(next, source.use, m, true));
    if (
      existing &&
      !(await ask({
        title: "更新「" + existing.name + "」？",
        text:
          "原来：" +
          describe(existing.clip) +
          "\n改为：" +
          describe(m.clip) +
          "\n" +
          (rows.length
            ? "同时更新 " +
              rows.length +
              " 处引用：" +
              rows
                .map((u) => pack.cards[u.card].name + " · " + u.path)
                .join("、")
            : "目前没有引用。"),
        yes: "保存更新",
      }))
    )
      return;
    finish(next, existing ? "已更新技能库和关联积木" : "已存入技能库");
  }
  let preview = "",
    error = "";
  if (master)
    try {
      preview = describe(
        renderClip(
          editing ? { ...master, params: fields.map((f) => f.id) } : master,
          values,
        ),
      );
    } catch (e) {
      error = String(e);
    }
  return (
    <Modal
      title="公共技能库"
      className="dossier-window mk-window mk-book"
      paged={false}
      onClose={close}
    >
      <div className="mk-setup-body">
        {message && (
          <p role="alert" className="mk-bad">
            {message}
          </p>
        )}
        {!editing && (
          <>
            {!path && (
              <p>
                从项目目录打开时可管理模板、导入导出和查看引用。要插入积木，请先打开目标技能，再点「技能库」。
              </p>
            )}
            <div className="book-actions">
              <button
                type="button"
                disabled={!source}
                onClick={() =>
                  source &&
                  transfer(
                    { name: "", id: newId(), clip: source.clip, params: [] },
                    true,
                  )
                }
              >
                {picked.length ? "从选中积木新建" : "从当前整段新建"}
              </button>
              <label>
                导入模板
                <input
                  type="file"
                  accept=".json"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file)
                      void run(async () => {
                        if (file.size > 8388608)
                          throw Error("模板不能超过 8 MiB");
                        transfer(readMaster(await file.text()));
                      });
                  }}
                />
              </label>
            </div>
            <small>
              同层连续选择积木后新建模板。引用会跟随更新，独立复制保留当前效果。模板保存在这份草稿中，跨草稿请导出再导入。
            </small>
            {current && (
              <select
                aria-label="选择公共技能"
                value={current.id}
                onChange={(e) => {
                  choose(e.target.value);
                  assign({});
                  show("");
                }}
              >
                {all.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
          </>
        )}
        {editing && (
          <>
            <label>
              技能名称{" "}
              <input
                aria-label="技能名称"
                maxLength={40}
                value={editing.name}
                onChange={(e) => edit({ ...editing, name: e.target.value })}
              />
            </label>
            <small>
              勾选允许每张卡单独设置的参数。此处改的是模板默认值。需要改变步骤时，先在积木编辑器里搭好，再用所选积木替换模板。
            </small>
            {sourceTemplate && !existing && source?.bindable && (
              <label>
                <input
                  type="checkbox"
                  checked={link}
                  onChange={(e) => bind(e.target.checked)}
                />{" "}
                同时关联本次新建所用的积木
              </label>
            )}
          </>
        )}
        {master && (
          <>
            <p className={error ? "mk-bad" : ""}>{error || preview}</p>
            {fields
              .filter((f) => editing || master.params.includes(f.id))
              .map((f) => (
                <div key={f.id} className="book-row">
                  <label>
                    {editing && (
                      <input
                        type="checkbox"
                        checked={editing.params.includes(f.id)}
                        onChange={(e) =>
                          edit({
                            ...editing,
                            params: e.target.checked
                              ? [...editing.params, f.id]
                              : editing.params.filter((k) => k !== f.id),
                          })
                        }
                      />
                    )}{" "}
                    {f.label} <small>{f.path.slice(7)}</small>
                  </label>
                  <BlockField
                    def={f.field}
                    name={f.path.split(".").at(-1)!}
                    names={[]}
                    value={
                      Object.hasOwn(values, f.id)
                        ? (values[f.id] ?? undefined)
                        : defaults(f, master.clip)
                    }
                    onChange={(v) =>
                      assign((prev) => ({ ...prev, [f.id]: v ?? null }))
                    }
                  />
                  {Object.hasOwn(values, f.id) && (
                    <button
                      type="button"
                      onClick={() =>
                        assign((prev) => {
                          const next = { ...prev };
                          delete next[f.id];
                          return next;
                        })
                      }
                    >
                      恢复默认
                    </button>
                  )}
                </div>
              ))}
            {editing ? (
              <div className="book-actions">
                <button
                  type="button"
                  onClick={() => {
                    edit(undefined);
                    assign({});
                    show("");
                  }}
                >
                  返回列表
                </button>
                <button
                  type="button"
                  disabled={!!error || !editing.name.trim()}
                  className="mk-red"
                  onClick={() => void run(save)}
                >
                  保存模板{existing ? "并更新引用" : ""}
                </button>
              </div>
            ) : (
              <div className="book-actions">
                <button
                  type="button"
                  className="mk-red"
                  disabled={!path}
                  onClick={() => void run(() => paste(true))}
                >
                  引用到末尾
                </button>
                <button
                  type="button"
                  disabled={!path}
                  onClick={() => void run(() => paste(false))}
                >
                  独立复制到末尾
                </button>
                <button type="button" onClick={() => transfer(master)}>
                  编辑模板
                </button>
                <button
                  type="button"
                  disabled={!source}
                  onClick={() =>
                    source &&
                    transfer({
                      ...master,
                      clip: source.clip,
                      params: master.params.filter((k) =>
                        parameters(source.clip).some((f) => f.id === k),
                      ),
                    })
                  }
                >
                  用{picked.length ? "所选积木" : "当前整段"}更新
                </button>
                <button
                  type="button"
                  onClick={() =>
                    transfer({
                      ...master,
                      id: newId(),
                      name: (master.name + " 副本").slice(0, 40),
                    })
                  }
                >
                  另存副本
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void run(() => {
                      show(
                        saveFile(
                          master.name + ".json",
                          JSON.stringify({ ...master, format }),
                        ),
                      );
                    })
                  }
                >
                  导出模板
                </button>
                <button
                  type="button"
                  disabled={!!rows.length}
                  onClick={() =>
                    void run(async () => {
                      if (
                        await ask({
                          title: "删除模板「" + master.name + "」？",
                          yes: "删除",
                        })
                      )
                        finish(
                          {
                            ...pack,
                            skillBook: all.filter((m) => m.id !== master.id),
                          },
                          "已删除模板",
                        );
                    })
                  }
                >
                  删除模板
                </button>
              </div>
            )}
            <b>关联位置 · {rows.length}</b>
            {rows.map((u) => (
              <div
                className="book-actions"
                key={[u.card, u.path, u.start].join(".")}
              >
                <button
                  type="button"
                  disabled={!goTo}
                  onClick={() => {
                    close();
                    goTo?.("cards." + u.card + "." + u.path + "." + u.start);
                  }}
                >
                  {pack.cards[u.card].name} · {u.path} · 第 {u.start + 1} 块
                </button>
                {u.changed && <strong>已局部修改</strong>}
                {!editing && (
                  <button
                    type="button"
                    onClick={() =>
                      void run(() =>
                        finish(detach(pack, u), "已脱离引用，现有积木不变"),
                      )
                    }
                  >
                    脱离引用
                  </button>
                )}
              </div>
            ))}
          </>
        )}
      </div>
      <footer>
        {message && <span role="status">{message}</span>}
        <button type="button" onClick={close}>
          关闭
        </button>
      </footer>
    </Modal>
  );
}
