import { cityModel } from "../seat-art.ts";
import { TableNotes } from "./TableNotes.tsx";
import { assetUrl } from "../resource-media.ts";
import type { CSSProperties } from "react";
import {
  ruleDifferences,
  ownMaps,
  seatsOf,
  seatTrouble,
  tableRules,
} from "../../../../packages/rules/src/scenario.ts";
import {
  lastRound,
  PLAYER_COLORS,
  PLAYER_SYMBOLS,
} from "../../../../packages/rules/src/data.ts";
import type { RoomView } from "../network.ts";
import { botStyleLabel } from "../../../../packages/rules/src/bot-personas.ts";
import { EntrepreneurPortrait } from "./EntrepreneurPortrait.tsx";
import {
  capacity,
  seatWords,
  type PlayerCount,
} from "../../../../packages/shared/lobby.ts";
import {
  FAN_CARDS,
  chosenScenario,
  fanCounts,
  fanReady,
} from "../../../../packages/shared/fan-cards.ts";
import { RoomRecruitment } from "./RoomRecruitment.tsx";
import { layoutOf, officialMap } from "../board-layout.ts";
import { useGround } from "../board-ground.ts";
import { viewOf, wayOf } from "../../../../packages/rules/src/board-map.ts";
import type { MapDef } from "../../../../packages/rules/src/types.ts";
import "../assembly-desk.css";
import { useDisplayMode } from "../display-mode.ts";
import { PhonePages } from "./PhonePages.tsx";

// 使用棋盘现有的坐标与路网制作轻量预览，无需加载整张高清棋盘。
const PRINTED = { 3: officialMap(3), 4: officialMap(4) };
const PLAIN = "0 185 1000 630";
function ExpeditionMap({ four, own }: { four: boolean; own?: MapDef }) {
  const map = own ?? PRINTED[four ? 4 : 3];
  const sites = layoutOf(map);
  // Painted here already, so it is there when the game begins.
  const { phone } = useDisplayMode();
  const ground = useGround(own, phone ? 1.6 : 2);
  const view = viewOf(map);
  return (
    <div className="dossier-map">
      <img src={ground || assetUrl("/assets/terrain-margin-v1.webp")} alt="" />
      <svg
        viewBox={ground ? `${view.x} ${view.y} ${view.w} ${view.h}` : PLAIN}
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label="拓荒区棋盘预览"
      >
        <g stroke="#ffe7ad" strokeWidth="6" fill="none">
          {map.roads.flatMap((road) =>
            road.nodes.map((site) => (
              <polyline
                key={road.id + site}
                points={`${sites[site].x},${sites[site].y} ${wayOf(map, road, site).join(" ")} ${road.x},${road.y}`}
              />
            )),
          )}
        </g>
        {[...map.nodes, ...map.roads].map(({ id, x, y, ...site }) =>
          "tier" in site ? (
            <rect
              key={id}
              x={x - 21}
              y={y - 21}
              width="42"
              height="42"
              stroke="#ffdd9b"
              fill="#773426"
              strokeWidth="6"
            />
          ) : (
            <circle key={id} cx={x} cy={y} r="10" fill="#ffdf9f" />
          ),
        )}
      </svg>
      <span>{(own && (own.name || "自制地图")) ?? "第 105 号拓荒区"}</span>
      <i aria-hidden="true" />
    </div>
  );
}

const CHINESE = "零一二三四五六七八九十".split("").concat("十一", "十二");

