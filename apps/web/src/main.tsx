import { defaults, availableForRoom, install } from "./diy.ts";
import {
  clientRoot,
  online,
  gameFetch,
  roomCode as currentCode,
  homePath,
  storageKey,
} from "./transport.ts";
import { roomInventory, verifyRoom } from "./platform-check.ts";

import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { readCredential, saveCredential, useRoom } from "./network.ts";
import "./review.css";
import { SeatClaimDialog, SeatClaimPrompt } from "./components/SeatClaim.tsx";
import {
  ExpeditionAtmosphere,
  ExpeditionEntry,
} from "./components/ExpeditionEntry.tsx";
import { LobbyWindow } from "./components/LobbyWindow.tsx";
import { FanCardWindow } from "./components/FanCardWindow.tsx";
import { RulesWindow } from "./components/RulesWindow.tsx";
import {
  seatsOf,
  tableShortages,
  type Scenario,
} from "../../../packages/rules/src/scenario.ts";
import { fanAllowed, fanMode } from "../../../packages/shared/fan-cards.ts";
import { TableChanges } from "./components/ScriptParts.tsx";
import { useMatchmaking } from "./useMatchmaking.ts";
import { lobbyRequest } from "./lobby-api.ts";
import {
  modeFor,
  type LobbyFilters,
  type PlayerCount,
} from "../../../packages/shared/lobby.ts";
import type { RoomView } from "./network.ts";
import { AskWindow } from "./components/Ask.tsx";
import { Modal } from "./components/Modal.tsx";
import type { GuideMode } from "./components/HelpCenter.tsx";
import { usePracticeRoute } from "./usePracticeRoute.ts";
import { useMakerRoute } from "./useMakerRoute.ts";
import { loadMyPacks, sharePacks } from "./card-packs.ts";
import { PRACTICE_LESSONS } from "./practice-meta.ts";
import { SceneMotion, buttonFeedback } from "./components/SceneMotion.tsx";
import { EntryBootstrap } from "./components/EntryBootstrap.tsx";
import { AudioSettings } from "./components/AudioSettings.tsx";
import { gameAudio } from "./audio.ts";
import { GameBrand } from "./components/GameBrand.tsx";
import {
  useDisplayMode,
  enterGameFullscreen,
  exitGameFullscreen,
} from "./display-mode.ts";
import "./style.css";
import "./table-windows.css";
import "./table-motion.css";
import "./table-fan.css";
import "./city-inspector.css";
import "./enterprise-showcase.css";
import "./expedition-entry.css";
import "./guide-motion.css";
import "./action-dossier.css";
import "./direct-deployment.css";
import "./bots-practice.css";
import "./entry-audio.css";
import "./phone.css";
import "./table-experience.css";
import "./entry-redesign.css";
import "./entry-motion.css";
import "./practice-curtain.css";
import "./oripathy.css";
import "./frontier-stationery.css";
import "./seat-claim.css";
import "./save-screen.css";
import "./journal.css";
import "./table-info.css";
import "./site-menu.css";
import "./entrepreneur-dossier.css";
import "./interaction-polish.css";
import "./recruitment.css";
import "./table-ledger.css";
import "./table-folio.css";
import "./phone-screen.css";
import "./table-copy.css";
import "./feedback-desk.css";
import "./field-station.css";
import "./role-skill-reveal.css";
import "./fan-cards.css";
import "./brass-console.css";
import "./dusk.css";
import "./room-album.css";
import "./voyage-guide.css";
import "./event-encounter.css";

import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
const ClientEntry = React.lazy(() => import("./components/ClientEntry.tsx"));
const GameRoom = React.lazy(() => import("./GameRoom.tsx"));
const PracticeTable = React.lazy(() => import("./PracticeTable.tsx"));
const Creator = React.lazy(() => import("./creator/Creator.tsx"));
const HelpCenter = React.lazy(() =>
  import("./components/HelpCenter.tsx").then(({ HelpCenter }) => ({
    default: HelpCenter,
  })),
);

