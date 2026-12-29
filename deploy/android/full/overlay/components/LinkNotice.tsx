import { ScanWindow } from "./ScanWindow.tsx";
import { Modal } from "./Modal.tsx";
import { table } from "../phone/table-link.ts";
import { useRef } from "react";
function Repair({
  roomId,
  away,
  onHome,
  close,
}: {
  roomId: string;
  away: NonNullable<ReturnType<typeof useRoom>["away"]>;
  onHome?: () => void;
  close: () => void;
}) {
  const [scan, set] = useState(false),
    [error, say] = useState(""),
    [leave, ask] = useState(false),
    [update, url] = useState("");
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const retry = () => {
    window.dispatchEvent(new Event("nomad-reconnect"));
    say("正在尝试连接原席位…");
  };
  const read = (text: string) => {
    const t = table()!,
      target = t.readAddress(text);
    if (!target?.room) return false;
    set(false);
    if (target.room !== roomId) {
      say("房间码不同，仍在连接原房");
      return true;
    }
    say("正在核对房间…");
    void t
      .reach(target.base, roomId, () => active.current)
      .then(() => {
        if (active.current) retry();
      })
      .catch((e) => {
        say(e.message);
        url(e.update || "");
      });
    return true;
  };
  return (
    <Modal
      className="dossier-window social-window"
      title={"恢复连接 · " + roomId}
      onClose={close}
    >
      <div className="social-body">
        <h3>
          {away.closed
            ? "房主已关房，请等房主重新开放"
            : "已断线 " +
              Math.max(0, Math.floor((Date.now() - away.since) / 1000)) +
              " 秒 · 已重试 " +
              Math.max(0, away.attempts - 1) +
              " 次"}
        </h3>
        <p>
          {away.kept
            ? "有 " +
              away.kept +
              " 步还没确认。接回后会核对局面，代打或进度变化可能导致补交失败。"
            : "没有待补交的操作。请确认仍与房主连接同一网络。"}
        </p>
        {error && <p role="status">{error}</p>}
        {update && (
          <button
            className="secondary-button"
            onClick={() => table()?.browse(update)}
          >
            从房主手机下载新版
          </button>
        )}
        {leave ? (
          <div className="social-ask">
            <p>
              离开后暂存操作暂停补交。回到原席位时如果局面已变，这些操作可能失效。
            </p>
            <button className="secondary-button" onClick={() => ask(false)}>
              继续等待
            </button>{" "}
            <button className="primary-button" onClick={onHome}>
              确认离开
            </button>
          </div>
        ) : (
          <div className="social-line">
            <button className="primary-button" onClick={retry}>
              立即重连
            </button>
            {table() && (
              <button className="secondary-button" onClick={() => set(true)}>
                重新扫码
              </button>
            )}
            {onHome && (
              <button
                className="secondary-button"
                onClick={() => (away.kept ? ask(true) : onHome())}
              >
                返回首页
              </button>
            )}
          </div>
        )}
      </div>
      {scan && <ScanWindow onRead={read} onClose={() => set(false)} />}
    </Modal>
  );
}
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { useRoom } from "../network.ts";

/** The window on top, since an open one covers all that is outside it. */
export function useTop(on: boolean) {
  const [top, setTop] = useState<Element>(document.body);
  useEffect(() => {
    if (!on) return;
    const find = () =>
      setTop(
        [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body,
      );
    find();
    const timer = setInterval(find, 250);
    return () => clearInterval(timer);
  }, [on]);
  return top;
}

/** What a broken line means for you right now, in one small strip. */
export function LinkNotice({
  net,
  mine,
  roomId,
  onHome,
}: {
  net: Pick<ReturnType<typeof useRoom>, "away" | "handedIn">;
  /** It is this seat's own turn. */
  mine: boolean;
  roomId: string;
  onHome?: () => void;
}) {
  const { away, handedIn } = net;
  const [repair, show] = useState(false);
  useEffect(() => {
    if (!away) show(false);
  }, [!!away]);
  const [back, setBack] = useState("");
  useEffect(() => {
    if (!handedIn) return;
    setBack(
      handedIn.steps === -1
        ? "托管已取消"
        : handedIn.steps
          ? `接回来了，刚才的 ${handedIn.steps} 步已经补交`
          : "接回来了",
    );
    const timer = setTimeout(() => setBack(""), 2600);
    return () => clearTimeout(timer);
  }, [handedIn]);
  const top = useTop(!!away || !!back);
  if (!away)
    return back
      ? createPortal(
          <p className="link-notice" data-back role="status">
            {back}
          </p>,
          top,
        )
      : null;
  if (repair)
    return (
      <Repair
        roomId={roomId}
        away={away}
        onHome={onHome}
        close={() => show(false)}
      />
    );
  const kept = away.kept ? `已记下 ${away.kept} 步，` : "";
  return createPortal(
    <p className="link-notice" role="status">
      <i aria-hidden="true" />
      <span>
        <strong>
          {away.closed ? "房主关了房间" : "和房主断开了，正在接回"}
        </strong>
        {away.closed
          ? "重新开房后会自动接上"
          : !mine
            ? "接上后自动继续，不用退出"
            : away.stuck
              ? `${kept}接上后自动补交，再继续`
              : `${kept}可以接着走，接上后补交`}
      </span>
      {(away.closed || Date.now() - away.since >= 15000) && (
        <button className="social-fix" onClick={() => show(true)}>
          恢复连接
        </button>
      )}
    </p>,
    top,
  );
}
