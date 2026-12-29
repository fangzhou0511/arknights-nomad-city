import type { RoomView } from "../network.ts";
import { useRef, useEffect, useState } from "react";
import { Modal } from "../components/Modal.tsx";
import { rankedScores } from "../../../../packages/rules/src/engine.ts";
import { entrepreneurPresentation } from "../entrepreneur.ts";
import { assetUrl } from "../resource-media.ts";
import { Backup68 } from "./Backup68.tsx";
type Info = {
  bundle?: any[];
  local?: any;
  built: number;
  time: string;
  diverged: boolean;
  canUpdate: boolean;
  id: string;
  had: boolean;
  names: string[];
  mode: string;
  round: number;
  finished: boolean;
  saves: number;
  steps: number;
};
const app = () => (window as any).nomadShell;
const api = () => (window as any).nomadRecord;
export function Incoming67({ go }: { go: (id: string) => void }) {
  const received = useRef<Blob | null>(null);
  const [confirm, ask] = useState(false),
    [message, say] = useState("");
  const [info, set] = useState<Info | null>(null),
    [file, hold] = useState<Blob | null>(null),
    [err, fail] = useState(""),
    [more, details] = useState(false),
    [busy, run] = useState(false);
  useEffect(() => {
    if (file || busy || err) return;
    const check = async (ev?: Event) => {
      const incoming = (ev as CustomEvent)?.detail as Blob | undefined;
      const source = incoming ? "file" : app()?.takeFile67?.();
      if (!source) {
        received.current = null;
        return;
      }
      run(true);
      try {
        if (incoming) {
          set(await api().inspect67(incoming));
          hold(incoming);
          return;
        }
        if (source === "!") throw Error("未能打开，文件需可读且不超过 30 MB");
        const data = atob(source),
          bytes = new Uint8Array(data.length);
        for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
        const blob = new Blob([bytes]);
        // 同一份系统文件可能通过分享和打开连续送达。只去掉紧跟上一份的重复队列项。
        if (!ev && received.current?.size === blob.size) {
          const old = new Uint8Array(await received.current.arrayBuffer());
          if (bytes.every((b, i) => old[i] === b)) {
            received.current = null;
            return;
          }
        }
        received.current = blob;
        set(await api().inspect67(blob));
        hold(blob);
      } catch (e) {
        fail((e as Error).message);
      } finally {
        run(false);
      }
    };
    void check();
    window.addEventListener("file67", check);
    return () => window.removeEventListener("file67", check);
  }, [file, busy, err]);
  function close() {
    if (!busy) {
      set(null);
      ask(false);
      say("");
      hold(null);
      fail("");
      details(false);
    }
  }
  if (info?.bundle) return <Backup68 bundle={info.bundle} close={close} />;
  async function submit(choice: string) {
    if (choice === "update" && !confirm) {
      ask(true);
      return;
    }
    run(true);
    try {
      const result = await api().load(file, choice);
      set({ ...info!, id: result.id, had: true, local: null });
      say(
        result.backup
          ? "已更新 · 原进度保护副本 " + result.backup
          : result.had
            ? "已保留本机"
            : "已导入 " + result.id,
      );
      window.dispatchEvent(new Event("refresh68"));
      fail("");
    } catch (e: any) {
      fail(e.message);
    } finally {
      run(false);
    }
  }
  if (!info && !err && !busy) return null;
  return (
    <Modal
      title={
        info?.local
          ? "对比同局进度"
          : info
            ? "收到一份对局记录"
            : "打开对局文件"
      }
      className="dossier-window social-window compact64"
      paged={false}
      onClose={close}
    >
      <div className="social-body">
        {info && (
          <>
            <b>
              {info.mode} · 第 {info.round} 回合 · {info.names.length} 人
            </b>
            {info.local ? (
              <>
                <div className="changes68">
                  {[info.local, info].map((d, i) => (
                    <span key={i}>
                      <b>
                        {i ? "收到文件" : "本机进度"} · 第 {d.round} 回合
                      </b>
                      <br />
                      {d.built} 设施 · {d.saves} 存档 · {d.steps} 步<br />
                      {new Date(d.time).toLocaleString()}
                    </span>
                  ))}
                </div>
                <small>
                  {info.diverged
                    ? "两边进度已分歧"
                    : info.steps < info.local.steps
                      ? "文件进度较早"
                      : info.steps === info.local.steps
                        ? "对局步骤一致"
                        : "文件包含后续进度"}{" "}
                  ·{" "}
                  {info.canUpdate
                    ? "更新时自动另存本机原进度"
                    : "当前局受保护，只能另存"}
                </small>
                <div className="row66">
                  <button disabled={busy} onClick={close}>
                    保留本机
                  </button>
                  <button disabled={busy} onClick={() => submit("copy")}>
                    另存新局
                  </button>
                  {info.canUpdate && (
                    <button
                      disabled={busy}
                      className="primary-button"
                      onClick={() => submit("update")}
                    >
                      {confirm ? "确认保护并更新" : "更新进度"}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p>{message || "核对后再导入，原有对局将保留。"}</p>
            )}
            {more && (
              <p>
                {info.id} · {info.finished ? "已结算" : "进行中"} · {info.saves}{" "}
                个存档 · {info.steps} 条记录
                <br />
                {info.names.join("、")}
              </p>
            )}
          </>
        )}
        {err && <p role="alert">{err}</p>}
        {busy && <p>正在读取…</p>}
        <div className="row66">
          <button disabled={busy} onClick={close}>
            取消
          </button>
          {info && (
            <>
              <button onClick={() => details(!more)}>
                {more ? "收起详情" : "查看详情"}
              </button>
              <button
                disabled={busy}
                onClick={async () => {
                  if (info.had) {
                    close();
                    go(info.id);
                    return;
                  }
                  await submit("keep");
                }}
              >
                {info.had ? "打开已有对局" : "导入对局"}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
async function poster(room: any, hidden: boolean) {
  const game = room.game,
    lines = rankedScores(game);
  const c = document.createElement("canvas"),
    h = 416 + lines.length * 231;
  c.width = 1080;
  c.height = h;
  const ctx = c.getContext("2d")!;
  const rect = (x: number, y: number, w: number, h: number, col: string) => {
    ctx.fillStyle = col;
    ctx.fillRect(x, y, w, h);
  };
  const ink = "#273237",
    gold = "#dfb668",
    paper = "#f1e8d4",
    dim = "#7c705f";
  const put = (
    v: string | number,
    x: number,
    y: number,
    size: number,
    col: string,
    w = 950,
    bold = false,
  ) => {
    ctx.font = (bold ? "bold " : "") + size + "px sans-serif";
    ctx.fillStyle = col;
    ctx.fillText(String(v), x, y, w);
  };
  rect(0, 0, 1080, h, ink);
  for (let i = 0; i < 20; i++) {
    const x = i * 58,
      y = 90 + ((i * 49) % 126);
    rect(x, y, 51, 268 - y, "#324043");
    rect(x + 10, y - 12, 8, 15, "#324043");
  }
  rect(60, 57, 12, 113, gold);
  put("游城拓荒    /    终局战报", 98, 91, 36, gold);
  put("拓荒纪要", 94, 174, 74, "#fff1d5", 600, true);
  put(String(game.round).padStart(2, "0"), 811, 151, 95, gold, 128, true);
  put("回合", 945, 150, 33, paper);
  put(
    (room.expert
      ? "感染者 · 企业家"
      : room.oripathy
        ? "感染者"
        : room.expansion
          ? "企业扩展"
          : "基础版") +
      "   /   " +
      lines.length +
      " 位企业家",
    98,
    239,
    31,
    paper,
  );
  rect(0, 277, 1080, 5, gold);
  for (const [i, line] of lines.entries()) {
    const p = game.players.find((v: any) => v.id === line.playerId);
    const art = entrepreneurPresentation(p);
    const y = 313 + i * 231;
    rect(44, y, 992, 213, i ? "#ebe4d5" : "#fff0ce");
    rect(44, y, 10, 213, i ? "#8d988f" : gold);
    rect(68, y + 18, 142, 177, ink);
    try {
      const img = new Image();
      img.src = assetUrl(art.avatar);
      await img.decode();
      const scale = Math.max(142 / img.width, 177 / img.height);
      ctx.save();
      ctx.beginPath();
      ctx.rect(68, y + 18, 142, 177);
      ctx.clip();
      ctx.drawImage(
        img,
        68 + (142 - img.width * scale) / 2,
        y + 18,
        img.width * scale,
        img.height * scale,
      );
      ctx.restore();
    } catch {
      put("◇", 110, y + 133, 68, paper);
    }
    rect(68, y + 18, 64, 49, i ? "#475452" : "#9d502e");
    put("#" + line.rank, 75, y + 54, 32, "white", 50, true);
    put(
      hidden ? "玩家 " + (p.seat + 1) : p.name,
      243,
      y + 69,
      46,
      ink,
      498,
      true,
    );
    put(
      art.name + "   /   " + Object.keys(p.built ?? {}).length + " 座设施",
      243,
      y + 116,
      29,
      dim,
      570,
    );
    put(line.total, 815, y + 95, 76, "#964722", 137, true);
    put("分", 966, y + 94, 31, ink);
    rect(243, y + 138, 753, 2, "#cdbc9e");
    const total = (values: object) =>
      Object.values(values).reduce((a: number, b) => a + Number(b || 0), 0);
    put(
      "对局  " +
        line.ongoing +
        "       区域  " +
        total(line.regions) +
        "       资源  " +
        total(line.resources) +
        "       金券  " +
        p.wallet.cash,
      243,
      y + 185,
      30,
      ink,
      740,
    );
  }
  put("NOMAD CITY     /     FINAL REPORT", 55, h - 42, 24, gold);
  put(hidden ? "昵称已隐藏" : "游城拓荒", 833, h - 42, 24, paper);
  return c.toDataURL("image/png");
}
export function Report67({ id, live }: { id: string; live?: RoomView }) {
  const [hidden, hide] = useState(false),
    [img, picture] = useState(""),
    [msg, tell] = useState("");
  useEffect(() => {
    let current = true;
    picture("");
    tell("");
    (live?.game?.phase === "finished"
      ? Promise.resolve(live)
      : api().finished67(id)
    )
      .then((r: any) => poster(r, hidden))
      .then(
        (url: string) => {
          if (current) picture(url);
        },
        (e: Error) => {
          if (current) tell(e.message);
        },
      );
    return () => {
      current = false;
    };
  }, [id, hidden]);
  function send(share: boolean) {
    const name = "游城拓荒-战报-" + Date.now() + ".png",
      data = img.split(",")[1];
    const error = share
      ? app().shareFile(name, data)
      : app().saveFile(name, data);
    tell(error || (share ? "已打开系统分享" : "已保存到 下载/游城拓荒V71"));
  }
  return (
    <div className="report67">
      <div>
        {img ? <img src={img} alt="终局战报预览" /> : !msg && "正在生成…"}
      </div>
      <section>
        <label>
          <input
            type="checkbox"
            checked={hidden}
            onChange={(e) => {
              picture("");
              hide(e.target.checked);
            }}
          />{" "}
          隐藏昵称
        </label>
        <button
          className="primary-button"
          disabled={!img}
          onClick={() => send(true)}
        >
          分享长图
        </button>
        <button
          className="secondary-button"
          disabled={!img}
          onClick={() => send(false)}
        >
          保存图片
        </button>
        <small>{msg}</small>
      </section>
    </div>
  );
}
