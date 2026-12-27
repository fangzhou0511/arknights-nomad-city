import { useEffect, useMemo, useRef, useState } from "react";
import {
  advance,
  createTable,
  nextBot,
  summary,
  view,
  type Setup,
  type Table,
} from "./table.ts";
import type { useRoom } from "../network.ts";
import type { OwnGame } from "../components/MyGames.tsx";
import { missingPacks } from "../card-packs.ts";

let opened: Promise<IDBDatabase> | undefined;
function database() {
  return (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("nomad-city-105", 1);
    request.onupgradeneeded = () => {
      for (const name of ["tables", "library"])
        request.result.createObjectStore(name, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
}

function result<T>(query: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    query.onsuccess = () => resolve(query.result);
    query.onerror = () => reject(query.error);
  });
}

async function save(table: Table) {
  const db = await database();
  const item = summary(table);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["tables", "library"], "readwrite");
    const tables = tx.objectStore("tables");
    // One transaction updates both the snapshot and its small library record.
    const check: IDBRequest<{ revision: number } | undefined> = tx
      .objectStore("library")
      .get(table.id);
    check.onsuccess = () => {
      if ((check.result?.revision ?? -1) !== table.revision - 1) {
        reject(Error("本局进度已变动，请返回首页重新进入"));
        tx.abort();
        return;
      }
      tables.put(table);
      tx.objectStore("library").put({ ...item, revision: table.revision });
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(Error("未能写入本机存档，请检查剩余空间"));
  });
}

export async function games(): Promise<OwnGame[]> {
  const db = await database();
  const list: OwnGame[] = await result(
    db.transaction("library").objectStore("library").getAll(),
  );
  return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function create(input: Setup) {
  const table = createTable(input);
  await save(table);
  return table.id;
}

async function read(id: string) {
  const db = await database();
  const table: Table | undefined = await result(
    db.transaction("tables").objectStore("tables").get(id),
  );
  if (!table) throw Error("没有找到这局游戏");
  if (missingPacks(table.fanCards).length)
    throw Error("请先在工坊中重新导入本局使用的卡包");
  return table;
}

export function useOfflineRoom(id: string): ReturnType<typeof useRoom> {
  const [table, setTable] = useState<Table>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<Table | undefined>(undefined);
  const generation = useRef(0);
  const current = table?.id === id ? table : undefined;
  const room = useMemo(() => (current ? view(current) : null), [current]);
  useEffect(() => {
    setError("");
    setBusy(false);
    setTable(undefined);
    let live = true;
    if (id)
      void read(id).then(
        (t) => {
          if (live) {
            active.current = t;
            setTable(t);
          }
        },
        (e) => {
          if (live) setError(e.message);
        },
      );
    return () => {
      live = false;
      generation.current++;
      active.current = undefined;
    };
  }, [id]);
  async function submit(
    t: Table,
    type: string,
    extra?: Record<string, unknown>,
  ) {
    if (active.current !== t) return;
    const epoch = generation.current;
    active.current = undefined;
    setBusy(true);
    try {
      const next = advance(t, type, extra);
      await save(next);
      if (active.current === undefined && generation.current === epoch) {
        active.current = next;
        setTable(next);
        setError("");
      }
    } catch (e) {
      if (generation.current === epoch) {
        active.current = t;
        setError(e instanceof Error ? e.message : "操作失败");
      }
    } finally {
      if (generation.current === epoch) setBusy(false);
    }
  }
  useEffect(() => {
    if (!current || busy || error || !nextBot(current)) return;
    const timer = setTimeout(() => void submit(current, "bot"), 470);
    return () => clearTimeout(timer);
  }, [busy, current, error]);
  return {
    room,
    busy,
    status: room ? "online" : "connecting",
    error,
    clearError: () => setError(""),
    send: (type, extra) => {
      if (current) void submit(current, type, extra);
    },
    claims: [],
    chat: [],
    chatUntil: 0,
    sendChat: () => false,
    decideClaim: () => {},
    review: null,
    requestReview: () => {},
    closeReview: () => {},
  };
}
