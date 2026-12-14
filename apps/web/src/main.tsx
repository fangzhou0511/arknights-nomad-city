import { assetUrl } from "./resource-media.ts";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  PLAYER_COLORS,
  PLAYER_SYMBOLS,
  RESOURCE_NAMES,
} from "../../../packages/rules/src/data.ts";
import type {
  InfluencePlacement,
  LegalAction,
  PlayerView,
  Resource,
} from "../../../packages/rules/src/types.ts";
import { readCredential, saveCredential, useRoom } from "./network.ts";
import { ReviewBar, ReviewMissing } from "./components/ReviewBar.tsx";
import "./review.css";
import { SeatClaimDialog, SeatClaimPrompt } from "./components/SeatClaim.tsx";
import {
  EndGamePrompt,
  EndedNotice,
  SaveScreen,
  TableVotePrompt,
} from "./components/SaveScreen.tsx";
import { EnterprisePanel } from "./components/EnterprisePanel.tsx";
import {
  ActionComposer,
  type CardDetail,
} from "./components/ActionComposer.tsx";
import { OripathyPanel } from "./components/OripathyPanel.tsx";
import { EventEncounter } from "./components/EventEncounter.tsx";
import { InvestmentDesk, isInvestment } from "./components/InvestmentDesk.tsx";
import {
  PlacementPreview,
  placementOptions,
} from "./components/PlacementPreview.tsx";
import { TableFeedback } from "./components/TableFeedback.tsx";
import { CardArtwork } from "./components/CardArtwork.tsx";
import { RoleHand } from "./components/RoleHand.tsx";
import { SiteActionMenu } from "./components/SiteActionMenu.tsx";
import {
  RegionInfluencePanel,
  type RegionFocus,
} from "./components/RegionInfluence.tsx";
import { TableDashboard } from "./components/TableDashboard.tsx";
import { RoomChat } from "./components/RoomChat.tsx";
import { MarkerBox } from "./components/MarkerBox.tsx";
import { CityPanel } from "./components/CityPanel.tsx";
import {
  ExpeditionAtmosphere,
  ExpeditionEntry,
} from "./components/ExpeditionEntry.tsx";
import { RoomLobby } from "./components/RoomLobby.tsx";
import { LobbyWindow } from "./components/LobbyWindow.tsx";
import { FanCardWindow } from "./components/FanCardWindow.tsx";
import { fanAllowed, fanMode } from "../../../packages/shared/fan-cards.ts";
import { useMatchmaking } from "./useMatchmaking.ts";
import { lobbyRequest } from "./lobby-api.ts";
import {
  modeFor,
  type LobbyFilters,
  type PlayerCount,
} from "../../../packages/shared/lobby.ts";
import type { RoomView } from "./network.ts";
import { Modal } from "./components/Modal.tsx";
import { BatchChoices } from "./components/BatchChoices.tsx";
import { HelpCenter, type GuideMode } from "./components/HelpCenter.tsx";
import { usePractice } from "./usePractice.ts";
import { PRACTICE_LESSONS } from "./practice.ts";
import { PracticeGuide } from "./components/PracticeGuide.tsx";
import { SceneMotion, buttonFeedback } from "./components/SceneMotion.tsx";
import { EntryBootstrap } from "./components/EntryBootstrap.tsx";
import { AudioSettings } from "./components/AudioSettings.tsx";
import { GameSoundFeedback } from "./components/GameSoundFeedback.tsx";
import { RoleSkillReveal } from "./components/RoleSkillReveal.tsx";
import { gameAudio } from "./audio.ts";
import { GameBrand } from "./components/GameBrand.tsx";
import {
  useDisplayMode,
  displaySnapshot,
  enterGameFullscreen,
  exitGameFullscreen,
} from "./display-mode.ts";
import { ResourceStock } from "./components/ResourceStock.tsx";
import { useMapTouch } from "./useMapTouch.ts";
import { InvitationPass } from "./components/InvitationPass.tsx";
import { BoardMap, mapBounds } from "./components/BoardMap.tsx";
import { RoutePanel } from "./components/MapRoutes.tsx";
import {
  ActiveEntrepreneur,
  BoardEdgeHints,
  RoundRail,
  NumberTimeline,
  TurnAnnouncement,
} from "./components/TableMotion.tsx";
import {
  SupplyWindow,
  useTableReceipt,
  ReceiptContents,
} from "./components/SupplyWindow.tsx";
import { DiceNotice, useDiceNotice } from "./components/DiceRoll.tsx";
import "./style.css";
import "./table-windows.css";
import "./table-motion.css";
import "./table-fan.css";
import "./city-inspector.css";
import "./enterprise-showcase.css";
import "./expedition-entry.css";
import "./guide-motion.css";
import "./action-dossier.css";
import "./event-encounter.css";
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
import { FloatingWindow } from "./components/FloatingWindow.tsx";
import "./table-info.css";
import { Journal, RoundSummary } from "./components/Journal.tsx";
import { JournalFind } from "./components/JournalFind.tsx";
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
import { PhonePages } from "./components/PhonePages.tsx";
import { EntrepreneurPortrait } from "./components/EntrepreneurPortrait.tsx";
import {
  InfluencePreview,
  type InfluenceTransfer,
} from "./components/InfluenceDrag.tsx";
import { LabLadder } from "./components/LabLadder.tsx";
import {
  RHINE_BOARD_IMAGE,
  RhineLabDetail,
} from "./components/RhineLabBoard.tsx";
import { enterpriseForImage } from "./components/EnterpriseChoices.tsx";
import { enterpriseLadder } from "./components/enterprise-content.ts";

