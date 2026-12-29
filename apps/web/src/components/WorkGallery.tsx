import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import {
  FAN_CATEGORIES,
  type FanCategory,
} from "../../../../packages/shared/fan-cards.ts";
import "./work-gallery.css";

export type GalleryMode = "gallery" | "list";
type Preferences = {
  mode: GalleryMode;
  stars: string[];
  tags: Record<string, string[]>;
  covers: Record<string, string>;
  recent: string[];
};
export function splitTags(text: string) {
  return [...new Set(text.split(/[\s、，,；;]+/u).filter(Boolean))];
}
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
function read(key: string): Preferences {
  const blank: Preferences = {
    mode: "gallery",
    stars: [],
    tags: {},
    covers: {},
    recent: [],
  };
  try {
    const item = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!item) return blank;
    return {
      mode: item.mode === "list" ? "list" : "gallery",
      stars: strings(item.stars),
      recent: strings(item.recent).slice(0, 5),
      tags: Object.fromEntries(
        Object.entries(item.tags ?? {}).map(([k, v]) => [k, strings(v)]),
      ),
      covers: Object.fromEntries(
        Object.entries(item.covers ?? {}).map(([k, v]) => [
          k,
          typeof v === "string" ? v : "",
        ]),
      ),
    };
  } catch {
    return blank;
  }
}

/** Local navigation only. The workshop's own enabled packs, stars and presets
 * still go through its explicit save and backup workflow. */
