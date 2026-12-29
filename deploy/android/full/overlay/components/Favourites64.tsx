import { useState, useRef, useEffect } from "react";
import { table } from "../phone/table-link.ts";
type Host = { name: string; base: string };
const key = "nomad:favourite-hosts";
function list(): Host[] {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]").filter(
      (h: Host) =>
        typeof h.name === "string" &&
        table()?.readAddress(h.base)?.base === h.base,
    );
  } catch {
    return [];
  }
}
function save(items: Host[]) {
  localStorage.setItem(key, JSON.stringify(items));
}
export function SaveHost({ base, name }: Host) {
  const [saved, set] = useState(() => list().some((x) => x.base === base));
  return (
    <button
      className="secondary-button"
      disabled={saved}
      onClick={() => {
        save([{ base, name }, ...list().filter((h) => h.base !== base)]);
        set(true);
      }}
    >
      {saved ? "已收藏" : "收藏房主"}
    </button>
  );
}
export function Fill68({
  value,
  fill,
}: {
  value: string;
  fill: (base: string) => void;
}) {
  const q = value.trim().toLowerCase(),
    matches = q
      ? list()
          .filter((h) => h.name.toLowerCase().includes(q))
          .slice(0, 4)
      : [];
  return matches.length ? (
    <aside className="aliases68">
      {matches.map((h) => (
        <button type="button" key={h.base} onClick={() => fill(h.base)}>
          {h.name} · {h.base}
        </button>
      ))}
    </aside>
  ) : null;
}
export function Hosts({
  go,
  fill,
  busy,
}: {
  go: (base: string, id: string) => void;
  fill: (base: string) => void;
  busy: boolean;
}) {
  const [items, set] = useState(list),
    [edit, pick] = useState(""),
    [name, change] = useState("");
  const [state, update] = useState<Record<string, string>>({}),
    seq = useRef(0);
  useEffect(
    () => () => {
      seq.current++;
    },
    [],
  );
  const [only, filter] = useState(false),
    [running, run] = useState(false);
  const ok = (h: Host) => / ms$/.test(state[h.base] || "");
  const failed = items.filter(
    (h) => state[h.base] && state[h.base] !== "检测中…" && !ok(h),
  );
  async function batch(queue: Host[]) {
    const jobs = queue.slice(),
      n = seq.current;
    run(true);
    try {
      await Promise.all(
        [1, 2, 3].map(async () => {
          while (jobs.length && n === seq.current) await check(jobs.shift()!);
        }),
      );
    } finally {
      if (n === seq.current) run(false);
    }
  }
  function commit(next: Host[]) {
    save(next);
    set(next);
    pick("");
  }
  async function check(h: Host) {
    const n = seq.current,
      start = performance.now();
    update((old) => ({ ...old, [h.base]: "检测中…" }));
    try {
      const r = await table()!.probe(h.base, "");
      if (seq.current !== n) return;
      update((old) => ({
        ...old,
        [h.base]:
          r.room.id +
          " · " +
          (r.room.phase === "lobby" ? "大厅" : "对局中") +
          " · " +
          Math.round(performance.now() - start) +
          " ms",
      }));
    } catch (e) {
      if (seq.current === n)
        update((old) => ({ ...old, [h.base]: (e as Error).message }));
    }
  }
  return (
    <section className="fav64">
      <h3>
        常用房主　<small>仅手动检测 · 只保存别名和地址</small>
      </h3>
      {!items.length && (
        <p>
          加入前在核对房间页点「收藏房主」，下次可以查找该地址正在开的新局。
        </p>
      )}
      {!!items.length && (
        <aside className="aliases68">
          <button disabled={busy || running} onClick={() => batch(items)}>
            {running ? "检测中…" : "检测全部"}
          </button>
          <button
            disabled={busy || running || !failed.length}
            onClick={() => batch(failed)}
          >
            重试失败 · {failed.length}
          </button>
          <label>
            <input
              type="checkbox"
              checked={only}
              onChange={(e) => filter(e.target.checked)}
            />{" "}
            只看在线 · {items.filter(ok).length}/{items.length}
          </label>
        </aside>
      )}
      {items
        .filter((h) => !only || ok(h))
        .map((h) => (
          <div className="social-line" key={h.base}>
            {edit === h.base ? (
              <>
                <input
                  aria-label="房主别名"
                  value={name}
                  maxLength={20}
                  onChange={(e) => change(e.target.value)}
                />
                <button className="secondary-button" onClick={() => pick("")}>
                  取消
                </button>
                <button
                  className="primary-button"
                  disabled={!name.trim()}
                  onClick={() =>
                    commit(
                      items.map((x) =>
                        x === h ? { ...h, name: name.trim() } : x,
                      ),
                    )
                  }
                >
                  保存
                </button>
              </>
            ) : (
              <>
                <div>
                  <b>{h.name}</b> · {h.base}
                  <small role="status">{state[h.base]}</small>
                </div>
                <button
                  className="secondary-button"
                  disabled={busy || running || state[h.base] === "检测中…"}
                  onClick={() => check(h)}
                >
                  检测
                </button>
                <button
                  className="primary-button"
                  disabled={busy}
                  onClick={() =>
                    state[h.base]?.includes("电脑版")
                      ? fill(h.base)
                      : go(h.base, "")
                  }
                >
                  {state[h.base]?.includes("电脑版") ? "填房号" : "查看房间"}
                </button>
                <button
                  className="secondary-button"
                  onClick={() => {
                    pick(h.base);
                    change(h.name);
                  }}
                >
                  改名
                </button>
                <button
                  className="subtle-button"
                  onClick={() => commit(items.filter((x) => x !== h))}
                >
                  移除
                </button>
              </>
            )}
          </div>
        ))}
    </section>
  );
}