// Width of the round rail beside the map, gap included.
const ROUND_RAIL_WIDTH = 34;
const phaseNames: Record<string, string> = {
  setup: "开局入场",
  select: "角色盖放",
  actions: "玩家行动",
  harvest: "采集资源",
  cleanup: "回合收尾",
  finished: "拓荒结算",
  lobby: "集结中",
};
function currentCode() {
  return (
    /^\/room\/([A-Z0-9]{6})$/i.exec(location.pathname)?.[1].toUpperCase() ?? ""
  );
}
function Marker({ seat }: { seat: number }) {
  return (
    <span className="marker" style={{ color: PLAYER_COLORS[seat] }}>
      {PLAYER_SYMBOLS[seat]}
    </span>
  );
}
function App() {
  const display = useDisplayMode();
  const [code, setCode] = useState(currentCode);
  const [token, setToken] = useState(() => readCredential(currentCode()));
  const [name, setName] = useState(
    () => localStorage.getItem("nomad:nickname") ?? "",
  );
  const [entryCode, setEntryCode] = useState(currentCode);
  const [expansion, setExpansion] = useState(false);
  const [oripathy, setOripathy] = useState(false);
  const [expert, setExpert] = useState(true);
  // Stays false while the lobby's trial-rulings switch is hidden (see ExpeditionPermit).
  const [pendingRulings, setPendingRulings] = useState(false);
  const [fanCards, setFanCards] = useState<string[]>([]);
  const [fanWindow, setFanWindow] = useState(false);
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
  const [isPublic, setPublic] = useState(false);
  const [targetPlayers, setPlayers] = useState<PlayerCount>(null);
  const [discovery, setDiscovery] = useState<"match" | "rooms" | null>(null);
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
  const net = useRoom(code, token);
  function takeSeat(id: string, credential: string) {
    saveCredential(id, credential);
    localStorage.setItem("nomad:nickname", name.trim());
    history.pushState({}, "", `/room/${id}`);
    setDiscovery(null);
    setCode(id);
    setToken(credential);
    setRoomOverview(false);
  }
  const matching = useMatchmaking(takeSeat, !code);
  useEffect(() => {
    if (matching.active && !code) setDiscovery("match");
  }, [matching.active, code, token]);
  async function joinPublic(id: string, filters: LobbyFilters) {
    const saved = readCredential(id);
    const result = await lobbyRequest<{ room: RoomView; token: string }>(
      `/api/rooms/${id}/join`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(saved ? { Authorization: `Bearer ${saved}` } : {}),
        },
        body: JSON.stringify({ name, publicJoin: true, ...filters }),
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
    localStorage.removeItem(`nomad:seat:${code}`);
    localStorage.removeItem(`nomad:pending:${code}`);
    history.pushState({}, "", "/?view=lobby");
    setCode("");
    setToken("");
    setEntryCode("");
    setRoomOverview(false);
  }
  const practice = usePractice();
  const activeRoom = net.room?.id === code ? net.room : null;
  const playing =
    practice.active || !!(code && token && activeRoom?.game && !roomOverview);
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
  async function enter(join: boolean) {
    setLoading(true);
    setEntryError("");
    try {
      const id = entryCode.trim().toUpperCase();
      if (join && !/^[A-Z0-9]{6}$/.test(id))
        throw new Error("房间码需要 6 位字母或数字");
      const saved = join ? readCredential(id) : "";
      if (saved) {
        history.pushState({}, "", `/room/${id}`);
        setRoomOverview(false);
        setCode(id);
        setToken(saved);
        return;
      }
      const response = await fetch(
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
            fanCards,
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
      history.pushState({}, "", `/room/${result.room.id}`);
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
    history.pushState({}, "", "/");
    setCode("");
    setToken("");
    setEntryCode("");
    setRoomOverview(false);
  }
  function roomBack() {
    if (activeRoom?.game && !roomOverview) {
      history.pushState({}, "", `/room/${code}?view=lobby`);
      setRoomOverview(true);
    } else {
      history.pushState({}, "", "/?view=lobby");
      setEntryCode(code);
      setCode("");
      setToken("");
      setRoomOverview(false);
    }
  }
  /** Opens a saved game from the entry page with its stored seat. */
  function resumeSaved(id: string) {
    history.pushState({}, "", `/room/${id}`);
    setRoomOverview(false);
    setEntryCode(id);
    setCode(id);
    setToken(readCredential(id));
  }
  function resumeGame() {
    history.pushState({}, "", `/room/${code}`);
    setRoomOverview(false);
  }
  return (
    <div
      className={`app-shell ${playing ? "playing-table" : "expedition-shell"} ${display.phone ? "phone-layout" : ""}`}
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
          <span className="edition">
            第 105 号拓荒区 · v{import.meta.env.VITE_APP_VERSION}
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
                  ? "已连接"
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
        <GameRoom
          key={`practice-${practice.snapshot.lesson}-${practice.attempt}`}
          net={practice.net}
          training={<PracticeGuide practice={practice} />}
          phone={display.phone}
          onBack={practice.exit}
        />
      ) : !code || !token ? (
        <ExpeditionEntry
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
          onPractice={() => practice.start()}
          paused={!!guide || help || audioSettings || fanWindow}
        />
      ) : activeRoom ? (
        <GameRoom
          net={net}
          phone={display.phone}
          overview={roomOverview}
          onBack={roomBack}
          onResume={resumeGame}
          onLeave={leaveSeat}
          onHome={home}
        />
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
          <HelpCenter
            initialMode={guide}
            onDone={() => setGuide(null)}
            onPractice={() => {
              setGuide(null);
              practice.start();
            }}
          />
        </Modal>
      )}
      <SceneMotion
        room={activeRoom}
        entered={!!(code && token)}
        practice={practice.active}
        lesson={`第 ${practice.snapshot.lesson + 1} 课 · ${PRACTICE_LESSONS[practice.snapshot.lesson].title}`}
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
    </div>
  );
}
/**
 * The journal always opens just right of the round track, near the top of the
 * screen, so it is found in the same place every time. The spot is on the
 * screen, not on the map: zooming or panning the map does not move it.
 */
function journalSpot() {
  const rail = document.querySelector(".round-rail")?.getBoundingClientRect();
  return {
    x: Math.round((rail?.right ?? 48) + 10),
    y: Math.round(Math.max(rail?.top ?? 0, window.innerHeight * 0.1)),
  };
}

