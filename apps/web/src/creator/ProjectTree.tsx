import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { MenuItem, OpenMenu } from "./Menu.tsx";
import { KINDS, kindsOn, type Kind } from "./model.ts";
import { addressOf } from "./face/card.ts";
import { NOTES } from "./hand.ts";
import { Modal } from "../components/Modal.tsx";
import { StudioPreferences } from "./StudioFeedback.tsx";
import { gameAudio } from "../audio.ts";

type Label = { id: string; folder: string; tags: string; star: boolean };
type Index = { labels: Label[]; recent: string[] };
const empty = (id: string): Label => ({
  id,
  folder: "",
  tags: "",
  star: false,
});
const splitTags = (tags: string) => tags.split(/[\s,，、]+/).filter(Boolean);
function readIndex(key: string): Index {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "null");
    if (Array.isArray(data?.labels) && Array.isArray(data.recent))
      return {
        labels: data.labels.filter(
          (v: Label) =>
            typeof v?.id === "string" &&
            typeof v.tags === "string" &&
            typeof v.folder === "string" &&
            typeof v.star === "boolean",
        ),
        recent: data.recent
          .filter((id: unknown) => typeof id === "string")
          .slice(0, 12),
      };
  } catch {
    /* A missing directory never prevents opening the draft. */
  }
  return { labels: [], recent: [] };
}
const narrow = "(max-width: 900px), (max-height: 520px)";
export function useProjectDesk(id: string) {
  const key = "nomad:creator-directory:" + id;
  const [index, update] = useState(() => readIndex(key));
  const external = useRef(index);
  const [failed, fail] = useState(false);
  const [compact, resize] = useState(() => matchMedia(narrow).matches);
  const [open, display] = useState(!compact);
  const [preview, showPreview] = useState(!compact);
  const [page, view] = useState("卡牌");
  useEffect(() => {
    const query = matchMedia(narrow);
    const reset = () => {
      resize(query.matches);
      display(!query.matches);
      showPreview(!query.matches);
    };
    query.addEventListener("change", reset);
    return () => query.removeEventListener("change", reset);
  }, []);
  useEffect(() => {
    try {
      if (index === external.current) return;
      if (index.labels.length || index.recent.length)
        localStorage.setItem(key, JSON.stringify(index));
      else localStorage.removeItem(key);
      fail(false);
    } catch {
      fail(true);
    }
  }, [index, key]);
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) {
        const next = readIndex(key);
        external.current = next;
        update((old) =>
          JSON.stringify(old) === JSON.stringify(next) ? old : next,
        );
      }
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  function record(prev: CardPack, next: CardPack) {
    if (prev.cards === next.cards) return;
    const old = new Map(prev.cards.map((v) => [v.id, v]));
    const ids = next.cards.filter((v) => v !== old.get(v.id)).map((v) => v.id);
    if (!ids.length) return;
    update((current) => {
      const recent = [...new Set([...ids, ...current.recent])].slice(0, 12);
      return recent.length === current.recent.length &&
        recent.every((v, i) => v === current.recent[i])
        ? current
        : { ...current, recent };
    });
  }
  function save(label: Label) {
    update((prev) => {
      const labels = prev.labels.filter((v) => v.id !== label.id);
      if (label.folder || label.tags || label.star) labels.push(label);
      return { ...prev, labels };
    });
  }
  return {
    index,
    page,
    view,
    save,
    record,
    open,
    display,
    compact,
    preview,
    showPreview,
    failed,
    closeSmall: () => {
      if (compact) display(false);
    },
  };
}

