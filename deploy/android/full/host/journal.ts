// 运行记录：对局之外发生了什么（点了哪里、切后台、报错、人机想了多久），只存在这台手机里，
// 「导出记录」时一起带上（record.ts）。每一步棋本来就在存档里，这里不重复记。
// 单独用一个数据库，写坏了也不碍存档。
export type Entry = { at: number; kind: string; [more: string]: unknown };

/** 超过这么多条就只留最近的。一局大约一千条、一百多 KB。 */
const MOST = 8000;
const KEEP = 6000;
/** 关页面时来不及写数据库的几条，先放这里，下次打开再写进去。 */
const REST = "nomad:journal-rest";
let waiting: Entry[] = [];
try {
  waiting = JSON.parse(localStorage.getItem(REST) ?? "[]");
  localStorage.removeItem(REST);
} catch {
  // 读不出来就算了。
}
let timer = 0;
let written = 0;

const opened = new Promise<IDBDatabase | null>((ok) => {
  try {
    const request = indexedDB.open("nomad-journal", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("log", { autoIncrement: true });
    request.onsuccess = () => ok(request.result);
    request.onerror = () => ok(null);
  } catch {
    ok(null);
  }
});

function prune(store: IDBObjectStore) {
  const count = store.count();
  count.onsuccess = () => {
    if (count.result <= MOST) return;
    let extra = count.result - KEEP;
    store.openKeyCursor().onsuccess = (e) => {
      const at = (e.target as IDBRequest<IDBCursor | null>).result;
      if (!at) return;
      if (extra-- > 1) at.continue();
      else store.delete(IDBKeyRange.upperBound(at.key));
    };
  };
}

export async function flushJournal() {
  clearTimeout(timer);
  timer = 0;
  const db = await opened;
  // 打不开就留在内存里，导出时照样有最近这些。
  if (!db) return void (waiting = waiting.slice(-1000));
  if (!waiting.length) return;
  const rows = waiting;
  waiting = [];
  await new Promise<void>((ok) => {
    try {
      const tx = db.transaction("log", "readwrite");
      const store = tx.objectStore("log");
      for (const row of rows) store.add(row);
      if (!written || (written += rows.length) > 1000) {
        written = 1;
        prune(store);
      }
      tx.oncomplete = tx.onerror = tx.onabort = () => ok();
    } catch {
      ok();
    }
  });
}

export function note(kind: string, more: Record<string, unknown> = {}) {
  waiting.push({ at: Date.now(), kind, ...more });
  if (waiting.length >= 60) void flushJournal();
  else timer ||= window.setTimeout(flushJournal, 1000);
}

/** 某个时间以后的记录，从旧到新。 */
export async function readJournal(from: number): Promise<Entry[]> {
  await flushJournal();
  const db = await opened;
  const rows = !db
    ? waiting
    : await new Promise<Entry[]>((ok) => {
        const all = db.transaction("log").objectStore("log").getAll();
        all.onsuccess = () => ok(all.result);
        all.onerror = () => ok([]);
      });
  return rows.filter((row) => row.at >= from);
}

const short = (value: unknown, most = 600) => {
  const text =
    value instanceof Error
      ? (value.stack ?? String(value))
      : typeof value === "string"
        ? value
        : JSON.stringify(value);
  return String(text).slice(0, most);
};
export const wrote = (...parts: unknown[]) =>
  parts.map((p) => short(p)).join(" ");

// ---- 报错 ----
addEventListener(
  "error",
  (e) => {
    // 图片、声音没读到时，事件落在那个元素上。
    const from = e.target as HTMLElement | null;
    if (
      from &&
      from !== (window as unknown as EventTarget) &&
      "tagName" in from
    )
      note("没读到", {
        file: String(
          (from as HTMLImageElement).src ??
            (from as HTMLLinkElement).href ??
            from.tagName,
        ).slice(-120),
      });
    else
      note("网页报错", {
        text: short(e.error ?? e.message),
        where: e.filename + ":" + e.lineno,
      });
  },
  true,
);
addEventListener("unhandledrejection", (e) =>
  note("网页报错", { text: short(e.reason) }),
);
for (const level of ["error", "warn"] as const) {
  const plain = console[level].bind(console);
  console[level] = (...parts: unknown[]) => {
    note("网页" + level, { text: wrote(...parts) });
    plain(...parts);
  };
}

// ---- 音乐 ----
addEventListener("nomad:sound", (e) =>
  note("音乐", { to: (e as CustomEvent).detail }),
);

// ---- 切后台 ----
let left = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    left = Date.now();
    note("切到后台");
    void flushJournal();
  } else
    note("回到前台", {
      secs: left ? Math.round((Date.now() - left) / 1000) : 0,
    });
});
addEventListener("pagehide", () => {
  try {
    localStorage.setItem(REST, JSON.stringify(waiting.slice(-300)));
    waiting = [];
  } catch {
    // 存满了就算了。
  }
});