export function RoomLobby({
  room,
  busy,
  status,
  onReady,
  onStart,
  onInvite,
  onArrangeBots,
  onAddBot,
  onFillBots,
  starting = false,
  onResume,
  onSettings,
  onLeave,
}: {
  room: RoomView;
  busy: boolean;
  status: "connecting" | "online" | "offline" | "replaced";
  onReady: () => void;
  onStart: () => void;
  onInvite: () => void;
  onArrangeBots: () => void;
  onAddBot: () => void;
  /** Computer players in every empty seat, then off. */
  onFillBots: () => void;
  starting?: boolean;
  onResume?: () => void;
  onSettings?: (isPublic: boolean, players: PlayerCount) => void;
  onLeave?: () => Promise<void>;
}) {
  const { phone } = useDisplayMode();
  const offline = import.meta.env.MODE === "android";
  const mine = room.seats.find((s) => s.id === room.me);
  const isHost = room.me === room.hostId;
  const readyCount = room.seats.filter(
    (s) => s.connected && (room.game || s.ready),
  ).length;
  const seats = capacity(room);
  const maps = ownMaps(room.fanCards);
  const open = seatsOf(room.fanCards) as number[];
  const allReady =
    open.includes(room.seats.length) &&
    (!room.targetPlayers || room.seats.length === room.targetPlayers) &&
    readyCount === room.seats.length;
  const rules = room.game
    ? room.game.rules
    : tableRules(room.scenario?.rules, room.fanCards);
  const rounds = lastRound({ rules });
  const changed = ruleDifferences(
    rules,
    room.game?.players.length ?? room.targetPlayers,
  );
  const waiting = room.game
    ? `第 ${room.game.round} / ${rounds} 回合 · ${room.game.phase === "finished" ? "拓荒已结算" : "对局进行中，席位已保留"}`
    : status === "replaced"
      ? "席位已在另一个页面打开"
      : status !== "online"
        ? "正在恢复连接，请稍候"
        : room.seats.some((s) => !s.connected)
          ? "等待离线的企业家重新连接"
          : room.targetPlayers && room.seats.length < room.targetPlayers
            ? `本桌 ${room.targetPlayers} 人局，等待其余企业家入座`
            : room.seats.length < 2
              ? offline
                ? "添加人机后即可准备出发"
                : "邀请朋友或添加人机，即可准备出发"
              : !open.includes(room.seats.length)
                ? seatTrouble(room.seats.length, room.fanCards)!
                : !allReady
                  ? "等待所有企业家确认准备"
                  : isHost
                    ? "全员就绪，由你开启这场拓荒"
                    : "全员就绪，等待房主开始";
  return (
    <main className="assembly-lobby">
      <section className="assembly-table" aria-labelledby="assembly-title">
        <div className="assembly-heading">
          {phone && (
            <button
              className="phone-room-details secondary-button"
              popoverTarget="phone-room-dossier"
            >
              拓荒档案 ↗
            </button>
          )}
          <div>
            <span className="departure-kicker">
              <i /> PIONEER ASSEMBLY / 企业家集结
            </span>
            <h1 id="assembly-title">
              {room.game ? "你的城市，仍在这里。" : "企业家正在集结。"}
            </h1>
            <p>
              {room.game
                ? "查看同行席位，随时返回棋桌继续拓荒。"
                : "一人一座移动城市。下一片荒野，等你们共同启程。"}
            </p>
          </div>
          <div className="assembly-count">
            <strong>{String(room.seats.length).padStart(2, "0")}</strong>
            <span>
              / {String(seats).padStart(2, "0")}
              <br />
              已入座
            </span>
          </div>
        </div>
        {!room.game && (onSettings || onLeave) && (
          <RoomRecruitment
            room={room}
            busy={busy || status !== "online"}
            onSettings={onSettings}
            onLeave={onLeave}
          />
        )}
        <div
          className="assembly-seats"
          data-capacity={seats}
          aria-label="企业家席位"
        >
          {Array.from({ length: seats }, (_, i) => {
            const seat = room.seats[i];
            return (
              <article
                key={seat?.id ?? `empty-${i}`}
                className={`seat assembly-seat ${seat ? "occupied" : "empty"} ${seat?.id === room.me ? "is-mine" : ""} ${seat && !seat.connected ? "is-offline" : ""}`}
                style={
                  {
                    "--seat-color": PLAYER_COLORS[i],
                    "--seat-index": i,
                  } as CSSProperties
                }
                data-ready={!!seat?.ready}
                aria-label={`席位 ${i + 1}${seat ? ` · ${seat.name}` : " · 空席位"}`}
              >
                <div className="assembly-seat-top">
                  <span>
                    <b>{PLAYER_SYMBOLS[i]}</b> SEAT 0{i + 1}
                  </span>
                  <span>
                    {seat?.id === room.hostId
                      ? "房主"
                      : seat?.bot
                        ? "人机"
                        : seat
                          ? "企业家"
                          : "待入座"}
                    {seat?.id === room.me && <em>你</em>}
                  </span>
                </div>
                {seat ? (
                  <>
                    {seat.bot && isHost && !room.game && (
                      <button
                        className="assembly-seat-tune"
                        onClick={onArrangeBots}
                      >
                        换风格 / 移除
                      </button>
                    )}
                    <div className="assembly-portrait">
                      <EntrepreneurPortrait
                        player={
                          room.game?.players.find((p) => p.id === seat.id) ?? {
                            seat: i,
                          }
                        }
                        variant="portrait"
                      />
                      <div className="assembly-portrait-shade" />
                      <span
                        className={`assembly-signal ${seat.connected ? "connected" : ""}`}
                      >
                        <i />
                        {seat.bot
                          ? `人机 · ${botStyleLabel(seat.botStyle)}`
                          : seat.connected
                            ? "在线"
                            : "离线 · 保留席位"}
                      </span>
                      {seat.ready && !room.game && (
                        <span className="assembly-ready-stamp" key="ready">
                          {seat.bot ? "自动准备" : "已准备"}
                          <small>READY TO DEPART</small>
                        </span>
                      )}
                    </div>
                    <div className="assembly-nameplate">
                      <img {...cityModel(i)} alt="" draggable={false} />
                      <div>
                        <strong title={seat.name}>{seat.name}</strong>
                        <small>
                          {room.game
                            ? "拓荒席位已保留"
                            : !seat.connected
                              ? "等待重新连接"
                              : seat.ready
                                ? "行装就绪，等待启程"
                                : "正在整备城市"}
                        </small>
                      </div>
                    </div>
                  </>
                ) : (
                  <button
                    className="assembly-open-seat"
                    onClick={onInvite}
                    aria-label={
                      offline
                        ? `安排人机入座 ${i + 1}`
                        : `邀请朋友入座 ${i + 1}`
                    }
                  >
                    <span className="empty-seat-crosshair" aria-hidden="true">
                      <img {...cityModel(i)} alt="" draggable={false} />
                    </span>
                    <strong>等待企业家</strong>
                    <span>
                      {offline ? "空席位 · 添加人机" : "空席位 · 点击邀请"}
                    </span>
                    <b aria-hidden="true">＋</b>
                  </button>
                )}
                {!seat && isHost && !room.game && (
                  <button
                    className="assembly-seat-bot"
                    disabled={busy || starting || status !== "online"}
                    onClick={onAddBot}
                  >
                    ＋ 添加人机
                  </button>
                )}
              </article>
            );
          })}
        </div>
        <div className={`assembly-departure ${allReady ? "all-ready" : ""}`}>
          <div
            className="assembly-readiness"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            <div className="assembly-ready-track" aria-hidden="true">
              {room.seats.map((seat, i) => (
                <i
                  key={seat.id}
                  className={
                    seat.connected && (room.game || seat.ready) ? "ready" : ""
                  }
                  style={{ "--seat-color": PLAYER_COLORS[i] } as CSSProperties}
                />
              ))}
            </div>
            <strong>{waiting}</strong>
            <span>
              <b>
                {readyCount} / {room.seats.length}
              </b>{" "}
              {room.game ? "位企业家在线" : "位企业家已准备"}
            </span>
          </div>
          <div className="assembly-actions">
            {room.game ? (
              <button
                className="primary-button"
                onClick={onResume}
                disabled={status !== "online"}
              >
                返回棋桌 <span aria-hidden="true">→</span>
              </button>
            ) : (
              <>
                {isHost && room.seats.length < capacity(room) && (
                  <button
                    className="secondary-button assembly-fill"
                    disabled={busy || starting || status !== "online"}
                    onClick={onFillBots}
                  >
                    {starting ? "正在入座…" : "补满人机并开局"}
                  </button>
                )}
                <button
                  className={`secondary-button ${mine?.ready ? "is-ready" : ""}`}
                  disabled={busy || starting || status !== "online"}
                  onClick={onReady}
                  aria-busy={busy}
                >
                  {mine?.ready ? "取消准备" : "准备出发"}
                  <span
                    className={busy ? "button-activity" : ""}
                    aria-hidden="true"
                  >
                    {busy ? "◌" : mine?.ready ? "✓" : "◇"}
                  </span>
                </button>
                {isHost && (
                  <button
                    className="primary-button"
                    disabled={busy || status !== "online" || !allReady}
                    onClick={onStart}
                  >
                    开始拓荒 <span aria-hidden="true">→</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        <ol className="assembly-journey" aria-label="启程流程">
          <li aria-current="step">
            <b>01</b> 集结准备
          </li>
          <li>
            <b>02</b> 开局部署
          </li>
          <li>
            <b>03</b> {CHINESE[rounds]}回合拓荒
          </li>
        </ol>
      </section>
      <aside
        className="assembly-dossier"
        aria-labelledby="dossier-title"
        id="phone-room-dossier"
        popover={phone ? "auto" : undefined}
      >
        {phone && (
          <button
            className="phone-sheet-close"
            popoverTarget="phone-room-dossier"
            popoverTargetAction="hide"
            aria-label="关闭拓荒档案"
          >
            ×
          </button>
        )}
        <PhonePages label="拓荒档案">
          <div className="dossier-heading">
            <span className="eyebrow">EXPEDITION FILE</span>
            <h2 id="dossier-title">本次拓荒档案</h2>
            <span aria-hidden="true">Nº 105</span>
          </div>
          <ExpeditionMap
            four={(room.targetPlayers ?? room.seats.length) === 4}
            own={
              maps?.find((m) =>
                m.seats.includes(room.targetPlayers ?? room.seats.length),
              ) ?? maps?.[0]
            }
          />
          <dl className="dossier-facts">
            <div>
              <dt>桌游版本</dt>
              <dd>
                {room.oripathy
                  ? `感染者${room.expert ? " · 企业家抉择" : " · 常规玩法"}`
                  : room.expansion
                    ? "铸基者 + 企业扩展"
                    : "铸基者 · 基础版"}
              </dd>
            </div>
            {!!room.fanCards?.length && (
              <div className="dossier-fan">
                <dt>MOD · 同人卡</dt>
                <dd>
                  {fanCounts(room.fanCards).join(" · ")}
                  {[true, false].map((ready) => {
                    const names = FAN_CARDS.filter(
                      (card) =>
                        room.fanCards!.includes(card.id) &&
                        fanReady(card.id) === ready,
                    ).map((card) =>
                      card.replaces && card.replaces !== card.name
                        ? `${card.name}（替换${card.replaces}）`
                        : card.replaces
                          ? `${card.name}（改版）`
                          : card.name,
                    );
                    return (
                      names.length > 0 && (
                        <small key={String(ready)}>
                          {!ready && "未实装，不进牌池："}
                          {names.join("、")}
                        </small>
                      )
                    );
                  })}
                </dd>
              </div>
            )}
            {chosenScenario(room.fanCards) && (
              <div className="dossier-fan dossier-rules">
                <dt>剧本</dt>
                <dd>
                  <TableNotes fanCards={room.fanCards} />
                </dd>
              </div>
            )}
            {!!changed.length && (
              <div className="dossier-fan dossier-rules">
                <dt>改了规则</dt>
                <dd>
                  {room.scenario?.name}
                  {changed.map((v) => (
                    <small key={v.label}>
                      {v.label}：{v.label !== "禁用" && <s>{v.from}</s>} {v.to}
                    </small>
                  ))}
                </dd>
              </div>
            )}
            <div>
              <dt>拓荒周期</dt>
              <dd>{rounds} 回合</dd>
            </div>
            <div>
              <dt>同行席位</dt>
              <dd>
                {room.targetPlayers ?? seatWords(open)} 人 ·{" "}
                {offline ? "人机同行" : room.isPublic ? "公开招募" : "私人邀约"}
              </dd>
            </div>
          </dl>
          <div className="dossier-invitation">
            <span>{offline ? "本机对局" : "邀请房间码"}</span>
            <strong>{room.id}</strong>
            {(!offline || !room.game) && (
              <button className="secondary-button" onClick={onInvite}>
                {offline ? "安排人机" : "邀请朋友"}{" "}
                <span aria-hidden="true">↗</span>
              </button>
            )}
            <small>
              {offline
                ? "本机自动保存对局进度"
                : room.game
                  ? "仅限原席位返回"
                  : "分享地址或房间码，即可入座"}
            </small>
          </div>
        </PhonePages>
      </aside>
    </main>
  );
}
