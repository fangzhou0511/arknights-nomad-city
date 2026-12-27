/** The creator's first page: drafts, the bin, and whatever is brought in. */
import { useEffect, useRef, useState, type DragEvent } from "react";
import { ask } from "../components/Ask.tsx";
import {
  Byline,
  GalleryTags,
  GalleryViews,
  LocalTags,
  WorkCover,
  coverCards,
  galleryKind,
  useGallery,
} from "../components/WorkGallery.tsx";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { packsOf } from "../../../../packages/rules/src/mods/register.ts";
import { readAnswer } from "../../../../packages/shared/ai-cards.ts";
import { shelf, DraftConflict, sameDraft, watchDrafts } from "../card-packs.ts";
import { unsavedDraft } from "./useDraftSave.ts";
import { DraftSpace } from "./DraftSpace.tsx";
import { cardPackOf, library } from "../diy.ts";
import { assetUrl } from "../resource-media.ts";
import { clipboard, favourites, placeCards } from "./clip.ts";
import { AiWindow } from "./AiWindow.tsx";
import { desk, takeIn, useDesk } from "./ai-link.ts";
import { useFaceDesk } from "./desk-faces.ts";
import { box } from "./creator-store.ts";
import {
  draftFile,
  fileDate,
  looseDraft,
  MAX_BACKUP_BYTES,
  readBrought,
  type Reading,
} from "./draft-file.ts";
import { AskWindow, useMenu, type Question } from "./Menu.tsx";
import { MapPicture } from "./MapEditor.tsx";
import { emptyPack, newId, packSize, KINDS, type Draft } from "./model.ts";
import { withFaces, withoutDrawn } from "./pictures.ts";
import { saveFile } from "./save-file.ts";
import {
  dropVersions,
  historyOf,
  keepVersion,
  restoreHistory,
  type DraftHistory,
} from "./versions.ts";

type Binned = Draft & { gone: number };
const DAY = 24 * 60 * 60 * 1000;
/** Days a deleted draft can be brought back. */
const KEEP = 30;
// Moving a draft to the bin spans two databases. Serialize these transitions
// across windows where Web Locks are available, and check both rows as well.
async function moveDraft(id: string, work: () => Promise<void>) {
  if (navigator.locks)
    await navigator.locks.request("nomad:draft-bin:" + id, work);
  else await work();
}

async function readDrafts() {
  const found: Draft[] = [];
  for (const id of await shelf.keys("drafts")) {
    const draft = await shelf.get<Draft>("drafts", id);
    if (draft && typeof draft === "object") found.push(draft);
  }
  return found.sort(
    (a, b) =>
      (Number.isFinite(b.updated) ? b.updated : 0) -
      (Number.isFinite(a.updated) ? a.updated : 0),
  );
}
/** A draft can legitimately have unresolved rules. Only require the structure
 * used to list it. Keep malformed entries available for raw recovery. */
function readable(d: Draft) {
  return (
    typeof d?.id === "string" &&
    Number.isFinite(d.updated) &&
    typeof d.pack?.name === "string" &&
    Array.isArray(d.pack.cards) &&
    d.pack.cards.every(
      (c) => typeof c?.name === "string" && KINDS.some((k) => k.id === c.kind),
    ) &&
    !!d.pack.images &&
    typeof d.pack.images === "object"
  );
}
function draftName(d: Draft) {
  return typeof d.pack?.name === "string" && d.pack.name.trim()
    ? d.pack.name
    : "未命名草稿";
}
function safeSize(pack: CardPack) {
  try {
    const size = packSize(pack);
    if (Number.isFinite(size))
      return `没改完也能存，${(size / 1024 / 1024).toFixed(1)} MB`;
  } catch {
    /* Incomplete images can still be exported with the draft. */
  }
  return "保留未完成的内容";
}

