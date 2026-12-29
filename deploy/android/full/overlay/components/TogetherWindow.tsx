import {Hosts,Fill68} from "./Favourites64.tsx";
import { useEffect, useRef, useState } from "react";
import { table, type NearTable } from "../phone/table-link.ts";
import { Alerts, RecentList, JoinPreview, forget } from "./Social.tsx";
import { readCredential, type RoomView } from "../network.ts";
import { Modal } from "./Modal.tsx";
import { PHASES } from "./MyGames.tsx";
import { ScanWindow } from "./ScanWindow.tsx";

type Trouble = { text: string; update?: string };
export type FriendsMode = {
  expansion: boolean;
  oripathy: boolean;
  expert: boolean;
};
const MODES: { name: string; mode: FriendsMode }[] = [
  {
    name: "基础版",
    mode: { expansion: false, oripathy: false, expert: false },
  },
  {
    name: "企业扩展",
    mode: { expansion: true, oripathy: false, expert: false },
  },
  { name: "感染者", mode: { expansion: true, oripathy: true, expert: false } },
  {
    name: "感染者 · 企业家",
    mode: { expansion: true, oripathy: true, expert: true },
  },
];
const same = (a: FriendsMode, b: FriendsMode) =>
  a.oripathy === b.oripathy &&
  (a.oripathy ? a.expert === b.expert : a.expansion === b.expansion);

