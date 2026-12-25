import { useState, useRef } from "react";
import { ask } from "./Ask.tsx";
import { Modal } from "./Modal.tsx";
import {
  cardPackOf,
  catalogue,
  defaults,
  dropUnusedPacks,
  installCardPack,
  isCardPack,
  installMany,
  sameCards,
  normalize,
  readWorkshop,
  saveWorkshop,
  type Pack,
  type WorkshopData,
} from "../diy.ts";
import {
  FAN_CARDS,
  FAN_CATEGORIES,
  fanImage,
  fanCounts,
} from "../../../../packages/shared/fan-cards.ts";
import { LIMITS } from "../../../../packages/rules/src/mods/pack.ts";
import { assetUrl } from "../resource-media.ts";
import { openMaker } from "../useMakerRoute.ts";
import { saveFile } from "../creator/save-file.ts";
import "../workshop.css";
type Props = { onSave: (ids: string[]) => void };
export function Workshop({ onSave }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="diy-ticket"
        aria-label="模组工坊"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <svg
          className="badge"
          aria-hidden="true"
          viewBox="0 0 64 64"
          fill="none"
          stroke="currentColor"
        >
          <g strokeWidth="2.3">
            <path d="M8 18 35 9 49 52 22 60Z" />
            <path d="M17 10h32v46H17Z" fill="#922f21" />
            <path d="M25 5h31v45H25Z" fill="#922f21" />
            <path d="M30 10h21v35H30Z M35 15h11m-11 25h11" />
            <path d="M33 27h15m-7.5-7.5v15" strokeWidth="3.5" />
          </g>
        </svg>
        <span className="label">
          模组工坊<small>DIY · MODS</small>
          <i />
        </span>
        <em>↗</em>
      </button>
      {open && <Manager onSave={onSave} close={() => setOpen(false)} />}
    </>
  );
}
function cards(p: Pack) {
  return FAN_CARDS.filter((c) => p.cards.includes(c.id));
}
function toggle(list: string[], key: string) {
  return list.includes(key) ? list.filter((n) => n !== key) : [...list, key];
}
function Manager({ onSave, close }: Props & { close: () => void }) {
  const [saved, setSaved] = useState(readWorkshop);
  const [data, setData] = useState(saved);
  const { packs, enabled, stars, presets } = data;
  const [query, search] = useState(""),
    [filter, select] = useState("全部"),
    [sort, order] = useState("最新安装");
  const [selected, pick] = useState<string[]>([]),
    [fresh, mark] = useState<string[]>([]);
  const [status, report] = useState(""),
    [detail, preview] = useState<Pack | null>(null);
  const [presetName, namePreset] = useState(""),
    [presetOpen, showPresets] = useState(false);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(data) !== JSON.stringify(saved);
  const byFilter = (p: Pack, f: string) =>
    f === "全部" ||
    (f === "最近导入" && data.recent.includes(p.name)) ||
    (f === "已启用" && enabled.includes(p.name)) ||
    (f === "已停用" && !enabled.includes(p.name)) ||
    (f === "收藏" && stars.includes(p.name)) ||
    cards(p).some((c) => c.category === f);
  const visible = packs
    .filter(
      (p) =>
        byFilter(p, filter) &&
        [p.name, ...cards(p).map((c) => c.name)].some((t) =>
          t.toLowerCase().includes(query.trim().toLowerCase()),
        ),
    )
    .reverse();
  if (sort === "名称")
    visible.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  if (sort === "已启用优先")
    visible.sort(
      (a, b) =>
        Number(enabled.includes(b.name)) - Number(enabled.includes(a.name)),
    );
  const all =
    visible.length > 0 && visible.every((p) => selected.includes(p.name));
  function change(update: Partial<WorkshopData>) {
    if (
      (update.enabled && ["已启用", "已停用"].includes(filter)) ||
      (update.stars && filter === "收藏")
    )
      pick([]);
    setData({ ...data, ...update });
    report("");
  }
  /** `fresh` names entries just switched on by bringing them in. */
  function sync(next: WorkshopData, fresh: string[] = []) {
    setSaved(next);
    setData((old) =>
      normalize({
        ...old,
        recent: next.recent,
        packs: next.packs,
        enabled: [
          ...old.enabled,
          ...fresh.filter((name) => next.enabled.includes(name)),
        ],
      }),
    );
    onSave(defaults(next));
  }
  function add(items: unknown[], msg: string) {
    if (JSON.stringify(readWorkshop()) !== JSON.stringify(saved))
      throw Error("本地库已更新，请重新打开工坊");
    const next = installMany(items);
    pick([]);
    sync(next);
    mark(next.recent);
    report(msg);
    search("");
    select("全部");
    order("最新安装");
  }
  function fail(e: unknown) {
    report(e instanceof Error ? e.message : "操作失败");
  }
  async function upload(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    try {
      if (files.length > 32) throw Error("一次最多导入 32 个文件");
      const items: unknown[] = [];
      const made: unknown[] = [];
      for (const f of files) {
        if (
          f.size > LIMITS.bytes * 4 ||
          !f.name.toLowerCase().endsWith(".json")
        )
          throw Error("请选择卡包或模组清单（JSON 文件）");
        const v = JSON.parse(await f.text());
        if (v?.format === "nomad-draft/1")
          throw Error(`「${f.name}」是创作台的草稿，请到创作台里打开`);
        for (const item of Array.isArray(v) ? v : [v])
          (isCardPack(item) ? made : items).push(item);
        if (f.size > 32768 && !made.length)
          throw Error("模组清单应在 32 KB 以内");
      }
      if (JSON.stringify(readWorkshop()) !== JSON.stringify(saved))
        throw Error("本地库已更新，请重新打开工坊");
      const names: string[] = [];
      for (const item of made) {
        const next = await installCardPack(item);
        sync(next);
        names.push(...next.recent);
      }
      if (items.length) names.push(...installMany(items).recent);
      const had = names.filter(
        (n) =>
          saved.packs.some((p) => p.name === n) &&
          !made.some((v) => (v as Pack).name.trim() === n),
      );
      const next = readWorkshop();
      sync(
        next,
        names.filter((n) => !had.includes(n)),
      );
      pick([]);
      mark(names);
      report(
        [
          names.length > had.length &&
            "已导入 " + (names.length - had.length) + " 组",
          had.length &&
            "已有内容相同的「" + had.join("」「") + "」，没有重复存",
        ]
          .filter(Boolean)
          .join("；"),
      );
      search("");
      select("全部");
      order("最新安装");
    } catch (e) {
      fail(e instanceof SyntaxError ? Error("JSON 格式错误") : e);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (
      !(await ask({
        title: `移除选中的 ${selected.length} 组模组？`,
        text: "预设里的这些项目也会移除。暂时不用的话，停用就行。",
        yes: "移除",
      }))
    )
      return;
    try {
      const latest = readWorkshop();
      if (JSON.stringify(latest) !== JSON.stringify(saved))
        throw Error("本地库已更新，请重新打开工坊");
      sync(
        saveWorkshop({
          ...latest,
          packs: latest.packs.filter((p) => !selected.includes(p.name)),
        }),
      );
      void dropUnusedPacks(latest.packs).catch(() => {});
      pick([]);
      report("已移除");
    } catch (e) {
      fail(e);
    }
  }
  function save() {
    try {
      const current = readWorkshop();
      if (JSON.stringify(current) !== JSON.stringify(saved))
        throw Error("本地库已在其他页面更新，请重新打开工坊");
      const next = saveWorkshop(data);
      setSaved(next);
      setData(next);
      onSave(defaults(next));
      report("已保存");
      pick([]);
    } catch (e) {
      fail(e);
    }
  }
  const giveUp = async () =>
    !dirty ||
    (await ask({
      title: "放弃没保存的更改？",
      text: "改过的启用状态和预设不会留下。",
      yes: "放弃更改",
      no: "继续编辑",
    }));
  async function makePreset() {
    const name = presetName.trim();
    if (!name) return;
    if (
      presets.some((p) => p.name === name) &&
      !(await ask({ title: `覆盖预设「${name}」？`, yes: "覆盖" }))
    )
      return;
    if (presets.length >= 32 && !presets.some((p) => p.name === name)) {
      report("最多保存 32 个预设");
      return;
    }
    change({
      presets: [...presets.filter((p) => p.name !== name), { name, enabled }],
    });
    namePreset("");
    showPresets(false);
  }
  function download(items: Pack[]) {
    // A pack made at the desk goes out whole, with its cards and pictures.
    const files = items.map((p) => cardPackOf(p) ?? p);
    saveFile(
      files.length === 1 && files[0] !== items[0]
        ? files[0].name + ".json"
        : "nomad-diy.json",
      JSON.stringify(files.length === 1 ? files[0] : files, null, 2),
    );
  }
  const groups = [
    ["全部", "已安装", "◇"],
    ["最近导入", "最近导入", "◷"],
    ["已启用", "已启用", "✓"],
    ["已停用", "已停用", "○"],
    ["收藏", "我的收藏", "☆"],
    ...FAN_CATEGORIES.map((c) => [c.id, c.name, "◆"]),
  ];
  return (
    <Modal
      title="模组工坊"
      className="dossier-window diy-window"
      paged={false}
      onClose={close}
      beforeClose={async () => !busy && (await giveUp())}
    >
      <div className="wm">
        <aside>
          <h3>模组库</h3>
          {groups.map(([id, title, icon], i) => (
            <div key={id}>
              {i === 5 && <small>按类别浏览</small>}
              <button
                aria-pressed={filter === id}
                onClick={() => {
                  select(id);
                  pick([]);
                }}
              >
                <i>{icon}</i>
                {title}
                <b>{packs.filter((p) => byFilter(p, id)).length}</b>
              </button>
            </div>
          ))}
        </aside>
        <div className="wm-stage">
          <div className="wm-top">
            <input
              type="search"
              aria-label="搜索模组或卡牌"
              placeholder="搜索模组或卡牌"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                pick([]);
              }}
            />
            <select
              value={sort}
              aria-label="排序"
              onChange={(e) => order(e.target.value)}
            >
              {["最新安装", "名称", "已启用优先"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <button onClick={() => showPresets(true)}>预设 ▾</button>
            <button
              className="wm-red"
              onClick={async () => {
                if (await giveUp()) {
                  close();
                  openMaker();
                }
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                stroke="currentColor"
                strokeWidth="1.7"
                fill="none"
                aria-hidden="true"
              >
                <path d="M4 20l1-5L16 4l4 4L9 19zM13 7l4 4" />
              </svg>
              创作台
            </button>
            <button
              className="wm-red"
              disabled={busy}
              onClick={() => file.current?.click()}
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                stroke="currentColor"
                strokeWidth="1.7"
                fill="none"
                aria-hidden="true"
              >
                <path d="M3 13v7h18v-7M12 16V3m-6 6 6-6 6 6" />
              </svg>
              导入模组
            </button>
            <input
              hidden
              type="file"
              multiple
              accept=".json"
              ref={file}
              onChange={(e) => {
                void upload(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
          </div>
          <div className="wm-sub">
            <label>
              <input
                type="checkbox"
                checked={all}
                disabled={!visible.length}
                onChange={() => pick(all ? [] : visible.map((p) => p.name))}
              />
              全选 · {visible.length} 组
            </label>
            <span role="status">{status}</span>
            {!packs.some((p) => p.name === catalogue.name) &&
              !sameCards(packs, catalogue.cards) && (
                <button
                  disabled={busy || !catalogue.cards.length}
                  onClick={() => {
                    try {
                      add([catalogue], "合集已安装");
                    } catch (e) {
                      fail(e);
                    }
                  }}
                >
                  安装全部 {catalogue.cards.length} 项
                </button>
              )}
            <button onClick={() => download([catalogue])}>下载示例</button>
          </div>
          <div className="wm-grid" key={filter + query + fresh.join()}>
            {!visible.length && (
              <div className="wm-empty">
                {packs.length ? "没有符合条件的模组" : "尚未安装模组"}
                <button
                  onClick={() => {
                    if (packs.length) {
                      select("全部");
                      search("");
                    } else file.current?.click();
                  }}
                >
                  {packs.length ? "查看全部" : "＋ 导入本地清单"}
                </button>
              </div>
            )}
            {visible.map((p) => {
              const active = enabled.includes(p.name);
              return (
                <article
                  key={p.name}
                  className={selected.includes(p.name) ? "picked" : ""}
                >
                  <input
                    aria-label={"选择 " + p.name}
                    type="checkbox"
                    checked={selected.includes(p.name)}
                    onChange={() => pick(toggle(selected, p.name))}
                  />
                  <button
                    className="wm-star"
                    aria-label={"收藏 " + p.name}
                    aria-pressed={stars.includes(p.name)}
                    onClick={() => change({ stars: toggle(stars, p.name) })}
                  >
                    {stars.includes(p.name) ? "★" : "☆"}
                  </button>
                  <button
                    className="wm-preview"
                    onClick={() => preview(p)}
                    title={p.name}
                  >
                    <div className="wm-fan">
                      {cards(p)
                        .slice(0, 3)
                        .map((c) => (
                          <img
                            key={c.id}
                            alt=""
                            src={assetUrl(fanImage(c.images[0].file))}
                          />
                        ))}
                    </div>
                    <strong>
                      {fresh.includes(p.name) && <u>新</u>}
                      {p.name}
                    </strong>
                  </button>
                  <div className="wm-mode">
                    <small>
                      {new Set(cards(p).map((c) => c.category)).size > 1
                        ? "综合"
                        : FAN_CATEGORIES.find(
                            (c) => c.id === cards(p)[0]?.category,
                          )?.name}{" "}
                      · {p.cards.length} 项
                    </small>
                    <button
                      role="switch"
                      aria-label={"启用 " + p.name}
                      aria-checked={active}
                      onClick={() =>
                        change({ enabled: toggle(enabled, p.name) })
                      }
                    >
                      {active ? "已启用" : "已停用"}
                      <i />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
        <footer>
          {selected.length ? (
            <>
              <button onClick={() => pick([])}>
                已选 {selected.length} 组 ×
              </button>
              <button
                onClick={() =>
                  change({ enabled: [...new Set([...enabled, ...selected])] })
                }
              >
                启用
              </button>
              <button
                onClick={() =>
                  change({
                    enabled: enabled.filter((k) => !selected.includes(k)),
                  })
                }
              >
                停用
              </button>
              <button
                onClick={() =>
                  download(packs.filter((p) => selected.includes(p.name)))
                }
              >
                导出
              </button>
              <button disabled={busy} className="wm-delete" onClick={remove}>
                移除
              </button>
            </>
          ) : (
            <>
              <b>
                建房默认 · {enabled.length} 组 / {defaults(data).length} 项
              </b>
              <button onClick={() => showPresets(true)}>管理预设</button>
            </>
          )}
          <span>{dirty ? "未保存" : ""}</span>
          <button className="wm-red" disabled={busy} onClick={save}>
            保存
          </button>
        </footer>
      </div>
      {presetOpen && (
        <Modal
          title="模组预设"
          className="dossier-window wm-sheet"
          paged={false}
          onClose={() => showPresets(false)}
        >
          <div className="wm-presets">
            <p>
              当前启用 {enabled.length} 组 · {enabled.join("、") || "无"}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                makePreset();
              }}
            >
              <input
                aria-label="预设名称"
                value={presetName}
                maxLength={24}
                placeholder="预设名称"
                onChange={(e) => namePreset(e.target.value)}
              />
              <button disabled={!presetName.trim()}>存为预设</button>
            </form>
            {presets.map((p) => (
              <div key={p.name}>
                <span>
                  {p.name}
                  <small>{p.enabled.join("、") || "无模组"}</small>
                </span>
                <button
                  onClick={() => {
                    change({ enabled: p.enabled });
                    showPresets(false);
                  }}
                >
                  套用
                </button>
                <button
                  onClick={async () => {
                    if (
                      await ask({
                        title: `删除预设「${p.name}」？`,
                        yes: "删除",
                      })
                    )
                      change({ presets: presets.filter((q) => q !== p) });
                  }}
                >
                  删除
                </button>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {detail && (
        <Modal
          title={detail.name}
          className="dossier-window wm-sheet"
          paged={false}
          onClose={() => preview(null)}
        >
          <div className="wm-detail">
            <p>
              {fanCounts(detail.cards).join(" · ")}
              {cardPackOf(detail)?.author &&
                ` · 作者 ${cardPackOf(detail)!.author}`}
              {cardPackOf(detail)?.note && <br />}
              {cardPackOf(detail)?.note}
            </p>
            {cards(detail).map((c) => (
              <figure key={c.id}>
                <img alt={c.name} src={assetUrl(fanImage(c.images[0].file))} />
                <figcaption>
                  {c.name}
                  {c.replaces && <small> 替换「{c.replaces}」</small>}
                </figcaption>
              </figure>
            ))}
          </div>
        </Modal>
      )}
    </Modal>
  );
}
