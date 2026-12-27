import { useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "../components/Modal.tsx";
import { ask } from "../components/Ask.tsx";
import { gameAudio } from "../audio.ts";
import { useEditing } from "./fields.tsx";
import {
  assetTypes,
  inventory,
  key,
  layoutTargets,
  sourceId,
  versions,
  verifyVersion,
  publish,
  capture,
  plan,
  receipts,
  link,
  erase,
  signature,
  type Asset,
  type Receipt,
  type Kind,
} from "./asset-transfer.ts";
import "./asset-library.css";

function description(v: Asset["items"][number]) {
  const text =
    v.kind === "images" || v.kind === "sounds"
      ? Math.round((v.value.length * 0.75) / 1024) + " KB"
      : v.kind === "decks"
        ? v.value.cards.length + " 种牌"
        : Array.isArray(v.value)
          ? v.value.length + " 块积木"
          : v.kind === "templates"
            ? v.value.clip.blocks.length + " 块积木"
            : v.kind === "statuses"
              ? v.value.description || v.value.host || "玩家"
              : v.kind === "formulas"
                ? v.value
                : "";
  return [assetTypes[v.kind], v.label || v.name, text]
    .filter(Boolean)
    .join(" · ");
}
const err = (e: unknown) =>
  e instanceof Error ? e.message : "无法读取资产，请检查本机空间与权限";
export function AssetLibrary({ close }: { close: () => void }) {
  const { def, pack, draftId = "", change } = useEditing();
  const [mode, tab] = useState<"收录" | "使用">("使用");
  const [saved, show] = useState<Asset[]>([]);
  const [latest, indexVersions] = useState(new Map<string, number>());
  const [loaded, ready] = useState(false);
  const [kind, choose] = useState<Kind | "">(""),
    [query, search] = useState(""),
    [selected, pick] = useState("");
  const [track, record] = useState(false),
    [checked, check] = useState(false);
  const [target, send] = useState("");
  const [links, note] = useState<{ key: string; rows: Receipt[] }>(),
    [working, busy] = useState(false),
    [message, log] = useState("");
  const start = useRef(pack),
    current = useRef(pack);
  current.current = pack;
  const mounted = useRef(true);
  const fresh = () => {
    if (!mounted.current || current.current !== start.current)
      throw Error("草稿已变化，请重新打开资产库");
  };
  useEffect(() => {
    mounted.current = true;
    let active = true;
    versions().then(
      (v) => {
        if (active) {
          show(v.rows);
          indexVersions(v.latest);
          ready(true);
          if (!v.rows.length) tab("收录");
        }
      },
      (e) => {
        if (active) log(err(e));
      },
    );
    return () => {
      active = false;
      mounted.current = false;
    };
  }, []);
  const mine = useMemo(() => {
    try {
      return {
        items: [...inventory(pack, def).values()],
        targets: layoutTargets(def),
        error: "",
      };
    } catch (e) {
      return { items: [], targets: [], error: err(e) };
    }
  }, [pack, def]);
  const local = mode === "收录";
  const rows = useMemo(() => {
    const items = local
      ? mine.items.map((item) => ({
          key: key(item),
          item,
          saved: undefined as Asset | undefined,
        }))
      : saved.map((asset) => ({
          key: asset.id + "/" + asset.version,
          item: asset.items[0],
          saved: asset,
        }));
    return items.filter(
      (r) =>
        (!kind || r.item.kind === kind) &&
        [r.item.name, r.item.label, r.saved?.from, assetTypes[r.item.kind]]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    );
  }, [local, mine, saved, kind, query]);
  const selectedRow = rows.find((r) => r.key === selected) ?? rows[0];
  const source = useMemo(() => {
    if (!selectedRow) return;
    if (selectedRow.saved) return { value: selectedRow.saved };
    try {
      const id = sourceId(draftId, def.id, selectedRow.item);
      const n = (latest.get(id) ?? 0) + 1;
      return { value: capture(pack, def, draftId, selectedRow.item, n) };
    } catch (e) {
      return { error: err(e) };
    }
  }, [selectedRow, draftId, def, pack, latest]);
  const asset = source?.value;
  const layout = asset?.items[0].kind === "layouts";
  const destination = layout ? target || mine.targets[0]?.path : undefined;
  const ref = asset
    ? JSON.stringify([asset.id, asset.version, def.id, destination])
    : "";
  useEffect(() => {
    check(false);
    note(undefined);
    if (!asset || local) return;
    let active = true;
    receipts(asset, draftId, def, destination).then(
      (v) => {
        if (active) note({ key: ref, rows: v ?? [] });
      },
      (e) => {
        if (active) log(err(e));
      },
    );
    return () => {
      active = false;
    };
  }, [asset, draftId, def, destination, ref, local]);
  const history = links?.key === ref ? links.rows : undefined;
  const next = useMemo(() => {
    if (!asset || local || !history) return;
    try {
      return { value: plan(pack, def, asset, track, history, destination) };
    } catch (e) {
      return { error: err(e) };
    }
  }, [asset, local, history, pack, def, track, destination]);
  function reset(value: "收录" | "使用") {
    tab(value);
    log("");
    search("");
    choose("");
    pick("");
    check(false);
  }
  async function run(fn: () => Promise<void>) {
    if (working) return;
    busy(true);
    log("");
    try {
      fresh();
      await fn();
    } catch (e) {
      log(err(e));
    } finally {
      busy(false);
    }
  }
  async function save() {
    if (!asset) return;
    if (
      saved.some(
        (v) =>
          v.id === asset.id &&
          v.version === asset.version - 1 &&
          signature(v.items) === signature(asset.items),
      )
    )
      throw Error("内容与上一个版本相同");
    await publish(asset);
    show([asset, ...saved]);
    indexVersions(new Map(latest).set(asset.id, asset.version));
    reset("使用");
    pick(asset.id + "/" + asset.version);
    log("已收录到本机资产库 · 第 " + asset.version + " 版");
  }
  async function apply() {
    if (!asset || !next?.value || !history) return;
    const value = next.value;
    if (
      !(await ask({
        title: "将「" + asset.title + "」应用到「" + def.name + "」？",
        text:
          "本次会一起处理 " +
          asset.items.length +
          " 项。可一次撤销。" +
          (track
            ? "以后可在此选择另一版本升级或回退。"
            : "独立复制不会跟随来源更新。"),
        yes: "确认应用",
      }))
    )
      return;
    fresh();
    await verifyVersion(asset);
    fresh();
    if (track && value.receipt) {
      await link(asset, draftId, def, history, value.receipt, destination);
      fresh();
    }
    change(
      value.pack,
      "资产复用",
      "已应用「" + asset.title + "」第 " + asset.version + " 版",
    );
    close();
  }
  return (
    <Modal
      title="公共资产库"
      className="dossier-window mk-window mk-assets"
      paged={false}
      onClose={close}
      beforeClose={async () => !working}
    >
      <div className="mk-setup-body">
        <div className="assets-toolbar">
          {(["收录", "使用"] as const).map((name) => (
            <button
              type="button"
              key={name}
              disabled={working}
              aria-pressed={mode === name}
              onClick={() => reset(name)}
            >
              {name === "收录" ? "从当前卡收录" : "本机资产库"}
            </button>
          ))}
          <select
            aria-label="资产类型"
            value={kind}
            onChange={(e) => {
              choose(e.target.value as Kind | "");
              pick("");
            }}
          >
            <option value="">全部类型</option>
            {Object.entries(assetTypes).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <input
            type="search"
            aria-label="查找资产"
            placeholder="名称或来源"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              pick("");
            }}
          />
        </div>
        <small>
          {local
            ? "将当前内容与静态依赖一起保存在本机，修改同一来源后再收录可生成新版本。"
            : "目标 · " +
              pack.name +
              " / " +
              def.name +
              "。独立副本和关联内容都能直接编辑。关联记录仅保存在本机，不自动改稿。"}
        </small>
        {(message || mine.error) && (
          <p role="status">{message || mine.error}</p>
        )}
        <div className="assets-layout">
          <div className="assets-index">
            {rows.map((r) => (
              <button
                type="button"
                key={r.key}
                disabled={working}
                aria-pressed={selectedRow?.key === r.key}
                onClick={() => {
                  pick(r.key);
                  log("");
                }}
              >
                {description(r.item)}
                {r.saved && (
                  <small>
                    {r.saved.from} · 第 {r.saved.version} 版
                  </small>
                )}
              </button>
            ))}
            {!rows.length && (
              <p>
                {!loaded
                  ? "正在打开…"
                  : kind || query
                    ? "没有符合条件的资产"
                    : local
                      ? "本卡还没有可复用的资产。"
                      : "请先从草稿收录资产。"}
              </p>
            )}
          </div>
          <div className="assets-card">
            {source?.error && <p role="alert">{source.error}</p>}
            {asset && (
              <>
                <h4>
                  {asset.title} · 第 {asset.version} 版
                </h4>
                <small>
                  {asset.from} · {new Date(asset.saved).toLocaleString()}
                </small>
                <details open>
                  <summary>内容和依赖 · {asset.items.length}</summary>
                  {asset.items.map((v) => (
                    <div className="assets-line" key={key(v)}>
                      {v.kind === "images" &&
                        /^data:image\/(png|jpeg|webp);base64,/.test(
                          v.value,
                        ) && <img alt="" src={v.value} loading="lazy" />}
                      {v.kind === "sounds" && (
                        <button
                          type="button"
                          data-sound="none"
                          onClick={() => void gameAudio.playData(v.value, true)}
                        >
                          试听
                        </button>
                      )}
                      <span>{description(v)}</span>
                    </div>
                  ))}
                </details>
                {asset.notes.map((s) => (
                  <p className="mk-bad" key={s}>
                    {s}
                  </p>
                ))}
                {local ? (
                  <button
                    type="button"
                    className="mk-red"
                    disabled={!draftId || working || !loaded}
                    onClick={() => void run(save)}
                  >
                    收录到本机
                  </button>
                ) : (
                  <>
                    {layout && (
                      <label>
                        排版目标{" "}
                        <select
                          value={destination ?? ""}
                          onChange={(e) => send(e.target.value)}
                        >
                          {mine.targets.map((t) => (
                            <option key={t.path} value={t.path}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                        <small>
                          {" "}
                          将覆盖目标的自由排版，整张上传图片仍优先。
                        </small>
                      </label>
                    )}
                    <label>
                      <input
                        type="checkbox"
                        checked={track}
                        onChange={(e) => {
                          record(e.target.checked);
                          check(false);
                        }}
                      />{" "}
                      保留来源关联，手动升级或回退
                    </label>
                    {!!history?.length && (
                      <div>
                        最近关联第 {history[0].version} 版
                        <button
                          type="button"
                          disabled={working}
                          onClick={() =>
                            void run(async () => {
                              if (
                                await ask({
                                  title: "解除本机关联？",
                                  text: "已复制的内容会保留。",
                                  yes: "解除关联",
                                })
                              ) {
                                await link(
                                  asset,
                                  draftId,
                                  def,
                                  history,
                                  undefined,
                                  destination,
                                );
                                note({ key: ref, rows: [] });
                              }
                            })
                          }
                        >
                          解除关联
                        </button>
                      </div>
                    )}
                    {asset.items[0].kind === "skills" && (
                      <small>
                        技能将转成公共段落。用「执行写好的一段」调用。
                      </small>
                    )}
                    {next?.error && (
                      <p className="mk-bad" role="alert">
                        {next.error}
                      </p>
                    )}
                    {next?.value && (
                      <>
                        <h4>应用预览</h4>
                        {next.value.lines.map((line, i) => (
                          <div key={i}>{line}</div>
                        ))}
                        <small>
                          同名冲突自动改名。更新只替换已关联且未手改的主项，保留旧依赖以免影响其他卡。
                        </small>
                        {!!asset.notes.length && (
                          <label>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => check(e.target.checked)}
                            />{" "}
                            我已核对动态和外部引用
                          </label>
                        )}
                        <button
                          type="button"
                          className="mk-red"
                          disabled={
                            working || (!checked && !!asset.notes.length)
                          }
                          onClick={() => void run(apply)}
                        >
                          {track ? "应用此版本并关联" : "独立复制"}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="mk-del"
                      disabled={working}
                      onClick={() =>
                        void run(async () => {
                          if (
                            await ask({
                              title: "移除这个本机版本？",
                              text: "已应用的内容仍保留，移除后本机不能再从此版本回退。",
                              yes: "移除",
                            })
                          ) {
                            await erase(asset);
                            show(saved.filter((v) => v !== asset));
                            pick("");
                          }
                        })
                      }
                    >
                      从资产库移除此版本
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
