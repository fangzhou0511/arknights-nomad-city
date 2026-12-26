import { parallelWords } from "../parallel-words.ts";
import { TableNotes } from "./TableNotes.tsx";
import { assetUrl } from "../resource-media.ts";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  DEFAULT_REGION_POINTS,
  PLAYER_COLORS,
  PLAYER_SYMBOLS,
  lastRound,
  redZoneOpensAt,
} from "../../../../packages/rules/src/data.ts";
import {
  regionNames,
  ruleDifferences,
  rulesFor,
} from "../../../../packages/rules/src/scenario.ts";
import { colorOf, ownMap, printedBoard } from "../board-layout.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { entrepreneurPresentation } from "../entrepreneur.ts";
import { EntrepreneurPortrait } from "./EntrepreneurPortrait.tsx";
import presidentPiece from "virtual:president-piece";

function counterDigits(value: number) {
  const digits = String(value);
  return (
    <>
      <i>{digits.slice(0, -1)}</i>
      <i>{digits.slice(-1)}</i>
    </>
  );
}

/**
 * Which timeline the numbers on the table belong to: the live game, or one
 * moment of a review. When it changes, the whole table was swapped at once,
 * so a number that differs did not change and is not animated as a change.
 */
export const NumberTimeline = createContext("live");

export function FlipNumber({
  value,
  splitDial = false,
}: {
  value: number;
  splitDial?: boolean;
}) {
  const timeline = useContext(NumberTimeline);
  const previous = useRef(value);
  const previousTimeline = useRef(timeline);
  const [change, setChange] = useState<{ from: number; delta: number } | null>(
    null,
  );
  useLayoutEffect(() => {
    const from = previous.current;
    const jumped = previousTimeline.current !== timeline;
    previousTimeline.current = timeline;
    if (from === value) return;
    previous.current = value;
    if (
      jumped ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setChange(null);
      return;
    }
    setChange({ from, delta: value - from });
    const timer = setTimeout(() => setChange(null), 600);
    return () => clearTimeout(timer);
  }, [value, timeline]);
  return (
    <span
      className={`flip-number ${change ? (change.delta > 0 ? "number-up" : "number-down") : ""}`}
    >
      {change && (
        <span className="flip-before" aria-hidden="true" key={`old:${value}`}>
          {splitDial ? counterDigits(change.from) : change.from}
        </span>
      )}
      <strong key={value}>{splitDial ? counterDigits(value) : value}</strong>
      {change && (
        <em className="number-delta" aria-hidden="true" key={`delta:${value}`}>
          {change.delta > 0 ? "+" : ""}
          {change.delta}
        </em>
      )}
    </span>
  );
}

export function PresidentBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`president-badge ${compact ? "compact" : ""}`}
      title="大总统 · 本回合起始玩家"
    >
      <span className="president-model">
        <img
          className="president-face"
          src={presidentPiece}
          alt="大总统立体雕像 · 本回合起始玩家"
          width="360"
          height="520"
        />
      </span>
      {!compact && <b>大总统</b>}
    </span>
  );
}

export function ActiveEntrepreneur({
  game,
  activeId,
  children,
}: {
  game: PlayerView;
  activeId?: string;
  children?: ReactNode;
}) {
  const player = game.players.find((p) => p.id === activeId);
  if (!player) return null;
  const expert = entrepreneurPresentation(player).identity;
  return (
    <div
      className="entrepreneur-station"
      style={{ "--seat-color": PLAYER_COLORS[player.seat] } as CSSProperties}
    >
      {children}
      <div className="active-entrepreneur">
        <EntrepreneurPortrait
          className="entrepreneur-bust"
          key={`${player.id}:${expert?.id ?? ""}`}
          player={player}
          variant="bust"
        />
        {game.players[game.first]?.id === player.id && <PresidentBadge />}
        <div className="active-entrepreneur-caption">
          <small>
            {game.phase === "finished"
              ? "拓荒结束"
              : (expert?.name ?? "当班企业家")}
          </small>
          <strong>
            {PLAYER_SYMBOLS[player.seat]} {player.name}
          </strong>
        </div>
      </div>
    </div>
  );
}

