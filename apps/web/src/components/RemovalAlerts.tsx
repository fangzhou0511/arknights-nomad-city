import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { PLAYER_COLORS } from "../../../../packages/rules/src/data.ts";
import { influencePoint } from "./InfluenceDrag.tsx";

/** How long a note stays, and how long after the pointer leaves it. */
export const ALERT_MS = 5000;
export const ALERT_AFTER_HOVER_MS = 1000;

type Alert = { key: string; slot: string; by: string };

/**
 * My influence an opponent just took off the map: the slots that were mine
 * and no longer are, in an update whose new journal entries are an
 * opponent's. My own moves, a reload, and a review never raise one.
 */
export function lostInfluence(
  before: PlayerView,
  after: PlayerView,
): { slot: string; by: string }[] {
  const me = after.me;
  const lastSeq = before.log.at(-1)?.seq ?? 0;
  const fresh = after.log.filter((e) => e.seq > lastSeq);
  const rival = fresh.findLast((e) => e.actor && e.actor !== me);
  if (!rival?.actor) return [];
  // Moving my own pieces in the same update is not a loss.
  if (fresh.some((e) => e.actor === me && /移动/.test(e.text))) return [];
  return Object.entries(after.sites).flatMap(([site, s]) =>
    s.slots.flatMap((owner, i) =>
      before.sites[site]?.slots[i] === me && owner !== me
        ? [{ slot: `${site}:${i}`, by: rival.actor! }]
        : [],
    ),
  );
}

export function RemovalAlerts({
  game,
  quiet,
}: {
  game: PlayerView;
  quiet: boolean;
}) {
  const previous = useRef(game);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = game;
    if (quiet || before === game) return;
    const lost = lostInfluence(before, game);
    if (!lost.length) return;
    const stamp = game.revision;
    setAlerts((old) => [
      ...old.filter((a) => !lost.some((l) => l.slot === a.slot)),
      ...lost.map((l) => ({ ...l, key: `${l.slot}@${stamp}` })),
    ]);
  }, [game.revision, quiet]);
  useEffect(() => {
    if (quiet) setAlerts([]);
  }, [quiet]);
  return (
    <g className="removal-alerts">
      {alerts.map((a) => (
        <RemovalAlert
          key={a.key}
          game={game}
          alert={a}
          onDone={() => setAlerts((old) => old.filter((o) => o.key !== a.key))}
        />
      ))}
    </g>
  );
}

function RemovalAlert({
  game,
  alert,
  onDone,
}: {
  game: PlayerView;
  alert: Alert;
  onDone: () => void;
}) {
  // Five seconds at first; held while the pointer is on it, then one more.
  // A popup that dims the table hides the map, so the clock starts once it
  // closes.
  const [hover, setHover] = useState(false);
  const [left, setLeft] = useState(false);
  const covered = useModalOpen();
  useEffect(() => {
    if (hover || covered) return;
    const timer = setTimeout(onDone, left ? ALERT_AFTER_HOVER_MS : ALERT_MS);
    return () => clearTimeout(timer);
  }, [hover, left, covered]);
  const point = influencePoint(game, alert.slot);
  const by = game.players.find((p) => p.id === alert.by);
  const color = by ? PLAYER_COLORS[by.seat] : "#e9c46a";
  const label = `${by?.name ?? "对手"} 移除了你的影响力`;
  const width = Math.max(120, label.length * 11 + 16);
  return (
    <g
      className="removal-alert"
      role="status"
      aria-label={`${label}（${alert.slot.replace(":", " 第 ")}格）`}
      transform={`translate(${point.x} ${point.y})`}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => {
        setHover(false);
        setLeft(true);
      }}
    >
      <circle className="removal-ring" r="15" />
      <circle className="removal-pulse" r="15" />
      <text className="removal-cross" textAnchor="middle" y="5">
        ✕
      </text>
      <g transform={`translate(${-width / 2} -50)`}>
        <rect
          className="removal-tag"
          width={width}
          height="24"
          rx="4"
          style={{ stroke: color }}
        />
        <circle cx="12" cy="12" r="4" fill={color} />
        <text x="22" y="16">
          {label}
        </text>
      </g>
    </g>
  );
}

/** Whether a popup that dims the table (a `<dialog>` shown modally) is open. */
function modalOpen() {
  try {
    return !!document.querySelector("dialog:modal");
  } catch {
    return !!document.querySelector("dialog.modal[open]");
  }
}
function useModalOpen() {
  const [open, setOpen] = useState(modalOpen);
  useEffect(() => {
    const check = () => setOpen(modalOpen());
    const observer = new MutationObserver(check);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    check();
    return () => observer.disconnect();
  }, []);
  return open;
}