export const destinations = {
  commands: "自定义行动",
  entities: "实体与属性",
  overrides: "规则覆盖",
  strategy: "人机行为",
  statuses: "自定义状态",
  reactions: "结算前规则",
  signals: "事件与触发器",
  decks: "自定义牌堆",
  economy: "自定义经济",
  panel: "对局面板",
  variables: "变量与联动",
  zones: "记录",
  parts: "公共段落",
  formulas: "命名式子",
  quests: "任务与剧情",
  goods: "剧本资源",
  phases: "新阶段",
  actions: "剧本行动",
  moments: "剧本时机",
} as const;
export type Destination = keyof typeof destinations;
export function destinationFor(
  def: ModuleDef,
  path: string,
): Destination | undefined {
  const [field, key] = path.split(".");
  if (field === "zones")
    return def.zones?.[key]?.variable ? "variables" : "zones";
  if (field === "components") return "parts";
  if (field === "triggers") return "signals";
  if (field === "listen") return "variables";
  const section = field === "scenario" ? key : field;
  return Object.hasOwn(destinations, section)
    ? (section as Destination)
    : undefined;
}
const scenarioOnly = ["quests", "goods", "phases", "actions", "moments"];
export const destinationTab = (where: Destination) =>
  scenarioOnly.includes(where) ? "face" : NOTES;