/** The picture of a card where cards are chosen; a scenario shows its map. */
export function Cover({ pack, card }: { pack: CardPack; card: ModuleDef }) {
  const map = card.scenario?.maps?.[0];
  if (map) return <MapPicture map={map} images={pack.images} />;
  const src = cover(pack, card);
  return src ? (
    <img src={src} alt="" loading="lazy" />
  ) : (
    <i>{card.name.slice(0, 6)}</i>
  );
}
export function cover(pack: CardPack, c: ModuleDef) {
  const key =
    c.expert?.image ||
    c.company?.image ||
    c.roles?.[0]?.image ||
    c.facilities?.[0]?.image ||
    c.patterns?.[0]?.image ||
    (c.scenario ? "/assets/board-4.webp" : "");
  if (typeof key !== "string" || !key) return "";
  if (key.startsWith("/")) return assetUrl(key);
  return typeof pack.images?.[key] === "string" ? pack.images[key] : "";
}
/** The first picture of a card, drawn small when it has none yet. */
function Thumb({ pack, card }: { pack: CardPack; card: ModuleDef }) {
  const own = cover(pack, card);
  const [src, setSrc] = useState("");
  useEffect(() => {
    if (own) return;
    let here = true;
    setSrc("");
    void withFaces({ ...pack, cards: [card] }, 0.2)
      .then((done) => here && setSrc(cover(done, done.cards[0])))
      .catch(() => {});
    return () => void (here = false);
  }, [pack, card, own]);
  if (card.scenario?.maps?.length) return <Cover pack={pack} card={card} />;
  return own || src ? (
    <img src={own || src} alt="" />
  ) : (
    <i>{card.name.slice(0, 4)}</i>
  );
}
export const when = (at: number) =>
  new Date(at).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
/** Files let go over a page; `over` is true while they hang above it. */
export function useDrop(take: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const files = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  return [
    over,
    {
      onDragOver: (e: DragEvent) => {
        if (!files(e)) return;
        // Something inside that takes files itself is to be seen.
        setOver(!e.isDefaultPrevented());
        e.preventDefault();
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setOver(false);
      },
      onDrop: (e: DragEvent) => {
        setOver(false);
        if (!files(e) || e.isDefaultPrevented()) return;
        e.preventDefault();
        take([...e.dataTransfer.files]);
      },
    },
  ] as const;
}