export function useGallery(scope: "draft" | "library") {
  const key = "nomad:gallery:1:" + scope;
  const [prefs, set] = useState(() => read(key));
  const [temporary, warn] = useState(false);
  const [tag, filter] = useState("");
  useEffect(() => {
    function refresh(e: StorageEvent) {
      if (e.key === key && !temporary) set(read(key));
    }
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [key, temporary]);
  function save(update: (prev: Preferences) => Preferences) {
    const next = update(temporary ? prefs : read(key));
    set(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      warn(false);
    } catch {
      warn(true);
    }
  }
  return {
    ...prefs,
    tag,
    filter,
    temporary,
    labels: (id: string) =>
      Object.hasOwn(prefs.tags, id) ? prefs.tags[id] : [],
    cover: (id: string) =>
      Object.hasOwn(prefs.covers, id) ? prefs.covers[id] : "",
    label: (id: string, tags: string[], cover: string) =>
      save((p) => {
        const next = { ...p.tags, [id]: tags };
        if (!tags.length) delete next[id];
        const covers = { ...p.covers, [id]: cover };
        if (!cover) delete covers[id];
        return { ...p, tags: next, covers };
      }),
    show: (mode: GalleryMode) => save((p) => ({ ...p, mode })),
    visit: (id: string) =>
      save((p) => ({
        ...p,
        recent: [id, ...p.recent.filter((k) => k !== id)].slice(0, 5),
      })),
    star: (id: string) =>
      save((p) => ({
        ...p,
        stars: p.stars.includes(id)
          ? p.stars.filter((k) => k !== id)
          : [...p.stars, id],
      })),
  };
}
export function galleryKind(kinds: FanCategory[]) {
  if (!kinds.length) return "空白";
  if (new Set(kinds).size > 1) return "综合";
  return FAN_CATEGORIES.find((c) => c.id === kinds[0])?.name ?? "其他";
}

export function GalleryViews({
  mode,
  show,
}: {
  mode: GalleryMode;
  show: (mode: GalleryMode) => void;
}) {
  return (
    <div role="group" aria-label="作品显示方式" className="works-views">
      {(["gallery", "list"] as const).map((view) => (
        <button
          key={view}
          type="button"
          aria-pressed={view === mode}
          onClick={() => show(view)}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            width="14"
            height="14"
            fill="currentColor"
          >
            <path
              d={
                view === "gallery"
                  ? "M1 1h6v6H1zM9 1h6v6H9zM1 9h6v6H1zM9 9h6v6H9z"
                  : "M1 2h14v2H1zM1 7h14v2H1zM1 12h14v2H1z"
              }
            />
          </svg>
          {view === "gallery" ? "画廊" : "列表"}
        </button>
      ))}
    </div>
  );
}

export function GalleryTags({
  all,
  value,
  onChange,
}: {
  all: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  if (!all.length && !value) return null;
  const tags = [...new Set([...all, ...(value ? [value] : [])])].sort((a, b) =>
    a.localeCompare(b, "zh-CN"),
  );
  return (
    <select
      className="works-tags"
      aria-label="按标签筛选"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">全部标签</option>
      {tags.map((t) => (
        <option value={t} key={t}>
          {t}
        </option>
      ))}
    </select>
  );
}

export function coverCards<T extends { id: string }>(cards: T[], id: string) {
  const card = id && cards.find((c) => c.id === id);
  return card ? [card] : cards.slice(0, 3);
}

export function LocalTags({
  labels,
  cards,
  cover,
  save,
  close,
}: {
  labels: string[];
  cards: { id: string; name: string }[];
  cover: string;
  save: (tags: string[], cover: string) => void;
  close: () => void;
}) {
  const [text, setText] = useState(() => labels.join(" "));
  const [chosen, pick] = useState(cover);
  const selected = cards.some((c) => c.id === chosen) ? chosen : "";
  return (
    <form
      className="works-edit"
      onSubmit={(e) => {
        e.preventDefault();
        save(splitTags(text), selected);
        close();
      }}
    >
      {cards.length > 1 && (
        <label>
          本机封面
          <select value={selected} onChange={(e) => pick(e.target.value)}>
            <option value="">自动选用前三项</option>
            {cards.map((c, i) => (
              <option key={i} value={c.id}>
                {i + 1} · {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        本机标签 · 空格或逗号分隔
        <input
          autoFocus
          aria-label="本机标签"
          maxLength={64}
          type="text"
          placeholder="例如 经营 合作"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <button type="button" onClick={close}>
        取消
      </button>
      <button type="submit">保存到本机</button>
    </form>
  );
}

/** A damaged map preview must not take the whole shelf down with it. */
class Picture extends Component<
  { children: ReactNode; caption: string },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return (
      <span
        className="works-print"
        onError={() => this.setState({ failed: true })}
      >
        {this.state.failed || !this.props.children ? (
          <i>{this.props.caption.slice(0, 6) || "待绘制"}</i>
        ) : (
          this.props.children
        )}
      </span>
    );
  }
}
export function WorkCover({
  pictures,
  name,
}: {
  pictures: { caption: string; image: ReactNode }[];
  name: string;
}) {
  const here = useRef<HTMLSpanElement>(null);
  const [visible, show] = useState(false);
  useEffect(() => {
    if (!here.current || visible) return;
    if (typeof IntersectionObserver === "undefined") {
      show(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          show(true);
          observer.disconnect();
        }
      },
      { rootMargin: "160px" },
    );
    observer.observe(here.current);
    return () => observer.disconnect();
  }, [visible]);
  return (
    <span ref={here} className="works-cover" aria-hidden="true">
      {visible &&
        (pictures.length ? (
          pictures.slice(0, 3).map(({ caption, image }, i) => (
            <Picture key={i + "-" + caption} caption={caption}>
              {image}
            </Picture>
          ))
        ) : (
          <i className="works-blank">{name.slice(0, 4) || "待绘制"}</i>
        ))}
    </span>
  );
}

export function Byline({ author, tags }: { author?: string; tags: string[] }) {
  return (
    <span className="works-info">
      {author && (
        <span className="works-author">
          <i aria-hidden="true">{Array.from(author)[0]}</i>
          {author}
        </span>
      )}
      {tags.length > 0 && (
        <span className="works-keywords" title={tags.join(" · ")}>
          {tags.map((t) => "#" + t).join("　")}
        </span>
      )}
    </span>
  );
}