function thumb(pack: CardPack, c: ModuleDef) {
  const face =
    c.expert ??
    c.company ??
    c.roles?.[0] ??
    c.facilities?.[0] ??
    c.patterns?.[0];
  const id = c.image || face?.image || face?.face?.art;
  if (typeof id !== "string" || id.startsWith("//")) return;
  const url = addressOf(pack.images ?? {}, id);
  return url &&
    (id.startsWith("/") || /^data:image\/(?:png|jpeg|webp);base64,/.test(url))
    ? url
    : undefined;
}
type Props = {
  desk: ReturnType<typeof useProjectDesk>;
  mode: ReactNode;
  pack: CardPack;
  chosen: number;
  phone: boolean;
  tools: ReactNode;
  openMenu: OpenMenu;
  actions: (i: number) => MenuItem[];
  troubled: (i: number) => boolean;
  pick: (i: number, next?: string) => void;
  reorder: (from: number, to: number) => void;
  add: (kind: Kind) => void;
  jump: (target: Destination) => void;
  studio: (tool: "graph" | "assets" | "playbook" | "campaign" | "design") => void;
  book: () => void;
  ai?: () => void;
  about: () => void;
  media: () => void;
  check: () => void;
  trial: () => void;
  publish: () => void;
};
export function ProjectTree({
  desk,
  mode,
  pack,
  chosen,
  phone,
  tools,
  openMenu,
  actions,
  troubled,
  pick,
  reorder,
  add,
  jump,
  book,
  studio,
  ai,
  about,
  media,
  check,
  trial,
  publish,
}: Props) {
  const [dragged, setDragged] = useState<number | null>(null);
  const [query, search] = useState("");
  const [filter, by] = useState("");
  const { page, view } = desk;
  const [label, edit] = useState<Label>();
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (phone && desk.open && page === "卡牌")
      selected.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [
    phone,
    desk.open,
    page,
    chosen,
    pack.cards.length,
    pack.cards[chosen]?.name,
    query,
    filter,
  ]);
  // Keep the search state when the drawer closes, skip its card and asset lists.
  if (!desk.open) return null;
  const labels = new Map(desk.index.labels.map((v) => [v.id, v]));
  const recent = desk.index.recent;
  const current = pack.cards[chosen] as ModuleDef | undefined;
  const info = (id: string) => labels.get(id) ?? empty(id);
  const used = pack.cards.map((c) => info(c.id));
  const folders = [
    ...new Set(used.map((v) => v.folder).filter(Boolean)),
  ].sort();
  const tags = [...new Set(used.flatMap((v) => splitTags(v.tags)))].sort();
  const q = query.trim().toLowerCase();
  const indices = pack.cards.flatMap((c, i) => {
    const m = info(c.id);
    if (
      (filter === "stars" && !m.star) ||
      (filter === "recent" && !recent.includes(c.id)) ||
      (filter === "bad" && !troubled(i))
    )
      return [];
    if (filter.startsWith("f:") && m.folder !== filter.slice(2)) return [];
    if (filter.startsWith("t:") && !splitTags(m.tags).includes(filter.slice(2)))
      return [];
    const kind = KINDS.find((v) => v.id === c.kind);
    if (
      q &&
      ![
        c.name,
        c.id,
        c.note,
        m.folder,
        m.tags,
        kind?.name,
        ...[c.roles, c.facilities, c.patterns].flatMap((list) =>
          Array.isArray(list) ? list.map((item) => item?.name) : [],
        ),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q)
    )
      return [];
    return [i];
  });
  const run = (operation: () => void) => {
    desk.closeSmall();
    operation();
  };
  function row(i: number) {
    const c = pack.cards[i],
      m = info(c.id),
      image = thumb(pack, c);
    const menu = (): MenuItem[] => [
      {
        label: m.star ? "取消收藏" : "收藏这张卡",
        run: () => desk.save({ ...m, star: !m.star }),
      },
      { label: "文件夹和标签", run: () => edit(m) },
      null,
      ...actions(i),
    ];
    return (
      <span
        key={c.id}
        draggable={!filter && !q}
        className={dragged === i ? "dragged" : ""}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", c.name);
          setDragged(i);
        }}
        onDragOver={(e) => {
          if (dragged !== null && pack.cards[dragged]?.kind === c.kind)
            e.preventDefault();
        }}
        onDrop={(e) => {
          if (dragged === null || pack.cards[dragged]?.kind !== c.kind) return;
          e.preventDefault();
          reorder(dragged, i);
          setDragged(null);
        }}
        onDragEnd={() => setDragged(null)}
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu(e, menu());
        }}
      >
        <button
          ref={i === chosen ? selected : undefined}
          type="button"
          aria-pressed={i === chosen}
          onClick={() => pick(i)}
        >
          {image ? (
            <img alt="" loading="lazy" src={image} draggable={false} />
          ) : (
            <b aria-hidden="true" className={"project-icon icon-" + c.kind}>
              {KINDS.find((k) => k.id === c.kind)?.name[0]}
            </b>
          )}
          <span title={c.note}>
            {m.star && <b aria-label="已收藏">★ </b>}
            {c.name || "未命名"}
            {(m.folder || m.tags || c.replaces || (c.scenario && c.note)) && (
              <small>
                {[
                  c.replaces ? "替换" : "",
                  m.folder,
                  ...splitTags(m.tags).map((t) => "#" + t),
                ]
                  .filter(Boolean)
                  .join(" · ") || c.note}
              </small>
            )}
          </span>
          {troubled(i) && <i title="有要改的地方">!</i>}
        </button>
        <button
          type="button"
          className="mk-dots"
          aria-label={c.name + "的更多操作"}
          onClick={(e) => openMenu(e, menu())}
        >
          ⋯
        </button>
      </span>
    );
  }
  const link = (target: Destination, count?: number) => (
    <button
      type="button"
      disabled={!current}
      key={target}
      onClick={() => run(() => jump(target))}
    >
      {destinations[target]}
      <small>{count || "›"}</small>
    </button>
  );
  return (
    <nav
      className="mk-tree project-tree"
      aria-label="卡包里的卡"
      hidden={!desk.open}
    >
      <div className="project-heading">
        <strong>项目目录</strong>
        <small>{pack.cards.length} 项</small>
        <button
          type="button"
          aria-label="收起项目目录"
          onClick={() => desk.display(false)}
        >
          ‹
        </button>
      </div>
      {mode}
      <div className="project-pages">
        {["卡牌", "玩法", "工具"].map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={p === page}
            onClick={() => view(p)}
          >
            {p}
          </button>
        ))}
      </div>
      {desk.failed && <small role="alert">本机目录偏好无法保存</small>}
      {page === "卡牌" ? (
        <>
          <div className="project-search">
            <input
              aria-label="筛选目录"
              type="search"
              placeholder="卡名、编号或标签"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <select
              aria-label="按文件夹、标签或状态筛选"
              value={filter}
              onChange={(e) => by(e.target.value)}
            >
              <option value="">全部卡牌</option>
              <option value="stars">★ 收藏</option>
              <option value="recent">最近编辑</option>
              <option value="bad">需要修改</option>
              {folders.length > 0 && (
                <optgroup label="文件夹">
                  {folders.map((f) => (
                    <option key={f} value={"f:" + f}>
                      {f}
                    </option>
                  ))}
                </optgroup>
              )}
              {tags.length > 0 && (
                <optgroup label="标签">
                  {tags.map((t) => (
                    <option key={t} value={"t:" + t}>
                      #{t}
                    </option>
                  ))}
                </optgroup>
              )}
              {filter.startsWith("f:") &&
                !folders.includes(filter.slice(2)) && (
                  <option value={filter}>空文件夹</option>
                )}
              {filter.startsWith("t:") && !tags.includes(filter.slice(2)) && (
                <option value={filter}>空标签</option>
              )}
            </select>
          </div>
          {!indices.length && (filter || q) && (
            <button
              type="button"
              className="mk-link"
              onClick={() => {
                by("");
                search("");
              }}
            >
              无匹配项 · 清空筛选
            </button>
          )}
          {filter === "recent" ? (
            <section>
              {indices
                .sort(
                  (a, b) =>
                    recent.indexOf(pack.cards[a].id) -
                    recent.indexOf(pack.cards[b].id),
                )
                .map(row)}
            </section>
          ) : (
            KINDS.map((kind) => {
              const cards = indices.filter(
                  (i) => pack.cards[i].kind === kind.id,
                ),
                made = kindsOn(phone).includes(kind);
              if (!cards.length && (!made || filter || q)) return null;
              return (
                <section key={kind.id}>
                  <h3 title={kind.hint}>
                    <span>
                      {kind.name}
                      <small>　{cards.length}</small>
                    </span>
                    {made && (
                      <button
                        type="button"
                        aria-label={"新增" + kind.name}
                        onClick={() => {
                          by("");
                          search("");
                          run(() => add(kind.id));
                        }}
                      >
                        ＋
                      </button>
                    )}
                  </h3>
                  {cards.map(row)}
                </section>
              );
            })
          )}
          {!!indices.length && (filter || q) && (
            <button
              type="button"
              className="mk-link"
              onClick={() => {
                by("");
                search("");
              }}
            >
              全部卡牌 · 新增
            </button>
          )}
        </>
      ) : page === "玩法" ? (
        <div className="project-actions">
          <h3>{current?.name ?? "请先添加卡牌"}</h3>
          {link("commands", current?.commands?.length)}
          {link("entities", current?.entities?.length)}
          {link("overrides", current?.overrides?.length)}
          {link("strategy", current?.strategy?.rules?.length)}
          {link("statuses", current?.statuses?.length)}
          {link("signals", (current?.signals?.length ?? 0) + (current?.triggers?.length ?? 0))}
          {link("reactions", current?.reactions?.length)}
          {link("decks", current?.decks?.length)}
          {link("economy", current?.economy?.goods?.length)}
          {link("panel", current?.panel?.items?.length)}
          <h3>创作工具</h3>
          <button
            type="button"
            disabled={!current}
            onClick={() => run(() => studio("playbook"))}
          >
            玩法生成向导
          </button>
          <button
            type="button"
            disabled={!current}
            onClick={() => run(() => studio("campaign"))}
          >
            战役章节
          </button>
          <button
            type="button"
            disabled={!current}
            onClick={() => run(() => studio("graph"))}
          >
            流程与关系图
          </button>
          <h3>公共内容</h3>
          <button
            type="button"
            disabled={!current}
            onClick={() => run(() => studio("assets"))}
          >
            公共资产库
          </button>
          <button type="button" disabled={!current} onClick={() => run(book)}>
            公共技能库{" "}
            <small>
              {Array.isArray(pack.skillBook) ? pack.skillBook.length : 0}
            </small>
          </button>
          {link("variables")}
          {link("zones")}
          {link("parts", Object.keys(current?.parts ?? {}).length)}
          {link("formulas", Object.keys(current?.formulas ?? {}).length)}
          <h3>剧本与地图</h3>
          {current?.scenario ? (
            <>
              {link("quests", current.scenario.quests?.length)}
              {link("goods")}
              {link("actions")}
              {link("phases")}
              {link("moments")}
              <button type="button" onClick={() => pick(chosen, "map")}>
                地图编辑器
              </button>
            </>
          ) : (
            <>
              {pack.cards.map((c, i) =>
                c.scenario ? (
                  <button type="button" key={c.id} onClick={() => pick(i)}>
                    切换到剧本 · {c.name}
                  </button>
                ) : null,
              )}
              <button type="button" onClick={() => run(() => add("scenario"))}>
                ＋ 新建剧本
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="project-actions">
          <h3>操作反馈</h3>
          <StudioPreferences />
          <h3>项目和素材</h3>
          <button type="button" disabled={!current} onClick={()=>run(()=>studio("design"))}>
            素材与主题
          </button>
          <button type="button" onClick={() => run(about)}>
            卡包信息与署名
          </button>
          <button type="button" onClick={() => run(media)}>
            图片和音效{" "}
            <small>
              {Object.keys(pack.images ?? {}).length +
                Object.keys(pack.sounds ?? {}).length}
            </small>
          </button>
          <button
            type="button"
            disabled={!current}
            onClick={() => pick(chosen)}
          >
            牌面与模板
          </button>
          {ai && (
            <button type="button" onClick={() => run(ai)}>
              让 AI 改
            </button>
          )}
          <h3>试玩与发布</h3>
          <button type="button" disabled={!current} onClick={() => run(trial)}>
            联动试玩与摆局
          </button>
          <button type="button" onClick={() => run(check)}>
            检查、依赖与案例
          </button>
          <button type="button" onClick={() => run(publish)}>
            放进工坊
          </button>
        </div>
      )}
      {tools}
      {label && (
        <Modal
          title="整理卡牌"
          paged={false}
          className="dossier-window mk-window mk-setup"
          onClose={() => edit(undefined)}
        >
          <div className="mk-setup-body project-organize">
            <b>{pack.cards.find((c) => c.id === label.id)?.name}</b>
            <label>
              文件夹
              <input
                list="project-folders"
                maxLength={32}
                value={label.folder}
                placeholder="选择或新建，留空移出"
                onChange={(e) => edit({ ...label, folder: e.target.value })}
              />
            </label>
            <datalist id="project-folders">
              {folders.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            <label>
              标签
              <input
                maxLength={96}
                value={label.tags}
                placeholder="用空格或逗号分隔"
                onChange={(e) => edit({ ...label, tags: e.target.value })}
              />
            </label>
            <small>目录整理仅保存在本机，不改变卡包顺序，不随卡包导出。</small>
            <button
              type="button"
              className="mk-red"
              onClick={() => {
                desk.save({
                  ...label,
                  folder: label.folder.trim(),
                  tags: [...new Set(splitTags(label.tags))].join(" "),
                });
                edit(undefined);
              }}
            >
              保存分类
            </button>
          </div>
        </Modal>
      )}
    </nav>
  );
}
export function ProjectMedia({
  pack,
  close,
}: {
  pack: CardPack;
  close: () => void;
}) {
  const images = Object.entries(pack.images ?? {}),
    sounds = Object.entries(pack.sounds ?? {});
  return (
    <Modal
      title="卡包素材"
      className="dossier-window mk-window mk-setup"
      paged={false}
      onClose={close}
    >
      <div className="mk-setup-body">
        <h4>图片 · {images.length}</h4>
        {!images.length && (
          <small>在牌面、资源或地图中添加图片后，会在这里列出。</small>
        )}
        <div className="project-photos">
          {images.map(([key, data]) => (
            <figure key={key}>
              {typeof data === "string" &&
                /^data:image\/(?:webp|jpeg|png);base64,/.test(data) && (
                  <img alt="" src={data} loading="lazy" />
                )}
              <figcaption>{key}</figcaption>
            </figure>
          ))}
        </div>
        <h4>音效 · {sounds.length}</h4>
        {!sounds.length && <small>卡包还没有音效。</small>}
        {sounds.map(([key, data]) => (
          <button
            key={key}
            type="button"
            data-sound="none"
            disabled={
              typeof data !== "string" || !data.startsWith("data:audio/")
            }
            onClick={() => void gameAudio.playData(data, true)}
          >
            ▶ 试听 {key}
          </button>
        ))}
      </div>
    </Modal>
  );
}
