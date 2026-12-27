/** Windows of the desk: versions, publishing, searching, and the keys. */
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { ask } from "../components/Ask.tsx";
import { Modal } from "../components/Modal.tsx";
import { comparePacks, summary, type Change } from "./changes.ts";
import { findIn, replaceIn } from "./search.ts";
import { when } from "./Shelf.tsx";
import { dropVersions, versionsOf, type Version } from "./versions.ts";

/** What differs, card by card, with the old wording above the new. */
export function ChangeList({
  changes,
  take,
}: {
  changes: readonly Change[];
  /** Brings back one card of the older state. */
  take?: (id: string) => void;
}) {
  if (!changes.length) return <p>没有不同。</p>;
  return (
    <ul className="mk-changes">
      {changes.map((c) => (
        <li key={`${c.what}${c.id}`} className={c.what}>
          <h4>
            <span>
              {c.name}
              <small>
                {{ new: "新增", gone: "删掉了", changed: "改动" }[c.what]}
              </small>
            </span>
            {take && c.id && c.what !== "new" && (
              <button type="button" onClick={() => take(c.id)}>
                只拿回这一项
              </button>
            )}
          </h4>
          {c.lines.map((l, i) => (
            <div key={i}>
              <b>{l.label}</b>
              {l.from.map((t, n) => (
                <del key={`a${n}`}>{t || "（空）"}</del>
              ))}
              {l.to.map((t, n) => (
                <ins key={`b${n}`}>{t || "（空）"}</ins>
              ))}
            </div>
          ))}
        </li>
      ))}
    </ul>
  );
}

