import { lazy, Suspense, useState, useRef, useMemo } from "react";
import {
  Byline,
  GalleryTags,
  GalleryViews,
  LocalTags,
  WorkCover,
  coverCards,
  galleryKind,
  splitTags,
  useGallery,
} from "./WorkGallery.tsx";
import { Review, ShareWindow, PackNotes } from "./WorkshopShare.tsx";
import { checkSelection } from "../workshop-check.ts";
import { hasBundle, planBundle } from "../workshop-bundle.ts";
import { WorkshopParts, WorkshopReferences } from "./WorkshopLibrary.tsx";
import {
  exportGroups,
  exportLibrary,
  isLibraryFile,
  planLibrary,
  type Part,
} from "../workshop-backup.ts";
import { pastHashes, pruneHistory } from "../workshop-history.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { shelf } from "../card-packs.ts";
import { ask } from "./Ask.tsx";
import { Modal } from "./Modal.tsx";
import {
  cardPackOf,
  catalogue,
  currentWorkshop,
  defaults,
  dropUnusedPacks,
  planInstall,
  isCardPack,
  installMany,
  sameCards,
  normalize,
  readWorkshop,
  saveWorkshop,
  workshopSnapshot,
  type Preset,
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
const CampaignDesk = lazy(() => import("./CampaignDesk.tsx"));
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
// A different release replacing a group of the same name gets its own tags.
const galleryId = (p: Pack) => JSON.stringify([p.name, ...p.cards]);
function Manager({ onSave, close }: Props & { close: () => void }) {
  const [saved, setSaved] = useState(readWorkshop);
  const [campaign, openCampaign] = useState(false);
  const [data, setData] = useState(saved);
  const { packs, enabled, stars, presets } = data;
  const [query, search] = useState(""),
    [filter, select] = useState("全部"),
    [sort, order] = useState("最新安装");
  const [picked, pick] = useState<string[]>([]),
    [fresh, mark] = useState<string[]>([]);
  const [status, report] = useState(""),
    [detail, preview] = useState<Pack | null>(null);
  const [presetName, namePreset] = useState(""),
    [presetOpen, showPresets] = useState(false);
  const [parts, split] = useState<Part[]>([]);
  const [share, sharing] = useState<Preset | null>(null);
  const activeGroups = packs.filter((p) => enabled.includes(p.name));
  const blocked = checkSelection(activeGroups).blocked;
  const source = detail && cardPackOf(detail);
  const [busy, setBusy] = useState(false);
  const gallery = useGallery("library");
  const [tagEditor, editTags] = useState(false);
  const showcase = useMemo(
    () =>
      new Map(
        packs.map((p) => {
          const group = cards(p);
          const presetInfo = presets.filter((v) => v.enabled.includes(p.name));
          const tags = [
            ...new Set([
              ...(gallery.tags[galleryId(p)] ?? []),
              ...presetInfo.flatMap((v) => splitTags(v.tags ?? "")),
            ]),
          ];
          return [
            p,
            { group, presetInfo, tags, source: cardPackOf(p) },
          ] as const;
        }),
      ),
    [packs, presets, gallery.tags],
  );
  const file = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(data) !== JSON.stringify(saved);
  const byFilter = (p: Pack, f: string) =>
    f === "全部" ||
    (f === "最近导入" && data.recent.includes(p.name)) ||
    (f === "已启用" && enabled.includes(p.name)) ||
    (f === "已停用" && !enabled.includes(p.name)) ||
    (f === "收藏" && stars.includes(p.name)) ||
    showcase.get(p)!.group.some((c) => c.category === f);
  const matches = (p: Pack) => {
    const text = query.trim().toLowerCase();
    if (!text) return true;
    const { presetInfo, source, group, tags } = showcase.get(p)!;
    return [
      p.name,
      source?.author,
      source?.note,
      ...presetInfo.flatMap((v) => [v.name, v.version, v.tags]),
      ...tags,
      ...group.map((c) => c.name),
    ].some((t) => t?.toLowerCase().includes(text));
  };
  const visible = packs
    .filter(
      (p) =>
        byFilter(p, filter) &&
        matches(p) &&
        (!gallery.tag || showcase.get(p)!.tags.includes(gallery.tag)),
    )
    .reverse();
  if (sort === "最近更新") {
    const at = new Map(data.activity?.map((r) => [r.name, r.updated]));
    visible.sort((a, b) => (at.get(b.name) ?? 0) - (at.get(a.name) ?? 0));
  }
  if (sort === "名称")
    visible.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  if (sort === "内容数量")
    visible.sort((a, b) => b.cards.length - a.cards.length);
  if (sort === "已启用优先")
    visible.sort(
      (a, b) =>
        Number(enabled.includes(b.name)) - Number(enabled.includes(a.name)),
    );
  // A tag edited here or in a second tab can hide a checked row.
  const selected = picked.filter((name) =>
    visible.some((p) => p.name === name),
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
        activity: next.activity,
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
    const next = installMany(items, saved);
    pick([]);
    sync(next);
    mark(next.recent);
    report(msg);
    search("");
    gallery.filter("");
    select("全部");
    order("最新安装");
  }
  function fail(e: unknown) {
    report(e instanceof Error ? e.message : "操作失败");
  }
  function deliver(volumes: Part[]) {
    if (volumes.length === 1)
      report(saveFile(volumes[0].name, volumes[0].text));
    else split(volumes);
  }
  async function backup() {
    if (
      !(await ask({
        title: "备份个人模组库？",
        text: "含所有已安装组、依赖卡包原件、收藏、预设和启用状态。仅供本人迁移，请勿转发。草稿、本机标签、未使用的旧版和房间存档不包含在内。",
        yes: "导出个人备份",
      }))
    )
      return;
    try {
      deliver(exportLibrary(workshopSnapshot(saved).data));
    } catch (e) {
      fail(e);
    }
  }
  async function restore(volumes: unknown[]) {
    if (dirty) throw Error("请先保存当前设置，再恢复备份");
    const plan = planLibrary(volumes, saved);
    if (
      !(await ask({
        title: "恢复个人模组库？",
        text: plan.preview,
        yes: "恢复模组库",
        no: "取消整批",
      }))
    )
      return report("已取消，本次没有恢复任何模组");
    const next = await plan.commit();
    setData(next);
    setSaved(next);
    onSave(defaults(next));
    pick([]);
    mark([]);
    search("");
    gallery.filter("");
    select("全部");
    report("已恢复个人模组库");
  }
  async function diff(updates: { old: CardPack; next: CardPack }[]) {
    if (!updates.length) return "";
    const { comparePacks, summary } = await import("../creator/changes.ts");
    const all = updates.map(({ old, next }) => ({
      old,
      changes: comparePacks(old, next),
    }));
    const heads = all.map(
      ({ old, changes }) =>
        "「" + old.name + "」" + (summary(changes) || "内容有变化"),
    );
    const details = all.flatMap(({ old, changes }) =>
      changes
        .filter((c) => !!c.id)
        .map(
          (c) =>
            (all.length > 1 ? "「" + old.name + "」" : "") +
            { new: "新增", gone: "删除", changed: "修改" }[c.what] +
            c.name +
            (c.lines.length
              ? "（" +
                [...new Set(c.lines.map((v) => v.label))].join("、") +
                "）"
              : ""),
        ),
    );
    const affected = presets.filter((p) =>
      all.some(({ old }) => p.enabled.includes(old.name.trim())),
    );
    return [
      heads.join("；"),
      ...details,
      affected.length
        ? "影响预设 " + affected.map((p) => p.name).join("、")
        : "",
    ]
      .filter(Boolean)
      .join("。");
  }
  async function rollback(pack: CardPack) {
    setBusy(true);
    try {
      const plan = planInstall([pack], saved);
      if (!plan.updates.length) throw Error("已是这个版本");
      const text = await diff(plan.updates);
      if (
        !(await ask({
          title: "回退「" + pack.name + "」？",
          text,
          yes: "回退到此版",
        }))
      )
        return;
      const next = await plan.commit();
      setData(next);
      setSaved(next);
      onSave(defaults(next));
      preview(null);
      pick([]);
      mark(next.recent);
      report("已回退「" + pack.name + "」，当前版本已保留在历史中");
    } finally {
      setBusy(false);
    }
  }
  async function upload(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    try {
      if (files.length > 32) throw Error("一次最多导入 32 个文件");
      const items: unknown[] = [],
        volumes: unknown[] = [];
      let bundle: ReturnType<typeof planBundle> | undefined;
      for (const f of files) {
        if (!f.name.toLowerCase().endsWith(".json"))
          throw Error("请选择卡包或模组清单（JSON 文件）");
        if (f.size > LIMITS.bytes * 4)
          throw Error("「" + f.name + "」超过 32 MiB，请分卷导出后再一起导入");
        const v = JSON.parse(await f.text());
        if (isLibraryFile(v)) {
          volumes.push(v);
          continue;
        }
        if (hasBundle(v)) {
          if (files.length !== 1) throw Error("整合包请单独导入");
          if (dirty) throw Error("请先保存当前设置，再导入整合包");
          bundle = planBundle(v, saved);
          continue;
        }
        const entries = Array.isArray(v) ? v : [v];
        if (entries.some(hasBundle)) throw Error("整合包请单独导入");
        if (!entries.length) throw Error(`「${f.name}」清单为空`);
        if (entries.some((entry) => entry?.format === "nomad-draft/1"))
          throw Error(`「${f.name}」是创作台的草稿，请到创作台里打开`);
        if (f.size > 32768 && !entries.some(isCardPack))
          throw Error("模组清单应在 32 KB 以内");
        for (const item of entries) items.push(item);
      }
      if (volumes.length) {
        if (volumes.length !== files.length)
          throw Error("请单独选择同一份模组库备份的所有分卷");
        return await restore(volumes);
      }
      const plan = bundle ?? planInstall(items, saved);
      if (plan.updates.length || bundle) {
        const changes = await diff(plan.updates);
        const versions = plan.updates.map(({ old }) => old);
        const saveOld = () => {
          const text = JSON.stringify(
            versions.length === 1 ? versions[0] : versions,
          );
          if (new TextEncoder().encode(text).length <= LIMITS.bytes * 4)
            saveFile(
              (versions.length === 1 ? versions[0].name : "同名卡包") +
                "-旧版.json",
              text,
            );
          else
            for (const pack of versions)
              saveFile(pack.name + "-旧版.json", JSON.stringify(pack));
        };
        if (
          !(await ask({
            title: bundle
              ? "导入并套用「" + bundle.preset.name + "」？"
              : `更新 ${plan.updates.length} 个同名卡包？`,
            text: bundle
              ? [
                  Math.ceil(files[0].size / 1024) + " KiB",
                  bundle.preview,
                  changes ? "将替换旧版。" + changes : "",
                  "确认会改用整合包的建房默认选卡。",
                ]
                  .filter(Boolean)
                  .join("。")
              : changes +
                "。将替换工坊里的旧版，保留启用状态、收藏和预设。取消后这批文件都不导入。",
            extra: versions.length
              ? { label: "导出旧版", run: saveOld }
              : undefined,
            yes: bundle ? "导入并套用" : "更新并导入",
            no: "取消整批",
          }))
        )
          return report("已取消，本次没有导入任何模组");
      }
      const next = await plan.commit();
      const names = next.recent,
        had = plan.existing;
      if (bundle) {
        setSaved(next);
        setData(next);
        onSave(defaults(next));
      } else sync(next, plan.fresh);
      pick([]);
      mark(names);
      report(
        bundle
          ? "已导入并套用「" + bundle.preset.name + "」"
          : [
              plan.paused.length &&
                "为保留已启用的剧本，暂未启用「" +
                  plan.paused.join("」「") +
                  "」",
              names.length > had.length &&
                "已导入 " + (names.length - had.length) + " 组",
              had.length &&
                "已有内容相同的「" + had.join("」「") + "」，没有重复存",
            ]
              .filter(Boolean)
              .join("；"),
      );
      search("");
      gallery.filter("");
      select("全部");
      order("最新安装");
    } catch (e) {
      fail(e instanceof SyntaxError ? Error("JSON 格式错误") : e);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    const affected = presets.filter((p) =>
      p.enabled.some((n) => selected.includes(n)),
    );
    const history = data.activity?.filter(
      (r) => selected.includes(r.name) && r.past.length,
    );
    const warning = [
      affected.length
        ? "同时从预设「" + affected.map((p) => p.name).join("」「") + "」移除"
        : "",
      history?.length ? "同时移除本机保留的旧版" : "",
      "可在详情检查本机对局。暂时不用的话，停用就行。",
    ]
      .filter(Boolean)
      .join("。");
    if (
      !(await ask({
        title: `移除选中的 ${selected.length} 组模组？`,
        text: warning,
        yes: "移除",
      }))
    )
      return;
    try {
      sync(
        saveWorkshop(
          {
            ...saved,
            packs: saved.packs.filter((p) => !selected.includes(p.name)),
          },
          saved,
        ),
      );
      void pruneHistory(pastHashes(saved), currentWorkshop).catch(() => {});
      void dropUnusedPacks(saved.packs).catch(() => {});
      pick([]);
      report("已移除");
    } catch (e) {
      fail(e);
    }
  }
  function save() {
    try {
      if (blocked.length) throw Error(blocked.join("。"));
      const next = saveWorkshop(data, saved);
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
    if (!name || blocked.length) return;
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
      presets: [
        ...presets.filter((p) => p.name !== name),
        { ...presets.find((p) => p.name === name), name, enabled },
      ],
    });
    namePreset("");
    showPresets(false);
  }
  function downloadSelected(items: Pack[]) {
    try {
      if (items.length === 1 && cardPackOf(items[0])) {
        const source = cardPackOf(items[0])!;
        const compact = JSON.stringify(source);
        if (
          new TextEncoder().encode(JSON.stringify(source, null, 2)).length <=
          LIMITS.bytes
        )
          return download(items);
        return deliver([{ name: source.name + ".json", text: compact }]);
      }
      deliver(exportGroups(items.map((p) => cardPackOf(p) ?? p)));
    } catch (e) {
      fail(e);
    }
  }
  function download(items: Pack[]) {
    // A pack made at the desk goes out whole, with its cards and pictures.
    const files = items.map((p) => cardPackOf(p) ?? p);
    report(
      saveFile(
        files.length === 1 && files[0] !== items[0]
          ? files[0].name + ".json"
          : "nomad-diy.json",
        JSON.stringify(files.length === 1 ? files[0] : files, null, 2),
      ),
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
  if (campaign)
    return (
      <Suspense
        fallback={
          <Modal title="战役档案" onClose={() => openCampaign(false)}>
            正在打开…
          </Modal>
        }
      >
        <CampaignDesk close={() => openCampaign(false)} packs={saved.packs} />
      </Suspense>
    );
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
          <div>
            <button
              type="button"
              disabled={busy}
              onClick={() => openCampaign(true)}
            >
              <i>◇</i>战役档案
            </button>
          </div>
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
        <div className="wm-stage works-library">
          <div className="wm-top">
            <input
              type="search"
              aria-label="搜索模组或卡牌"
              placeholder="模组、卡牌、作者、标签或版本"
              title="按名称、作者、预设标签或版本搜索"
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
              {["最新安装", "最近更新", "名称", "已启用优先", "内容数量"].map(
                (s) => (
                  <option key={s}>{s}</option>
                ),
              )}
            </select>
            <button onClick={() => showPresets(true)}>预设 ▾</button>
            <button
              className="wm-red"
              disabled={busy}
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
            <GalleryViews mode={gallery.mode} show={gallery.show} />
            <GalleryTags
              all={Array.from(showcase.values()).flatMap((r) => r.tags)}
              value={gallery.tag}
              onChange={(v) => {
                gallery.filter(v);
                pick([]);
              }}
            />
            <span role="status">
              {status}
              {gallery.temporary ? " 浏览偏好仅在当前页面保留。" : ""}
            </span>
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
          <Review groups={activeGroups} />
          <div
            className="wm-grid"
            data-display={gallery.mode}
            key={JSON.stringify([filter, query, gallery.tag, fresh])}
          >
            {!visible.length && (
              <div className="wm-empty">
                {packs.length ? "没有符合条件的模组" : "尚未安装模组"}
                <button
                  onClick={() => {
                    if (packs.length) {
                      select("全部");
                      search("");
                      gallery.filter("");
                      pick([]);
                    } else file.current?.click();
                  }}
                >
                  {packs.length ? "查看全部" : "＋ 导入本地清单"}
                </button>
              </div>
            )}
            {visible.map((p) => {
              const active = enabled.includes(p.name);
              const { group, tags, source } = showcase.get(p)!;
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
                    onClick={() => {
                      editTags(false);
                      preview(p);
                    }}
                    title={p.name}
                  >
                    <WorkCover
                      key={galleryId(p) + gallery.cover(galleryId(p))}
                      name={p.name}
                      pictures={coverCards(
                        group,
                        gallery.cover(galleryId(p)),
                      ).map((c) => ({
                        caption: c.name,
                        image: c.images[0] && (
                          <img
                            alt=""
                            loading="lazy"
                            src={assetUrl(fanImage(c.images[0].file))}
                          />
                        ),
                      }))}
                    />
                    <span className="works-copy">
                      <strong>
                        {fresh.includes(p.name) && <u>新</u>}
                        {p.name}
                      </strong>
                      <Byline author={source?.author} tags={tags} />
                    </span>
                  </button>
                  <div className="wm-mode">
                    <small>
                      {galleryKind(group.map((c) => c.category))} ·{" "}
                      {p.cards.length} 项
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
                  downloadSelected(
                    packs.filter((p) => selected.includes(p.name)),
                  )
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
              <button
                disabled={busy || dirty || (!packs.length && !presets.length)}
                title={
                  dirty
                    ? "请先保存工坊设置"
                    : "含收藏、预设和当前卡包。恢复时用导入模组"
                }
                onClick={backup}
              >
                备份模组库
              </button>
            </>
          )}
          <span>{dirty ? "未保存" : ""}</span>
          <button
            className="wm-red"
            disabled={busy || !!blocked.length}
            onClick={save}
          >
            保存
          </button>
        </footer>
      </div>
      {!!parts.length && (
        <WorkshopParts files={parts} close={() => split([])} />
      )}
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
            <Review groups={activeGroups} />
            <button
              disabled={!enabled.length || !!blocked.length}
              onClick={() =>
                sharing({ name: presetName.trim() || "我的整合包", enabled })
              }
            >
              分享当前整合包
            </button>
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
              <button disabled={!presetName.trim() || !!blocked.length}>
                存为预设
              </button>
            </form>
            {presets.map((p) => (
              <div key={p.name}>
                <span>
                  {p.name} {p.version}
                  <small>{p.enabled.join("、") || "无模组"}</small>
                  {p.tags && <small>{p.tags}</small>}
                  {p.changes && <small>{p.changes}</small>}
                </span>
                <button disabled={!p.enabled.length} onClick={() => sharing(p)}>
                  分享
                </button>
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
      {share && (
        <ShareWindow
          initial={share}
          groups={packs.filter((p) => share.enabled.includes(p.name))}
          close={() => sharing(null)}
        />
      )}
      {detail && (
        <Modal
          title={detail.name}
          className="dossier-window wm-sheet"
          paged={false}
          onClose={() => preview(null)}
        >
          <div className="wm-detail">
            <section className="wm-pack-info works-labels">
              {tagEditor ? (
                <LocalTags
                  labels={gallery.labels(galleryId(detail))}
                  cards={cards(detail)}
                  cover={gallery.cover(galleryId(detail))}
                  close={() => editTags(false)}
                  save={(tags, id) => {
                    gallery.label(galleryId(detail), tags, id);
                    if (gallery.tag) pick([]);
                  }}
                />
              ) : (
                <>
                  <button type="button" onClick={() => editTags(true)}>
                    {detail.cards.length > 1
                      ? "本机封面与标签"
                      : "编辑本机标签"}
                  </button>
                  {gallery.labels(galleryId(detail)).join(" · ") ||
                    "只标记当前版本，不随备份导出"}
                </>
              )}
              {gallery.temporary && (
                <p role="status">
                  空间不足或本机存储被禁用，浏览偏好只在当前页面保留。
                </p>
              )}
            </section>
            <p>
              {fanCounts(detail.cards).join(" · ")}
              {cardPackOf(detail)?.author &&
                ` · 作者 ${cardPackOf(detail)!.author}`}
              {cardPackOf(detail)?.note && <br />}
              {cardPackOf(detail)?.note}
            </p>
            {source && (
              <PackNotes
                pack={source}
                save={() => downloadSelected([detail])}
                copy={async () => {
                  if (!(await giveUp())) return;
                  const [{ newId }, { withoutDrawn }] = await Promise.all([
                    import("../creator/model.ts"),
                    import("../creator/pictures.ts"),
                  ]);
                  const id = newId();
                  await shelf.put("drafts", id, {
                    id,
                    pack: withoutDrawn(source),
                    updated: Date.now(),
                  });
                  close();
                  openMaker();
                }}
              />
            )}
            <WorkshopReferences
              data={data}
              group={detail}
              dirty={dirty || busy}
              rollback={rollback}
            />
            {cards(detail).map((c) => (
              <figure key={c.id}>
                {c.images[0] && (
                  <img
                    alt={c.name}
                    src={assetUrl(fanImage(c.images[0].file))}
                  />
                )}
                <figcaption>
                  {c.name}
                  {c.note && <small>　{c.note}</small>}
                  {c.replaces && <small> 替换「{c.replaces}」</small>}
                </figcaption>
                {c.images.length > 1 && (
                  <details>
                    <summary>其余 {c.images.length - 1} 张</summary>
                    {c.images.slice(1).map((im, i) => (
                      <img
                        key={i}
                        loading="lazy"
                        alt={im.caption}
                        src={assetUrl(fanImage(im.file))}
                      />
                    ))}
                  </details>
                )}
              </figure>
            ))}
          </div>
        </Modal>
      )}
    </Modal>
  );
}