/** Playing with friends: open a table here, or join one opened elsewhere. */
export function TogetherWindow({
  name,
  onName,
  mode,
  fanCount,
  onMode,
  invitation,
  onResumeTable,
  onOpen,
  onJoin,
  onClose,
}: {
  name: string;
  onName: (name: string) => void;
  mode: FriendsMode;
  fanCount: number;
  onMode: (mode: FriendsMode) => void;
  /** An address handed over by the browser's 「用 App 打开」. */
  invitation?: string;
  onResumeTable: (id: string, panel?: boolean) => void;
  onOpen: () => Promise<string | null>;
  onJoin: (room: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"join" | "open" | "recent" | "alerts" | "hosts">("join");
  const [near, setNear] = useState<NearTable[]>([]);
  const [searched, setSearched] = useState(false);
  const [address, setAddress] = useState(invitation?.startsWith("badphoto:")?"":invitation?.replace(/^photo:/,"") ?? "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState("");
  const [trouble, setTrouble] = useState<Trouble | null>(invitation?.startsWith("badphoto:")?{text:invitation.slice(9)+"，可点扫码按钮重新选择"}:null);
  const [scanning, setScanning] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (tab !== "join") return;
    let active = true;
    let timer = 0;
    const look = () =>
      void table()!
        .look((list) => active && setNear(list))
        .then((list) => {
          if (!active) return;
          setNear(list);
          setSearched(true);
          timer = window.setTimeout(look, 1500);
        });
    look();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [tab]);
  const named = () => {
    if (name.trim()) return true;
    setTrouble({ text: "先给自己起个名字" });
    field.current?.focus();
    return false;
  };
  const [preview, show] = useState<{ r: RoomView; base: string } | null>(null);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const cancel = () => {
    generation.current++;
    show(null);
    setBusy("");
  };
  const join = async (base: string, room: string, who: string) => {
    if (busy || (!readCredential(room) && !named())) return;
    const id = ++generation.current;
    setBusy(who);
    setTrouble(null);
    try {
      const t = table()!;
      if (who === "find") {
        const found = (await t.look()).find((x) => x.card.room === room);
        if (id !== generation.current) return;
        base = found?.base || base;
        if (!base) throw Error("未找到原房，请让房主重新开放");
      }
      if (who !== "confirm") {
        const data = await t.probe(base, room);
        if (generation.current !== id) return;
        if (data.room.ended || data.room.phase === "finished")
          forget(data.room.id);
        show({ r: data.room, base });
        return;
      }
      const checked = await t.reach(
        base,
        room,
        () => generation.current === id,
        preview?.r.hostId,
      );
      if (id !== generation.current) return;
      show(null);
      const problem = await onJoin(checked);
      if (problem) setTrouble({ text: problem });
    } catch (error) {
      if (id !== generation.current) return;
      show(null);
      if(who==="fav" && (error as Error).message.includes("电脑版")){setAddress(base);setCode("");setTab("join")}
      setTrouble({
        text: (error as Error).message,
        update: (error as { update?: string }).update,
      });
    } finally {
      if (id === generation.current) setBusy("");
    }
  };
  const typed = table()!.readAddress(address);
  useEffect(()=>{if(invitation?.startsWith("photo:")&&typed?.room&&name.trim())void join(typed.base,typed.room,"typed")},[invitation]);
  /** A scanned invitation fills the address too, should it not get through. */
  const scanned = (text: string) => {
    const found = table()!.readAddress(text);
    if (!found?.room) return false;
    setAddress(text);
    setScanning(false);
    void join(found.base, found.room, "typed");
    return true;
  };
  return (
    <Modal
      title="和朋友玩"
      className="dossier-window together-window"
      onClose={() => {
        if (busy !== "confirm" && busy !== "open") {
          cancel();
          onClose();
        }
      }}
    >
      <div className="together">
        <div className="together-top">
          <div className="library-tabs" role="tablist" aria-label="和朋友玩">
            {(["join", "open", "recent", "alerts","hosts"] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                disabled={busy === "confirm" || busy === "open"}
                onClick={() => {
                  cancel();
                  setTab(key);
                  setTrouble(null);
                }}
              >
                {
                  {
                    join: "加入",
                    open: "开房",
                    recent: "最近联机",
                    alerts: "提醒",hosts:"常用房主",
                  }[key]
                }
              </button>
            ))}
          </div>
          <label className="together-name">
            我的名字
            <input
              ref={field}
              value={name}
              maxLength={20}
              placeholder="起个名字"
              autoComplete="nickname"
              onChange={(e) => onName(e.target.value)}
            />
          </label>
        </div>
        {tab==="join"&&<button className="secondary-button inbox-entry65" onClick={()=>window.dispatchEvent(new Event("inbox65"))}>邀请收件箱</button>}
        {tab==="hosts"?<Hosts busy={!!busy} go={(base,room)=>void join(base,room,"fav")} fill={base=>{setAddress(base);setCode("");setTab("join");setTrouble(null)}}/>:tab === "alerts" ? (
          <Alerts />
        ) : tab === "recent" ? (
          <RecentList
            key={preview?.r.id || "list"}
            busy={!!busy}
            join={join}
            resume={onResumeTable}
          />
        ) : tab === "join" ? (
          <div className="together-join">
            <section aria-label="附近的房间">
              <h3>
                附近的房间 <small role="status">正在找……</small>
              </h3>
              {near.length ? (
                <ul>
                  {near.map(({ base, card }) => {
                    const full =
                      card.phase === "lobby" && card.seats >= card.most;
                    return (
                      <li key={card.room}>
                        <div>
                          <strong>{card.host || "朋友"} 的房间</strong>
                          <small>
                            {card.room} ·{" "}
                            {card.phase === "lobby"
                              ? `${card.seats}/${card.most} 人${full ? "，可核对席位" : ""}`
                              : `第 ${card.round} 回合 · ${PHASES[card.phase] ?? "进行中"}`}
                          </small>
                        </div>
                        <button
                          type="button"
                          className="primary-button"
                          disabled={
                            !!busy
                          }
                          onClick={() => void join(base, card.room, card.room)}
                        >
                          {busy === card.room
                            ? "正在进……"
                            : card.phase === "lobby"
                              ? "加入"
                              : readCredential(card.room)
                                ? "回到席位"
                                : "查看房间"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="together-empty">
                  {searched
                    ? "还没找到。确认你和房主连着同一个 Wi-Fi，或者连着房主的热点，房主已经点了「开房」"
                    : "正在同一个 Wi-Fi 里找……"}
                </p>
              )}
            </section>
            <form
              aria-label="填地址加入"
              onSubmit={(e) => {
                e.preventDefault();
                if (!typed)
                  return setTrouble({
                    text: "地址看不懂。像 192.168.1.5:18105 这样，或者粘贴整条链接",
                  });
                void join(typed.base, typed.room || code, "typed");
              }}
            >
              <h3>
                填地址 <small>找不到时用，电脑版的房间也行</small>
              </h3>
              <div>
                <input
                  value={address}
                  placeholder="房主别名、地址或邀请链接"
                  aria-label="房主的地址"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  inputMode="text"
                  enterKeyHint="go"
                  onChange={(e) => setAddress(e.target.value)}
                />
                <button
                  type="button"
                  className="secondary-button together-scan"
                  aria-label="扫二维码加入"
                  disabled={!!busy}
                  onClick={() => {
                    setTrouble(null);
                    setScanning(true);
                  }}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M2 12h20" />
                  </svg>
                </button>
              </div>
              <Fill68 value={address} fill={base=>{setAddress(base);setCode("")}}/><div>
                <input
                  value={typed?.room || code}
                  readOnly={!!typed?.room}
                  placeholder="房间码（电脑版要填）"
                  aria-label="房间码"
                  maxLength={6}
                  autoComplete="off"
                  onChange={(e) =>
                    setCode(
                      e.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase(),
                    )
                  }
                />
                <button
                  type="submit"
                  className="secondary-button"
                  disabled={!!busy || !address.trim()}
                >
                  {busy === "typed" ? "正在进……" : "加入"}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="together-open">
            <fieldset>
              <legend>玩法</legend>
              {MODES.map((one) => (
                <button
                  key={one.name}
                  type="button"
                  aria-pressed={same(one.mode, mode)}
                  onClick={() => onMode(one.mode)}
                >
                  {one.name}
                </button>
              ))}
            </fieldset>
            <p>
              {fanCount ? `带上选好的 ${fanCount} 张同人卡。` : ""}
              房间开在你的手机里，2–4 人，空位可以放人机。
              {
                "你切出去时房间会尽量撑住；就算被系统停掉，重新打开游戏，大家也会自动接回来。"
              }
            </p>
            <button
              type="button"
              className="primary-button"
              disabled={!!busy}
              onClick={() => {
                if (!named()) return;
                setBusy("open");
                setTrouble(null);
                void onOpen().then((problem) => {
                  setBusy("");
                  if (problem) setTrouble({ text: problem });
                });
              }}
            >
              {busy === "open" ? "正在开房……" : "开房"}
            </button>
          </div>
        )}
        {trouble && (
          <p className="together-trouble" role="alert">
            {trouble.text}
            {trouble.update && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => table()!.browse(trouble.update!)}
              >
                从房主手机下载新版
              </button>
            )}
          </p>
        )}
      </div>
      {preview && (
        <JoinPreview
          {...preview}
          busy={!!busy}
          back={() => {
            if (!busy) cancel();
          }}
          go={() => void join(preview.base, preview.r.id, "confirm")}
        />
      )}
      {scanning && (
        <ScanWindow onRead={scanned} onClose={() => setScanning(false)} />
      )}
    </Modal>
  );
}