export function TurnAnnouncement({ game }: { game: PlayerView }) {
  const actor = game.parallel
    ? game.players.find((p) => p.id === game.me)
    : game.phase === "actions"
      ? game.players[game.active]
      : (game.players.find((p) => p.id === game.decision?.playerId) ??
        game.players[game.active]);
  const key =
    game.parallel?.id ??
    `${game.round}:${game.stage ? `${game.stage.name}:${game.stage.lap}` : `${game.phase}:${game.lap}`}:${actor?.id}`;
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (game.phase === "finished") {
      setVisible(false);
      return;
    }
    setVisible(true);
    const dismiss = () => {
      setVisible(false);
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", dismiss, true);
    };
    const timer = setTimeout(dismiss, 960);
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", dismiss, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", dismiss, true);
    };
  }, [key]);
  if (!visible || !actor) return null;
  return (
    <div
      className="turn-announcement"
      key={key}
      role="status"
      aria-live="polite"
      style={{ "--seat-color": PLAYER_COLORS[actor.seat] } as CSSProperties}
    >
      <span>
        第 {game.round} 回合
        {game.stage
          ? ` · ${game.stage.name}${game.stage.note ? `（${game.stage.note}）` : ""}`
          : game.phase === "actions"
            ? ` · 第 ${game.lap} 轮行动`
            : game.phase === "harvest"
              ? " · 采集阶段"
              : ""}
      </span>
      <strong>
        {game.parallel
          ? game.parallel.ready.includes(game.me)
            ? "等待全员确认"
            : parallelWords(game.parallel).call
          : actor.id === game.me
            ? "你的回合"
            : `${actor.name} 的回合`}
      </strong>
      <small>
        {game.parallel
          ? game.parallel.kind === "together"
            ? "所有玩家选好后，一起公开"
            : "所有玩家确认后，一起进入下一阶段"
          : game.players[game.first]?.id === actor.id
            ? "大总统领衔拓荒"
            : "筹划城市的下一步"}
      </small>
    </div>
  );
}

/** The round track, standing along the map's left edge. */
export function RoundRail({ game }: { game: PlayerView }) {
  const finished = game.phase === "finished";
  const red = redZoneOpensAt(game.players.length, game.rules);
  const rounds = lastRound(game);
  return (
    <ol
      className="round-rail"
      aria-label={
        finished
          ? "回合轨：已到终局"
          : `回合轨：第 ${game.round} / ${rounds} 回合`
      }
    >
      {Array.from({ length: rounds }, (_, i) => {
        const round = i + 1;
        const current = !finished && game.round === round;
        const past = finished || round < game.round;
        return (
          <li
            key={round}
            className={[
              current ? "current" : "",
              past ? "past" : "",
              round >= red ? "red-open" : "",
              round === red ? "red-start" : "",
            ].join(" ")}
            aria-current={current ? "step" : undefined}
            title={
              round === red
                ? `第 ${round} 回合起可探索红区`
                : `第 ${round} 回合`
            }
          >
            {round}
          </li>
        );
      })}
      <li
        className={`final ${finished ? "current" : ""}`}
        aria-current={finished ? "step" : undefined}
        title="终局计分"
      >
        终
      </li>
    </ol>
  );
}

