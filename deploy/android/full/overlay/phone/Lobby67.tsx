import { createPortal } from "react-dom";
import { useEffect, useState } from "react";
import type { RoomView, useRoom } from "../network.ts";
import { Modal } from "../components/Modal.tsx";
import { RoomChat } from "../components/RoomChat.tsx";
import { RulesWindow } from "../components/RulesWindow.tsx";
import { FanCardWindow } from "../components/FanCardWindow.tsx";
import { fanAllowed, fanMode } from "../../../../packages/shared/fan-cards.ts";
import {
  tableShortages,
  type Scenario,
} from "../../../../packages/rules/src/scenario.ts";
import { sharePacks } from "../card-packs.ts";
import { table, isFar } from "./table-link.ts";
import { Top65 } from "./Top65.tsx";
import "./v67.css";import {Diff68,Auto68} from "./Flow68.tsx";
type Net = ReturnType<typeof useRoom>;
const styles = ["基础版", "企业扩展", "感染者", "感染者 · 企业家"];
const modeOf = (r: RoomView) =>
  r.expert ? 3 : r.oripathy ? 2 : r.expansion ? 1 : 0;
const options = (i: number) => ({
  expansion: i > 0,
  oripathy: i > 1,
  expert: i === 3,
});
const report = (text: string) =>
  window.dispatchEvent(new CustomEvent("tap66", { detail: text }));