function TableLoading() {
  return (
    <main className="connection-screen" role="status">
      正在展开棋桌…
    </main>
  );
}
type LocalClient = typeof import("./android/local.ts");
function App({ android }: { android?: LocalClient }) {
  const display = useDisplayMode();
  const [code, setCode] = useState(currentCode);
  const [token, setToken] = useState(() => readCredential(currentCode()));
  const [name, setName] = useState(
    () => localStorage.getItem("nomad:nickname") ?? "",
  );
  const [entryCode, setEntryCode] = useState(currentCode);
  const [initial] = useState(() => {
    const ids = defaults();
    return {
      ids,
      ...fanMode(ids, { expansion: false, oripathy: false, expert: true }),
    };
  });
  const [expansion, setExpansion] = useState(initial.expansion);
  const [oripathy, setOripathy] = useState(initial.oripathy);
  const [expert, setExpert] = useState(true);
  // Stays false while the lobby's trial-rulings switch is hidden (see ExpeditionPermit).
  const [pendingRulings, setPendingRulings] = useState(false);
  const [fanCards, setFanCards] = useState<string[]>(initial.ids);
  function restoreDefaults(ids = defaults()) {
    setMode(fanMode(ids, { expansion: false, oripathy: false, expert: true }));
    setFanCards(ids);
  }
  useEffect(() => {
    if (!code) restoreDefaults();
  }, [code]);
  const [fanWindow, setFanWindow] = useState(false);
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [rulesWindow, setRulesWindow] = useState(false);
  /** Switching an expansion off also drops the fan cards that need it. */
  function setMode(mode: {
    expansion: boolean;
    oripathy: boolean;
    expert: boolean;
  }) {
    setExpansion(mode.expansion);
    setOripathy(mode.oripathy);
    setExpert(mode.expert);
    setFanCards((ids) => fanAllowed(ids, mode));
  }
  const [isPublic, setPublic] = useState(!android);
  const [targetPlayers, setPlayers] = useState<PlayerCount>(null);
  // Leaving a scenario for six behind leaves its number of players as well.
  useEffect(() => {
    if (targetPlayers && !seatsOf(fanCards).includes(targetPlayers))
      setPlayers(null);
  }, [fanCards]);
  const [discovery, setDiscovery] = useState<"match" | "rooms" | null>(() =>
    startInLobby ? "rooms" : null,
  );
  const [entryError, setEntryError] = useState("");
  // A started game this browser has no seat in: offer to take one back.
  const [claimTarget, setClaimTarget] = useState<{
    id: string;
    seats: { id: string; name: string }[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [help, setHelp] = useState(false);
  const [guide, setGuide] = useState<GuideMode | null>(null);
  const [audioSettings, setAudioSettings] = useState(false);
  const [roomOverview, setRoomOverview] = useState(
    () => new URLSearchParams(location.search).get("view") === "lobby",
  );
  useEffect(() => {
    gameAudio.preload();
  }, []);
  useEffect(() => {
    if (entryError) void gameAudio.play("error");
  }, [entryError]);
  const useConnection = android?.useOfflineRoom ?? useRoom;
  const net = useConnection(code, token);
  function takeSeat(id: string, credential: string) {
    saveCredential(id, credential);
    localStorage.setItem("nomad:nickname", name.trim());
    history.pushState({}, "", homePath(`/room/${id}`));
    setDiscovery(null);
    setCode(id);
    setToken(credential);
    setRoomOverview(false);
  }
  const matching = useMatchmaking(takeSeat, !code && !android);
  useEffect(() => {
    if (matching.active && !code) setDiscovery("match");
  }, [matching.active, code, token]);
  async function joinPublic(id: string, filters: LobbyFilters) {
    await verifyRoom(id);
    const saved = readCredential(id);
    const result = await lobbyRequest<{ room: RoomView; token: string }>(
      `/api/rooms/${id}/join`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(saved ? { Authorization: `Bearer ${saved}` } : {}),
        },
        body: JSON.stringify({
          name,
          installed: roomInventory(id),
          publicJoin: true,
          ...filters,
        }),
      },
    );
    takeSeat(result.room.id, result.token);
  }
  async function leaveSeat() {
    await lobbyRequest(`/api/rooms/${code}/leave`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: "{}",
    });
    localStorage.removeItem(storageKey(`nomad:seat:${code}`));
    localStorage.removeItem(storageKey(`nomad:pending:${code}`));
    history.pushState({}, "", homePath("/?view=lobby"));
    setCode("");
    setToken("");
    setEntryCode("");
    setRoomOverview(false);
  }
  const practice = usePracticeRoute();
  const maker = useMakerRoute(() => restoreDefaults());
  const activeRoom = net.room?.id === code ? net.room : null;
  const playing =
    practice.active ||
    maker.table ||
    !!(code && token && activeRoom?.game && !roomOverview);
  useEffect(() => {
    const listener = () => {
      const id = currentCode();
      setCode(id);
      setEntryCode(id);
      setToken(readCredential(id));
      setRoomOverview(
        new URLSearchParams(location.search).get("view") === "lobby",
      );
    };
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  }, []);
  const shortOf = tableShortages(
    scenario?.rules,
    { expansion, oripathy, expert, fanCards },
    targetPlayers,
  );
  async function enter(join: boolean) {
    setLoading(true);
    setEntryError("");
    try {
      const id = entryCode.trim().toUpperCase();
      if (join && !/^[A-Z0-9]{6}$/.test(id))
        throw new Error("房间码需要 6 位字母或数字");
      if (join) await verifyRoom(id);
      const saved = join ? readCredential(id) : "";
      if (saved) {
        history.pushState({}, "", homePath(`/room/${id}`));
        setRoomOverview(false);
        setCode(id);
        setToken(saved);
        return;
      }
      const local = availableForRoom();
      if (!join && fanCards.some((id) => !local.includes(id)))
        install({
          format: "nomad-diy/1",
          name:
            "自选 · " + new Date().toLocaleString("zh-CN", { hour12: false }),
          cards: fanCards,
        });
      if (android) {
        const room = await android.create({
          name,
          expansion,
          oripathy,
          expert,
          fanCards,
          scenario,
          targetPlayers,
        });
        takeSeat(room, "local");
        return;
      }
      if (!join) await sharePacks(fanCards);
      const response = await gameFetch(
        join ? `/api/rooms/${id}/join` : "/api/rooms",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            expansion,
            oripathy,
            expert,
            pendingRulings,
            installed: join ? roomInventory(id) : undefined,
            fanCards: join ? undefined : fanCards,
            ...(scenario && !join ? { scenario } : {}),
            isPublic,
            targetPlayers,
          }),
        },
      );
      const result = await response.json();
      if (
        !response.ok &&
        join &&
        Array.isArray(result.claimable) &&
        result.claimable.length
      ) {
        setClaimTarget({ id, seats: result.claimable });
        return;
      }
      if (!response.ok) throw new Error(result.error);
      saveCredential(result.room.id, result.token);
      localStorage.setItem("nomad:nickname", name.trim());
      history.pushState({}, "", homePath(`/room/${result.room.id}`));
      setCode(result.room.id);
      setRoomOverview(false);
      setToken(result.token);
    } catch (error) {
      setEntryError(error instanceof Error ? error.message : "连接房间失败");
    } finally {
      setLoading(false);
    }
  }
  function home() {
    practice.exit();
    history.pushState({}, "", homePath("/"));
    setCode("");
    setToken("");
    setEntryCode("");
    setRoomOverview(false);
  }
  function roomBack() {
    if (activeRoom?.game && !roomOverview) {
      history.pushState({}, "", homePath(`/room/${code}?view=lobby`));
      setRoomOverview(true);
    } else {
      history.pushState({}, "", homePath("/?view=lobby"));
      setEntryCode(android ? "" : code);
      setCode("");
      setToken("");
      setRoomOverview(false);
    }
  }
  /** Opens a saved game from the entry page with its stored seat. */
  function resumeSaved(id: string) {
    history.pushState({}, "", homePath(`/room/${id}`));
    setRoomOverview(false);
    setEntryCode(id);
    setCode(id);
    setToken(readCredential(id));
  }
  function resumeGame() {
    history.pushState({}, "", homePath(`/room/${code}`));
    setRoomOverview(false);
  }
  return (
    <div
      className={`app-shell ${playing ? "playing-table" : "expedition-shell"} ${display.phone ? "phone-layout" : ""} ${maker.active && !maker.table ? "making-cards" : ""}`}
      style={
        display.phone
          ? ({ "--app-height": `${display.height}px` } as React.CSSProperties)
          : undefined
      }
      onClickCapture={(event) => {
        buttonFeedback(event);
        gameAudio.handleClick(event.nativeEvent);
      }}
    >
      {!playing && <ExpeditionAtmosphere />}
      {display.phone && display.portrait && (
        <div className="phone-rotate-hint" role="status">
          <span aria-hidden="true">↻</span> 横放手机，展开横屏棋桌
        </div>
      )}
      <header className={`topbar ${playing ? "in-game" : "staging-header"}`}>
        <button className="brand" onClick={home} aria-label="返回游戏入口">
          <GameBrand />
        </button>
        <div className="topbar-right">
          {clientRoot && !code && !maker.active && !practice.active && (
            <a className="subtle-button client-switch" href="/client">
              {online ? "网络游戏" : "本地游玩"} · 切换
            </a>
          )}
          <span className="edition">
            游城拓荒 · v{import.meta.env.VITE_APP_VERSION}
          </span>
          <button
            className="subtle-button audio-entry"
            onClick={() => setAudioSettings(true)}
            aria-label="声音设置"
          >
            声音
          </button>
          {display.phone && (
            <>
              {!android && (
                <button
                  className="subtle-button phone-fullscreen"
                  onClick={() =>
                    void (
                      display.nativeFullscreen
                        ? exitGameFullscreen()
                        : enterGameFullscreen()
                    ).catch(() => {})
                  }
                >
                  {display.nativeFullscreen ? "退出全屏" : "全屏"}
                </button>
              )}
              <button
                className="subtle-button phone-guide"
                onClick={() => setGuide("tutorial")}
              >
                指南
              </button>
            </>
          )}
          {practice.active ? (
            <span className="practice-status">本地实操练习</span>
          ) : (
            code &&
            token && (
              <span className={`connection ${net.status}`}>
                <i />
                {net.status === "online"
                  ? android
                    ? "本机"
                    : "已连接"
                  : net.status === "connecting"
                    ? "连接中"
                    : "等待连接"}
              </span>
            )
          )}
          {practice.active ? (
            <button className="subtle-button" onClick={practice.exit}>
              退出练习
            </button>
          ) : (
            <button
              className="subtle-button guide-entry"
              onClick={practice.start}
            >
              实操练习
            </button>
          )}
          <button
            className="subtle-button guide-entry"
            onClick={() => setGuide("tutorial")}
          >
            新手教程
          </button>
          <button
            className="subtle-button guide-entry"
            onClick={() => setGuide("lookup")}
          >
            功能查询
          </button>
          <button className="subtle-button" onClick={() => setHelp(true)}>
            规则速览 <span>↗</span>
          </button>
        </div>
      </header>
      {practice.active ? (
        <ErrorBoundary label="实操演习">
          <React.Suspense fallback={<TableLoading />}>
            <PracticeTable
              phone={display.phone}
              onExit={practice.exit}
              onLesson={practice.setLesson}
            />
          </React.Suspense>
        </ErrorBoundary>
      ) : maker.active ? (
        <ErrorBoundary label="创作台">
          <React.Suspense
            fallback={
              <main className="connection-screen" role="status">
                正在打开创作台…
              </main>
            }
          >
            <Creator
              phone={display.phone}
              onExit={maker.exit}
              onTable={maker.setTable}
            />
          </React.Suspense>
        </ErrorBoundary>
      ) : !code || !token ? (
        <ExpeditionEntry
          onDefaults={restoreDefaults}
          initialLobby={
            new URLSearchParams(location.search).get("view") === "lobby"
          }
          code={code}
          name={name}
          entryCode={entryCode}
          expansion={expansion}
          oripathy={oripathy}
          expert={expert}
          pendingRulings={pendingRulings}
          onPendingRulings={setPendingRulings}
          fanCards={fanCards}
          onFanCards={() => setFanWindow(true)}
          scenario={scenario}
          scenarioProblem={shortOf[0]}
          onScenario={() => setRulesWindow(true)}
          isPublic={isPublic}
          targetPlayers={targetPlayers}
          onPublic={setPublic}
          onPlayers={setPlayers}
          onDiscover={setDiscovery}
          onOripathy={(enabled) =>
            setMode({
              expansion: expansion || enabled,
              oripathy: enabled,
              expert,
            })
          }
          onExpert={(enabled) =>
            setMode({ expansion, oripathy, expert: enabled })
          }
          loading={loading}
          error={entryError}
          onName={setName}
          onCode={setEntryCode}
          onExpansion={(enabled) =>
            setMode({
              expansion: enabled,
              oripathy: enabled && oripathy,
              expert,
            })
          }
          onEnter={enter}
          onResumeGame={resumeSaved}
          onHome={home}
          onGuide={() => setGuide("tutorial")}
          onLookup={() => setGuide("lookup")}
          onSound={() => setAudioSettings(true)}
          onRules={() => setHelp(true)}
          onPractice={() => practice.start()}
          paused={!!guide || help || audioSettings || fanWindow || rulesWindow}
        />
      ) : activeRoom ? (
        <ErrorBoundary key={code} label="联机棋桌">
          <React.Suspense fallback={<TableLoading />}>
            <GameRoom
              net={net}
              phone={display.phone}
              overview={roomOverview}
              onBack={roomBack}
              onResume={resumeGame}
              onLeave={android ? undefined : leaveSeat}
              onHome={home}
            />
          </React.Suspense>
        </ErrorBoundary>
      ) : (
        <main className="connection-screen">
          <span className="brand-mark">▥</span>
          <h1>连接拓荒区 {code}</h1>
          <p>{net.error || "正在恢复你的玩家席位…"}</p>
          <button className="secondary-button" onClick={roomBack}>
            ← 返回联机大厅
          </button>
        </main>
      )}
      {discovery && (
        <LobbyWindow
          initialTab={discovery}
          mode={modeFor({ expansion, oripathy, expert })}
          name={name}
          onName={setName}
          match={matching}
          onJoin={joinPublic}
          onClose={() => setDiscovery(null)}
        />
      )}
      {rulesWindow && (
        <RulesWindow
          scenario={scenario}
          mode={{ expansion, oripathy, expert, fanCards }}
          players={targetPlayers}
          problems={shortOf}
          onChange={setScenario}
          onClose={() => setRulesWindow(false)}
        />
      )}
      {fanWindow && (
        <FanCardWindow
          selected={fanCards}
          onChange={(ids) => {
            setMode(fanMode(ids, { expansion, oripathy, expert }));
            setFanCards(ids);
          }}
          onClose={() => setFanWindow(false)}
        />
      )}
      {claimTarget && (
        <SeatClaimDialog
          roomId={claimTarget.id}
          seats={claimTarget.seats}
          name={name}
          onClaimed={(result) => {
            setClaimTarget(null);
            takeSeat(result.room.id, result.token);
          }}
          onClose={() => setClaimTarget(null)}
        />
      )}
      {!practice.active && net.claims[0] && (
        <SeatClaimPrompt
          key={net.claims[0].requestId}
          claim={net.claims[0]}
          onDecide={(approve) =>
            net.decideClaim(net.claims[0].requestId, approve)
          }
        />
      )}
      {help && (
        <Modal title="拓荒规则速览" onClose={() => setHelp(false)}>
          <div className="rule-summary">
            <TableChanges game={activeRoom?.game} />
            <p>
              全局 8
              回合。每回合盖放一张角色牌，依次进行两轮主要行动，再采集资源与收尾。先手可连续使用角色的策略与计谋，其他玩家选择其一。
            </p>
            <dl>
              <dt>部署与调度</dt>
              <dd>
                部署放置一次影响力；调度移动自己的影响力，最多两次。资源点须已探索，且不能有对手城市停靠。
              </dd>
              <dt>探索与移动</dt>
              <dd>
                探索支付沿途路费并选择事件结果。移动城市通常支付 3
                源石，清除经过航道与目标点的对手影响力。
              </dd>
              <dt>采集与建设</dt>
              <dd>
                选择有自己影响力或自己城市停靠的资源点，支付路费后采集；同一资源点一次采集只产出一次。建设可用牌面资源费用或金券费用。
              </dd>
              <dt>最终得分</dt>
              <dd>
                每区影响力独占最多的玩家得分，城市视为 2
                个影响力，平局不计分。每 9 源岩、8 源石、6 异铁、1 至纯源石各计
                1 分。
              </dd>
            </dl>
            <p>
              <a
                href="https://ak.hypergryph.com/boardgame_nomadcity"
                target="_blank"
                rel="noreferrer"
              >
                官方桌游网站 ↗
              </a>
              　
              <a
                href="https://prts.wiki/w/游城拓荒：铸基者"
                target="_blank"
                rel="noreferrer"
              >
                PRTS 资料 ↗
              </a>
            </p>
          </div>
        </Modal>
      )}
      {guide && (
        <Modal
          className="dossier-window guide-window"
          title="拓荒指南"
          onClose={() => setGuide(null)}
        >
          <ErrorBoundary label="拓荒指南" onClose={() => setGuide(null)}>
            <React.Suspense fallback={<p role="status">正在打开拓荒指南…</p>}>
              <HelpCenter
                initialMode={guide}
                onDone={() => setGuide(null)}
                onPractice={() => {
                  setGuide(null);
                  practice.start();
                }}
              />
            </React.Suspense>
          </ErrorBoundary>
        </Modal>
      )}
      <SceneMotion
        room={activeRoom}
        entered={!!(code && token)}
        practice={practice.active}
        lesson={
          practice.lesson === -1
            ? "完整实战 · 八回合拓荒"
            : `第 ${practice.lesson + 1} 课 · ${PRACTICE_LESSONS[practice.lesson].title}`
        }
      />
      {audioSettings && (
        <Modal
          className="dossier-window audio-window"
          title="声音与音乐"
          onClose={() => setAudioSettings(false)}
        >
          <AudioSettings />
        </Modal>
      )}
      <AskWindow />
    </div>
  );
}
const startInLobby =
  online &&
  !currentCode() &&
  new URLSearchParams(location.search).get("find") === "rooms";
function start(android?: LocalClient) {
  const game = (
    <EntryBootstrap defer={startInLobby}>
      <App android={android} />
    </EntryBootstrap>
  );
  createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <ErrorBoundary label="游戏界面">
        {location.pathname === "/client" || online ? (
          <React.Suspense fallback={<TableLoading />}>
            <ClientEntry>{game}</ClientEntry>
          </React.Suspense>
        ) : (
          game
        )}
      </ErrorBoundary>
    </React.StrictMode>,
  );
}
// The workshop's own card packs come first, for the lists to know them; a
// browser that keeps none, or takes too long, still opens the game.
void Promise.race([
  loadMyPacks().catch((error) => console.error("卡包读取失败", error)),
  new Promise((done) => setTimeout(done, 4000)),
]).then(async () =>
  start(
    import.meta.env.MODE === "android"
      ? await import("./android/local.ts")
      : undefined,
  ),
);