export function BoardEdgeHints({
  game,
  expanded = false,
}: {
  game: PlayerView;
  expanded?: boolean;
}) {
  const [pinned, setPinned] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pinned) return;
    // A pinned sheet closes on Esc or on a press anywhere else on the table.
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setPinned(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPinned(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [pinned]);
  const rounds = lastRound(game);
  const red = redZoneOpensAt(game.players.length, game.rules);
  const changed = ruleDifferences(game.rules, game.players.length);
  const own = ownMap(game);
  const points = rulesFor(game.rules, game.players.length).regionPoints;
  return (
    <div
      ref={root}
      className={`board-edge-hints ${pinned || expanded ? "pinned" : ""}`}
    >
      {!expanded && (
        <button
          aria-expanded={pinned}
          aria-controls="board-edge-reference"
          onClick={() => setPinned(!pinned)}
        >
          回合与终局计分 ▾
        </button>
      )}
      <div className="edge-hint-sheet" id="board-edge-reference">
        <div className="round-track" aria-label={`第 ${game.round} 回合`}>
          {Array.from({ length: rounds }, (_, i) => (
            <span key={i} className={game.round === i + 1 ? "current" : ""}>
              {i + 1}
            </span>
          ))}
          <span className={game.phase === "finished" ? "current" : ""}>
            FINAL
          </span>
        </div>
        {!!changed.length && (
          <p className="edge-hint-rules">
            <strong>本局改了规则，以此为准：</strong>
            {changed.map((v) => `${v.label} ${v.to}`).join("；")}
          </p>
        )}
        {game.script && <TableNotes fanCards={[game.script]} />}
        {own && !printedBoard(own.image ?? "") ? (
          <p className="edge-hint-regions">
            <strong>终局区块分数</strong>
            {regionNames([own]).map((id) => (
              <span key={id}>
                <i style={{ background: colorOf(own, id) }}>{id}</i>
                {own.regions?.[id]?.name} {points[id] ?? DEFAULT_REGION_POINTS}
              </span>
            ))}
          </p>
        ) : (
          <img
            src={assetUrl(
              `/assets/board-hint-${game.players.length === 4 ? 4 : 3}.webp`,
            )}
            alt="官方地图上的终局区域分数、资源兑换与回合提示"
          />
        )}
        <p>
          {game.players.length === 2 ? "双人变体：" : ""}
          {red > rounds
            ? "红区整局不开放。"
            : `第 ${red} 回合起可探索红区资源点或移动城市进入。`}
          连接红区的航道从开局就能放置、移动影响力。
          {game.players.length === 2 &&
            !own &&
            !game.rules?.redZone &&
            "双人规则覆盖三人地图上印刷的第 5 回合提示。"}
          终局按区域控制与剩余资源追加计分。
        </p>
      </div>
    </div>
  );
}

export function ScoreTrack({
  game,
  bounds,
}: {
  game: PlayerView;
  bounds: { x: number; y: number; w: number; h: number };
}) {
  const { x, y, w, h } = bounds;
  const playerScore = (id: string) =>
    game.phase === "finished"
      ? (game.finalScores.find((s) => s.playerId === id)?.total ??
        game.players.find((p) => p.id === id)!.wallet.score)
      : game.players.find((p) => p.id === id)!.wallet.score;
  const trackValue = (score: number) =>
    score > 50 ? ((score - 1) % 50) + 1 : Math.max(-2, score);
  const point = (score: number) => {
    const n = Math.max(-2, Math.min(50, score));
    return n <= 23
      ? { x: x + 22 + ((n + 2) / 25) * (w - 38), y: y + h - 10 }
      : { x: x + w - 11, y: y + h - 34 - ((n - 24) / 26) * (h - 50) };
  };
  return (
    <g className="score-track" aria-label="实时得分轨道">
      <path
        d={`M${x} ${y + h - 23}H${x + w - 25}V${y}H${x + w}V${y + h}H${x}Z`}
        fill="#192724"
        opacity=".96"
      />
      {Array.from({ length: 53 }, (_, i) => i - 2).map((n) => {
        const p = point(n);
        return (
          <text
            key={n}
            x={p.x}
            y={p.y + 3}
            textAnchor="middle"
            className="score-tick"
          >
            {n}
          </text>
        );
      })}
      {game.players.map((p) => {
        const score = playerScore(p.id);
        const value = trackValue(score);
        const pos = point(value);
        const peers = game.players.filter(
          (v) => trackValue(playerScore(v.id)) === value,
        );
        const offset =
          (Math.max(
            0,
            peers.findIndex((v) => v.id === p.id),
          ) -
            (peers.length - 1) / 2) *
          11;
        return (
          <g
            key={p.id}
            className="score-token"
            data-player={p.id}
            data-score={score}
            style={{
              transform: `translate(${pos.x + (value <= 23 ? offset : 0)}px,${pos.y + (value <= 23 ? -9 : offset)}px)`,
            }}
          >
            <title>
              {p.name}：{score} 分
            </title>
            <circle
              r="9"
              fill={PLAYER_COLORS[p.seat]}
              stroke="#fff5cb"
              strokeWidth="1.5"
            />
            <text
              y="3.5"
              textAnchor="middle"
              fill="#122021"
              fontSize="10"
              fontWeight="900"
            >
              {PLAYER_SYMBOLS[p.seat]}
            </text>
            {score > 50 && (
              <text y="-14" textAnchor="middle" className="score-lap">
                {score}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}