const historyKey = "nomad:names67";
function previous(): string[] {
  try {
    return JSON.parse(localStorage.getItem(historyKey) || "[]").filter(
      (x: unknown) => typeof x === "string",
    );
  } catch {
    return [];
  }
}
export function remember67(name: string) {
  try {
    const old = localStorage.getItem("nomad:nickname");
    localStorage.setItem(
      historyKey,
      JSON.stringify(
        [...new Set([name, ...(old ? [old] : []), ...previous()])].slice(0, 6),
      ),
    );
    localStorage.setItem("nomad:nickname", name);
  } catch {}
}
export function Names67({
  value,
  taken,
  finish,
}: {
  value: string;
  taken: string[];
  finish: (v: string) => void;
}) {
  const [name, set] = useState(value);
  const used = (n: string) => taken.includes(n.trim());
  const base = Array.from(value.trim().replace(/\d+$/, "") || "拓荒者")
    .slice(0, 16)
    .join("")
    .slice(0, 16);
  const list = [
    ...new Set([
      ...previous(),
      ...Array.from({ length: 20 }, (_, i) => base + (i + 2)),
    ]),
  ].filter((n) => n !== value && !used(n) && n.length <= 20);
  return (
    <Modal
      title={used(value) ? "房间里已有同名玩家" : "修改昵称"}
      onClose={() => finish("")}
      className="dossier-window social-window compact64"
      paged={false}
    >
      <div className="social-body">
        <div className="row66">
          <input
            aria-label="新昵称"
            maxLength={20}
            value={name}
            onChange={(e) => set(e.target.value)}
          />
          <button
            disabled={!name.trim() || used(name)}
            onClick={() => finish(name.trim())}
          >
            {used(value) ? "改名加入" : "保存昵称"}
          </button>
        </div>
        <small>
          {used(name) ? "这个名字已被使用，换一个试试" : "可选昵称"}
        </small>
        <div className="row66 names67">
          {list.slice(0, 4).map((x) => (
            <button key={x} onClick={() => set(x)}>
              {x}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}
function Settings67({
  r,
  net,
  close,
}: {
  r: RoomView;
  net: Net;
  close: () => void;
}) {
  const [index, pick] = useState(modeOf(r)),
    [cards, select] = useState(r.fanCards || []),
    [pending, change] = useState(!!r.pendingRulings);
  const [scenario, set] = useState<Scenario | null>(
    r.scenario ? { ...r.scenario, format: "nomad-scenario/1" } : null,
  );
  const [page, open] = useState(""),
    [error, fail] = useState(""),
    [saving, save] = useState(false);
  const mode = { ...options(index), fanCards: cards },
    issues = tableShortages(scenario?.rules, mode, r.targetPlayers ?? null);
  const rounds = scenario?.rules.rounds;
  async function apply() {
    save(true);
    fail("");
    try {
      await sharePacks(cards);
      net.send("room66", {
        op: "settings",
        ...mode,
        scenario,
        pendingRulings: pending,
      });
    } catch (e) {
      fail((e as Error).message);
    } finally {
      save(false);
    }
  }
  return (
    <Modal
      title="修改本桌玩法"
      className="dossier-window social-window compact64"
      paged={false}
      onClose={close}
    >
      <div className="social-body">
        <b>房间 {r.id}　·　保留座位与邀请</b>
        <div className="row66 names67">
          {styles.map((label, i) => (
            <button
              key={label}
              aria-pressed={index === i}
              onClick={() => {
                pick(i);
                select(fanAllowed(cards, options(i)));
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {index > 1 && (
          <label>
            <input
              type="checkbox"
              checked={pending}
              onChange={(e) => change(e.target.checked)}
            />{" "}
            启用待定裁定
          </label>
        )}
        <div className="row66 names67">
          <button onClick={() => open("rules")}>剧本与回合</button>
          <button onClick={() => open("cards")}>
            地图与同人卡 · {cards.length}
          </button>
          <span>
            {scenario?.name || "默认规则"}
            {rounds ? " · " + rounds + " 回合" : ""}
          </span>
        </div>
        <p>
          {error ||
            issues[0] ||
            net.error ||
            "应用后，所有真人玩家需要重新准备。"}
        </p>
        <div className="row66">
          <button onClick={close}>取消</button>
          <button
            disabled={saving || net.busy || !!issues.length}
            onClick={apply}
          >
            应用玩法
          </button>
        </div>
      </div>
      {page === "rules" && (
        <RulesWindow
          scenario={scenario}
          mode={mode}
          players={r.targetPlayers ?? null}
          problems={issues}
          onChange={set}
          onClose={() => open("")}
        />
      )}
      {page === "cards" && (
        <FanCardWindow
          selected={cards}
          onChange={(ids) => {
            select(ids);
            const m = fanMode(ids, mode);
            pick(m.expert ? 3 : m.oripathy ? 2 : m.expansion ? 1 : 0);
          }}
          onClose={() => open("")}
        />
      )}
    </Modal>
  );
}
export function Lobby67({ net }: { net: Net }) {
  const r = net.room!,
    mine = r.seats.find((s) => s.id === r.me);
  const host = r.me === r.hostId && !!table() && !isFar(r.id);
  const offline = r.seats.filter(
    (s) => !s.bot && !s.connected && s.id !== r.hostId,
  );
  const [page, open] = useState(""),
    [stamp, seen] = useState(r.setup67),
    [old, track] = useState(mine?.name);
  const close = () => open("");
  useEffect(() => {
    if (stamp !== r.setup67) {
      seen(r.setup67);
      if(!host&&r.flow68)open("diff");else close();
      report("玩法已变更 · " + styles[modeOf(r)] + " · 请重新准备");
    }
  }, [r.setup67]);
  useEffect(() => {
    if (mine && old !== mine.name) {
      remember67(mine.name);
      track(mine.name);
      close();
      window.dispatchEvent(new CustomEvent("name67", { detail: mine.name }));
    }
  }, [mine?.name]);
  const target = offline.find((s) => s.id === page);
  return (
    <>
      <button className="social-count tool67" onClick={() => open("panel")}>
        {host ? "房间管理" : "改名"}
        {host && offline.length ? " · " + offline.length + " 离线" : ""}
      </button>
      {createPortal(
        <div className="chat67">
          <RoomChat net={net} compact phone />
        </div>,
        document.querySelector(".app-shell") || document.body,
      )}
      {page==="diff"&&<Diff68 net={net} close={close}/>}

      {page === "panel" && host && (
        <Modal
          title="房间管理"
          className="dossier-window social-window compact64"
          paged={false}
          onClose={close}
        >
          <div className="social-body">
            <b>
              {styles[modeOf(r)]} · {r.scenario?.name || "默认规则"} ·{" "}
              {r.fanCards?.length || 0} 张同人卡
            </b>
            <div className="row66">
              <button onClick={() => open("rename")}>修改昵称</button>
              <button onClick={() => open("settings")}>修改玩法</button>
            </div>
            {r.flow68&&<Auto68 net={net}/>}
            {offline.length > 0 && <small>离线席位</small>}
            {offline.map((p) => (
              <div className="row66" key={p.id}>
                <b>{p.name}</b>
                <button onClick={() => open(p.id)}>处理席位</button>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {target && host && (
        <Modal
          title={"离线 · " + target.name}
          className="dossier-window social-window compact64"
          paged={false}
          onClose={close}
        >
          <div className="social-body">
            <p>换人或移出会让原席位失效，回来后需重新加入。</p>
            <div className="row66">
              <button onClick={close}>继续等待</button>
              {[true, false].map((bot) => (
                <button
                  key={String(bot)}
                  disabled={net.busy}
                  onClick={() => {
                    net.send("room66", { op: "vacate", to: target.id, bot });
                    close();
                  }}
                >
                  {bot ? "换成人机" : "移出房间"}
                </button>
              ))}
            </div>
          </div>
        </Modal>
      )}
      {page === "settings" && host && (
        <Settings67 net={net} r={r} close={close} />
      )}
      {(page === "rename" || (!host && page === "panel")) && mine && (
        <Names67
          value={mine.name}
          taken={r.seats.filter((s) => s.id !== mine.id).map((s) => s.name)}
          finish={(name) => {
            if (name && name !== mine.name)
              net.send("room66", { op: "rename", name });
            close();
          }}
        />
      )}
    </>
  );
}
export function Queue67({ net }: { net: Net }) {
  const r = net.room!,
    [fold, hide] = useState(false),
    [selected, pick] = useState(""),
    [now, tick] = useState(Date.now);
  const items = (r.waiting66 || []).filter((t) => t.until > now);
  useEffect(() => {
    const t = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const full = r.seats.length >= (r.capacity66 || 4);
  if (!items.length) return null;
  const batch = (approve: boolean) =>
    net.send("room66", {
      op: "batch",
      tickets: items.map((a) => a.id),
      approve,
    });
  const reply = (ticket: string, approve: boolean, replace?: string) => {
    net.send("room66", { op: "reply", ticket, approve, replace });
    pick("");
  };
  if (fold)
    return (
      <Top65>
        <button className="queue67" onClick={() => hide(false)}>
          入座申请 · {items.length}
        </button>
      </Top65>
    );
  return (
    <Modal
      title={(full ? "申请人机让座" : "申请加入") + " · " + items.length}
      className="dossier-window social-window compact64"
      paged={false}
      onClose={() => hide(true)}
    >
      <div className="social-body">
        {items.map((a) => (
          <div key={a.id}>
            <div className="row66">
              <b>{a.name}</b>
              <small>剩余 {Math.ceil((a.until - now) / 1000)} 秒</small>
              {full ? (
                items.length > 1 && (
                  <button onClick={() => pick(a.id)}>选人机</button>
                )
              ) : (
                <button disabled={net.busy} onClick={() => reply(a.id, true)}>
                  同意加入
                </button>
              )}
              <button disabled={net.busy} onClick={() => reply(a.id, false)}>
                拒绝
              </button>
            </div>
            {full && (items.length === 1 || selected === a.id) && (
              <div className="row66 names67">
                {r.seats
                  .filter((p) => p.bot)
                  .map((p) => (
                    <button
                      key={p.id}
                      disabled={net.busy}
                      onClick={() => reply(a.id, true, p.id)}
                    >
                      替换{p.name}
                    </button>
                  ))}
              </div>
            )}
          </div>
        ))}
        <div className="row66">
          <button onClick={() => hide(true)}>收起申请</button>
          {items.length > 1 && (
            <>
              <button disabled={net.busy} onClick={() => batch(false)}>
                全部拒绝
              </button>
              <button disabled={net.busy || full} onClick={() => batch(true)}>
                {r.seats.length + items.length > (r.capacity66 || 4)
                  ? "按顺序补满"
                  : "全部同意"}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
