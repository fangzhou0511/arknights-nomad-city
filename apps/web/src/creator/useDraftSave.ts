import { useEffect, useRef, useState, type RefObject } from "react";
import { shelf } from "../card-packs.ts";
import { ask } from "../components/Ask.tsx";
import { guardMakerExit } from "../useMakerRoute.ts";
import type { Draft } from "./model.ts";

/** Each edit has its own snapshot, even an undo back to the opening pack. */
export function useDraftSave(keep: RefObject<Draft>) {
  const snapshot = keep.current;
  const clean = useRef(snapshot);
  const [saveStatus, setSaveStatus] = useState("已保存");
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<{ what: Draft; done: Promise<boolean> } | null>(null);
  const leaving = useRef(false);
  const dirty = () => keep.current !== clean.current;
  function store() {
    window.clearTimeout(timer.current);
    const what = keep.current;
    if (pending.current?.what === what) return pending.current.done;
    setSaveStatus("保存中…");
    const done = shelf
      .put("drafts", what.id, what)
      .then(
        () => true,
        () => false,
      )
      .then((saved) => {
        if (pending.current?.what === what) pending.current = null;
        // Never let an older write clear a newer edit or its error.
        if (keep.current !== what) return false;
        if (saved) clean.current = what;
        setSaveStatus(saved ? "已保存" : "保存失败");
        return saved;
      });
    pending.current = { what, done };
    return done;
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
          text: "离开会放弃改动。可以留下来重试或导出草稿。",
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
    if (!dirty()) return;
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
  return { saveStatus, store, leave };
}