// ---- 卡顿 ----
try {
  new PerformanceObserver((list) => {
    for (const task of list.getEntries())
      if (task.duration >= 250) note("卡顿", { ms: Math.round(task.duration) });
  }).observe({ type: "longtask" });
} catch {
  // 内核不支持就不记。
}

// ---- 点击和滑动 ----
const WHAT =
  "button, a, [role], [data-node-id], [data-card], summary, label, input, textarea, select, li";
/** 点中的东西：标签、类名、上面的字。输入框里打的字不记。 */
function named(target: EventTarget | null) {
  const element = target instanceof Element ? target : null;
  if (!element) return "";
  const main = element.closest(WHAT) ?? element;
  const kind =
    main.getAttribute("class")?.trim().split(/\s+/).slice(0, 2).join(".") ?? "";
  const text = /^(INPUT|TEXTAREA|SELECT)$/.test(main.tagName)
    ? (main.getAttribute("placeholder") ?? "")
    : (main.getAttribute("aria-label") ?? main.textContent ?? "");
  return (
    main.tagName.toLowerCase() +
    (kind && "." + kind) +
    (text.trim() &&
      "「" + text.trim().replace(/\s+/g, " ").slice(0, 30) + "」") +
    ((main as HTMLButtonElement).disabled ? "（不能点）" : "")
  );
}
/** 现在最上面的窗口叫什么。 */
export const topWindow = () => {
  const open = [...document.querySelectorAll("dialog[open]")].at(-1);
  return open
    ? (
        open.querySelector("h2")?.textContent ??
        open.getAttribute("aria-label") ??
        "窗口"
      )
        .trim()
        .slice(0, 40)
    : "";
};
let press: { x: number; y: number; at: number; what: string } | null = null;
let tapped: { what: string; timer: number } | null = null;
addEventListener(
  "pointerdown",
  (e) => {
    press = e.isPrimary
      ? { x: e.clientX, y: e.clientY, at: e.timeStamp, what: named(e.target) }
      : null;
  },
  { capture: true, passive: true },
);
const lift = (e: PointerEvent) => {
  if (!press || !e.isPrimary) return;
  const { x, y, at, what } = press;
  press = null;
  const place = {
    x: Math.round(x),
    y: Math.round(y),
    what,
    win: topWindow() || undefined,
  };
  if (
    e.type === "pointercancel" ||
    Math.hypot(e.clientX - x, e.clientY - y) > 12
  )
    return note("滑动", {
      ...place,
      to: [Math.round(e.clientX), Math.round(e.clientY)],
      ms: Math.round(e.timeStamp - at),
    });
  note("点", { ...place, ms: Math.round(e.timeStamp - at) });
  if (tapped) clearTimeout(tapped.timer);
  tapped = null;
  // 空白处本来就没有反应，只盯着能点的。
  if (!(
    e.target instanceof Element &&
    e.target.closest("button, a, [role=button], [data-node-id], [data-card]")
  ))
    return;
  tapped = {
    what,
    timer: window.setTimeout(() => {
      tapped = null;
      note("点了没触发", { what });
    }, 500),
  };
};
addEventListener("pointerup", lift, { capture: true, passive: true });
addEventListener("pointercancel", lift, { capture: true, passive: true });
addEventListener(
  "click",
  (e) => {
    const what = named(e.target);
    if (tapped) {
      clearTimeout(tapped.timer);
      if (tapped.what !== what) note("改点到", { what });
      tapped = null;
    }
  },
  { capture: true, passive: true },
);