export function VersionWindow({
  draft,
  pack,
  workshop,
  onKeep,
  onBack,
  onOpen,
  onTake,
  onClose,
}: {
  draft: string;
  pack: CardPack;
  /** The state others get from the workshop, if there is one. */
  workshop?: CardPack;
  onKeep: () => void;
  onBack: (v: Version) => void;
  /** As a draft of its own. */
  onOpen: (v: Version) => void;
  onTake: (from: CardPack, id: string) => void;
  onClose: () => void;
}) {
  const [list, setList] = useState<Version[] | null>(null);
  const [at, setAt] = useState(-1);
  const [error, fail] = useState("");
  const [automatic, showAutomatic] = useState(false);
  useEffect(() => {
    let here = true;
    versionsOf(draft)
      .then((v) => here && setList(v))
      .catch(() => here && fail("历史版本读取失败。请关闭后重试。"));
    return () => void (here = false);
  }, [draft]);
  const all: Version[] = [
    ...(workshop
      ? [{ draft, at: 0, name: "工坊里的版本", tests: [], pack: workshop }]
      : []),
    ...(list ?? []),
  ];
  const visible = automatic ? all.filter((v) => v.auto) : all;
  const chosen = visible.find((v) => v.at === at) ?? visible[0];
  const changes = useMemo(
    () => (chosen ? comparePacks(chosen.pack, pack) : []),
    [chosen, pack],
  );
  return (
    <Modal
      title="历史版本"
      className="dossier-window mk-window mk-versions"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-two">
        <div className="mk-version-list">
          <button type="button" className="mk-red" onClick={onKeep}>
            给现在记一个版本
          </button>
          {error && <p role="alert">{error}</p>}
          {!!list?.some((v) => v.auto) && (
            <label className="mk-tick">
              <input
                type="checkbox"
                checked={automatic}
                onChange={(e) => showAutomatic(e.target.checked)}
              />
              只看自动恢复点
            </label>
          )}
          <small>
            自动保留最近 25 个恢复点，手记保留最近 40
            个。想先看看旧版，可另开草稿。
          </small>
          {list && !all.length && (
            <p>还没有版本。改动时会自动记，也可以点上方按钮自己记。</p>
          )}
          {visible.map((v) => (
            <button
              type="button"
              key={v.at}
              aria-pressed={v === chosen}
              onClick={() => setAt(v.at)}
            >
              <b>{v.name}</b>
              <small>
                {v.at ? when(v.at) : "其他人开房用的就是它"} ·{" "}
                {v.pack.cards.length} 项
                {!!v.tests?.length && ` · ${v.tests.length} 个测试`}
              </small>
            </button>
          ))}
        </div>
        {chosen ? (
          <div className="mk-version">
            <div className="mk-bar">
              <button
                type="button"
                className="mk-red"
                disabled={!changes.length}
                onClick={() => onBack(chosen)}
              >
                回到这个版本
              </button>
              <button type="button" onClick={() => onOpen(chosen)}>
                另开一份草稿
              </button>
              {!!chosen.at && !chosen.auto && (
                <button
                  type="button"
                  className="mk-del"
                  onClick={async () => {
                    if (
                      !(await ask({
                        title: "删除版本「" + chosen.name + "」？",
                        text: "当前草稿会保留，删除的版本无法恢复。",
                        yes: "删除版本",
                      }))
                    )
                      return;
                    try {
                      await dropVersions(draft, chosen.at);
                      setList(
                        (previous) =>
                          previous?.filter((v) => v.at !== chosen.at) ?? null,
                      );
                      fail("");
                    } catch {
                      fail("版本未能删除，请重试。");
                    }
                  }}
                >
                  删掉这个版本
                </button>
              )}
            </div>
            <p>
              从「{chosen.name}」到现在：{summary(changes) || "卡包内容一样"}。
              {changes.length > 0 && "回去以前，会先把现在的样子记下来。"}
              {!!chosen.at &&
                "回到旧版会保留现在的测试。要带上当时的测试，请另开一份草稿。"}
            </p>
            {changes.length > 0 && (
              <ChangeList
                changes={changes}
                take={(id) => onTake(chosen.pack, id)}
              />
            )}
          </div>
        ) : (
          <div className="mk-none">
            <p>
              {error ||
                (list ? "选一个版本，看它和现在差在哪里。" : "正在读取…")}
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Show what will be replaced, including updates from this draft. */
export function PublishWindow({
  old,
  next,
  onSwap,
  onRename,
  onClose,
}: {
  old: CardPack;
  next: CardPack;
  onSwap: () => void;
  onRename: () => void;
  onClose: () => void;
}) {
  const changes = useMemo(() => comparePacks(old, next), [old, next]);
  return (
    <Modal
      title="工坊里已经有同名的卡包"
      className="dossier-window mk-window mk-check"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-setup-body">
        <p>
          工坊里的「{old.name}」{old.author ? `（作者 ${old.author}）` : ""}
          将被替换，{summary(changes) || "卡包内容有变化"}
          。保留启用状态、收藏和预设。
        </p>
        <div className="mk-bar">
          <button type="button" className="mk-red" onClick={onSwap}>
            换掉它
          </button>
          <button type="button" onClick={onRename}>
            给我的卡包改个名字
          </button>
        </div>
        <ChangeList changes={changes} />
      </div>
    </Modal>
  );
}

export function FindWindow({
  pack,
  onGo,
  onReplace,
  onClose,
}: {
  pack: CardPack;
  onGo: (path: string) => void;
  onReplace: (next: CardPack, count: number) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState(lastQuery);
  const [other, setOther] = useState("");
  const wanted = useDeferredValue(query);
  const hits = useMemo(() => findIn(pack, wanted), [pack, wanted]);
  const { count } = useMemo(
    () => replaceIn(pack, wanted.trim(), other),
    [pack, wanted, other],
  );
  return (
    <Modal
      title="在卡包里找"
      className="dossier-window mk-window mk-find"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-setup-body">
        <input
          autoFocus
          type="search"
          aria-label="找什么"
          placeholder="卡名、文字、积木或式子，例如 金券、放置、marks"
          value={query}
          onChange={(e) => setQuery((lastQuery = e.target.value))}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.currentTarget.blur();
            if (hits.length === 1) onGo(hits[0].at);
          }}
        />
        <div className="mk-bar">
          <input
            aria-label="换成什么"
            placeholder="换成…"
            value={other}
            onChange={(e) => setOther(e.target.value)}
          />
          <button
            type="button"
            disabled={!count}
            onClick={() => {
              const done = replaceIn(pack, wanted.trim(), other);
              onReplace(done.pack, done.count);
            }}
          >
            {count ? `全部替换（${count} 处）` : "全部替换"}
          </button>
          <small>只换名字和说明文字，不动数值和式子。</small>
        </div>
        {wanted.trim() && (
          <p>{hits.length ? `找到 ${hits.length} 处` : "没有找到"}</p>
        )}
        <ul>
          {hits.map((h, i) => (
            <li key={i}>
              <button type="button" onClick={() => onGo(h.at)}>
                <b>{h.place}</b>
                <span>
                  {h.text.length > 90 ? `${h.text.slice(0, 90)}…` : h.text}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
let lastQuery = "";

const KEYS: [string, [string, string][]][] = [
  [
    "整份草稿",
    [
      ["Ctrl+S", "记一个版本（改动本来就会自动保存）"],
      ["Ctrl+Z / Ctrl+Y", "撤销 / 重做"],
      ["Ctrl+F", "在卡包里找，也能全部替换"],
      ["Ctrl+Enter", "试玩当前这张卡"],
      ["Ctrl+V", "粘贴卡或积木，别的草稿里复制的也行"],
      ["拖文件进来", "把别的卡包里的卡加进来"],
      ["?", "打开这一页"],
    ],
  ],
  [
    "积木",
    [
      ["点右键", "这块积木能做的所有事"],
      ["Ctrl+点、Shift+点", "多选、选一段"],
      ["Ctrl+A", "选中同一层的全部"],
      ["↑ ↓ ← →", "换一块；按住 Shift 接着多选"],
      ["Ctrl+C / X / V", "复制 / 剪切 / 粘贴"],
      ["Ctrl+D", "复制一份放在后面"],
      ["Alt+↑ / Alt+↓", "上移 / 下移"],
      ["Ctrl+/", "停用或重新启用"],
      ["Delete", "删除"],
      ["按住 Ctrl 拖动", "拖过去的是复制的一份"],
    ],
  ],
  [
    "左边的卡片列表",
    [
      ["点右键", "复制、移动、删除"],
      ["拖动", "换顺序"],
    ],
  ],
];
const TOUCH: typeof KEYS = [
  [
    "编辑",
    [
      ["找积木", "点「导航」定位嵌套积木或查找引用。点「全屏」展开编辑区。"],
      ["改顺序", "选中积木后用上移、下移，更多操作里也可以复制。"],
      ["地图", "选中元素，点「移到…」，再点空白位置。点航道线可以改弯点。"],
    ],
  ],
  [
    "排查",
    [
      ["检查", "点检查结果回到对应位置。"],
      ["试玩", "打开逐块调试，选择断点。预览后可以取消这次行动。"],
    ],
  ],
  [
    "存档",
    [
      ["版本", "改动前可以手动记一个版本。遇到冲突先另存副本。"],
      [
        "换设备",
        "在草稿列表备份并勾选历史。已安装的模组、收藏和预设要在工坊另行备份。",
      ],
    ],
  ],
];
export function KeysWindow({
  onClose,
  phone = false,
}: {
  onClose: () => void;
  phone?: boolean;
}) {
  return (
    <Modal
      title={phone ? "手机操作说明" : "快捷操作"}
      className="dossier-window mk-window mk-keys"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-setup-body">
        {(phone ? TOUCH : KEYS).map(([name, rows]) => (
          <section key={name}>
            <h4>{name}</h4>
            <dl>
              {rows.map(([key, text]) => (
                <div key={key}>
                  <dt>
                    <kbd>{key}</kbd>
                  </dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
