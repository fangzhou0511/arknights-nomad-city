import {SaveHost} from "./Favourites64.tsx";
import { createPortal } from "react-dom";
import { useTop } from "./LinkNotice.tsx";
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import { useState, useRef, useEffect } from "react";
import { readCredential, type RoomView, type useRoom } from "../network.ts";
import {
  takeResumePanel,
  table,
  useHosting,
  isFar,
  isGuest,
} from "../phone/table-link.ts";
import { PHASES } from "./MyGames.tsx";
import {Send68} from "../phone/Flow68.tsx";import { Modal } from "./Modal.tsx";
import "../phone/social.css";
type Net = ReturnType<typeof useRoom>;
type Recent = {
  id: string;
  host: string;
  round: number;
  own: boolean;
  me: string;
  hostId: string;
  note?: string;
  pinned?: boolean;
};
const key = "nomad:recent-tables";
export function recent(): Recent[] {
  try {
    const a = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(a)
      ? a.filter((v) => v && /^[A-Z0-9]{6}$/.test(v.id) && readCredential(v.id))
      : [];
  } catch {
    return [];
  }
}
function save(a: Recent[]) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify(
        a
          .slice()
          .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
          .slice(0, 6),
      ),
    );
  } catch {}
}
export function forget(id: string) {
  save(recent().filter((x) => x.id !== id));
}
export const others = (room: RoomView) =>
  room.seats.filter(
    (s) => !s.bot && s.id !== room.me && s.connected && !s.offlineSince,
  );
