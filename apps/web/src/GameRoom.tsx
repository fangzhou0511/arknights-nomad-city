import { createPortal } from "react-dom";
import { assetUrl } from "./resource-media.ts";
import "./table-guides.css";
import presidentPiece from "virtual:president-piece";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  lastRound,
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
import { useRoom } from "./network.ts";
import { ReviewBar, ReviewMissing } from "./components/ReviewBar.tsx";
import {
  EndGamePrompt,
  EndedNotice,
  SaveScreen,
  TableVotePrompt,
} from "./components/SaveScreen.tsx";
import { OPEN_SAVES } from "./components/GameLibrary.tsx";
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
import { RoomLobby } from "./components/RoomLobby.tsx";
import { Modal } from "./components/Modal.tsx";
import { BatchChoices } from "./components/BatchChoices.tsx";
import { RecallRewards, useRecallRewards } from "./components/RecallRewards.tsx";
import { TradeDesk, TRADE_KINDS } from "./components/TradeDesk.tsx";
import { whyNot } from "./why-not.ts";
import { GameSoundFeedback } from "./components/GameSoundFeedback.tsx";
import { RoleZones } from "./components/RoleZones.tsx";
import { RoleSkillReveal } from "./components/RoleSkillReveal.tsx";
import {
  displaySnapshot,
  enterGameFullscreen,
  exitGameFullscreen,
} from "./display-mode.ts";
import { HeadingWallet, ResourceStock } from "./components/ResourceStock.tsx";
import {
  GoodsStrip,
  ResultHeading,
  TeamChip,
} from "./components/ScriptParts.tsx";
import { parallelWords } from "./parallel-words.ts";
import { useMapTouch } from "./useMapTouch.ts";
import { InvitationPass } from "./components/InvitationPass.tsx";
import { FinishCard } from "./components/FinishCard.tsx";
import { ChoiceSource, choiceOrigin } from "./components/ChoiceSource.tsx";
import { useQuickStart } from "./components/QuickStart.tsx";
import { capacity } from "../../../packages/shared/lobby.ts";
import {
  boardArtStyle,
  boardPicture,
  mapBounds,
  ownMap,
} from "./board-layout.ts";
import { useDrawnMap } from "./useDrawnMap.ts";
import { BoardArt, BoardGround, BoardScenery } from "./components/BoardArt.tsx";
import { BoardMap } from "./components/BoardMap.tsx";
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
import { FloatingWindow } from "./components/FloatingWindow.tsx";
import {
  JOURNAL_FILTERS,
  Journal,
  OpponentRecap,
  RoundSummary,
  type JournalFilter,
} from "./components/Journal.tsx";
import { JournalFind } from "./components/JournalFind.tsx";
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

import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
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
/** A phase of the scenario's own goes by the name its author gave it. */
const phaseOf = (game: PlayerView) =>
  game.stage?.name ?? phaseNames[game.phase];
function Marker({ seat }: { seat: number }) {
  return (
    <span className="marker" style={{ color: PLAYER_COLORS[seat] }}>
      {PLAYER_SYMBOLS[seat]}
    </span>
  );
}
/**
 * The journal always opens just right of the round track, near the top of the
 * screen, so it is found in the same place every time. The spot is on the
 * screen, not on the map: zooming or panning the map does not move it.
 */
function journalSpot() {
  const rail = document.querySelector(".round-rail")?.getBoundingClientRect();
  // A review keeps its bar across the top: the journal opens below it.
  const bar = document.querySelector(".review-bar")?.getBoundingClientRect();
  return {
    x: Math.round((rail?.right ?? 48) + 10),
    y: Math.round(
      Math.max(
        rail?.top ?? 0,
        window.innerHeight * 0.1,
        bar ? bar.bottom + 8 : 0,
      ),
    ),
  };
}