function GameRoom({
  net,
  training,
  phone = false,
  overview = false,
  onBack,
  onResume,
  onLeave,
  onHome,
}: {
  net: ReturnType<typeof useRoom>;
  training?: React.ReactNode;
  phone?: boolean;
  overview?: boolean;
  onBack: () => void;
  onResume?: () => void;
  onLeave?: () => Promise<void>;
  onHome?: () => void;
}) {
  const live = net.room!;
  // Reviewing a finished game (see ReviewBar): the table shows the game as
  // it stood at one journal entry, and nothing on it is sent to the room.
  const review = training ? null : net.review;
  const reviewing = !!review;
  const room = review?.view ? { ...live, game: review.view } : live;
  // Entering, stepping through and leaving a review swap the whole table;
  // its numbers jump rather than change, so they do not flash a change.
  const timeline = review?.view ? `review:${review.view.log.length}` : "live";
  if (reviewing) net = { ...net, send: () => {} };
  const canReview =
    !training &&
    !!live.game &&
    (live.game.phase === "finished" || !!live.ended);
  const game = room.game;
  const [invite, setInvite] = useState(false);
  // Ending the game and the save slots (see SaveScreen).
  const [saveScreen, setSaveScreen] = useState(false);
  const [endAsk, setEndAsk] = useState(false);
  const [endedSeen, setEndedSeen] = useState<string | null>(null);
  // A summary of each round as it ends while the table is open (see
  // RoundSummary). Opening or reloading the room shows none; earlier rounds
  // stay one click away in the log.
  const [summaryRound, setSummaryRound] = useState<number | null>(null);
  const roundSeen = useRef<{ room: string; done: number } | null>(null);
  useEffect(() => {
    if (!game || training || reviewing) return;
    const done = game.phase === "finished" ? game.round : game.round - 1;
    const seen = roundSeen.current;
    roundSeen.current = { room: room.id, done };
    if (seen?.room === room.id && done > seen.done && done >= 1)
      setSummaryRound(done);
  }, [game?.round, game?.phase, room.id, !!training]);
  const isHost = room.me === room.hostId;
  const tableOpen = !!game && !training && !!onHome;
  const myVote =
    room.vote &&
    room.me &&
    room.vote.voters.includes(room.me) &&
    !room.vote.approved.includes(room.me)
      ? room.vote
      : null;
  const [detail, setDetail] = useState<CardDetail | null>(null);
  const [cityPlayer, setCityPlayer] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<LegalAction | null>(null);
  const [batchSelected, setBatchSelected] = useState<string[]>([]);
  const [target, setTarget] = useState("");
  // Main actions offered on a clicked map site (see SiteActionMenu).
  const [siteMenu, setSiteMenu] = useState<{
    id: string;
    anchor: DOMRect | null;
  } | null>(null);
  const [preferredFacility, setPreferredFacility] = useState("");
  const [plannedCity, setPlannedCity] = useState<{
    target: string;
    optionId: string;
    label: string;
  } | null>(null);
  const [handOpen, setHandOpen] = useState(false);
  const [plannedInfluence, setPlannedInfluence] =
    useState<InfluenceTransfer | null>(null);
  const [plannedPlacement, setPlannedPlacement] =
    useState<InfluencePlacement | null>(null);
  const queuedPlacement = useRef<
    (InfluencePlacement & { revision: number }) | null
  >(null);
  const queuedInfluence = useRef<{
    from: string;
    to: string;
    revision: number;
    stage: "from" | "to";
  } | null>(null);
  const queuedMove = useRef<{
    target: string;
    optionId: string;
    revision: number;
    kind?: "city" | "explore";
  } | null>(null);
  // 复合动力系统 started from a map site: pay as chosen, then move there.
  const queuedComposite = useRef<{
    target: string;
    optionId: string;
    rock: number;
    revision: number;
    stage: "pay" | "city";
  } | null>(null);
  const { receipt, closeReceipt } = useTableReceipt(game, reviewing);
  const { roll, closeRoll } = useDiceNotice(game, reviewing);
  const [drawer, setDrawer] = useState<
    "supply" | "enterprise" | "oripathy" | null
  >(null);
  // The journal floats beside the table, so the map stays in view in a review.
  const [journalOpen, setJournalOpen] = useState(false);
  const [journalQuery, setJournalQuery] = useState("");
  const [interaction, setInteraction] = useState<
    "hand" | "action" | "event" | null
  >(null);
  const previousCities = useRef<Record<string, string | null>>({});
  const autoWindow = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tableFullscreen, setTableFullscreen] = useState(false);
  const table = useRef<HTMLElement>(null);
  const [zoom, setZoom] = useState(1);
  const touchMap = useMapTouch(zoom, setZoom, !phone);
  useEffect(() => {
    if (phone) {
      setZoom(1);
      boardViewport.current?.scrollTo(0, 0);
    }
  }, [phone]);
  const [boardSide, setBoardSide] = useState(650);
  const [mapGutter, setMapGutter] = useState(180);
  const [regionFocus, setRegionFocus] = useState<RegionFocus | null>(null);
  // A resource picked in the stock: its sites you can harvest light up.
  const [resourceFocus, setResourceFocus] = useState<Resource | null>(null);
  const boardViewport = useRef<HTMLDivElement>(null);
  const pan = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  // The journal follows new entries while it sits at the bottom. Scrolled up,
  // it stays where the reader is and counts what arrives below.
  const following = useRef(true);
  const journalTop = useRef(0);
  const seenLog = useRef(0);
  const [journalPinned, setJournalPinned] = useState(true);
  const [journalUnread, setJournalUnread] = useState(0);
  const followJournal = () => {
    following.current = true;
    setJournalPinned(true);
    setJournalUnread(0);
  };
  const onJournalScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const n = e.currentTarget;
    if (n.scrollHeight - n.scrollTop - n.clientHeight < 24) followJournal();
    else if (n.scrollTop < journalTop.current - 1) {
      following.current = false;
      setJournalPinned(false);
    }
    journalTop.current = n.scrollTop;
  };
  // Other seats can update readiness without dismissing this player's preview.
  const choiceContext = game?.parallel
    ? (game.parallel.choiceToken ?? `${game.parallel.id}:ready`)
    : game?.revision;
  useEffect(() => {
    setTarget("");
    setConfirm(null);
    setBatchSelected([]);
    setPlannedInfluence(null);
    setPlannedPlacement(null);
    const decision = game?.decision;
    const isMine = decision?.playerId === room.me;
    if (
      isMine &&
      ["select-role", "trim", "o:cover-flow"].includes(decision?.kind ?? "")
    )
      setHandOpen(true);
    const moved = game?.players.some(
      (p) =>
        Object.prototype.hasOwnProperty.call(previousCities.current, p.id) &&
        p.city &&
        previousCities.current[p.id] !== p.city,
    );
    previousCities.current = Object.fromEntries(
      game?.players.map((p) => [p.id, p.city]) ?? [],
    );
    const shouldOpen =
      (isMine &&
        (decision?.kind === "event" || !game?.actions.some((a) => a.target)) &&
        !["select-role", "trim", "o:cover-flow", "toll", "harvest"].includes(
          decision?.kind ?? "",
        )) ||
      // A special action or card that grants another main action opens the
      // window on the actions still open, instead of leaving only the map's
      // placement prompt (拓荒指挥中枢 read as "place influence now").
      (!!game && !decision && extraMains(game, room.me) > 0);
    const nextWindow = decision?.kind === "event" ? "event" : "action";
    // Show the landing before the resulting event covers the map. This changes
    // presentation timing only; the server choice remains pending throughout.
    if (
      moved &&
      shouldOpen &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setInteraction(null);
      autoWindow.current = setTimeout(() => {
        setInteraction((current) => current ?? nextWindow);
        autoWindow.current = null;
      }, 900);
      return () => {
        if (autoWindow.current) clearTimeout(autoWindow.current);
        autoWindow.current = null;
      };
    }
    setInteraction((current) => (shouldOpen ? nextWindow : null));
  }, [choiceContext, room.id]);
  useEffect(() => {
    if (overview) net.closeReview();
  }, [overview]);
  useEffect(() => {
    if (overview) {
      setInvite(false);
      setDetail(null);
      setCityPlayer(null);
      setDrawer(null);
      setJournalOpen(false);
      showInteraction(null);
    }
  }, [overview]);
  useEffect(() => {
    const changed = () => setTableFullscreen(!!document.fullscreenElement);
    changed();
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  useEffect(() => {
    const node = boardViewport.current;
    if (!node) return;
    const resize = () => {
      // Off the phone, the round rail stands beside the map.
      const size = Math.min(
        node.clientWidth - (phone ? 0 : ROUND_RAIL_WIDTH),
        node.clientHeight * (game ? mapBounds(game).w / mapBounds(game).h : 1),
      );
      setBoardSide(size);
      setMapGutter(Math.max(100, (node.clientWidth - size) / 2 - 10));
    };
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    resize();
    return () => observer.disconnect();
  }, [!!game, game?.players.length, overview, phone]);
  useEffect(() => {
    // Opening the journal starts at the latest entry, following.
    if (journalOpen) followJournal();
  }, [journalOpen]);
  useEffect(() => {
    const count = live.game?.log.length ?? 0;
    const added = count - seenLog.current;
    seenLog.current = count;
    const node = scroll.current;
    if (!node) return;
    // In a review the journal opens at the entry on the table.
    const at = review ? node.querySelector(`[data-seq="${review.seq}"]`) : null;
    if (at) at.scrollIntoView({ block: "center" });
    else if (following.current) node.scrollTop = node.scrollHeight;
    else if (added > 0) setJournalUnread((n) => n + added);
  }, [live.game?.log.length, journalOpen, review?.seq]);
  useEffect(() => {
    const pending = queuedMove.current;
    if (!pending || !game || net.busy || net.status !== "online") return;
    if (net.error) {
      queuedMove.current = null;
      return;
    }
    if (game.revision === pending.revision) return;
    queuedMove.current = null;
    // A confirmed drag authorizes exactly the advertised city option after
    // starting its main action. If anything differs, leave the server choice open.
    const legal =
      game.decision?.kind === (pending.kind ?? "city") &&
      game.revision === pending.revision + 1
        ? game.actions.find(
            (a) =>
              a.target === pending.target &&
              a.command.optionId === pending.optionId,
          )
        : undefined;
    if (legal) net.send("command", { command: legal.command });
  }, [game?.revision, net.busy, net.status, net.error]);
  useEffect(() => {
    const pending = queuedComposite.current;
    if (!pending || !game || net.busy || net.status !== "online") return;
    if (net.error) {
      queuedComposite.current = null;
      return;
    }
    if (game.revision === pending.revision) return;
    // Answer only the very next choice, and only with what the menu showed;
    // anything else leaves the choice open in the action window.
    const legal =
      game.decision?.playerId === game.me &&
      game.revision === pending.revision + 1
        ? pending.stage === "pay"
          ? game.decision.kind === "composite-payment"
            ? game.actions.find(
                (a) => a.command.optionId === String(pending.rock),
              )
            : undefined
          : game.decision.kind === "city"
            ? game.actions.find(
                (a) =>
                  a.target === pending.target &&
                  a.command.optionId === pending.optionId,
              )
            : undefined
        : undefined;
    queuedComposite.current =
      legal && pending.stage === "pay"
        ? { ...pending, stage: "city", revision: game.revision }
        : null;
    if (legal) net.send("command", { command: legal.command });
  }, [game?.revision, net.busy, net.status, net.error]);
  // A placement whose free slots are all on one site leaves nothing to
  // decide (slots on a site are interchangeable): place it at once, like
  // the influence left after a city move or a road placement from a card.
  const autoPlaced = useRef(-1);
  useEffect(() => {
    if (!game || net.busy || net.status !== "online" || net.error) return;
    if (game.decision?.kind !== "place" || game.decision.playerId !== game.me)
      return;
    if (queuedPlacement.current || autoPlaced.current === game.revision) return;
    const [only] = game.actions;
    if (
      !only?.target ||
      !only.command.optionId ||
      game.actions.some((a) => a.target !== only.target)
    )
      return;
    autoPlaced.current = game.revision;
    setPlannedPlacement(null);
    setConfirm(null);
    setTarget("");
    net.send("command", { command: only.command });
  }, [game?.revision, net.busy, net.status, net.error]);
  useEffect(() => {
    const pending = queuedPlacement.current;
    if (!pending || !game || net.busy || net.status !== "online") return;
    if (net.error) {
      queuedPlacement.current = null;
      return;
    }
    if (game.revision === pending.revision) return;
    queuedPlacement.current = null;
    // The user confirmed this exact slot. Only finish that choice after the
    // acknowledged deploy action; an unexpected state leaves placement pending.
    const legal =
      game.revision === pending.revision + 1 && game.decision?.kind === "place"
        ? game.actions.find(
            (a) =>
              a.target === pending.target &&
              a.command.optionId === pending.optionId,
          )
        : undefined;
    if (legal) net.send("command", { command: legal.command });
  }, [game?.revision, net.busy, net.status, net.error]);
  useEffect(() => {
    if (!plannedPlacement) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        setPlannedPlacement(null);
        setConfirm(null);
        setTarget("");
      }
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [plannedPlacement]);
  useEffect(() => {
    const pending = queuedInfluence.current;
    if (!pending || !game || net.busy || net.status !== "online") return;
    if (net.error) {
      queuedInfluence.current = null;
      return;
    }
    if (game.revision === pending.revision) return;
    queuedInfluence.current = null;
    if (game.revision !== pending.revision + 1) return;
    const expectedKind = pending.stage === "from" ? "shift-from" : "shift-to";
    const optionId = pending.stage === "from" ? pending.from : pending.to;
    const legal =
      game.decision?.kind === expectedKind
        ? game.actions.find((a) => a.command.optionId === optionId)
        : undefined;
    if (!legal) return;
    if (pending.stage === "from")
      queuedInfluence.current = {
        ...pending,
        stage: "to",
        revision: game.revision,
      };
    net.send("command", { command: legal.command });
  }, [game?.revision, net.busy, net.status, net.error]);
  function showInteraction(value: "hand" | "action" | "event" | null) {
    if (autoWindow.current) clearTimeout(autoWindow.current);
    autoWindow.current = null;
    if (value === "hand") {
      setHandOpen(true);
      setInteraction(null);
    } else setInteraction(value);
  }
  function action(value: LegalAction) {
    if (net.busy || net.status !== "online") return;
    setConfirm(value);
    setPlannedCity(null);
    setPlannedInfluence(null);
    setPlannedPlacement(null);
  }
  function submit(
    confirmation: LegalAction | null,
    previews?: {
      placement: InfluencePlacement | null;
      city: NonNullable<PlayerView["cityDestinations"]>[number] | null;
      influence: InfluenceTransfer | null;
    },
  ) {
    const confirm = confirmation;
    const placement = previews ? previews.placement : plannedPlacement;
    const city = previews ? previews.city : plannedCity;
    const influence = previews ? previews.influence : plannedInfluence;
    if (!confirm || net.busy || net.status !== "online") return;
    // Keep previews local. Submit only a choice still present in this player's view.
    const legal = game?.actions.find(
      (a) =>
        a.id === confirm.id &&
        JSON.stringify(a.command) === JSON.stringify(confirm.command),
    );
    if (legal) {
      if (
        placement &&
        legal.command.type === "main" &&
        legal.command.action === "deploy"
      ) {
        if (
          !game?.influencePlacements?.some(
            (p) =>
              p.optionId === placement.optionId &&
              p.target === placement.target,
          )
        )
          return;
        queuedPlacement.current = {
          ...placement,
          revision: game.revision,
        };
      }
      setPlannedPlacement(null);
      if (influence && game?.decision?.kind !== "shift-to")
        queuedInfluence.current = {
          ...influence,
          revision: game!.revision,
          stage: legal.command.type === "main" ? "from" : "to",
        };
      if (["select-role", "o:cover-flow"].includes(game?.decision?.kind ?? ""))
        setHandOpen(false);
      setPlannedInfluence(null);
      if (
        city &&
        legal.command.type === "main" &&
        legal.command.action === "city"
      )
        queuedMove.current = { ...city, revision: game!.revision };
      setPlannedCity(null);
      net.send("command", { command: legal.command });
      showInteraction(null);
    }
    setConfirm(null);
  }
  function commit() {
    submit(confirm);
  }
  function commitBatch() {
    const batch = game?.decision?.batch;
    if (
      !batch ||
      batchSelected.length !== batch.count ||
      net.busy ||
      net.status !== "online"
    )
      return;
    net.send("command", {
      command: { type: "choose-many", optionIds: batchSelected },
    });
  }
  async function fullscreen() {
    if (displaySnapshot().fullscreen) await exitGameFullscreen();
    else await enterGameFullscreen();
  }
  const me = game?.players.find((p) => p.id === room.me);
  const activeId = game?.parallel
    ? (room.me ?? undefined)
    : (game?.decision?.playerId ?? game?.players[game.active]?.id);
  const activeName = room.seats.find((p) => p.id === activeId)?.name;
  const decision = game?.decision;
  const parallelReady = !!game?.parallel?.ready.includes(room.me!);
  const parallelStatus =
    parallelReady && game?.parallel
      ? game.parallel.kind === "select-role"
        ? "角色已盖放"
        : "采集方案已确认"
      : null;
  const waitingNames = game?.parallel?.participants
    .filter((id) => !game.parallel!.ready.includes(id))
    .map((id) => room.seats.find((p) => p.id === id)?.name)
    .join("、");
  const waiting =
    !!game &&
    (reviewing ||
      (game.phase !== "finished" &&
        (game.parallel ? parallelReady : activeId !== room.me)));
  const choosingHand =
    decision?.playerId === room.me &&
    ["select-role", "trim", "o:cover-flow"].includes(decision.kind);
  // A fund investment (Thiago) gets a window of its own while it lasts.
  const investing =
    interaction === "action" &&
    !waiting &&
    decision?.playerId === room.me &&
    isInvestment(decision);
  const boardChoice =
    decision?.kind !== "event" &&
    (game?.actions.some((a) => a.target) ?? false);
  const openAction = () => {
    if (plannedPlacement) {
      setPlannedPlacement(null);
      setConfirm(null);
      setTarget("");
    }
    showInteraction(
      choosingHand ? "hand" : decision?.kind === "event" ? "event" : "action",
    );
  };
  const placements = game ? placementOptions(game) : [];
  // Pieces are picked on the map, so giving up the move needs a way there too.
  const skipShift =
    decision?.kind === "shift-from"
      ? game?.actions.find((a) => a.command.optionId === "skip")
      : undefined;
  const selectPlacement = (choice: InfluencePlacement, quick = false) => {
    if (
      !game ||
      net.busy ||
      net.status !== "online" ||
      !placements.some(
        (p) => p.optionId === choice.optionId && p.target === choice.target,
      )
    )
      return;
    const legal =
      game.decision?.kind === "place"
        ? game.actions.find((a) => a.command.optionId === choice.optionId)
        : game.actions.find(
            (a) => a.command.type === "main" && a.command.action === "deploy",
          );
    if (!legal) return;
    if (quick) {
      submit(legal, { placement: choice, city: null, influence: null });
      return;
    }
    setTarget(choice.target);
    setConfirm(legal);
    setPlannedPlacement(choice);
    setPlannedCity(null);
    setPlannedInfluence(null);
    showInteraction(null);
  };
  const chooseSite = (id: string) => {
    if (!game) return;
    const placement = placements.find((p) => p.target === id);
    if (placement) {
      selectPlacement(placement);
      return;
    }
    const actions = boardChoice
      ? game.actions.filter((a) => a.target === id)
      : [];
    if (
      !actions.length &&
      game.explorationTargets?.some((p) => p.target === id)
    ) {
      setTarget(id);
      setConfirm(null);
      setDetail(null);
      showInteraction(null);
      return;
    }
    if (actions.length) {
      if (decision?.kind === "harvest") {
        if (!net.busy && net.status === "online")
          net.send("command", { command: actions[0].command });
        return;
      }
      setTarget(id);
      setConfirm(actions.length === 1 ? actions[0] : null);
      if (!["city", "explore", "initial-node"].includes(decision?.kind ?? ""))
        showInteraction("action");
    } else {
      const site = game.sites[id];
      const city = game.players.find((p) => p.city === id);
      setDetail({
        title: id,
        text: `${game.board.nodes.some((n) => n.id === id) ? "资源点" : "航道"} · ${site.resource ? `${site.amount} ${RESOURCE_NAMES[site.resource]}` : "等待探索"}${city ? ` · ${city.name} 的城市` : ""}${site.publicRoad ? " · 公路免费通行" : ""}`,
      });
    }
  };
  /**
   * A click on the map: where the city can move or a site can be explored,
   * offer every main action open there beside the site, with its cost;
   * anything else keeps the earlier one-step choice.
   */
  const pickSite = (id: string) => {
    if (
      game &&
      !net.busy &&
      net.status === "online" &&
      (game.cityDestinations?.some((d) => d.target === id) ||
        game.compositeMove?.destinations.some((d) => d.target === id) ||
        game.explorationTargets?.some((p) => p.target === id))
    ) {
      setSiteMenu({
        id,
        anchor:
          document
            .querySelector(`[data-site-id="${id}"]`)
            ?.getBoundingClientRect() ?? null,
      });
      return;
    }
    chooseSite(id);
  };
  /** Explores the site as the main action; false when it cannot be explored. */
  const exploreSite = (id: string) => {
    if (!game || net.busy || net.status !== "online") return false;
    const exploration = game.explorationTargets?.find((p) => p.target === id);
    if (!exploration) return false;
    const main = game.actions.find(
      (a) => a.command.type === "main" && a.command.action === "explore",
    );
    if (!main) return true;
    queuedMove.current = {
      ...exploration,
      revision: game.revision,
      kind: "explore",
    };
    submit(main, { placement: null, city: null, influence: null });
    return true;
  };
  const quickSite = (id: string) => {
    if (!game || net.busy || net.status !== "online") return;
    // A double click only acts when the site offers one thing to do. Where it
    // offers more, such as moving the city there or placing influence, it
    // opens the same choice a single click does, however often it is pressed.
    const offers = [
      placements.some((p) => p.target === id),
      game.cityDestinations?.some((d) => d.target === id),
      game.compositeMove?.destinations.some((d) => d.target === id),
      game.explorationTargets?.some((p) => p.target === id),
    ].filter(Boolean).length;
    if (offers > 1) {
      pickSite(id);
      return;
    }
    if (exploreSite(id)) return;
    if (["explore", "initial-node"].includes(game.decision?.kind ?? "")) {
      const option = game.actions.find((a) => a.target === id);
      if (option)
        submit(option, { placement: null, city: null, influence: null });
      return;
    }
    const slot = placements.find((p) => p.target === id);
    if (slot) selectPlacement(slot, true);
  };
  return (
    <NumberTimeline.Provider value={timeline}>
      <div
        className={`room-toolbar ${game && !overview ? "in-game" : ""}`}
        data-revision={room.revision}
      >
        <div>
          <button
            className="room-back"
            onClick={onBack}
            aria-label={
              training
                ? "返回练习前页面"
                : game && !overview
                  ? "返回房间大厅"
                  : "返回联机大厅"
            }
          >
            ← <span>{game && !overview ? "房间大厅" : "返回"}</span>
          </button>
          <span className="eyebrow">PRIVATE EXPEDITION</span>
          <span className="room-code">{room.id}</span>
          {!training && (
            <button
              className="subtle-button"
              onClick={() => {
                setInvite(true);
              }}
            >
              邀请朋友 ↗
            </button>
          )}
          {training && <span className="practice-room-note">独立练习桌</span>}
          {tableOpen && (
            <button
              className="subtle-button"
              onClick={() => setSaveScreen(true)}
            >
              存档
            </button>
          )}
          {tableOpen && isHost && !room.ended && game.phase !== "finished" && (
            <button
              className="subtle-button"
              disabled={!!room.vote}
              onClick={() => setEndAsk(true)}
            >
              结束游戏
            </button>
          )}
          {tableOpen && room.vote && room.vote.by === room.me && (
            <span className="table-request" role="status">
              等待其他玩家确认{room.vote.label}…
            </span>
          )}
          {tableOpen && room.ended && (
            <span className="table-request">本局已结束</span>
          )}
        </div>
        <div className="room-meta">
          {!training && (
            <span>
              {room.oripathy
                ? `感染者${room.expert ? " · 企业家抉择" : " · 常规玩法"}`
                : room.expansion
                  ? "铸基者 + 企业扩展"
                  : "铸基者 · 基础版"}
            </span>
          )}
          {game && !training && (
            <strong>
              第 {game.round} / 8 回合 · {phaseNames[game.phase]}
            </strong>
          )}
        </div>
      </div>
      {net.error && (
        <div className="error-banner" role="alert">
          {net.error}
          <button onClick={net.clearError} aria-label="关闭错误提示">
            ×
          </button>
        </div>
      )}
      {game && summaryRound !== null && !receipt && (
        <RoundSummary
          game={live.game ?? game}
          round={summaryRound}
          onClose={() => setSummaryRound(null)}
        />
      )}
      {tableOpen && endAsk && (
        <EndGamePrompt
          onClose={() => setEndAsk(false)}
          onSave={() => {
            setEndAsk(false);
            setSaveScreen(true);
          }}
          onEnd={() => {
            setEndAsk(false);
            net.send("end-game");
          }}
        />
      )}
      {tableOpen && saveScreen && (
        <SaveScreen
          room={room}
          disabled={net.busy || net.status !== "online"}
          phaseName={(phase) => phaseNames[phase] ?? phase}
          onSave={() => net.send("save-game")}
          onEnd={() => net.send("end-game")}
          onLoad={(save) => net.send("load-save", { saveId: save.id })}
          onDelete={(save) => net.send("delete-save", { saveId: save.id })}
          onHome={onHome!}
          onClose={() => setSaveScreen(false)}
        />
      )}
      {tableOpen && myVote && (
        <TableVotePrompt
          key={myVote.id}
          room={room}
          onDecide={(approve) =>
            net.send("table-vote", { voteId: myVote.id, approve })
          }
        />
      )}
      {tableOpen &&
        room.ended &&
        !saveScreen &&
        endedSeen !== room.ended.at && (
          <EndedNotice
            room={room}
            onSaves={() => {
              setEndedSeen(room.ended!.at);
              setSaveScreen(true);
            }}
            onHome={onHome!}
            onClose={() => setEndedSeen(room.ended!.at)}
          />
        )}
      {!game || overview ? (
        <RoomLobby
          room={room}
          busy={net.busy}
          status={net.status}
          onResume={onResume}
          onLeave={!training ? onLeave : undefined}
          onSettings={
            !training
              ? (isPublic, targetPlayers) =>
                  net.send("lobby-settings", { isPublic, targetPlayers })
              : undefined
          }
          onReady={() =>
            net.send("ready", {
              ready: !room.seats.find((s) => s.id === room.me)?.ready,
            })
          }
          onStart={() => net.send("start")}
          onInvite={() => {
            setInvite(true);
          }}
        />
      ) : (
        <main
          className={`game-layout ${reviewing ? "is-reviewing" : ""}`}
          ref={table}
        >
          {review && live.game && (
            <ReviewBar
              game={live.game}
              review={review}
              onStep={net.requestReview}
              onJournal={() => setJournalOpen(true)}
              onExit={net.closeReview}
            />
          )}
          {review && <ReviewMissing review={review} onExit={net.closeReview} />}
          {phone && (
            <div className="phone-resource-hud">
              <ResourceStock wallet={me!.wallet} />
              <button
                popoverTarget="phone-dashboard"
                aria-label="查看资源、玩家与城市"
                aria-haspopup="dialog"
              >
                <MarkerBox
                  key={me!.id}
                  count={me!.availableMarkers}
                  seat={me!.seat}
                />
                {game.phase === "finished" ? "终局详情" : "配件盘"}
              </button>
            </div>
          )}
          {phone && (
            <div className="phone-phase-bar">
              <span>
                <EntrepreneurPortrait
                  player={
                    game.players.find((p) => p.id === activeId) ??
                    game.players[0]
                  }
                />
                {activeId === game.players[game.first]?.id && (
                  <img src={assetUrl("/assets/president.webp")} alt="大总统" />
                )}
                第 {game.round}/8 回合 ·
                <span aria-live="polite">
                  {parallelStatus ?? phaseNames[game.phase]}
                </span>
              </span>
              <button popoverTarget="phone-score-reference">
                回合与终局计分 ▾
              </button>
            </div>
          )}
          {phone && (
            <div
              id="phone-score-reference"
              className="phone-score-reference"
              popover="auto"
              role="dialog"
              aria-label="回合与终局计分"
            >
              <header>
                <strong>回合与终局计分</strong>
                <button
                  popoverTarget="phone-score-reference"
                  popoverTargetAction="hide"
                  aria-label="关闭计分说明"
                >
                  ×
                </button>
              </header>
              <PhonePages label="计分说明">
                <BoardEdgeHints game={game} expanded />
              </PhonePages>
            </div>
          )}
          <section
            className="table-area"
            style={{ "--map-gutter": `${mapGutter}px` } as React.CSSProperties}
          >
            {training}
            {!training && (
              <RoomChat
                key={live.id}
                net={net}
                compact={phone || mapGutter < 165 || zoom !== 1}
                phone={phone}
              />
            )}
            {!phone && (
              <div
                className="board-toolbar"
                id="phone-camera-controls"
                popover={phone ? "auto" : undefined}
              >
                <div>
                  <span className="phase-dot" />
                  <strong>
                    {game.phase === "finished"
                      ? "拓荒结束"
                      : game.parallel
                        ? parallelReady
                          ? "已确认，等待全员"
                          : "所有玩家同时选择"
                        : waiting
                          ? `${activeName} 正在${phaseNames[game.phase]}`
                          : "轮到你了"}
                  </strong>
                  <span className="muted">
                    {game.phase === "actions"
                      ? `第 ${game.lap} 轮主要行动`
                      : phaseNames[game.phase]}
                  </span>
                </div>
                <div className="zoom-controls">
                  <button
                    onClick={() => setZoom(Math.max(1, zoom - 0.25))}
                    aria-label="缩小棋盘"
                  >
                    −
                  </button>
                  <span>{Math.round(zoom * 100)}%</span>
                  <button
                    onClick={() => setZoom(Math.min(3, zoom + 0.25))}
                    aria-label="放大棋盘"
                  >
                    +
                  </button>
                  <button onClick={() => setZoom(1)}>复位</button>
                  <button
                    onClick={() =>
                      void fullscreen().catch(() =>
                        setDetail({
                          title: "全屏棋桌",
                          text: "浏览器未允许全屏，可按 F11 放大游戏窗口。",
                        }),
                      )
                    }
                  >
                    {tableFullscreen ? "退出全屏" : "全屏棋桌"}
                  </button>
                </div>
              </div>
            )}
            <div
              className={`board-viewport ${zoom > 1 ? "can-pan" : ""}`}
              ref={boardViewport}
              {...touchMap}
              tabIndex={0}
              aria-label={
                phone
                  ? "完整棋盘，点选节点或拖动棋子"
                  : "棋盘视野，放大后可拖动空白处或使用滚动条"
              }
              onPointerDown={(e) => {
                if (
                  phone ||
                  zoom <= 1 ||
                  e.button !== 0 ||
                  (e.target as Element).closest(
                    ".board-hit, .deployment-slot, .city-drag-handle, .influence-drag-handle",
                  )
                )
                  return;
                pan.current = {
                  x: e.clientX,
                  y: e.clientY,
                  left: e.currentTarget.scrollLeft,
                  top: e.currentTarget.scrollTop,
                };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!pan.current) return;
                e.currentTarget.scrollLeft =
                  pan.current.left - e.clientX + pan.current.x;
                e.currentTarget.scrollTop =
                  pan.current.top - e.clientY + pan.current.y;
              }}
              onPointerUp={(e) => {
                pan.current = null;
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  e.currentTarget.releasePointerCapture(e.pointerId);
              }}
              onPointerCancel={() => {
                pan.current = null;
              }}
            >
              <div className="board-stage">
                {!phone && <RoundRail game={game} />}
                <div
                  className="board-surface"
                  style={{
                    width: `${boardSide * zoom}px`,
                    aspectRatio: `${mapBounds(game).w} / ${mapBounds(game).h}`,
                  }}
                >
                  <img
                    className="board-terrain"
                    style={{
                      width: `${(1000 / mapBounds(game).w) * 100}%`,
                      height: `${(1000 / mapBounds(game).h) * 100}%`,
                      left: `${(-mapBounds(game).x / mapBounds(game).w) * 100}%`,
                      top: `${(-mapBounds(game).y / mapBounds(game).h) * 100}%`,
                    }}
                    src={assetUrl("/assets/terrain-margin-v1.webp")}
                    sizes={`${boardSide * zoom}px`}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                  />
                  <img
                    className={`board-art board-${game.players.length === 4 ? 4 : 3}`}
                    style={{
                      width: `${(1000 / mapBounds(game).w) * 100}%`,
                      height: `${(1000 / mapBounds(game).h) * 100}%`,
                      left: `${(-mapBounds(game).x / mapBounds(game).w) * 100}%`,
                      top: `${(-mapBounds(game).y / mapBounds(game).h) * 100}%`,
                    }}
                    src={assetUrl(
                      game.board.image.replace(".webp", "-hd.webp"),
                    )}
                    srcSet={`${assetUrl(game.board.image)} 2400w, ${assetUrl(game.board.image.replace(".webp", "-hd.webp"))} 5000w`}
                    sizes={`${boardSide * zoom}px`}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                  />
                  <BoardMap
                    game={game}
                    quiet={reviewing}
                    confirm={confirm}
                    target={target}
                    placement={plannedPlacement}
                    placements={placements}
                    choosePlacement={selectPlacement}
                    quickPlacement={(choice) => selectPlacement(choice, true)}
                    boardChoice={boardChoice}
                    chooseSite={pickSite}
                    quickSite={quickSite}
                    regionFocus={regionFocus}
                    resourceFocus={resourceFocus}
                    disabled={net.busy || net.status !== "online"}
                    onInfluenceDrop={(move) => {
                      const legal =
                        game.decision?.kind === "shift-to"
                          ? game.actions.find(
                              (a) => a.command.optionId === move.to,
                            )
                          : game.decision?.kind === "shift-from"
                            ? game.actions.find(
                                (a) => a.command.optionId === move.from,
                              )
                            : game.actions.find(
                                (a) =>
                                  a.command.type === "main" &&
                                  a.command.action === "shift",
                              );
                      if (!legal) return;
                      setConfirm(legal);
                      setPlannedCity(null);
                      setPlannedPlacement(null);
                      setTarget("");
                      setPlannedInfluence(move);
                      showInteraction(null);
                    }}
                    onInfluenceKeyboard={(from) => {
                      const legal =
                        game.decision?.kind === "shift-from"
                          ? game.actions.find(
                              (a) => a.command.optionId === from,
                            )
                          : game.actions.find(
                              (a) =>
                                a.command.type === "main" &&
                                a.command.action === "shift",
                            );
                      if (legal) action(legal);
                      openAction();
                    }}
                    onCityKeyboard={() => {
                      const city = game.actions.find(
                        (a) =>
                          a.command.type === "main" &&
                          a.command.action === "city",
                      );
                      if (city) action(city);
                      openAction();
                    }}
                    onCityDrop={(destination, optionId) => {
                      if (decision?.kind === "city") {
                        const option = game.actions.find(
                          (a) =>
                            a.command.optionId === optionId &&
                            a.target === destination,
                        );
                        if (option)
                          submit(option, {
                            placement: null,
                            city: null,
                            influence: null,
                          });
                        return;
                      }
                      const main = game.actions.find(
                        (a) =>
                          a.command.type === "main" &&
                          a.command.action === "city",
                      );
                      const move = game.cityDestinations?.find(
                        (d) => d.optionId === optionId,
                      );
                      if (!main || !move) return;
                      submit(main, {
                        placement: null,
                        city: move,
                        influence: null,
                      });
                    }}
                  />
                </div>
              </div>
            </div>
            <RegionInfluencePanel
              game={game}
              docked={!phone && zoom === 1 && mapGutter >= 260}
              focus={regionFocus}
              onFocus={setRegionFocus}
            />
            {siteMenu && (
              <SiteActionMenu
                game={game}
                site={siteMenu.id}
                anchor={siteMenu.anchor}
                move={game.cityDestinations?.find(
                  (d) => d.target === siteMenu.id,
                )}
                exploration={game.explorationTargets?.find(
                  (p) => p.target === siteMenu.id,
                )}
                canPlace={placements.some((p) => p.target === siteMenu.id)}
                composite={
                  game.compositeMove?.destinations.some(
                    (d) => d.target === siteMenu.id,
                  )
                    ? game.compositeMove.payments
                    : undefined
                }
                onComposite={(rock) => {
                  const special = game.actions.find(
                    (a) =>
                      a.command.type === "special" &&
                      a.command.patternId === "composite",
                  );
                  const move = game.compositeMove?.destinations.find(
                    (d) => d.target === siteMenu.id,
                  );
                  setSiteMenu(null);
                  if (!special || !move) return;
                  queuedComposite.current = {
                    target: move.target,
                    optionId: move.optionId,
                    rock,
                    revision: game.revision,
                    stage: "pay",
                  };
                  submit(special, {
                    placement: null,
                    city: null,
                    influence: null,
                  });
                }}
                onMove={() => {
                  const main = game.actions.find(
                    (a) =>
                      a.command.type === "main" && a.command.action === "city",
                  );
                  const move = game.cityDestinations?.find(
                    (d) => d.target === siteMenu.id,
                  );
                  setSiteMenu(null);
                  if (main && move)
                    submit(main, {
                      placement: null,
                      city: move,
                      influence: null,
                    });
                }}
                onExplore={() => {
                  setSiteMenu(null);
                  exploreSite(siteMenu.id);
                }}
                onPlace={() => {
                  const placement = placements.find(
                    (p) => p.target === siteMenu.id,
                  );
                  setSiteMenu(null);
                  if (placement) selectPlacement(placement);
                }}
                onClose={() => setSiteMenu(null)}
              />
            )}
            <ActiveEntrepreneur game={game} activeId={activeId}>
              {plannedPlacement && !interaction && (
                <PlacementPreview
                  game={game}
                  selected={plannedPlacement}
                  disabled={net.busy || net.status !== "online"}
                  onCancel={() => {
                    setPlannedPlacement(null);
                    setConfirm(null);
                    setTarget("");
                  }}
                  onCommit={commit}
                />
              )}
              {!training &&
                game.phase !== "finished" &&
                !plannedCity &&
                !plannedInfluence &&
                !plannedPlacement &&
                !(
                  ["harvest", "explore", "city", "toll"].includes(
                    decision?.kind ?? "",
                  ) && decision?.playerId === game.me
                ) && (
                  <div
                    className={`map-prompt ${waiting ? "is-waiting" : ""}`}
                    aria-live="polite"
                  >
                    <div>
                      <span>
                        {game.parallel
                          ? (parallelStatus ?? "同时安排角色")
                          : waiting
                            ? "等待企业家"
                            : boardChoice
                              ? "在地图上选择"
                              : choosingHand
                                ? "安排角色"
                                : "轮到你了"}
                      </span>
                      <strong className="map-decision-title">
                        {game.parallel && parallelReady
                          ? `等待 ${waitingNames} 完成后继续`
                          : waiting
                            ? `${activeName} 正在作出选择`
                            : decision?.kind === "initial-node"
                              ? confirm
                                ? `${confirm.target} · 双击落城，或确认此处`
                                : "选择高亮资源点 · 双击落城"
                              : (decision?.title ??
                                (extraMains(game, room.me)
                                  ? `还可执行 ${extraMains(game, room.me)} 次主要行动：打开窗口选择${placements.length ? "，或点击地图放置影响力" : ""}`
                                  : turnHint(game, placements.length > 0)))}
                      </strong>
                    </div>
                    {!waiting && (
                      <button
                        disabled={net.busy || net.status !== "online"}
                        onClick={() => {
                          if (decision?.kind === "initial-node" && confirm) {
                            commit();
                            return;
                          }
                          if (boardChoice) {
                            setTarget("");
                            setConfirm(null);
                          }
                          openAction();
                        }}
                      >
                        {decision?.kind === "initial-node" && confirm
                          ? "在此落城 ↓"
                          : boardChoice
                            ? "目标列表 ↗"
                            : choosingHand
                              ? "打开手牌 ↗"
                              : "打开窗口 ↗"}
                      </button>
                    )}
                    {!waiting && skipShift && (
                      <button
                        className="skip-shift"
                        disabled={net.busy || net.status !== "online"}
                        onClick={() => {
                          openAction();
                          setTarget("");
                          setConfirm(skipShift);
                        }}
                      >
                        不移动影响力
                      </button>
                    )}
                  </div>
                )}
            </ActiveEntrepreneur>
            {!phone && <BoardEdgeHints game={game} />}
            <RoutePanel
              game={game}
              selected={confirm}
              disabled={net.busy || net.status !== "online"}
              onChoose={chooseSite}
              onSelect={(v) => {
                setConfirm(v);
                if (!v) {
                  setPlannedCity(null);
                  setTarget("");
                }
              }}
              onCommit={commit}
              onSend={(a) => {
                if (!net.busy && net.status === "online")
                  net.send("command", { command: a.command });
              }}
              plannedCity={plannedCity}
            />
            {plannedInfluence && (
              <InfluencePreview
                game={game}
                move={plannedInfluence}
                disabled={net.busy || net.status !== "online"}
                onCancel={() => {
                  setPlannedInfluence(null);
                  setConfirm(null);
                }}
                onCommit={commit}
              />
            )}
            {!reviewing && <TurnAnnouncement game={game} />}
            <GameSoundFeedback game={game} error={net.error} />
            <RoleSkillReveal game={game} />
            <RoleHand
              game={game}
              selected={confirm}
              disabled={net.busy || net.status !== "online"}
              expanded={handOpen}
              onExpand={setHandOpen}
              onSelect={(value) => (value ? action(value) : setConfirm(null))}
              onCommit={commit}
              onQuickCommit={(choice) =>
                submit(choice, { placement: null, city: null, influence: null })
              }
              onDetail={setDetail}
              onAction={() => showInteraction("action")}
              touch={phone}
              multi={
                decision?.kind === "trim" &&
                decision.batch &&
                decision.batch.count > 1
                  ? {
                      selected: batchSelected,
                      count: decision.batch.count,
                      toggle: (id) =>
                        setBatchSelected((ids) =>
                          ids.includes(id)
                            ? ids.filter((v) => v !== id)
                            : ids.length < decision.batch!.count
                              ? [...ids, id]
                              : ids,
                        ),
                      clear: () => setBatchSelected([]),
                      commit: commitBatch,
                    }
                  : undefined
              }
            />
            <nav className="map-dock" aria-label="地图旁操作">
              <button
                className={
                  !waiting && !choosingHand && game.phase !== "finished"
                    ? "attention"
                    : ""
                }
                disabled={
                  waiting ||
                  game.phase === "finished" ||
                  net.busy ||
                  net.status !== "online"
                }
                onClick={openAction}
                aria-label={
                  decision?.kind === "event" ? "处理事件" : "进行行动"
                }
                aria-haspopup="dialog"
              >
                <span className="dock-icon" aria-hidden="true">
                  ⌖
                </span>
                <strong>{decision?.kind === "event" ? "事件" : "行动"}</strong>
                <small>
                  {waiting ? "等待朋友" : decision ? "继续选择" : "安排本轮"}
                </small>
              </button>
              <button
                onClick={() => setJournalOpen((open) => !open)}
                aria-haspopup="dialog"
                aria-expanded={journalOpen}
              >
                <span className="dock-icon" aria-hidden="true">
                  ≡
                </span>
                <strong>拓荒日志</strong>
              </button>
              {game.oripathy && (
                <button
                  onClick={() => setDrawer("oripathy")}
                  aria-haspopup="dialog"
                >
                  <span className="dock-icon" aria-hidden="true">
                    ◇
                  </span>
                  <strong>感染者档案</strong>
                </button>
              )}
            </nav>
          </section>
          <aside
            className="game-sidebar"
            id="phone-dashboard"
            popover={phone ? "auto" : undefined}
            role={phone ? "dialog" : undefined}
            aria-label={phone ? "资源、玩家与城市" : undefined}
          >
            {phone && (
              <div className="phone-dashboard-heading">
                <h2>资源、玩家与城市</h2>
                <button
                  popoverTarget="phone-dashboard"
                  popoverTargetAction="hide"
                  aria-label="关闭配件盘"
                  autoFocus
                >
                  ×
                </button>
              </div>
            )}
            <PhonePages label="配件盘" pageKey={game.phase}>
              <TableDashboard
                game={game}
                activeId={activeId}
                connectedIds={room.seats
                  .filter((p) => p.connected)
                  .map((p) => p.id)}
                onCity={setCityPlayer}
                onSupply={() => setDrawer("supply")}
                onEnterprise={() => setDrawer("enterprise")}
                onDetail={setDetail}
                resourceFocus={resourceFocus}
                onResourceFocus={setResourceFocus}
                onUseDilemma={
                  reviewing || net.busy || net.status !== "online"
                    ? undefined
                    : (a) => {
                        action(a);
                        setDrawer(null);
                        showInteraction("action");
                      }
                }
              />
              {/* The live game: stepping into a review is not a change to report. */}
              <TableFeedback game={live.game ?? game} />
              {game.phase === "finished" && (
                <div className="final-summary">
                  <h3>
                    {game.winners
                      .map((id) => game.players.find((p) => p.id === id)!.name)
                      .join("、")}{" "}
                    获胜
                  </h3>
                  {game.finalScores.map((s) => (
                    <div key={s.playerId}>
                      <strong>
                        {game.players.find((p) => p.id === s.playerId)!.name}
                      </strong>
                      <b>{s.total} 分</b>
                      <small>
                        对局 {s.ongoing} + 区域{" "}
                        {Object.values(s.regions).reduce((a, b) => a + b, 0)} +
                        资源{" "}
                        {Object.values(s.resources).reduce(
                          (a, b) => a + (b ?? 0),
                          0,
                        )}
                        {s.expert && (
                          <>
                            {" "}
                            + 企业家{" "}
                            {Object.values(s.expert).reduce((a, b) => a + b, 0)}
                            <br />
                            {Object.entries(s.expert)
                              .map(([label, n]) => `${label} ${n}`)
                              .join(" · ")}
                          </>
                        )}
                      </small>
                    </div>
                  ))}
                </div>
              )}
            </PhonePages>
          </aside>
          {interaction && summaryRound === null && (
            <Modal
              paged={interaction !== "action"}
              className={
                interaction === "event"
                  ? "event-window event-card-window"
                  : `dossier-window interaction-window ${interaction}-window ${interaction === "hand" && choosingHand ? "picking-hand" : ""}${investing ? " investment-window" : ""}`
              }
              title={
                interaction === "hand"
                  ? "角色手牌"
                  : interaction === "event"
                    ? "探索事件"
                    : investing
                      ? "基金投资"
                      : "行动安排"
              }
              onClose={() => showInteraction(null)}
            >
              {interaction === "event" &&
                decision?.kind === "event" &&
                !waiting && (
                  <EventEncounter
                    game={game}
                    selected={confirm}
                    disabled={net.busy || net.status !== "online"}
                    onSelect={(value) =>
                      value ? action(value) : setConfirm(null)
                    }
                    onCommit={commit}
                    onDetail={setDetail}
                  />
                )}
              {interaction !== "event" &&
                (interaction !== "hand" || choosingHand) &&
                !waiting &&
                game.phase !== "finished" && (
                  <div className="window-composer">
                    {boardChoice && (
                      <button
                        className="return-to-map"
                        onClick={() => {
                          setTarget("");
                          setConfirm(null);
                          showInteraction(null);
                        }}
                      >
                        ← 返回地图选择位置
                      </button>
                    )}
                    {investing ? (
                      <InvestmentDesk
                        key={game.revision}
                        game={game}
                        selected={confirm}
                        disabled={net.busy || net.status !== "online"}
                        onSelect={(value) =>
                          value ? action(value) : setConfirm(null)
                        }
                        onCommit={commit}
                      />
                    ) : decision?.batch &&
                      decision.batch.count > 1 &&
                      decision.kind !== "trim" ? (
                      <BatchChoices
                        game={game}
                        selected={batchSelected}
                        disabled={net.busy || net.status !== "online"}
                        onChange={setBatchSelected}
                        onCommit={commitBatch}
                      />
                    ) : (
                      <ActionComposer
                        key={game.revision}
                        game={game}
                        selected={confirm}
                        target={target}
                        disabled={net.busy || net.status !== "online"}
                        onSelect={(value) =>
                          value ? action(value) : setConfirm(null)
                        }
                        onCommit={commit}
                        onTarget={setTarget}
                        onDetail={setDetail}
                        hideOptions={interaction === "hand"}
                        preferredFacility={preferredFacility}
                      />
                    )}
                  </div>
                )}
            </Modal>
          )}
          {drawer === "enterprise" && (
            <Modal
              className="enterprise-window"
              title="合作企业"
              onClose={() => setDrawer(null)}
            >
              <EnterprisePanel game={game} onDetail={setDetail} />
            </Modal>
          )}
          {drawer === "oripathy" && game.oripathy && (
            <Modal
              className="entrepreneur-window"
              title="感染者 · 企业家档案"
              onClose={() => setDrawer(null)}
            >
              <OripathyPanel
                game={game}
                onDetail={setDetail}
                onUse={
                  net.busy || net.status !== "online"
                    ? undefined
                    : (a) => {
                        action(a);
                        setDrawer(null);
                        showInteraction("action");
                      }
                }
              />
            </Modal>
          )}
          {drawer === "supply" && (
            <Modal title="设施供应与城市样式" onClose={() => setDrawer(null)}>
              <SupplyWindow
                game={game}
                disabled={net.busy || net.status !== "online"}
                onDetail={setDetail}
                onAction={(a, instance) => {
                  setPreferredFacility(instance ?? "");
                  action(a);
                  setDrawer(null);
                  showInteraction("action");
                }}
              />
            </Modal>
          )}
          {receipt && (
            <Modal
              title={receipt.title}
              className="dossier-window receipt-window"
              onClose={closeReceipt}
            >
              <ReceiptContents receipt={receipt} onClose={closeReceipt} />
            </Modal>
          )}
          {roll && !receipt && (
            <Modal
              title="掷骰结果"
              className="dossier-window receipt-window dice-window"
              onClose={closeRoll}
            >
              <DiceNotice game={game!} roll={roll} onClose={closeRoll} />
            </Modal>
          )}
          {journalOpen && (
            <FloatingWindow
              title="拓荒日志"
              storageKey="nomad-journal-window"
              place={journalSpot}
              className="dossier-window journal-window"
              onClose={() => setJournalOpen(false)}
            >
              <section className="journal-panel">
                <div className="section-label">
                  <h2>拓荒日志</h2>
                  <span>{live.game!.log.length} 条</span>
                </div>
                {canReview && (
                  <p className="journal-review-hint">
                    点击任一条记录，回看当时的棋桌（只读）；窗口可拖动标题栏移动、拖动右下角缩放。
                  </p>
                )}
                <JournalFind
                  container={scroll}
                  query={journalQuery}
                  onQuery={setJournalQuery}
                  version={`${live.game!.log.length}|${review?.seq ?? ""}`}
                />
                <div className="journal-scroll">
                  <div
                    className="journal"
                    ref={scroll}
                    onScroll={onJournalScroll}
                  >
                    <Journal
                      game={live.game!}
                      showAll={!!journalQuery.trim()}
                      onSummary={training ? undefined : setSummaryRound}
                      onReview={canReview ? net.requestReview : undefined}
                      reviewing={review?.seq}
                    />
                  </div>
                  {!journalPinned && (
                    <button
                      className="journal-jump"
                      onClick={() => {
                        followJournal();
                        scroll.current?.scrollTo({
                          top: scroll.current.scrollHeight,
                          behavior: "smooth",
                        });
                      }}
                    >
                      ↓{" "}
                      {journalUnread > 0
                        ? `${journalUnread} 条新记录 · 回到最新`
                        : "回到最新"}
                    </button>
                  )}
                </div>
              </section>
            </FloatingWindow>
          )}
        </main>
      )}
      {invite && (
        <Modal
          className="invitation-window"
          title="邀请朋友加入"
          onClose={() => setInvite(false)}
        >
          <InvitationPass
            room={room}
            disabled={net.busy || net.status !== "online"}
            onAddBot={(profile) => net.send("add-bot", profile)}
            onRemoveBot={(playerId) => net.send("remove-bot", { playerId })}
          />
        </Modal>
      )}
      {detail && (
        <Modal title={detail.title} onClose={() => setDetail(null)}>
          {detail.rhineLab !== undefined ||
          detail.image === RHINE_BOARD_IMAGE ? (
            <RhineLabDetail
              key={detail.title}
              game={game}
              initial={detail.rhineLab}
              text={detail.text}
            />
          ) : (
            <div className="card-detail">
              {detail.image && (
                <CardArtwork
                  key={detail.image}
                  src={detail.image}
                  title={detail.title}
                />
              )}
              <div>
                {detail.text?.split("\n").map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
                {detail.ladder ? (
                  <LabLadder rows={detail.ladder} />
                ) : (
                  game &&
                  enterpriseForImage(detail.image) && (
                    <>
                      <h4 className="rhine-lab-ladder-title">各玩家合作等级</h4>
                      <LabLadder
                        rows={enterpriseLadder(
                          game,
                          enterpriseForImage(detail.image)!,
                        )}
                      />
                    </>
                  )
                )}
              </div>
            </div>
          )}
        </Modal>
      )}
      {cityPlayer && game && (
        <Modal
          className="city-window"
          title={`${game.players.find((p) => p.id === cityPlayer)!.name} 的移动城市`}
          onClose={() => setCityPlayer(null)}
        >
          <CityPanel
            game={game}
            playerId={cityPlayer}
            onPlayerChange={setCityPlayer}
            onDetail={setDetail}
          />
        </Modal>
      )}
    </NumberTimeline.Provider>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <EntryBootstrap>
      <App />
    </EntryBootstrap>
  </React.StrictMode>,
);

/**
 * Main actions this seat still has beyond its turn's own one, while it is
 * this seat's turn with no choice pending: a special action or card granted
 * them (拓荒指挥中枢, 商业区, 工业核心). Zero otherwise.
 */
function extraMains(game: PlayerView, me: string | null | undefined) {
  if (game.phase !== "actions" || game.decision || game.parallel) return 0;
  if (game.players[game.active]?.id !== me || game.mainDone) return 0;
  return game.extraOnly || game.mainRemaining > 1 ? game.mainRemaining : 0;
}

/**
 * What the active player may still do this turn, said in full so a player who
 * looks back at the table knows a main or special action is open, not only a
 * placement on the map.
 */
function turnHint(game: PlayerView, canPlace: boolean) {
  const main = game.actions.some(
    (a) => a.group === "main" && a.command.type !== "special",
  );
  const special = game.actions.some((a) => a.command.type === "special");
  const quick = game.actions.some((a) => a.group === "quick");
  const open = [main && "主要", special && "特殊", quick && "角色"].filter(
    (v): v is string => !!v,
  );
  if (!open.length) return "本轮行动已做完：打开窗口结束本轮";
  const list =
    open.length > 1
      ? `${open.slice(0, -1).join("、")}或${open.at(-1)}`
      : open[0];
  return `可以行动了：${list}行动${main && canPlace ? "；点地图高亮处可直接放影响力" : ""}`;
}
