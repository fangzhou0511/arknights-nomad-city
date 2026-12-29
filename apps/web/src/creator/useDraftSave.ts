import { useEffect, useRef, useState, type RefObject } from "react";
import { DraftConflict, sameDraft, shelf, watchDrafts } from "../card-packs.ts";
import { ask } from "../components/Ask.tsx";
import { guardMakerExit } from "../useMakerRoute.ts";
import { newId, type Draft } from "./model.ts";

// A blank pack or an untouched workshop copy does not exist on the shelf yet.
// Distinguish this from a draft another tab removed while it was open.
const newDrafts = new WeakSet<Draft>();
export function unsavedDraft(draft: Draft) {
  newDrafts.add(draft);
  return draft;
}

function whenSaved(at: number) {
  if (!at) return "改动后自动保存";
  const minutes = Math.floor((Date.now() - at) / 60000);
  if (minutes < 1) return "刚刚已保存";
  if (minutes < 60) return minutes + " 分钟前已保存";
  if (minutes < 1440) return Math.floor(minutes / 60) + " 小时前已保存";
  return Math.floor(minutes / 1440) + " 天前已保存";
}

/** Each edit has its own snapshot, even an undo back to the opening pack. */
export function useDraftSave(
  keep: RefObject<Draft>,
  draft: Draft,
  onOpen: (copy: Draft) => void,
) {
  const snapshot = keep.current;
  const clean = useRef(snapshot);
  // Keep the exact row read from IndexedDB. The editor normalizes optional tests
  // and metadata, so the first UI snapshot need not be identical to that row.
  const baseline = useRef(newDrafts.has(draft) ? undefined : draft);
  const [saveStatus, setSaveStatus] = useState("已保存");
  const [savedAt, setSavedAt] = useState(baseline.current?.updated ?? 0);
  const [conflict, setConflict] = useState("");
  const [savedAgo, setSavedAgo] = useState(() => whenSaved(savedAt));
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<{ what: Draft; done: Promise<boolean> } | null>(null);
  const leaving = useRef(false);
  const conflicted = useRef(false);
  const dirty = () => keep.current !== clean.current;
  useEffect(() => {
    const update = () => setSavedAgo(whenSaved(savedAt));
    update();
    const id = window.setInterval(update, 30000);
    return () => window.clearInterval(id);
  }, [savedAt]);
  function warnConflict(why: string) {
    conflicted.current = true;
    setConflict(why + "。另存本页为副本，或返回草稿列表查看最新内容。");
    setSaveStatus("版本冲突");
    window.clearTimeout(timer.current);
  }
  useEffect(() => {
    let here = true;
    const check = async (id?: string) => {
      if (id && id !== draft.id) return;
      const expected = baseline.current;
      try {
        const row = await shelf.get<Draft>("drafts", draft.id);
        // A local commit may have overtaken this read.
        if (
          here &&
          !pending.current &&
          expected === baseline.current &&
          !conflicted.current &&
          !sameDraft(expected, row)
        )
          warnConflict(
            row ? "另一窗口已修改这份草稿" : "另一窗口已移除这份草稿",
          );
      } catch {
        // The next attempted save handles an unavailable database.
      }
    };
    const stop = watchDrafts(check);
    void check();
    return () => {
      here = false;
      stop();
    };
  }, [draft.id]);
  function store(): Promise<boolean> {
    window.clearTimeout(timer.current);
    const what = keep.current;
    if (conflicted.current) return Promise.resolve(false);
    if (pending.current?.what === what) return pending.current.done;
    setSaveStatus("保存中…");
    // Another edit can arrive while a slow write is still in progress. Read
    // the expected row only after the preceding transaction has settled.
    const save = async () => {
      if (conflicted.current) return false;
      try {
        await shelf.compareDraft(what.id, baseline.current, what);
        baseline.current = what;
        clean.current = what;
        setSavedAt(Date.now());
        if (keep.current !== what) return false;
        setSaveStatus("已保存");
        return true;
      } catch (error) {
        if (error instanceof DraftConflict) warnConflict(error.message);
        else if (keep.current === what) setSaveStatus("保存失败");
        return false;
      }
    };
    const done = (
      pending.current ? pending.current.done.then(save) : save()
    ).finally(() => {
      if (pending.current?.what === what) pending.current = null;
    });
    pending.current = { what, done };
    return done;
  }
  async function saveCopy() {
    if (leaving.current || !conflicted.current) return;
    leaving.current = true;
    const what = keep.current;
    const copy: Draft = {
      id: newId(),
      updated: Date.now(),
      pack: { ...what.pack, name: `${what.pack.name.slice(0, 29)} 副本` },
      tests: what.tests,
    };
    try {
      await shelf.compareDraft(copy.id, undefined, copy);
      if (what !== keep.current) {
        setConflict("刚才的内容已另存。本页又有改动，请再次另存或导出。");
        return;
      }
      clean.current = what;
      onOpen(copy);
    } catch {
      setConflict("副本没有存下来，请重试或导出草稿。原稿未改动。");
    } finally {
      leaving.current = false;
    }
  }
  async function canLeave() {
    if (leaving.current) return false;
    if (!dirty()) return true;
    leaving.current = true;
    try {
      const what = keep.current;
      const saved = await store();
      if (keep.current !== what) return false;
      if (!saved) {
        const discard = await ask({
          title: "草稿没有存下来，仍要离开吗？",
          text: conflicted.current
            ? "离开会放弃本页改动。可以留下来另存为副本或导出草稿。"
            : "离开会放弃改动。可以留下来重试或导出草稿。",
          yes: "放弃改动并离开",
          no: "留下来",
        });
        if (!discard || keep.current !== what) return false;
        clean.current = what;
      }
      return true;
    } finally {
      leaving.current = false;
    }
  }
  async function leave(exit: () => void) {
    if (await canLeave()) exit();
  }
  useEffect(() => {
    if (!dirty() || conflicted.current) return;
    setSaveStatus("保存中…");
    timer.current = window.setTimeout(store, 500);
    return () => window.clearTimeout(timer.current);
  }, [snapshot]);
  useEffect(() => {
    if (saveStatus === "已保存") return;
    const stop = guardMakerExit(canLeave);
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty()) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      stop();
      window.removeEventListener("beforeunload", warn);
    };
  }, [saveStatus]);
  useEffect(() => {
    const now = () => void (dirty() && store());
    window.addEventListener("pagehide", now);
    return () => {
      window.removeEventListener("pagehide", now);
      now();
    };
  }, []);
  return { saveStatus, store, leave, conflict, saveCopy, savedAgo };
}