function JournalPager({
  target,
  version,
}: {
  target: React.RefObject<HTMLDivElement | null>;
  version: number;
}) {
  const [edges, setEdges] = useState({ first: true, last: true });
  const measure = useCallback(() => {
    const log = target.current;
    if (!log) return;
    const first = log.scrollTop <= 1;
    const last = log.scrollTop + log.clientHeight >= log.scrollHeight - 1;
    setEdges((old) =>
      old.first === first && old.last === last ? old : { first, last },
    );
  }, [target]);
  useEffect(() => {
    const log = target.current;
    if (!log) return;
    const resize = new ResizeObserver(measure);
    resize.observe(log);
    const content = new MutationObserver(measure);
    content.observe(log, { childList: true, subtree: true });
    log.addEventListener("scroll", measure);
    measure();
    return () => {
      log.removeEventListener("scroll", measure);
      resize.disconnect();
      content.disconnect();
    };
  }, [target, version, measure]);
  function turn(direction: number) {
    const log = target.current;
    if (!log) return;
    log.scrollBy({
      top: direction * Math.max(40, log.clientHeight - 42),
      behavior: "instant",
    });
    // WebKit may dispatch scroll after the next tap.
    measure();
  }
  return (
    <nav className="journal-pager" aria-label="拓荒日志翻页">
      <button disabled={edges.first} onClick={() => turn(-1)}>
        ← 上一页
      </button>
      <button disabled={edges.last} onClick={() => turn(1)}>
        下一页 →
      </button>
    </nav>
  );
}

