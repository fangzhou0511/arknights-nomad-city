import { useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  resourcePackSourceIds,
  resourcePackSources,
} from "../../../../packages/shared/resource-pack.ts";
import { gameAudio } from "../audio.ts";
import { records, playlist, type RecordTrack } from "../music-library.ts";
import { assetUrl } from "../resource-media.ts";
import { Modal } from "./Modal.tsx";
import "./record-library.css";

const releases =
  "https://github.com/ignorantichliebedich/arknights-nomad-city/releases";
const clock = (n: number) =>
  Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0");
const size = (n: number) => (n / 1048576).toFixed(1) + " MB";
function Cover({ src }: { src?: string }) {
  return src ? (
    <img alt="" src={assetUrl(src)} />
  ) : (
    <span className="terra-blank" aria-hidden="true">
      ♫
    </span>
  );
}
export function RecordButton() {
  const [show, open] = useState(false);
  return (
    <>
      <button className="terra-open" onClick={() => open(true)}>
        <i aria-hidden="true" />
        泰拉唱片库<span aria-hidden="true">↗</span>
      </button>
      {show &&
        createPortal(
          <Modal
            className="dossier-window terra-window"
            paged={false}
            title="泰拉唱片库"
            onClose={() => open(false)}
          >
            <Library />
          </Modal>,
          document.body,
        )}
    </>
  );
}
function Library() {
  useSyncExternalStore(gameAudio.subscribe, records.snapshot);
  const audio = useSyncExternalStore(gameAudio.subscribe, gameAudio.snapshot);
  const playing =
    useSyncExternalStore(gameAudio.subscribe, gameAudio.musicSnapshot) ===
    "playing";
  const file = useRef<HTMLInputElement>(null);
  const [page, setPage] = useState(records.prefs.scope);
  const [message, say] = useState("");
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState(false);
  const [adding, add] = useState("");
  const [form, newList] = useState(false);
  const [search, find] = useState("");
  const { discs, prefs, queue } = records;
  const current = queue.find((t) => t.id === audio.track) ?? queue[0];
  const albumId = page.startsWith("album:") ? page.slice(6) : "";
  const album = discs.find((d) => d.id === albumId);
  const offer = records.releases.get(albumId);
  const update = offer && (!album || offer.album.version > album.version);
  const list = prefs.lists.find((l) => l.id === page);
  const title = album?.title ?? offer?.album.title ?? list?.title ?? "全部唱片";
  const songs = album?.tracks ?? playlist(discs, prefs, page);
  const seconds = songs.reduce((n, t) => n + (t.seconds ?? 0), 0);
  const cover = page === "mix" ? current?.cover : songs[0]?.cover;
  const liked = prefs.lists[0].ids;
  const jump = (key: string) => {
    setPage(key);
    say("");
    setRemove(false);
    add("");
    find("");
    newList(false);
  };
  async function task(work: () => Promise<void>) {
    setBusy(true);
    say("正在校验…");
    try {
      await work();
    } catch (e) {
      say(
        e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
          ? e.message
          : e instanceof DOMException
            ? "保存失败，请检查设备空间与存储权限。"
            : "文件无法读取，请检查格式。",
      );
    } finally {
      setBusy(false);
    }
  }
  const play = (song: RecordTrack) => {
    records.select(page);
    gameAudio.update({ track: song.id, music: true, muted: false });
    void gameAudio.unlock();
    say("");
  };
  const toggle = () => {
    gameAudio.update({ music: !playing, muted: false });
    void gameAudio.unlock();
  };
  const filters = [{ id: "mix", title: "全部唱片" }, ...prefs.lists];
  const shows = songs.filter((t) =>
    t.title.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="terra">
      <aside className="terra-shelf" aria-label="唱片与歌单">
        <button
          className="terra-import"
          disabled={busy}
          onClick={() => file.current?.click()}
        >
          <span aria-hidden="true">＋</span> 导入音乐包
        </button>
        <input
          hidden
          ref={file}
          type="file"
          accept=".zip,.json,application/zip,application/json"
          aria-label="选择音乐包文件"
          title="选择音乐包 ZIP 或唱片目录 JSON"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            void task(async () => {
              await gameAudio.loadMusic();
              const done = await records.import(f);
              jump("album:" + done.id);
              say(done.message);
            });
          }}
        />
        <a
          className="terra-collect"
          href={releases}
          target="_blank"
          rel="noopener noreferrer"
        >
          GitHub 发行页 ↗
        </a>
        {filters.map((l) => (
          <button
            key={l.id}
            aria-pressed={page === l.id}
            onClick={() => jump(l.id)}
          >
            <b aria-hidden="true">
              {l.id === "mix" ? "◉" : l.id === "favorites" ? "♥" : "♫"}
            </b>
            <span>{l.title}</span>
          </button>
        ))}
        {form ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(
                new FormData(e.currentTarget).get("name"),
              ).trim();
              if (!name || filters.some((l) => l.title === name)) {
                say("请使用新的歌单名称。");
                return;
              }
              jump(records.addList(name));
            }}
          >
            <input
              autoFocus
              name="name"
              aria-label="歌单名称"
              placeholder="歌单名称"
              maxLength={20}
            />
            <button>创建</button>
            <button type="button" onClick={() => newList(false)}>
              取消
            </button>
          </form>
        ) : (
          <button className="terra-plus" onClick={() => newList(true)}>
            ＋ 新建歌单
          </button>
        )}
        <h3>专辑</h3>
        {discs.map((d) => (
          <button
            key={d.id}
            aria-pressed={albumId === d.id}
            onClick={() => jump("album:" + d.id)}
          >
            <Cover src={d.tracks[0]?.cover} />
            <span>
              {d.title}
              <small>
                {(records.releases.get(d.id)?.album.version ?? 0) > d.version
                  ? "可更新"
                  : d.id === "base"
                    ? "内置"
                    : d.enabled
                      ? "已启用"
                      : "未启用"}{" "}
                · {d.tracks.length} 首
              </small>
            </span>
          </button>
        ))}
        {[...records.releases.values()]
          .filter((r) => !discs.some((d) => d.id === r.album.id))
          .map((r) => (
            <button
              key={r.album.id}
              aria-pressed={albumId === r.album.id}
              onClick={() => jump("album:" + r.album.id)}
            >
              <Cover />
              <span>
                {r.album.title}
                <small>待导入 · {size(r.bytes)}</small>
              </span>
            </button>
          ))}
      </aside>
      <div className="terra-content" key={page}>
        <header className="terra-feature">
          <div className="terra-sleeve">
            <i />
            <Cover src={cover} />
          </div>
          <div className="terra-summary">
            <h3>{title}</h3>
            <p>
              {album && albumId !== "base" ? "v" + album.version + " · " : ""}
              {album || !offer ? songs.length : offer.album.tracks.length} 首
              {seconds > 0 && songs.every((t) => t.seconds)
                ? " · " + clock(seconds)
                : ""}
              {album?.bytes ? " · " + size(album.bytes) : ""}
            </p>
            <div className="terra-actions">
              {!!songs.length && (
                <button onClick={() => play(songs[0])}>
                  {album && !album.enabled ? "启用并播放" : "▶ 播放全部"}
                </button>
              )}
              {album && albumId !== "base" && (
                <button
                  onClick={() => records.enable(album.id, !album.enabled)}
                >
                  {album.enabled ? "停用" : "启用"}
                </button>
              )}
              {((album && albumId !== "base") ||
                (list && page !== "favorites")) && (
                <button disabled={busy} onClick={() => setRemove(true)}>
                  {list ? "删除歌单" : "卸载"}
                </button>
              )}
            </div>
          </div>
        </header>
        {remove && (
          <div className="terra-notice" role="alert">
            确认{list ? "删除歌单" : "卸载专辑"}？
            <button
              disabled={busy}
              onClick={() =>
                void task(async () => {
                  if (list) records.removeList(list.id);
                  else await records.remove(albumId);
                  jump("mix");
                  say(list ? "已删除歌单。" : "已卸载专辑。");
                })
              }
            >
              确认
            </button>
            <button onClick={() => setRemove(false)}>取消</button>
          </div>
        )}
        {message && (
          <div className="terra-notice" role="status">
            {message}
          </div>
        )}
        {update && (
          <div className="terra-notice">
            {album ? "可升级到" : "待导入"} v{offer.album.version} ·{" "}
            {size(offer.bytes)}
            {resourcePackSourceIds.map((id) => {
              const link = offer.downloads[id];
              return (
                link && (
                  <a
                    key={id}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {resourcePackSources[id].label} ↗ {link.code}
                  </a>
                )
              );
            })}
          </div>
        )}
        {offer && !album ? (
          <ol className="terra-preview">
            {offer.album.tracks.map((t) => (
              <li key={t.id}>
                {t.title} · {clock(t.seconds)}
              </li>
            ))}
          </ol>
        ) : !songs.length ? (
          <div className="terra-empty">
            {list?.ids.length
              ? "启用对应专辑后，就能播放这里的歌曲。"
              : page === "favorites"
                ? "点击曲目旁的心形图标，收藏喜欢的歌。"
                : "在曲目旁点「＋」，将歌曲加入这张歌单。"}
          </div>
        ) : (
          <>
            <div className="terra-index">
              <b>曲目</b>
              <input
                type="search"
                aria-label="搜索曲目"
                placeholder="搜索曲目"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
            </div>
            <ol className="terra-songs">
              {shows.map((t) => (
                <li key={t.id} data-current={current?.id === t.id}>
                  <button
                    className="terra-song"
                    aria-label={"播放 " + t.title}
                    onClick={() =>
                      current?.id === t.id && prefs.scope === page
                        ? toggle()
                        : play(t)
                    }
                  >
                    <b>
                      {current?.id === t.id && playing
                        ? "Ⅱ"
                        : String(songs.indexOf(t) + 1).padStart(2, "0")}
                    </b>
                    <Cover src={t.cover} />
                    <span>{t.title}</span>
                    <time>{t.seconds ? clock(t.seconds) : ""}</time>
                  </button>
                  <button
                    className="terra-heart"
                    aria-pressed={liked.includes(t.id)}
                    aria-label={"收藏 " + t.title}
                    onClick={() => records.toggle("favorites", t.id)}
                  >
                    {liked.includes(t.id) ? "♥" : "♡"}
                  </button>
                  <button
                    aria-label={
                      (list && list.id !== "favorites"
                        ? "从歌单移除 "
                        : "添加到歌单 ") + t.title
                    }
                    onClick={() =>
                      list && list.id !== "favorites"
                        ? records.toggle(list.id, t.id)
                        : add(adding === t.id ? "" : t.id)
                    }
                  >
                    {list && list.id !== "favorites" ? "−" : "＋"}
                  </button>
                  {adding === t.id && (
                    <div className="terra-picker">
                      {prefs.lists.slice(1).map((l) => (
                        <button
                          key={l.id}
                          aria-pressed={l.ids.includes(t.id)}
                          onClick={() => records.toggle(l.id, t.id)}
                        >
                          {l.ids.includes(t.id) ? "✓ " : "＋ "}
                          {l.title}
                        </button>
                      ))}
                      <button
                        onClick={() => {
                          newList(true);
                          say("在左侧创建歌单后，可从曲目旁添加。");
                        }}
                      >
                        新建歌单
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
            {!shows.length && (
              <div className="terra-empty">没有匹配的曲目。</div>
            )}
          </>
        )}
      </div>
      <div className="terra-player">
        <Cover src={current?.cover} />
        <span>{current?.title ?? "未选择曲目"}</span>
        <button
          aria-pressed={prefs.shuffle}
          onClick={() => {
            if (!prefs.shuffle) gameAudio.update({ musicMode: "sequence" });
            records.shuffle();
          }}
        >
          {audio.musicMode === "repeat"
            ? "单曲循环"
            : prefs.shuffle
              ? "随机播放"
              : "顺序播放"}
        </button>
        <button aria-label="上一首" onClick={() => gameAudio.stepMusic(-1)}>
          ◀
        </button>
        <button
          className="terra-play"
          aria-label={playing ? "暂停" : "继续播放"}
          onClick={toggle}
        >
          {playing ? "Ⅱ" : "▶"}
        </button>
        <button aria-label="下一首" onClick={() => gameAudio.stepMusic(1)}>
          ▶
        </button>
      </div>
    </div>
  );
}
