/** The creator's first page: drafts, the bin, and whatever is brought in. */
import { useEffect, useRef, useState, type DragEvent } from "react";
import { ask } from "../components/Ask.tsx";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { packsOf } from "../../../../packages/rules/src/mods/register.ts";
import { readAnswer } from "../../../../packages/shared/ai-cards.ts";
import { shelf } from "../card-packs.ts";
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
import { emptyPack, newId, packSize, type Draft } from "./model.ts";
import { withFaces, withoutDrawn } from "./pictures.ts";
import { saveFile } from "./save-file.ts";
import {
  dropVersions,
  historyOf,
  restoreHistory,
  type DraftHistory,
} from "./versions.ts";

type Binned = Draft & { gone: number };
const DAY = 24 * 60 * 60 * 1000;
/** Days a deleted draft can be brought back. */
const KEEP = 30;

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
  return !key ? "" : key.startsWith("/") ? assetUrl(key) : pack.images[key];
}
/** The first picture of a card, drawn small when it has none yet. */
function Thumb({ pack, card }: { pack: CardPack; card: ModuleDef }) {
  const own = cover(pack, card);
  const [src, setSrc] = useState("");
  useEffect(() => {
    if (own) return;
    let here = true;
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
  onOpen,
}: {
  phone: boolean;
  onExit: () => void;
  onOpen: (draft: Draft) => void;
}) {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [bin, setBin] = useState<Binned[]>([]);
  const [showBin, setShowBin] = useState(false);
  const [status, setStatus] = useState("");
  const [history, setHistory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<"time" | "name">("time");
  const [asking, setAsking] = useState<Question | null>(null);
  /** The window for an AI, and when it was opened. */
  const [withAi, setWithAi] = useState(0);
  const [menu, openMenu] = useMenu();
  const file = useRef<HTMLInputElement>(null);
  const fail = (e: unknown) =>
    setStatus(e instanceof Error ? e.message : "操作失败");

  async function load() {
    const found: Draft[] = [];
    for (const id of await shelf.keys("drafts")) {
      const draft = await shelf.get<Draft>("drafts", id);
      if (draft?.pack) found.push(draft);
    }
    setDrafts(found.sort((a, b) => b.updated - a.updated));
    const thrown = await box.under<Binned>("bin", "");
    const now = Date.now();
    for (const d of thrown) if (now - d.gone > KEEP * DAY) await forget(d.id);
    setBin(
      thrown
        .filter((d) => now - d.gone <= KEEP * DAY)
        .sort((a, b) => b.gone - a.gone),
    );
  }
  async function forget(id: string) {
    await box.drop("bin", id);
    await dropVersions(id);
  }
  useEffect(() => {
    load().catch(() => {
      setDrafts((all) => all ?? []);
      setStatus("这个浏览器不能保存草稿，请换个窗口（无痕窗口也不行）");
    });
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
  const put = (draft: Draft) => shelf.put("drafts", draft.id, draft);

  async function backup() {
    if (!drafts?.length || saving) return;
    setSaving(true);
    setStatus("正在整理草稿…");
    try {
      await favourites.load();
      const all = [];
      for (const { id, pack, tests } of drafts)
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

  async function throwAway({ ai, ...d }: Draft) {
    await box.put("bin", d.id, { ...d, gone: Date.now() } satisfies Binned);
    await shelf.drop("drafts", d.id);
    // Left on the desk it would come back as a new draft.
    if (ai) await desk.drop(ai.id).catch(() => {});
    await load();
    setStatus(`「${d.pack.name}」放进了回收站，${KEEP} 天内都能拿回来`);
  }
  async function takeBack({ gone: _, ...d }: Binned) {
    await put(d);
    await box.drop("bin", d.id);
    await load();
    setStatus(`「${d.pack.name}」回来了`);
  }
  const wanted = query.trim().toLowerCase();
  const shown = (drafts ?? [])
    .filter(
      (d) =>
        !wanted ||
        [d.pack.name, d.pack.note ?? "", ...d.pack.cards.map((c) => c.name)]
          .join("\n")
          .toLowerCase()
          .includes(wanted),
    )
    .sort((a, b) =>
      order === "name" ? a.pack.name.localeCompare(b.pack.name, "zh-CN") : 0,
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
          <button
            type="button"
            className="mk-red"
            onClick={() => onOpen(fresh(emptyPack()))}
          >
            ＋ 新建卡包
          </button>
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
          <small>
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
          <small>含测试和收藏。打开备份会新建草稿，原稿保留。</small>
          <p role="status">{status}</p>
          <ol>
            <li>选一种卡，从空白、示例或官方卡开始。</li>
            <li>写牌面，用积木拼出效果。</li>
            <li>点「试玩」，马上在真的牌桌上用这张卡。</li>
            <li>放进工坊开房，其他人进房时自动拿到。</li>
          </ol>
        </section>
        <section className="mk-drafts">
          <div className="mk-shelf-top">
            <h2>我的草稿</h2>
            {(drafts?.length ?? 0) > 3 && (
              <>
                <input
                  type="search"
                  aria-label="搜索草稿"
                  placeholder="搜索卡包名、卡名"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                />
                <select
                  aria-label="怎么排"
                  value={order}
                  onChange={(e) => setOrder(e.target.value as "time")}
                >
                  <option value="time">最近改的在前</option>
                  <option value="name">按名字排</option>
                </select>
              </>
            )}
          </div>
          {drafts?.length === 0 && <p>还没有草稿。新建一个卡包开始。</p>}
          {!!drafts?.length && !shown.length && <p>没有找到「{query}」。</p>}
          {shown.map((d) => {
            const out = mine.find((m) => m.hash === d.released?.hash);
            return (
              <article key={d.id}>
                <button type="button" onClick={() => onOpen(d)}>
                  <span className="mk-thumbs">
                    {d.pack.cards.slice(0, 3).map((c) => (
                      <Thumb key={c.id} pack={d.pack} card={c} />
                    ))}
                  </span>
                  <strong>{d.pack.name}</strong>
                  <small>
                    {d.pack.cards.length} 项 · {when(d.updated)}
                  </small>
                  {d.ai?.news && (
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
                </button>
                <div>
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
                              run: (name) =>
                                void put({
                                  ...d,
                                  pack: { ...d.pack, name },
                                  updated: Date.now(),
                                })
                                  .then(load)
                                  .catch(fail),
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
                          hint: `没改完也能存，${(packSize(d.pack) / 1024 / 1024).toFixed(1)} MB`,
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
              </article>
            );
          })}
          {mine.length > 0 && <h2>工坊里的卡包</h2>}
          {mine.map(({ pack, hash }) => {
            const draft = drafts?.find((d) => d.released?.hash === hash);
            return (
              <article key={pack.name}>
                <button
                  type="button"
                  onClick={() =>
                    onOpen(
                      draft ??
                        fresh(withoutDrawn(pack), {
                          released: { hash, at: Date.now() },
                        }),
                    )
                  }
                >
                  <strong>{pack.name}</strong>
                  <small>
                    {pack.cards.length} 项
                    {pack.author ? ` · ${pack.author}` : ""} ·{" "}
                    {draft ? "接着改它的草稿" : "另存一份来改"}
                  </small>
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
                  <strong>{d.pack.name}</strong>
                  <small>
                    {d.pack.cards.length} 项 · 还能留{" "}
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
                          title: `彻底删除「${d.pack.name}」？`,
                          text: "删掉以后不能恢复。",
                          yes: "彻底删除",
                        })
                      )
                        void forget(d.id).then(load).catch(fail);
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
            (drafts ?? []).some((d) => d.ai?.news && d.updated >= withAi) && (
              <div className="mk-ai-row">
                {drafts!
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