export default function GameRoom({
  net,
  training,
  trainingHint,
  bench = false,
  campaign = false,
  phone = false,
  overview = false,
  onBack,
  onResume,
  onLeave,
  onHome,
}: {
  net: ReturnType<typeof useRoom>;
  training?: React.ReactNode;
  trainingHint?: string;
  /** The card workshop's test table rather than a lesson. */
  bench?: boolean;
  campaign?: boolean;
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
  const offline = import.meta.env.MODE === "android";
  const canReview =
    !offline &&
    !training &&
    !!live.game &&
    (live.game.phase === "finished" || !!live.ended);
  const game = room.game;
  const [invite, setInvite] = useState<"friends" | "bots" | null>(null);
  const quickStart = useQuickStart(net);
  // Ending the game and the save slots (see SaveScreen).
  const [saveScreen, setSaveScreen] = useState(() => {
    // Came from 我的对局 for this game's saves.
    const wanted = sessionStorage.getItem(OPEN_SAVES) === net.room?.id;
    if (wanted) sessionStorage.removeItem(OPEN_SAVES);
    return wanted;
  });
  const [endAsk, setEndAsk] = useState(false);
  const [endedSeen, setEndedSeen] = useState<string | null>(null);
  // A summary of each round as it ends while the table is open (see
  // RoundSummary). Opening or reloading the room shows none; earlier rounds
  // stay one click away in the log.
  const [summaryRound, setSummaryRound] = useState<number | null>(null);
  // The last round ends in the result instead; its summary is a click away.
  const [finishOpen, setFinishOpen] = useState(false);
  const roundSeen = useRef<{ room: string; done: number } | null>(null);
  useEffect(() => {
    if (!game || training || reviewing) return;
    const done = game.phase === "finished" ? game.round : game.round - 1;
    const seen = roundSeen.current;
    roundSeen.current = { room: room.id, done };
    if (seen?.room === room.id && done > seen.done && done >= 1) {
      if (game.phase === "finished") setFinishOpen(true);
      else setSummaryRound(done);
    }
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
  const recall = useRecallRewards(net, !reviewing && !training);
  const { receipt, closeReceipt } = useTableReceipt(game, reviewing);
  const { roll, closeRoll } = useDiceNotice(game, reviewing);
  const [drawer, setDrawer] = useState<
    "supply" | "enterprise" | "oripathy" | null
  >(null);
  // The journal floats beside the table, so the map stays in view in a review.
  const [journalOpen, setJournalOpen] = useState(false);
  const [journalQuery, setJournalQuery] = useState("");
  const [journalFilter, setJournalFilter] = useState<JournalFilter>("all");
  const [interaction, setInteraction] = useState<
    "hand" | "action" | "event" | null
  >(null);
  const previousCities = useRef<Record<string, string | null>>({});
  const autoWindow = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The revision a step back leads to. */
  const steppedBack = useRef<number | null>(null);
  const [tableFullscreen, setTableFullscreen] = useState(false);
  const table = useRef<HTMLElement>(null);
  const [zoom, setZoom] = useState(1);
  const [loadedMap, setLoadedMap] = useState("");
  const surface = useRef<HTMLDivElement>(null);
  const own = game && ownMap(game);
  const drawnMap = useDrawnMap(surface, own, phone && !!own && !own.printed);
  const touchMap = useMapTouch(zoom, setZoom, !phone);
  useEffect(() => {
    if (phone) {
      setZoom(1);
      boardViewport.current?.scrollTo(0, 0);
    }
  }, [phone]);
  const [toolsRail, setToolsRail] = useState<HTMLDivElement | null>(null);
  const [boardSide, setBoardSide] = useState(650);
  const [boardMargin, setBoardMargin] = useState(194);
  // The action dock has a minimum width. The portrait and statue must
  // instead fit in the real space to the left of the round rail.
  // When the board fills the available width move tools off the artwork,
  // preserving the same map dimensions, pointer coordinates and player view.
  const narrowDesk = !phone && !training && boardMargin < 162;
  const byMap = (control: React.ReactElement) =>
    narrowDesk && toolsRail ? createPortal(control, toolsRail) : control;
  const mapGutter = Math.max(100, boardMargin - 14);
  const portraitSpace = Math.max(
    0,
    boardMargin + (boardSide * (1 - zoom)) / 2 - 6,
  );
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
    // One way on (资源不足，跳过): it is picked already, 确认 is all that is left.
    const only = game?.actions.length === 1 ? game.actions[0] : null;
    setConfirm(
      only?.command.type === "choose" &&
        !only.target &&
        game?.decision?.playerId === room.me &&
        game.decision.options.length === 1 &&
        !["build", "extend", "o:core", "select-role", "trim"].includes(
          game.decision.kind,
        )
        ? only
        : null,
    );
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
      (!!game && !decision && extraMains(game, room.me) > 0) ||
      // Having stepped back out of an action, choose again in the window.
      steppedBack.current === game?.revision;
    steppedBack.current = null;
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
      setInvite(null);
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
      const rail = phone ? 0 : ROUND_RAIL_WIDTH;
      setBoardMargin((node.clientWidth - size - rail) / 2);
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
  /** Back out of an action nothing was settled for, to choose again. */
  function stepBack() {
    if (!game || net.busy || net.status !== "online") return;
    steppedBack.current = game.revision + 1;
    recall.cancel();
    queuedPlacement.current = null;
    queuedInfluence.current = null;
    queuedMove.current = null;
    queuedComposite.current = null;
    setConfirm(null);
    setTarget("");
    setPlannedCity(null);
    setPlannedInfluence(null);
    setPlannedPlacement(null);
    net.send("command", { command: { type: "undo" } });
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
      (batch.exchange
        ? !batchSelected.length || batchSelected.length > batch.count
        : batchSelected.length !== batch.count) ||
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
    parallelReady && game?.parallel ? parallelWords(game.parallel).done : null;
  const waitingNames = game?.parallel?.participants
    .filter((id) => !game.parallel!.ready.includes(id))
    .map((id) => room.seats.find((p) => p.id === id)?.name)
    .join("、");
  const waiting =
    !!game &&
    (reviewing ||
      (game.phase !== "finished" &&
        (game.parallel ? parallelReady : activeId !== room.me)));
  /** While the rules still let this action go. */
  const onStepBack = !waiting && game?.undo ? stepBack : undefined;
  // One round has two turns. Even after the main action, a role, declaration
  // or other quick action can still be legal. Trust the entire server menu.
  const lastAction =
    !waiting &&
    !training &&
    !room.ended &&
    !decision &&
    game?.phase === "actions" &&
    !game.parallel &&
    game.actions.length === 1 &&
    game.actions[0].command.type === "end"
      ? game.actions[0]
      : null;
  const compactEnd = lastAction && (phone || narrowDesk || zoom !== 1);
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
  // Choosing for yourself: what you hold stays in the window's own bar. The
  // phone layout has no room there and keeps it above the options.
  const walletInHeading =
    !phone &&
    !waiting &&
    interaction === "action" &&
    decision?.playerId === room.me;
  // A question names its own window; choosing an action keeps 行动安排.
  const question =
    !phone &&
    interaction === "action" &&
    !waiting &&
    !investing &&
    decision?.playerId === room.me
      ? decision.title
      : null;
  const origin = question ? choiceOrigin(game) : null;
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
  // Pieces are picked on the map, so giving up needs a way there too.
  const skipShift = boardChoice
    ? game?.actions.find((a) => a.command.optionId === "skip" && !a.target)
    : undefined;
  const skipButton = !waiting && skipShift && (
    <button
      className="skip-shift"
      disabled={net.busy || net.status !== "online"}
      onClick={() => {
        openAction();
        setTarget("");
        setConfirm(skipShift);
      }}
    >
      {skipShift.label}
    </button>
  );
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
      const why = whyNot(game, id);
      setDetail({
        title: id,
        text: [
          `${game.board.nodes.some((n) => n.id === id) ? "资源点" : "航道"} · ${site.resource ? `${site.amount} ${RESOURCE_NAMES[site.resource]}` : "等待探索"}${city ? ` · ${city.name} 的城市` : ""}${site.publicRoad ? " · 公路免费通行" : ""}`,
          why.move && `不能移动城市：${why.move}`,
          why.explore && `不能探索：${why.explore}`,
        ]
          .filter(Boolean)
          .join("\n"),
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
              bench
                ? "返回创作台"
                : campaign
                  ? "返回战役档案"
                  : training
                    ? "返回练习前页面"
                    : game && !overview
                      ? "返回房间大厅"
                      : offline
                        ? "返回本机大厅"
                        : "返回联机大厅"
            }
          >
            ←{" "}
            <span>
              {bench
                ? "创作台"
                : campaign
                  ? "战役档案"
                  : training
                    ? "返回"
                    : game && !overview
                      ? "房间大厅"
                      : "返回"}
            </span>
          </button>
          <span className="eyebrow">
            {campaign
              ? "CAMPAIGN"
              : offline
                ? "LOCAL EXPEDITION"
                : room.isPublic
                  ? "PUBLIC EXPEDITION"
                  : "PRIVATE EXPEDITION"}
          </span>
          {!bench && !training && <span className="room-code">{room.id}</span>}
          {!training && (!offline || !game) && (
            <button
              className="subtle-button"
              onClick={() => {
                setInvite("friends");
              }}
            >
              {offline ? "安排人机 ↗" : "邀请朋友 ↗"}
            </button>
          )}
          {training && (
            <span className="practice-room-note">
              {bench ? "试玩台" : campaign ? "本地战役" : "独立练习桌"}
            </span>
          )}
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
        {campaign && training}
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
              第 {game.round} / {lastRound(game)} 回合{" "}
              <span className="phase-indicator" title={game.stage?.note}>
                {phaseOf(game)}
              </span>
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
      {live.game?.phase === "finished" &&
        finishOpen &&
        !reviewing &&
        summaryRound === null &&
        !receipt && (
          <FinishCard
            game={live.game}
            onClose={() => setFinishOpen(false)}
            onRound={() => setSummaryRound(live.game!.round)}
            onReview={
              canReview && live.game.log.length
                ? () => {
                    setFinishOpen(false);
                    setJournalOpen(true);
                    net.requestReview(live.game!.log.at(-1)!.seq);
                  }
                : undefined
            }
            onHome={training ? undefined : onHome}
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
            !offline && !training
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
          onInvite={() => setInvite("friends")}
          onArrangeBots={() => setInvite("bots")}
          onAddBot={() =>
            net.send("add-bot", { persona: "random", difficulty: "normal" })
          }
          onFillBots={() =>
            quickStart.begin({
              id: room.id,
              bots: capacity(room) - room.seats.filter((s) => !s.bot).length,
            })
          }
          starting={quickStart.pending}
        />
      ) : (
        <main
          className={`game-layout ${reviewing ? "is-reviewing" : ""}`}
          style={{ "--action-space": `${mapGutter}px` } as React.CSSProperties}
          data-tools-rail={narrowDesk || undefined}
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
              <GoodsStrip game={game} id={me!.id} />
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
                  <span
                    className="phone-president"
                    title="大总统 · 本回合起始玩家"
                  >
                    <img src={presidentPiece} alt="大总统" />
                  </span>
                )}
                第 {game.round}/{lastRound(game)} 回合 ·
                <span aria-live="polite">
                  {skipButton && decision?.kind === "place"
                    ? decision.title
                    : (parallelStatus ?? phaseOf(game))}
                </span>
              </span>
              {skipButton}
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
            style={
              {
                "--map-gutter": `${mapGutter}px`,
                "--portrait-space": `${portraitSpace}px`,
              } as React.CSSProperties
            }
          >
            {!campaign && training}
            {!training && !offline && (
              <RoomChat
                key={live.id}
                net={net}
                compact={phone || mapGutter < 165 || zoom !== 1}
                phone={phone}
              />
            )}
            {!phone &&
              byMap(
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
                            ? game.stage
                              ? `${game.stage.name} · ${activeName}`
                              : `${activeName} 正在${phaseNames[game.phase]}`
                            : "轮到你了"}
                    </strong>
                    <span className="muted">
                      {game.phase === "actions"
                        ? `第 ${game.lap} 轮主要行动`
                        : phaseOf(game)}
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
                </div>,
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
                  ref={surface}
                  className="board-surface"
                  style={{
                    width: `${boardSide * zoom}px`,
                    aspectRatio: `${mapBounds(game).w} / ${mapBounds(game).h}`,
                  }}
                >
                  <BoardGround
                    game={game}
                    phone={phone}
                    sizes={`${boardSide * zoom}px`}
                  />
                  <BoardArt
                    game={game}
                    onLoad={setLoadedMap}
                    sizes={`${boardSide * zoom}px`}
                    style={boardArtStyle(game)}
                  />
                  {own && <BoardScenery map={own} phone={phone} />}
                  {drawnMap && (
                    <img
                      className="board-art board-own"
                      src={drawnMap}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                    />
                  )}
                  <BoardMap
                    game={game}
                    drawn={!!drawnMap}
                    schematic={loadedMap !== boardPicture(game)}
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
            {byMap(
              <RegionInfluencePanel
                game={game}
                docked={!training && !phone && zoom === 1 && mapGutter >= 260}
                focus={regionFocus}
                onFocus={setRegionFocus}
              />,
            )}
            {lastAction && !compactEnd && (
              <aside className="turn-guide" aria-label="本轮行动提示">
                <div className="turn-guide-note" role="status">
                  <strong>博士，</strong>
                  本轮行动已完成！
                </div>
                <button
                  disabled={net.busy || net.status !== "online"}
                  onClick={() => submit(lastAction)}
                >
                  {lastAction.label}
                  <span aria-hidden="true">»</span>
                </button>
              </aside>
            )}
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
            {byMap(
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
                  !lastAction &&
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
                            ? (parallelStatus ??
                              parallelWords(game.parallel).prompt)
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
                      {!phone && skipButton}
                      {onStepBack && (
                        <button
                          className="step-back"
                          disabled={net.busy || net.status !== "online"}
                          onClick={onStepBack}
                        >
                          ← 返回
                        </button>
                      )}
                    </div>
                  )}
              </ActiveEntrepreneur>,
            )}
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
              onBack={onStepBack}
              plannedCity={plannedCity}
              cityTarget={target}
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
            {!reviewing && <RoleSkillReveal game={game} />}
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
            {phone && !training && (
              <nav className="pocket-reference" aria-label="常用配件">
                <button
                  className="pocket-standings"
                  popoverTarget="phone-dashboard"
                  aria-label="查看所有企业家"
                >
                  {game.players.map((p) => (
                    <span
                      key={p.id}
                      className={p.id === activeId ? "pocket-active" : ""}
                    >
                      <EntrepreneurPortrait player={p} />
                      <span>{p.name}</span>
                      <b>{p.wallet.score} 分</b>
                    </span>
                  ))}
                </button>
                <div>
                  <button
                    onClick={() => setCityPlayer(game.me)}
                    aria-haspopup="dialog"
                  >
                    移动城市 <span>↗</span>
                  </button>
                  <button
                    onClick={() => setDrawer("supply")}
                    aria-haspopup="dialog"
                  >
                    设施供应 <span>↗</span>
                  </button>
                  {game.expansion && (
                    <button
                      onClick={() => setDrawer("enterprise")}
                      aria-haspopup="dialog"
                    >
                      企业面板 <span>↗</span>
                    </button>
                  )}
                </div>
              </nav>
            )}
            {byMap(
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
                  onClick={compactEnd ? () => submit(lastAction) : openAction}
                  aria-label={
                    compactEnd
                      ? lastAction.label
                      : decision?.kind === "event"
                        ? "处理事件"
                        : "进行行动"
                  }
                  aria-haspopup={compactEnd ? undefined : "dialog"}
                  data-end-only={compactEnd || undefined}
                >
                  <span className="dock-icon" aria-hidden="true">
                    {compactEnd ? "✓" : "⌖"}
                  </span>
                  <strong>
                    {compactEnd
                      ? "结束本轮"
                      : decision?.kind === "event"
                        ? "事件"
                        : "行动"}
                  </strong>
                  <small>
                    {compactEnd
                      ? "行动已完成"
                      : waiting
                        ? "等待朋友"
                        : decision
                          ? "继续选择"
                          : "安排本轮"}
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
                <RoleZones
                  key={live.id + game.me + reviewing}
                  game={game}
                  quiet={reviewing}
                  selection={batchSelected.join(",") || confirm?.id || ""}
                  phone={phone}
                  onDetail={setDetail}
                />
              </nav>,
            )}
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
            {narrowDesk && <div ref={setToolsRail} className="tablet-tools" />}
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
                  <ResultHeading game={game} />
                  {!reviewing && (
                    <button
                      className="secondary-button final-report"
                      onClick={() => setFinishOpen(true)}
                    >
                      打开终局战报
                    </button>
                  )}
                  {game.finalScores.map((s) => (
                    <div key={s.playerId}>
                      <strong>
                        {game.players.find((p) => p.id === s.playerId)!.name}
                        <TeamChip game={game} id={s.playerId} />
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
                        {s.script && (
                          <>
                            {" "}
                            + 剧本{" "}
                            {Object.values(s.script).reduce((a, b) => a + b, 0)}
                            <br />
                            {Object.entries(s.script)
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
              docked={
                !phone &&
                !training &&
                interaction === "action" &&
                !decision &&
                !waiting &&
                !investing
              }
              paged={interaction !== "action" && interaction !== "event"}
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
                      : (question ?? "行动安排")
              }
              aside={
                walletInHeading ? (
                  <HeadingWallet game={game} />
                ) : interaction === "event" ? (
                  <span aria-hidden="true" className="explore-heading">
                    FRONTIER / EXPLORATION
                  </span>
                ) : undefined
              }
              onClose={() => showInteraction(null)}
              // A list over the map goes back to the map first.
              onBack={boardChoice ? undefined : onStepBack}
            >
              {interaction === "event" &&
                decision?.kind === "event" &&
                !waiting && (
                  <EventEncounter
                    hint={trainingHint}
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
                    {trainingHint && (
                      <p className="coach-message">{trainingHint}</p>
                    )}
                    {origin && (
                      <ChoiceSource
                        origin={origin}
                        game={game}
                        onDetail={setDetail}
                      />
                    )}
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
                    ) : decision?.trade &&
                      TRADE_KINDS.includes(decision.kind) &&
                      decision.playerId === room.me ? (
                      <TradeDesk
                        key={game.revision}
                        game={game}
                        disabled={net.busy || net.status !== "online"}
                        onCommit={(trade) =>
                          net.send("command", {
                            command: { type: "trade", trade },
                          })
                        }
                        onDone={() =>
                          submit(
                            game.actions.find((a) => a.id === "done") ?? null,
                          )
                        }
                      />
                    ) : recall.count > 1 ? (
                      <RecallRewards
                        key={game.revision}
                        rewards={recall}
                        disabled={net.busy || net.status !== "online"}
                      />
                    ) : (decision?.batch &&
                        (decision.batch.exchange || decision.batch.count > 1) &&
                        decision.kind !== "trim") ||
                      (decision?.kind === "fan-cleanup" &&
                        decision.options.some((o) =>
                          o.id.startsWith("fan-hat-"),
                        )) ? (
                      <BatchChoices
                        key={game.revision}
                        onAlternative={(id) =>
                          submit(game.actions.find((a) => a.id === id) ?? null)
                        }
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
                        walletShown={walletInHeading}
                      titled={!!question}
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
              placeKey={reviewing}
              className="dossier-window journal-window"
              onClose={() => setJournalOpen(false)}
            >
              <section className="journal-panel">
                <div className="section-label">
                  <h2>拓荒日志</h2>
                  <span>{live.game!.log.length} 条</span>
                  {phone && (
                    <JournalPager
                      target={scroll}
                      version={live.game!.log.length}
                    />
                  )}
                </div>
                {canReview && (
                  <p className="journal-review-hint">
                    点击任一条记录，回看当时的棋桌（只读）；窗口可拖动标题栏移动、拖动右下角缩放。
                  </p>
                )}
                <div
                  className="journal-filters"
                  role="group"
                  aria-label="筛选日志"
                >
                  {JOURNAL_FILTERS.map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={journalFilter === id}
                      onClick={() => {
                        setJournalFilter(id);
                        // The recap reads from its start, the journal from its end.
                        if (id !== "recap") followJournal();
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {journalFilter !== "recap" && (
                  <JournalFind
                    container={scroll}
                    query={journalQuery}
                    onQuery={setJournalQuery}
                    version={`${live.game!.log.length}|${review?.seq ?? ""}|${journalFilter}`}
                  />
                )}
                <div className="journal-scroll">
                  <div
                    className="journal"
                    ref={scroll}
                    onScroll={onJournalScroll}
                  >
                    {journalFilter === "recap" ? (
                      <OpponentRecap game={live.game!} />
                    ) : (
                      <Journal
                        game={live.game!}
                        showAll={!!journalQuery.trim()}
                        filter={journalFilter}
                        onSummary={training ? undefined : setSummaryRound}
                        onReview={canReview ? net.requestReview : undefined}
                        reviewing={review?.seq}
                      />
                    )}
                  </div>
                  {!journalPinned && journalFilter !== "recap" && (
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
          title={offline ? "人机同行" : "邀请朋友加入"}
          onClose={() => setInvite(null)}
        >
          <InvitationPass
            start={invite}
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
                {detail.sourceLabel && (
                  <span className="lasting-source">{detail.sourceLabel}</span>
                )}
                {detail.text?.split("\n").map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
                {detail.related && (
                  <div className="related-facilities">
                    {detail.related.map((v) => (
                      <details key={v.image}>
                        <summary>{v.title}</summary>
                        <img src={assetUrl(v.image)} alt={v.title} />
                      </details>
                    ))}
                  </div>
                )}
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
          <ErrorBoundary label="移动城市" onClose={() => setCityPlayer(null)}>
            <CityPanel
              game={game}
              playerId={cityPlayer}
              onPlayerChange={setCityPlayer}
              onDetail={setDetail}
            />
          </ErrorBoundary>
        </Modal>
      )}
    </NumberTimeline.Provider>
  );
}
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
  if (!open.length) return "打开窗口查看可用行动";
  const list =
    open.length > 1
      ? `${open.slice(0, -1).join("、")}或${open.at(-1)}`
      : open[0];
  return `可以行动了：${list}行动${main && canPlace ? "；点地图高亮处可直接放影响力" : ""}`;
}