export function Shelf({
  phone,
  onExit,
  onOpen: openDraft,
  onProject,
}: {
  phone: boolean;
  onExit: () => void;
  onOpen: (draft: Draft) => void;
  onProject?: (draft: Draft) => void;
}) {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [bin, setBin] = useState<Binned[]>([]);
  const [showBin, setShowBin] = useState(false);
  const [status, setStatus] = useState("");
  const [history, setHistory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("time");
  const [category, setCategory] = useState("");
  const [starred, onlyStars] = useState(false);
  const [editingTags, editTags] = useState("");
  const gallery = useGallery("draft");
  function onOpen(draft: Draft) {
    gallery.visit(draft.id);
    openDraft(draft);
  }
  const [asking, setAsking] = useState<Question | null>(null);
  /** The window for an AI, and when it was opened. */
  const [withAi, setWithAi] = useState(0);
  const [menu, openMenu] = useMenu();
  const file = useRef<HTMLInputElement>(null);
  const fail = (e: unknown) =>
    setStatus(e instanceof Error ? e.message : "操作失败");

  const loadId = useRef(0);
  async function load() {
    const id = ++loadId.current;
    const found = await readDrafts();
    const thrown = await box.under<Binned>("bin", "");
    const now = Date.now();
    for (const d of thrown) if (now - d.gone > KEEP * DAY) await forget(d);
    if (id !== loadId.current) return;
    setDrafts(found);
    setBin(
      thrown
        .filter((d) => now - d.gone <= KEEP * DAY)
        .sort((a, b) => b.gone - a.gone),
    );
  }
  function forget({ id, gone }: Binned) {
    return moveDraft(id, async () => {
      if ((await box.get<Binned>("bin", id))?.gone !== gone) return;
      await box.drop("bin", id);
      // A restore may already have succeeded before this page could remove
      // the bin entry. Never discard the history of an active draft.
      if (!(await shelf.get("drafts", id))) await dropVersions(id);
    });
  }
  useEffect(() => {
    load().catch(() => {
      setDrafts((all) => all ?? []);
      setStatus("这个浏览器不能保存草稿，请换个窗口（无痕窗口也不行）");
    });
    return watchDrafts(() => void load().catch(fail));
  }, []);
  const loaded = useRef(false);
  loaded.current = drafts !== null;
  /** What lay on the desk when everything was last in step with it. */
  const inStep = useRef("");
  useFaceDesk(!phone);
  const there = useDesk(!phone, async (list) => {
    const lies = list.map((e) => `${e.id}/${e.rev}`).join() || "-";
    if (!loaded.current || inStep.current === lies) return;
    const { count, again } = await takeIn(list);
    if (count) await load();
    // What was sent went up by one, so one more look follows by itself.
    if (!again) inStep.current = lies;
  });
  const fresh = (pack: CardPack, more: Partial<Draft> = {}): Draft => ({
    id: newId(),
    pack,
    updated: Date.now(),
    ...more,
  });
  const put = (draft: Draft) => shelf.compareDraft(draft.id, undefined, draft);
  const stale = () =>
    new DraftConflict("另一窗口已修改或移除这份草稿，请刷新后再操作");
  async function ensureCurrent(draft: Draft) {
    if (!sameDraft(await shelf.get<Draft>("drafts", draft.id), draft))
      throw stale();
  }
  async function rename(draft: Draft, name: string) {
    await ensureCurrent(draft);
    if (name === draft.pack.name) return;
    if (draft.pack.cards.length)
      await keepVersion(
        draft.id,
        "改名之前",
        draft.pack,
        draft.tests ?? [],
        true,
      );
    await shelf.compareDraft(draft.id, draft, {
      ...draft,
      pack: { ...draft.pack, name },
      updated: Date.now(),
    });
    await load();
  }

  async function backup() {
    if (!drafts?.length || saving) return;
    setSaving(true);
    setStatus("正在整理草稿…");
    try {
      await favourites.load();
      const all = [];
      for (const { id, pack, tests } of await readDrafts())
        all.push({
          pack,
          tests,
          history: history ? await historyOf(id) : undefined,
        });
      const data = draftFile(all, favourites.get());
      if (new Blob([data]).size > MAX_BACKUP_BYTES)
        throw Error(
          "备份超过 200 MB，未生成文件。请取消勾选历史版本或逐份存成文件",
        );
      setStatus(
        saveFile(
          `创作台备份${history ? "-含历史版本" : ""}-${fileDate()}.json`,
          data,
        ),
      );
    } catch (e) {
      fail(
        e instanceof RangeError
          ? Error("备份太大，未生成文件。请逐份存成文件")
          : e,
      );
    } finally {
      setSaving(false);
    }
  }

  /** One pack opens at once; more of them are put on the shelf. */
  async function bring(texts: { name: string; text: () => Promise<string> }[]) {
    const wrong: string[] = [];
    const made: Draft[] = [];
    const histories = new Map<string, DraftHistory>();
    let blocks = 0;
    for (const item of texts)
      try {
        const text = await item.text();
        let got: Reading;
        try {
          got = readBrought(text);
        } catch (e) {
          // What an AI wrote, perhaps with a few things left out.
          try {
            made.push(fresh(withoutDrawn(looseDraft(readAnswer(text)))));
          } catch {
            throw e;
          }
          continue;
        }
        wrong.push(...got.wrong);
        for (const { pack, tests, history } of got.packs) {
          const draft = fresh(pack, tests.length ? { tests } : {});
          made.push(draft);
          if (history) histories.set(draft.id, history);
        }
        if (got.clip?.kind === "cards")
          made.push(fresh(placeCards(emptyPack(), got.clip)));
        else if (got.clip) {
          clipboard.put(got.clip);
          setStatus("积木已放进剪贴板，打开一份草稿就能粘贴");
        }
        blocks += await favourites.add(got.favourites);
      } catch (e) {
        wrong.push(
          `${item.name}：${e instanceof Error ? e.message : "打不开"}`,
        );
      }
    let count = 0;
    let versions = 0;
    for (const draft of made) {
      const past = histories.get(draft.id);
      try {
        if (past?.versions.length) await restoreHistory(draft.id, past);
        try {
          await put(draft);
        } catch (e) {
          if (past?.versions.length) await dropVersions(draft.id);
          throw e;
        }
        count++;
        versions += past?.versions.length ?? 0;
      } catch {
        wrong.push(`「${draft.pack.name}」没有存下来，请检查浏览器空间后重试`);
      }
    }
    if (count === 1 && !histories.size && !wrong.length && !blocks)
      return onOpen(made[0]);
    await load();
    if (made.length || wrong.length || blocks)
      setStatus(
        [
          count && `放进来 ${count} 份草稿`,
          versions && `恢复了 ${versions} 个历史版本`,
          blocks && `${blocks} 个自己存的组合`,
          ...wrong,
        ]
          .filter(Boolean)
          .join("；"),
      );
  }
  const files = (list: Iterable<File>) =>
    void bring(
      [...list].map((f) => ({
        name: f.name,
        text: async () => {
          if (f.size > MAX_BACKUP_BYTES) throw Error("文件太大，最多 200 MB");
          return f.text();
        },
      })),
    ).catch(fail);
  const [over, dropping] = useDrop(files);
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (
        document.querySelector("dialog[open]") ||
        (e.target as HTMLElement).matches?.("input, textarea")
      )
        return;
      const list = e.clipboardData?.files;
      if (list?.length) return files(list);
      const text = e.clipboardData?.getData("text/plain").trim() ?? "";
      if (/^[[{]/.test(text) || /```json/.test(text))
        void bring([{ name: "粘贴的内容", text: async () => text }]).catch(
          fail,
        );
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  });

  async function throwAway(draft: Draft) {
    const { ai, ...d } = draft;
    await moveDraft(d.id, async () => {
      await ensureCurrent(draft);
      const gone = Date.now();
      await box.add("bin", d.id, { ...d, gone } satisfies Binned);
      try {
        await shelf.compareDraft(d.id, draft, undefined);
      } catch (e) {
        if ((await box.get<Binned>("bin", d.id))?.gone === gone)
          await box.drop("bin", d.id);
        throw e;
      }
    });
    // Left on the desk it would come back as a new draft.
    if (ai) await desk.drop(ai.id).catch(() => {});
    await load();
    setStatus(`「${d.pack.name}」放进了回收站，${KEEP} 天内都能拿回来`);
  }
  async function takeBack({ gone, ...d }: Binned) {
    await moveDraft(d.id, async () => {
      if ((await box.get<Binned>("bin", d.id))?.gone !== gone) throw stale();
      await put(d);
      await box.drop("bin", d.id);
    });
    await load();
    setStatus(`「${draftName(d)}」回来了`);
  }
  const wanted = query.trim().toLowerCase();
  const ready = (drafts ?? []).filter(readable);
  const damaged = (drafts ?? []).filter((d) => !readable(d));
  const recent = gallery.recent
    .map((id) => ready.find((d) => d.id === id))
    .filter((d): d is Draft => !!d);
  const last = recent[0] ?? ready[0];
  const rank = (id: string) => {
    const index = gallery.recent.indexOf(id);
    return index < 0 ? gallery.recent.length : index;
  };
  const shown = ready
    .filter(
      (d) =>
        (!starred || gallery.stars.includes(d.id)) &&
        (!category || d.pack.cards.some((c) => c.kind === category)) &&
        (!gallery.tag || gallery.labels(d.id).includes(gallery.tag)),
    )
    .filter(
      (d) =>
        !wanted ||
        [
          d.pack.name,
          d.pack.note ?? "",
          d.pack.author,
          ...gallery.labels(d.id),
          ...d.pack.cards.map((c) => c.name),
        ]
          .filter((t) => typeof t === "string")
          .join("\n")
          .toLowerCase()
          .includes(wanted),
    )
    .sort((a, b) =>
      order === "name"
        ? a.pack.name.localeCompare(b.pack.name, "zh-CN")
        : order === "size"
          ? b.pack.cards.length - a.pack.cards.length
          : order === "recent"
            ? rank(a.id) - rank(b.id)
            : 0,
    );
  const mine = library().flatMap((p) => {
    const pack = cardPackOf(p);
    return pack ? [{ pack, hash: packsOf(p.cards)[0] }] : [];
  });
  return (
    <main className={`mk mk-home ${over ? "mk-over" : ""}`} {...dropping}>
      <header>
        <button type="button" onClick={onExit}>
          ← 返回
        </button>
        <h1>
          创作台<small>做自己的卡，不用写代码</small>
        </h1>
      </header>
      <div className="mk-shelf">
        <section className="mk-start">
          {last && (
            <div className="works-resume">
              <small>
                {recent.length ? "上次打开 · " : ""}
                {when(last.updated)} 修改
              </small>
              <strong>{draftName(last)}</strong>
              <button type="button" onClick={() => onOpen(last)}>
                继续编辑　→
              </button>
            </div>
          )}
          <button
            type="button"
            className="mk-red"
            onClick={() => onOpen(unsavedDraft(fresh(emptyPack())))}
          >
            ＋ 新建卡包
          </button>
          {onProject && (
            <button type="button" onClick={() => onProject(unsavedDraft(fresh(emptyPack())))}>
              从玩法向导开始
            </button>
          )}
          {!phone && (
            <button type="button" onClick={() => setWithAi(Date.now())}>
              让 AI 做卡
            </button>
          )}
          <button type="button" onClick={() => file.current?.click()}>
            打开文件
          </button>
          <input
            hidden
            multiple
            ref={file}
            type="file"
            accept=".json,.md,.txt,application/json"
            onChange={(e) => {
              files([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <small className="works-hint">
            卡包、草稿和备份都能打开，一次可以选好几个，也可以直接拖进来。
          </small>
          <label className="mk-tick">
            <input
              type="checkbox"
              checked={history}
              disabled={saving}
              onChange={(e) => setHistory(e.target.checked)}
            />
            备份时带上历史版本
          </label>
          <button
            type="button"
            disabled={!drafts?.length || saving}
            onClick={() => void backup()}
          >
            备份全部草稿
          </button>
          <small className="works-hint">
            电脑和手机之间搬家时，勾选历史版本，备份后把 JSON
            传到另一台设备，点「打开文件」。含草稿、图片、音效、测试和收藏组合。另建草稿，保留原稿。草稿星标、封面选择、标签与浏览记录仅在本机。工坊已安装内容、预设、回收站和对局需另行处理。
          </small>
          {drafts && <DraftSpace drafts={drafts} bin={bin} />}
          <p role="status">{status}</p>
          <ol>
            <li>选一种卡，从空白、示例或官方卡开始。</li>
            <li>写牌面，用积木拼出效果。</li>
            <li>点「试玩」，马上在真的牌桌上用这张卡。</li>
            <li>放进工坊开房，其他人进房时自动拿到。</li>
          </ol>
        </section>
        <section className="mk-drafts works-drafts" data-display={gallery.mode}>
          <div className="mk-shelf-top">
            <h2>我的草稿</h2>
            {ready.length > 0 && (
              <>
                <small>
                  {shown.length} / {ready.length}
                </small>
                <GalleryViews mode={gallery.mode} show={gallery.show} />
              </>
            )}
          </div>
          {ready.length > 0 && (
            <div className="works-filters">
              <input
                type="search"
                aria-label="搜索草稿"
                placeholder="卡包、卡牌、作者或标签"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
              <select
                aria-label="怎么排"
                value={order}
                onChange={(e) => setOrder(e.target.value)}
              >
                <option value="time">最近改的在前</option>
                <option value="recent">最近打开优先</option>
                <option value="name">按名字排</option>
                <option value="size">内容多的在前</option>
              </select>
              <select
                aria-label="按卡牌类别筛选"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">全部类别</option>
                {KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
              <GalleryTags
                all={ready.flatMap((d) => gallery.labels(d.id))}
                value={gallery.tag}
                onChange={gallery.filter}
              />
              <button
                type="button"
                aria-pressed={starred}
                onClick={() => onlyStars(!starred)}
              >
                {starred ? "★" : "☆"} 收藏
              </button>
            </div>
          )}
          {gallery.temporary && (
            <p role="status">
              空间不足或本机存储被禁用，浏览偏好只在当前页面保留。
            </p>
          )}
          {damaged.map((d, i) => (
            <p key={"broken-" + i} className="works-broken">
              「{draftName(d)}」内容不完整，无法预览。原记录已保留。
              <button
                type="button"
                onClick={() => {
                  try {
                    setStatus(saveFile("草稿原记录.json", JSON.stringify(d)));
                  } catch {
                    setStatus("无法导出，请保留本机草稿。");
                  }
                }}
              >
                导出原记录
              </button>
            </p>
          ))}
          {drafts?.length === 0 && <p>还没有草稿。新建一个卡包开始。</p>}
          {!!ready.length && !shown.length && (
            <p>
              没有符合条件的草稿。{" "}
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCategory("");
                  gallery.filter("");
                  onlyStars(false);
                }}
              >
                查看全部
              </button>
            </p>
          )}
          {shown.map((d) => {
            const out =
              d.released && mine.find((m) => m.hash === d.released?.hash);
            const favourite = gallery.stars.includes(d.id);
            const labels = gallery.labels(d.id);
            const coverId = gallery.cover(d.id);
            return (
              <article key={d.id} className="works-entry">
                <button
                  type="button"
                  className="works-open"
                  onClick={() => onOpen(d)}
                >
                  <WorkCover
                    key={d.updated + "-" + coverId}
                    name={draftName(d)}
                    pictures={coverCards(d.pack.cards, coverId).map((c) => ({
                      caption: c.name,
                      image: <Thumb pack={d.pack} card={c} />,
                    }))}
                  />
                  <span className="works-copy">
                    <strong>{draftName(d)}</strong>
                    <small>
                      {galleryKind(d.pack.cards.map((c) => c.kind))} ·{" "}
                      {d.pack.cards.length} 项 · {when(d.updated)}
                    </small>
                    <Byline
                      author={
                        typeof d.pack.author === "string" ? d.pack.author : ""
                      }
                      tags={labels}
                    />
                    {typeof d.ai?.news === "string" && d.ai.news && (
                      <small className="mk-badge mk-new" title={d.ai.news}>
                        {d.ai.news}
                      </small>
                    )}
                    {out && (
                      <small className="mk-badge">
                        {d.updated > d.released!.at
                          ? "改动还没放进工坊"
                          : "工坊里是最新的"}
                      </small>
                    )}
                  </span>
                </button>
                <div className="works-actions">
                  <button
                    type="button"
                    className="works-star"
                    aria-label={"收藏草稿 " + draftName(d)}
                    aria-pressed={favourite}
                    onClick={() => gallery.star(d.id)}
                  >
                    {favourite ? "★" : "☆"}
                  </button>
                  <button
                    type="button"
                    aria-label={"编辑草稿封面和标签 " + draftName(d)}
                    aria-expanded={editingTags === d.id}
                    onClick={() => editTags(editingTags === d.id ? "" : d.id)}
                  >
                    {d.pack.cards.length > 1 ? "封面/标签" : "标签"}
                  </button>
                  <button
                    type="button"
                    aria-label={`草稿${d.pack.name}的更多操作`}
                    onClick={(e) =>
                      openMenu(e, [
                        {
                          label: "改名…",
                          run: () =>
                            setAsking({
                              title: "给草稿改名",
                              label: "卡包名字",
                              value: d.pack.name,
                              most: 32,
                              done: "改名",
                              run: (name) => void rename(d, name).catch(fail),
                            }),
                        },
                        {
                          label: "复制一份",
                          run: () =>
                            void put(
                              fresh(
                                {
                                  ...d.pack,
                                  name: `${d.pack.name.slice(0, 29)} 副本`,
                                },
                                { tests: d.tests },
                              ),
                            )
                              .then(load)
                              .catch(fail),
                        },
                        {
                          label: "存成文件",
                          hint: safeSize(d.pack),
                          run: () =>
                            setStatus(
                              saveFile(
                                `${d.pack.name}-草稿.json`,
                                draftFile([d]),
                              ),
                            ),
                        },
                        null,
                        {
                          label: "删除",
                          danger: true,
                          run: () => void throwAway(d).catch(fail),
                        },
                      ])
                    }
                  >
                    更多 ▾
                  </button>
                </div>
                {editingTags === d.id && (
                  <LocalTags
                    labels={labels}
                    cards={d.pack.cards}
                    cover={coverId}
                    save={(tags, id) => gallery.label(d.id, tags, id)}
                    close={() => editTags("")}
                  />
                )}
              </article>
            );
          })}
          {mine.length > 0 && <h2>工坊里的卡包</h2>}
          {mine.map(({ pack, hash }) => {
            const draft = ready.find((d) => d.released?.hash === hash);
            return (
              <article key={pack.name} className="works-entry">
                <button
                  type="button"
                  className="works-open"
                  onClick={() =>
                    onOpen(
                      draft ??
                        unsavedDraft(
                          fresh(withoutDrawn(pack), {
                            released: { hash, at: Date.now() },
                          }),
                        ),
                    )
                  }
                >
                  <WorkCover
                    name={pack.name}
                    pictures={pack.cards.slice(0, 3).map((c) => ({
                      caption: c.name,
                      image: <Thumb pack={pack} card={c} />,
                    }))}
                  />
                  <span className="works-copy">
                    <strong>{pack.name}</strong>
                    <small>
                      {pack.cards.length} 项
                      {pack.author ? ` · ${pack.author}` : ""} ·{" "}
                      {draft ? "接着改它的草稿" : "另存一份来改"}
                    </small>
                  </span>
                </button>
              </article>
            );
          })}
          {bin.length > 0 && (
            <h2>
              <button
                type="button"
                className="mk-link"
                aria-expanded={showBin}
                onClick={() => setShowBin(!showBin)}
              >
                回收站（{bin.length}）{showBin ? "▾" : "▸"}
              </button>
            </h2>
          )}
          {showBin &&
            bin.map((d) => (
              <article key={d.id} className="mk-binned">
                <span>
                  <strong>{draftName(d)}</strong>
                  <small>
                    {readable(d) ? d.pack.cards.length + " 项" : "内容不完整"} ·
                    还能留{" "}
                    {Math.max(1, Math.ceil(KEEP - (Date.now() - d.gone) / DAY))}{" "}
                    天
                  </small>
                </span>
                <div>
                  <button
                    type="button"
                    onClick={() => void takeBack(d).catch(fail)}
                  >
                    拿回来
                  </button>
                  <button
                    type="button"
                    className="mk-del"
                    onClick={async () => {
                      if (
                        await ask({
                          title: `彻底删除「${draftName(d)}」？`,
                          text: "删掉以后不能恢复。",
                          yes: "彻底删除",
                        })
                      )
                        void forget(d).then(load).catch(fail);
                    }}
                  >
                    彻底删除
                  </button>
                </div>
              </article>
            ))}
        </section>
      </div>
      {menu}
      {withAi > 0 && (
        <AiWindow
          there={there}
          arrived={
            ready.some((d) => d.ai?.news && d.updated >= withAi) && (
              <div className="mk-ai-row">
                {ready
                  .filter((d) => d.ai?.news && d.updated >= withAi)
                  .map((d) => (
                    <button
                      type="button"
                      className="mk-red"
                      key={d.id}
                      onClick={() => onOpen(d)}
                    >
                      打开「{d.pack.name}」
                    </button>
                  ))}
              </div>
            )
          }
          onPack={(pack) => {
            const draft = fresh(withoutDrawn(pack));
            put(draft)
              .then(() => onOpen(draft))
              .catch(fail);
          }}
          onClose={() => setWithAi(0)}
        />
      )}
      {asking && <AskWindow {...asking} onClose={() => setAsking(null)} />}
    </main>
  );
}
