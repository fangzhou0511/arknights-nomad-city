import { useEffect, useRef, useState } from "react";
import { readCredential, type RoomView, type useRoom } from "../network.ts";
import { Modal } from "../components/Modal.tsx";
import { table } from "./table-link.ts";
import {
  ruleDifferences,
  rulesFor,
  TIES,
  TIE_BREAKS,
  RULE_NUMBERS,
  ownMaps,
} from "../../../../packages/rules/src/scenario.ts";
import { FAN_CARDS } from "../../../../packages/shared/fan-cards.ts";
import "./v68.css";
type Net = ReturnType<typeof useRoom>;
export function Send68({ r }: { r: RoomView }) {
  const [key, set] = useState(""),
    [msg, say] = useState("");
  useEffect(() => {
    if (!key) return;
    const t = setTimeout(() => {
      set("");
      say("已过期，请重新授权");
    }, 60000);
    return () => clearTimeout(t);
  }, [key]);
  if (!r.flow68 || table() || r.me === r.hostId || !r.me || r.ended)
    return null;
  async function issue(cancel = false) {
    set("");
    say("");
    try {
      const res = await fetch("/api/rooms/" + r.id + "/join", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: "Bearer " + readCredential(r.id),
        },
        body: JSON.stringify({
          name: "转入",
          ...(cancel ? { cancelMove68: true } : { issue68: true }),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      set(data.ticket68 || "");
      if (cancel) say("已撤销授权");
    } catch (e: any) {
      say(e.message);
    }
  }
  return (
    <div className="row66">
      {key ? (
        <>
          <a
            className="primary-button"
            href={
              "nomadcity105://join?at=" +
              encodeURIComponent(location.host) +
              "&room=" +
              r.id +
              "&move=" +
              key
            }
          >
            打开 App 继续
          </a>
          <small>60 秒内有效 · 确认后本页退出</small>
          <button onClick={() => issue(true)}>撤销授权</button>
        </>
      ) : (
        <button onClick={() => issue()}>授权转到 App</button>
      )}
      {msg}
    </div>
  );
}
export type Move68 = { base: string; room: string; key: string };
export function Receive68({
  to,
  take,
  close,
}: {
  to: Move68;
  take: (id: string, token: string) => void;
  close: () => void;
}) {
  const [busy, set] = useState(false),
    [err, say] = useState("");
  async function move() {
    set(true);
    try {
      if (readCredential(to.room))
        throw Error("本机已有该房间席位，已保留原席位");
      if (table()?.get()?.room) throw Error("请先关闭本机正在主持的房间");
      await table()!.reach(to.base, to.room);
      const res = await fetch("/api/rooms/" + to.room + "/join", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "转入", move68: to.key }),
      });
      const data = await res.json();
      if (!res.ok || !data.token || data.room?.id !== to.room)
        throw Error(data.error || "转入失败");
      take(to.room, data.token);
      close();
    } catch (e: any) {
      say(e.message);
      set(false);
    }
  }
  return (
    <Modal
      title="转到 App 继续"
      className="dossier-window social-window compact64"
      paged={false}
      onClose={() => !busy && close()}
    >
      <div className="social-body">
        <b>
          {to.room} · {to.base}
        </b>
        <p>确认后浏览器里的原席位将退出。只接受你本人刚发起的授权。</p>
        {err}
        <div className="row66">
          <button disabled={busy} onClick={close}>
            取消
          </button>
          <button className="primary-button" disabled={busy} onClick={move}>
            {busy ? "正在转入…" : "确认转入"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
export function Auto68({ net }: { net: Net }) {
  const r = net.room!,
    min = Math.max(2, r.seats.length),
    counts = r.targetPlayers
      ? [r.targetPlayers]
      : Array.from(
          { length: Math.max(0, (r.capacity66 || 4) - min + 1) },
          (_, i) => min + i,
        );
  return (
    <div className="row66">
      <label>
        <input
          type="checkbox"
          disabled={net.busy}
          checked={!!r.auto68}
          onChange={(e) =>
            net.send("room66", {
              op: "auto",
              count: e.target.checked ? counts[0] : 0,
            })
          }
        />{" "}
        全员准备自动开始
      </label>
      {!!r.auto68 && (
        <select
          value={r.auto68}
          disabled={net.busy}
          onChange={(e) =>
            net.send("room66", { op: "auto", count: Number(e.target.value) })
          }
        >
          {counts.map((n) => (
            <option key={n} value={n}>
              满 {n} 人
            </option>
          ))}
        </select>
      )}
      <small>倒数 3 秒</small>
    </div>
  );
}
export function Countdown68({ net }: { net: Net }) {
  const ref = useRef(net);
  ref.current = net;
  const r = net.room,
    [num, set] = useState(3);
  const ready =
    !!r?.auto68 &&
    !r.game &&
    net.status === "online" &&
    r.auto68 === r.seats.length &&
    r.seats.every((s) => s.ready && (s.connected || s.bot));
  useEffect(() => {
    if (!ready || !r) return;
    set(3);
    const start = Date.now(),
      id = setInterval(() => {
        const n = Math.ceil((start + 3000 - Date.now()) / 1000);
        set(Math.max(n, 0));
        if (n <= 0 && !ref.current.busy) {
          clearInterval(id);
          if (r.hostId === r.me && r.revision === ref.current.room?.revision)
            ref.current.send("start", { auto68: true });
        }
      }, 100);
    return () => clearInterval(id);
  }, [ready, r?.id, r?.revision]);
  return ready && r ? (
    <div className="count68">
      全员已准备 · {num} 秒后开始{" "}
      <button
        disabled={net.busy}
        onClick={() =>
          r.hostId === r.me
            ? net.send("room66", { op: "auto", count: 0 })
            : net.send("ready", { ready: false })
        }
      >
        {r.hostId === r.me ? "取消自动开始" : "取消准备"}
      </button>
    </div>
  ) : null;
}
export function Diff68({ net, close }: { net: Net; close: () => void }) {
  const r = net.room!,
    [full, set] = useState(false),
    rules = r.scenario?.rules,
    all = rulesFor(rules, r.targetPlayers || Math.max(2, r.seats.length));
  const diffs = ruleDifferences(rules, r.targetPlayers);
  return (
    <Modal
      title="房主修改了玩法"
      onClose={close}
      paged={false}
      className="dossier-window social-window compact64"
    >
      <div className="social-body">
        <div className="row66">
          <b>
            {r.scenario?.name || "默认规则"} ·{" "}
            {r.expert
              ? "感染者 · 企业家"
              : r.oripathy
                ? "感染者"
                : r.expansion
                  ? "企业扩展"
                  : "基础版"}
          </b>
          <button onClick={() => set(!full)}>
            {full ? "只看变更" : "查看完整规则"}
          </button>
          <button
            className="primary-button"
            disabled={net.busy}
            onClick={() => {
              net.send("ready", { ready: true });
              close();
            }}
          >
            确认并准备
          </button>
        </div>
        <div className="changes68">
          {(r.diff68?.length ? r.diff68 : ["玩法已重新应用，请确认准备"]).map(
            (line, i) => (
              <b key={i}>{line}</b>
            ),
          )}
        </div>
        {full && (
          <>
            <div className="changes68">
              {Object.entries(RULE_NUMBERS).map(([k, d]) => (
                <span key={k}>
                  {d.label}　{(all as any)[k]}
                  {d.unit}
                </span>
              ))}
              <span>抉择回合　{all.dilemmas.join(" / ")}</span>
              <span>城市样式　{all.patterns.join(" / ")}</span>
              <span>起始金券　{all.funds.join(" / ")}</span>
              <span>红区开放　第 {all.redZone} 回合</span>
              <span>区域平手　{TIES[all.ties]}</span>
              <span>
                终局同分　{all.tieBreak.map((t) => TIE_BREAKS[t]).join("、")}
              </span>
              <span>待定裁决　{r.pendingRulings ? "开启" : "关闭"}</span>
              {diffs
                .filter(
                  (d) =>
                    !Object.values(RULE_NUMBERS).some(
                      (n) => n.label === d.label,
                    ),
                )
                .map((d, i) => (
                  <span key={i}>
                    {d.label}　{d.to}
                  </span>
                ))}
            </div>
            <p>
              地图 ·{" "}
              {ownMaps(r.fanCards)
                ?.map((m) => m.name)
                .join("、") || "标准地图"}
              　同人卡 ·{" "}
              {r.fanCards
                ?.map((id) => FAN_CARDS.find((c) => c.id === id)?.name || id)
                .join("、") || "无"}
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
export function Suggest68({
  net,
  accept,
  preview,
}: {
  net: Net;
  accept: (s: any) => void;
  preview: (s: any) => void;
}) {
  const r = net.room!,
    a = r.ask68,
    s = r.saves?.find((s) => s.id === a?.save),
    [now, time] = useState(Date.now());
  useEffect(() => {
    if (a) {
      const t = setInterval(() => time(Date.now()), 1000);
      return () => clearInterval(t);
    }
  }, [a?.until]);
  if (!s || !a || a.until <= now || r.vote || a.created !== s.createdAt)
    return null;
  return (
    <Modal
      title={a.name + " 建议读档"}
      className="dossier-window social-window compact64"
      paged={false}
      onClose={() => net.send("suggest68", { until: a.until })}
    >
      <div className="social-body">
        <b>
          第 {s.round} 回合 · {new Date(s.createdAt).toLocaleString()}
        </b>
        <small>
          仅向房主建议 · {Math.ceil((a.until - now) / 1000)} 秒后失效
        </small>
        <div className="row66">
          <button
            disabled={net.busy}
            onClick={() => net.send("suggest68", { until: a.until })}
          >
            拒绝建议
          </button>
          <button disabled={net.busy} onClick={() => preview(s)}>
            预览存档
          </button>
          <button
            className="primary-button"
            disabled={net.busy}
            onClick={() => accept(s)}
          >
            发起读档投票
          </button>
        </div>
      </div>
    </Modal>
  );
}