const labels = [
  "轮到行动",
  "需要选择",
  "全员就绪",
  "认领席位",
  "读档或结束投票",
];
function prefs() {
  try {
    return labels.map(
      (_, i) => localStorage.getItem("nomad:alert:" + i) === "1",
    );
  } catch {
    return labels.map(() => false);
  }
}
function Tap66({id,send}:{id:string;send:(id:string)=>void}){
 const [at,set]=useState(0);
 return <button className="secondary-button" disabled={at>Date.now()} onClick={()=>{send(id);set(Date.now()+30000)}}>{at>Date.now()?"已提醒":"提醒"}</button>
}
function Alerts() {
  const [enabled, set] = useState(prefs);
  if (!table()) return null;
  return (
    <div className="social-prefs">
      <b>后台提醒</b>
      {labels.map((x, i) => (
        <button
          key={i}
          aria-pressed={enabled[i]}
          onClick={() => {
            const next = enabled.slice();
            next[i] = !next[i];
            localStorage.setItem("nomad:alert:" + i, next[i] ? "1" : "0");
            set(next);
            if (next[i]) table()?.askNote();
            window.dispatchEvent(new Event("nomad-prefs"));
          }}
        >
          {enabled[i] ? "✓ " : ""}
          {x}
        </button>
      ))}
      <small>需允许系统通知并保持连接</small>
    </div>
  );
}
export function useSocial(net: Net, code: string) {
  const r = net.room,
    h = useHosting(),
    g = r?.game;
  const live =
    !!r &&
    r.id === code &&
    !!table() &&
    (h.room === r.id || isFar(r.id)) &&
    !r.ended &&
    r.phase !== "finished";
  const ok = live && net.status === "online" && !net.away;
  useEffect(() => {
    if (!r || r.id !== code || !table()) return;
    if (r.ended || r.phase === "finished") {
      forget(r.id);
      return;
    }
    if (!ok || !r.me) return;
    const item = {
      id: r.id,
      host: r.seats.find((s) => s.id === r.hostId)?.name || "朋友",
      own: !isFar(r.id),
      round: r.round || 0,
      me: r.me,
      hostId: r.hostId,
    };
    const list = recent(),
      prev = list.find(
        (x) => x.id === item.id && x.me === item.me && x.hostId === item.hostId,
      );
    save([
      { ...item, pinned: prev?.pinned, note: prev?.note },
      ...list.filter((x) => x.id !== item.id),
    ]);
  }, [r?.id, r?.round, r?.me, r?.ended, r?.phase, ok]);
  useEffect(() => {
    const bridge = table();
    if (!bridge) return;
    const update = () =>
      bridge.liveGuest(!!live && !!r && isFar(r.id) && prefs().some(Boolean));
    update();
    window.addEventListener("nomad-prefs", update);
    return () => {
      window.removeEventListener("nomad-prefs", update);
      bridge.liveGuest(false);
    };
  }, [live, r?.id]);
  const last = useRef("");
  useEffect(() => {
    const bridge = table();
    if (!bridge) return;
    function change() {
      if (!bridge) return;
      let id = "",
        text = "";
      if (ok && r && r.me && document.hidden) {
        const en = prefs(),
          v = r.vote,
          a = net.claims[0];
        if (en[3] && a) {
          id = a.requestId;
          text = "有人申请认领离线席位";
        } else if (
          en[4] &&
          v &&
          v.voters.includes(r.me) &&
          !v.approved.includes(r.me) &&
          v.expires > Date.now()
        ) {
          id = v.id;
          text = v.kind === "load" ? "请确认读档投票" : "请确认结束投票";
        } else if (
          en[2] &&
          !g &&
          r.me === r.hostId &&
          r.seats.length >= (r.targetPlayers || 2) &&
          r.seats.every((s) => s.ready && s.connected && !s.offlineSince)
        ) {
          id = "ready";
          text = "全员已就绪，可以开始游戏";
        } else if (
          g &&
          g.actions.length &&
          !net.busy &&
          !r.seats.some((s) => s.id === r.me && s.managed === "auto")
        ) {
          if (
            en[1] &&
            (g.decision?.playerId === r.me || g.parallel?.choiceToken)
          ) {
            id = "decision" + (g.parallel?.choiceToken || r.revision);
            text = "有一项选择等你处理";
          } else if (
            en[0] &&
            !g.parallel &&
            !g.decision &&
            g.phase === "actions" &&
            g.players[g.active]?.id === r.me
          ) {
            id = "turn" + g.round;
            text = "第 " + g.round + " 回合，轮到你行动";
          }
        }
      }
      const next = id ? r?.id + ":" + id : "";
      if (last.current !== next) {
        last.current = next;
        bridge.alertGame(text);
      }
    }
    change();
    document.addEventListener("visibilitychange", change);
    window.addEventListener("nomad-prefs", change);
    return () => {
      document.removeEventListener("visibilitychange", change);
      window.removeEventListener("nomad-prefs", change);
    };
  }, [ok, r, net.claims, net.busy]);
}
function status(r: RoomView, id: string) {
  const g = r.game,
    p = g?.parallel;
  if (!g) return r.seats.find((s) => s.id === id)?.ready ? "已准备" : "未准备";
  if (r.ended || g.phase === "finished") return "已结束";
  if (p?.participants.includes(id))
    return p.ready.includes(id)
      ? "已提交"
      : p.kind === "harvest"
        ? "正在采集"
        : "正在选择";
  if (g.decision) return g.decision.playerId === id ? "正在选择" : "等待";
  return g.phase === "actions" && g.players[g.active]?.id === id
    ? "正在行动"
    : "等待";
}
function Summary({ net }: { net: Net }) {
  const a = net.summary!;
  const diffs = Object.entries(a.delta)
    .filter(([, v]) => v)
    .map(
      ([k, v]) =>
        RESOURCE_NAMES[k as keyof typeof RESOURCE_NAMES] +
        (v > 0 ? " +" : " ") +
        v,
    );
  if (a.built) diffs.push("设施 " + (a.built > 0 ? "+" : "") + a.built);
  return (
    <Modal
      title="托管回顾"
      className="dossier-window social-window"
      onClose={net.dismissSummary}
    >
      <div className="social-body">
        <h3>
          第 {a.first}
          {a.first !== a.last ? " 至 " + a.last : ""} 回合 · 人机已行动{" "}
          {a.count} 次
        </h3>
        <p>行动净变化　{diffs.join("　") || "资源和设施数量未变"}</p>
        <details>
          <summary>
            查看详细记录{a.count > a.lines.length ? "（最近 80 步）" : ""}
          </summary>
          {a.lines.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </details>
        <button className="primary-button" onClick={net.dismissSummary}>
          继续游戏
        </button>
      </div>
    </Modal>
  );
}
export function Online({ net, invite }: { net: Net; invite: () => void }) {
  const h = useHosting(),
    r = net.room!;
  const mine = r.seats.find((s) => s.id === r.me)?.managed;
  const [batch, choose] = useState<string[]>([]);
  const [panel, setPanel] = useState(false),
    [ask, setAsk] = useState(""),
    [now, time] = useState(Date.now);
  useEffect(() => {
    if (r.hostId === r.me && h.room === r.id && takeResumePanel(r.id))
      setPanel(true);
  }, [r.id, r.me, r.hostId, h.room]);
  useEffect(() => {
    if (!panel) return;
    const t = setInterval(() => time(Date.now()), 1000);
    return () => clearInterval(t);
  }, [panel]);
  const top = useTop(!!mine && !panel);
  const enabled =
    r.manageEnabled && r.game && !r.ended && r.phase !== "finished";
  const ready = net.status === "online" && !net.away;
  if (
    !isFar(r.id) &&
    h.room !== r.id &&
    r.seats.filter((s) => !s.bot).length < 2
  )
    return null;
  const host = h.room === r.id && r.hostId === r.me && !isGuest(),
    humans = r.seats.filter((s) => !s.bot);
  const missing = humans.filter(
    (s) => s.missingOnResume && !s.connected && !s.delegated && s.offlineSince,
  );
  const keyOf = (s: (typeof humans)[number]) => s.id + "@" + s.offlineSince;
  const picked = missing.filter((s) => batch.includes(keyOf(s)));
  const count = humans.filter((s) => s.connected).length + "/" + humans.length;
  const selected = humans.find(
    (s) => s.id + "@" + s.offlineSince === ask && !s.connected && !s.delegated,
  );
  return (
    <>
      <button
        className="social-count"
        aria-label={mine && ready ? "取消托管" : "在线玩家"}
        onClick={() => {
          if (mine && ready) {
            net.manage("off");
            return;
          }
          time(Date.now());
          setPanel(true);
        }}
      >
        {net.away ? "断线" : mine ? "取消托管" : count + " 在线"}
      </button>
      {mine &&
        !panel &&
        ready &&
        top !== document.body &&
        createPortal(
          <button className="managed-back" onClick={() => net.manage("off")}>
            取消托管
          </button>,
          top,
        )}
      {net.summary && <Summary net={net} />}
      {panel && (
        <Modal
          title={"在线玩家 · " + r.id}
          className="dossier-window social-window"
          onClose={() => {
            setPanel(false);
            setAsk("");
          }}
        >
          <div className="social-body">
            <div className="social-line">
              <b>
                {r.round ? "第 " + r.round + " 回合" : "准备大厅"}　
                {net.away ? "连接中，显示上次状态" : count + " 真人在线"}
              </b>
              <Send68 r={r}/><label><input type="checkbox" defaultChecked={localStorage.getItem("nomad:knock66")!=="off"} onChange={e=>{localStorage.setItem("nomad:knock66",e.target.checked?"on":"off");if(e.target.checked)table()?.askNote()}}/> 接收轻敲</label>
              {host && enabled && missing.length > 1 && (
                <button
                  disabled={!ready}
                  className="secondary-button"
                  onClick={() => {
                    choose(missing.map(keyOf));
                    setAsk("batch");
                  }}
                >
                  批量托管 · {missing.length}
                </button>
              )}
              <button
                className="secondary-button"
                onClick={() => {
                  setPanel(false);
                  setAsk("");
                  invite();
                }}
              >
                邀请朋友
              </button>
            </div>
            {ask === "self" && enabled && !mine && (
              <div className="social-ask">
                <b>托管期间可旁观，点「取消托管」恢复操作。</b>
                <p>
                  选「仅等待」会保留你的行动。选「人机托管」会自动选牌和行动，已完成的步骤保留。
                </p>
                <div className="social-line">
                  <button
                    className="secondary-button"
                    onClick={() => setAsk("")}
                  >
                    返回列表
                  </button>
                  {(["wait", "auto"] as const).map((mode) => (
                    <button
                      key={mode}
                      disabled={!ready || net.busy}
                      className={
                        mode === "wait" ? "secondary-button" : "primary-button"
                      }
                      onClick={() => {
                        net.manage(mode);
                        setAsk("");
                        setPanel(false);
                      }}
                    >
                      {mode === "auto" ? "人机托管" : "仅等待"}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {ask === "batch" && host && enabled && (
              <div className="social-ask">
                <b>勾选缺席玩家，已回来的玩家会自动跳过。</b>
                <div className="batch-picks">
                  {missing.map((s) => (
                    <label key={s.id}>
                      <input
                        type="checkbox"
                        checked={batch.includes(keyOf(s))}
                        onChange={(e) =>
                          choose(
                            e.target.checked
                              ? [...batch, keyOf(s)]
                              : batch.filter((k) => k !== keyOf(s)),
                          )
                        }
                      />
                      {s.name}
                    </label>
                  ))}
                </div>
                <div className="social-line">
                  <button
                    className="secondary-button"
                    onClick={() => setAsk("")}
                  >
                    取消
                  </button>
                  <button
                    disabled={!ready || !picked.length}
                    className="primary-button"
                    onClick={() => {
                      net.manage(
                        picked.map((s) => ({
                          id: s.id,
                          since: s.offlineSince!,
                        })),
                      );
                      setAsk("");
                    }}
                  >
                    确认托管 · {picked.length} 人
                  </button>
                </div>
              </div>
            )}
            {r.seats.map((s) => {
              const age = Math.max(
                0,
                Math.floor((now - (s.offlineSince || now)) / 1000),
              );
              return (
                <div className="social-seat" key={s.id}>
                  <b>
                    {s.name}
                    {s.id === r.me ? "（我）" : ""}
                    {s.id === r.hostId ? " · 房主" : ""}
                  </b>
                  <span className={s.connected ? "online-ok" : "online-away"}>
                    {s.bot
                      ? "人机"
                      : s.managed === "auto"
                        ? "人机托管"
                        : s.managed === "wait"
                          ? "仅等待"
                          : s.connected
                            ? "● 在线"
                            : s.delegated
                              ? "人机代打"
                              : s.missingOnResume
                                ? "续局未到"
                                : s.offlineSince
                                  ? "离线 " + age + " 秒"
                                  : "离线"}
                  </span>
                  <span>
                    {!s.connected &&
                    !s.delegated &&
                    status(r, s.id) === "正在行动"
                      ? "轮到此席"
                      : status(r, s.id)}
                  </span>
                  {r.access66&&s.connected&&!s.bot&&!s.managed&&!s.delegated&&s.id!==r.me&&status(r,s.id).startsWith("正在")&&<Tap66 id={s.id} send={net.knock66}/>}
                  {enabled && s.id === r.me && (
                    <button
                      className="secondary-button"
                      disabled={!ready || (!mine && net.busy)}
                      onClick={() =>
                        mine ? net.manage("off") : setAsk("self")
                      }
                    >
                      {mine ? "取消托管" : "托管"}
                    </button>
                  )}
                  {host &&
                    s.offlineSince &&
                    !s.connected &&
                    !s.bot &&
                    r.game &&
                    !r.ended &&
                    r.phase !== "finished" && (
                      <button
                        className="secondary-button"
                        disabled={
                          net.status !== "online" ||
                          (!s.delegated && !s.missingOnResume && age < 60)
                        }
                        onClick={() =>
                          s.delegated
                            ? net.relief?.(s.id, s.offlineSince!, false)
                            : setAsk(s.id + "@" + s.offlineSince)
                        }
                      >
                        {s.delegated
                          ? "取消托管"
                          : !s.missingOnResume && age < 60
                            ? 60 - age + " 秒后可代打"
                            : "人机代打"}
                      </button>
                    )}
                </div>
              );
            })}
            {selected && (
              <div className="social-ask">
                <b>让人机替 {selected.name} 行动？</b>
                <p>
                  原玩家重连时自动取消托管。已完成的行动保留，离线暂存的操作可能失效。
                </p>
                <button className="secondary-button" onClick={() => setAsk("")}>
                  取消
                </button>{" "}
                <button
                  className="primary-button"
                  onClick={() => {
                    net.relief?.(selected.id, selected.offlineSince!, true);
                    setAsk("");
                  }}
                >
                  确认代打
                </button>
              </div>
            )}
            {net.error && <p role="alert">{net.error}</p>}
            <Alerts />
          </div>
        </Modal>
      )}
    </>
  );
}
export function RecentList({
  join,
  resume,
  busy,
}: {
  join: (base: string, id: string, key: string) => void;
  resume: (id: string, panel?: boolean) => void;
  busy: boolean;
}) {
  const [items, set] = useState(recent);
  const [draft, edit] = useState<Recent | null>(null);
  const [warning, warn] = useState("");
  if (!items.length)
    return (
      <p>还没有未结束的联机对局。开房或加入朋友的房间后，可以从这里继续。</p>
    );
  return (
    <section className="social-recent">
      <h3>
        最近一起玩 <small>移除记录会保留存档和席位</small>
      </h3>
      {items.map((x) => (
        <div className="social-line" key={x.id}>
          {draft?.id === x.id ? (
            <div className="room-note">
              <input
                aria-label="房间备注"
                placeholder="本机备注"
                maxLength={16}
                value={draft.note || ""}
                onChange={(e) => edit({ ...draft, note: e.target.value })}
              />
              <label>
                <input
                  type="checkbox"
                  checked={!!draft.pinned}
                  onChange={(e) => edit({ ...draft, pinned: e.target.checked })}
                />
                置顶
              </label>
              <button className="secondary-button" onClick={() => edit(null)}>
                取消
              </button>
              <button
                className="primary-button"
                onClick={() => {
                  const list = recent();
                  if (
                    draft.pinned &&
                    !x.pinned &&
                    list.filter((y) => y.pinned).length >= 5
                  ) {
                    warn("最多置顶 5 局，保留一个位置给新房间");
                    return;
                  }
                  save(
                    list.map((y) =>
                      y.id === x.id && y.me === x.me && y.hostId === x.hostId
                        ? {
                            ...y,
                            pinned: draft.pinned,
                            note: draft.note?.trim(),
                          }
                        : y,
                    ),
                  );
                  set(recent());
                  edit(null);
                }}
              >
                保存
              </button>
              {warning && <small>{warning}</small>}
            </div>
          ) : (
            <>
              <b className="recent-name">
                <span>
                  {x.pinned ? "★ " : ""}
                  {x.note || (x.own ? "我开的房间" : x.host + " 的房间")}
                </span>
                <small>
                  {x.id} · {x.round ? "第 " + x.round + " 回合" : "准备大厅"}
                </small>
              </b>
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() =>
                  x.own
                    ? resume(x.id)
                    : join(table()?.awayOf(x.id)?.base || "", x.id, "find")
                }
              >
                {x.own ? "重新开放" : "找回席位"}
              </button>
              {x.own && x.me === x.hostId && x.round > 0 && (
                <button
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => resume(x.id, true)}
                >
                  缺席代打
                </button>
              )}
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() => {
                  edit(x);
                  warn("");
                }}
              >
                备注
              </button>
              <button
                className="subtle-button"
                aria-label={"移除记录 " + x.id}
                onClick={() => {
                  forget(x.id);
                  set(recent());
                }}
              >
                移除记录
              </button>
            </>
          )}
        </div>
      ))}
    </section>
  );
}
export function JoinPreview({
  r,
  base,
  busy,
  go,
  back,
}: {
  r: RoomView;
  base: string;
  busy: boolean;
  go: () => void;
  back: () => void;
}) {
  const own = recent().find((x) => x.id === r.id);
  const saved = !!readCredential(r.id) && !!table()?.awayOf(r.id);
  const wrong = !!own && own.hostId !== r.hostId;
  const closed = r.ended || r.phase === "finished",
    full = r.seats.length >= (r.targetPlayers || 4),
    started = r.phase !== "lobby";
  const blocked = wrong
    ? "房主身份有变化，请核对房间"
    : closed
      ? "本局已结束"
      : saved
        ? ""
        : started
          ? !r.seats.some((s) => !s.connected && !s.bot)
            ? "暂无可认领的席位"
            : ""
          : r.access66==="locked"?"房主已锁房":full&&(!r.access66||!r.seats.some(s=>s.bot))
            ? "房间已满"
            : "";
  return (
    <Modal
      title={"核对房间 · " + r.id}
      className="dossier-window social-window"
      onClose={back}
    >
      <div className="social-body">
        <div className="social-line">
          <strong>{r.seats.find((s) => s.id === r.hostId)?.name} 的房间</strong>
          <SaveHost base={base} name={r.seats.find(s=>s.id===r.hostId)?.name||"朋友"}/>
          <b>
            {r.round
              ? "第 " +
                Number(r.round) +
                " 回合 · " +
                (PHASES[r.phase] || "进行中")
              : "准备大厅"}{" "}
            · {r.seats.length}/{Number(r.targetPlayers) || 4} 人
          </b>
        </div>
        <p>
          {r.oripathy
            ? r.expert
              ? "感染者 · 企业家"
              : "感染者"
            : r.expansion
              ? "企业扩展"
              : "基础版"}
          　同人卡 {Array.isArray(r.fanCards) ? r.fanCards.length : 0} 张　
          {base}
        </p>
        {r.seats.map((s) => (
          <div className="social-seat" key={s.id}>
            <b>{s.name}</b>
            <span>{s.bot ? "人机" : s.connected ? "在线" : "离线"}</span>
            <span>
              {s.id === r.hostId ? "房主" : s.id === own?.me ? "原席位" : ""}
            </span>
          </div>
        ))}
        <div className="social-line">
          <span>{blocked || "请确认这是朋友分享的地址"}</span>
          <button className="secondary-button" onClick={back} disabled={busy}>
            返回修改
          </button>
          <button
            className="primary-button"
            disabled={!!blocked || busy}
            onClick={go}
          >
            {saved ? "回到席位" : started ? "申请认领" : full?"申请人机让座":r.access66==="ask"?"申请加入":"确认加入"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
export { Alerts };
