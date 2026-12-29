import {Receipts65} from "../phone/inbox65.tsx";
import { others } from "./Social.tsx";
import { Modal } from "./Modal.tsx";
import { useEffect, useState } from "react";
import type { RoomView } from "../network.ts";
import {
  closeTable,
  openTable,
  table,
  useHosting,
} from "../phone/table-link.ts";
import { QrCode } from "./QrCode.tsx";

/** A guest can bring others along: the address leads to the host's phone. */
export function GuestPanel({ room }: { room: RoomView }) {
  const base = table()?.awayOf(room.id)?.base ?? location.origin;
  const link = `${base}/room/${room.id}`;
  return (
    <section className="host-panel" aria-label="邀请朋友">
      <div className="host-code">
        <QrCode text={link} label={`进房二维码：${link}`} />
      </div>
      <div className="host-ways">
        <p>
          房间码 <strong>{room.id}</strong>
        </p>
        <ol>
          <li>朋友连上房主的 Wi-Fi 或热点</li>
          <li>用相机扫码，或在浏览器里打开下面的地址</li>
        </ol>
        <p className="host-address">
          <span>{link}</span>
        </p>
      </div>
    </section>
  );
}

/** How friends get into the room kept on this phone. */
export function HostPanel({ room }: { room: RoomView }) {
  const hosting = useHosting();
  const [guard, setGuard] = useState(false);
  const friends = others(room);
  const [pick, setPick] = useState(0);
  const [trusted, setTrusted] = useState(() => table()!.trusted());
  useEffect(() => {
    // Back from the system's own window about running in the background.
    const look = () => !document.hidden && setTrusted(table()!.trusted());
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, []);
  if (hosting.room !== room.id)
    return (
      <section className="host-panel host-closed" aria-label="开给朋友">
        <p>
          开房后，同一个 Wi-Fi
          里的朋友就能进来一起打。牌局在你的手机里运行，不经过外面的服务器。
        </p>
        <button
          type="button"
          className="primary-button"
          onClick={() => openTable(room.id)}
        >
          开给朋友
        </button>
      </section>
    );
  const address = hosting.addresses[pick % (hosting.addresses.length || 1)];
  const link =
    address && hosting.ready
      ? `http://${address}:${hosting.port}/room/${room.id}`+(room.access66==="private"&&room.code66?"?invite="+room.code66:"")
      : "";
  return (
    <section className="host-panel" aria-label="开给朋友">
      <div className="host-code">
        {link ? (
          <QrCode text={link} label={`进房二维码：${link}`} />
        ) : (
          <p role="status">
            {hosting.problem ||
              (hosting.ready
                ? "这台手机没连 Wi-Fi。连上，或者打开热点让朋友连进来"
                : "正在开房……")}
          </p>
        )}
      </div>
      <div className="host-ways">
        <p>
          房间码 <strong>{room.id}</strong>
          <span role="status">
            {hosting.guests ? `连着 ${hosting.guests} 位朋友` : "等朋友进来"}
          </span>
        </p>
        <ol className="how66">
          <li>{room.access66==="private"?"仅专属链接或二维码可加入，附近列表不可见":room.access66==="locked"?"已锁房，仅原席位可重新连接":"使用同一 Wi-Fi 或热点，朋友可扫码加入"}</li>
          <li>
            <b>装了 App：</b>首页点「和朋友玩」，会自动找到你
          </li>
          <li>
            <b>没装：</b>用相机扫码，在浏览器里玩
          </li>
        </ol>
        <Receipts65 room={room}/>
        {link && (
          <p className="host-address">
            <span>{link.split("?")[0].replace("http://", "")}{room.access66==="private"?" · 专属邀请":""}</span>
            {hosting.addresses.length > 1 && (
              <button
                type="button"
                className="subtle-button"
                onClick={() => setPick(pick + 1)}
              >
                连不上？换个地址
              </button>
            )}
          </p>
        )}
        {!trusted && (
          <p className="host-trust">
            <span>怕切出去时房间断开？</span>
            <button
              type="button"
              className="secondary-button"
              onClick={() => table()!.askTrust()}
            >
              允许后台运行
            </button>
          </p>
        )}
        <div className="host-actions">
          <button
            type="button"
            className="primary-button"
            disabled={!link}
            onClick={() =>
              table()!.share(
                `来《游城拓荒》，房间 ${room.id}。和我连同一个 Wi-Fi，再打开：${link}`,
              )
            }
          >
            发给朋友
          </button>
          <button
            type="button"
            className="subtle-button"
            onClick={() => (friends.length ? setGuard(true) : closeTable())}
          >
            关房
          </button>
          {guard && (
            <Modal
              title="确认关闭房间？"
              className="dossier-window social-window"
              onClose={() => setGuard(false)}
            >
              <div className="social-body">
                <h3>
                  {room.round ? "第 " + room.round + " 回合" : "准备大厅"} ·{" "}
                  {friends.length} 位朋友将断开
                </h3>
                {friends.map((s) => (
                  <div className="social-line" key={s.id}>
                    <b>{s.name}</b>在线
                  </div>
                ))}
                <p>进度保留，重新开放后朋友会自动接回。临时代打会停止。</p>
                <div className="social-line">
                  <button
                    className="secondary-button"
                    onClick={() => setGuard(false)}
                  >
                    继续游戏
                  </button>
                  <button
                    className="primary-button"
                    onClick={() => {
                      setGuard(false);
                      closeTable();
                    }}
                  >
                    确认关房
                  </button>
                </div>
              </div>
            </Modal>
          )}
        </div>
      </div>
    </section>
  );
}
