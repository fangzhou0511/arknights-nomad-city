import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";

type Destination = NonNullable<PlayerView["cityDestinations"]>[number];
type Exploration = NonNullable<PlayerView["explorationTargets"]>[number];

/**
 * The main actions open on one map site, next to it: move the city there,
 * explore it, or place influence. Each shows what it costs and what is left
 * afterwards, as the rules priced it this turn, so a card that makes a move
 * free or cheaper shows here too.
 */
export function SiteActionMenu({
  game,
  site,
  anchor,
  move,
  exploration,
  canPlace,
  onMove,
  onExplore,
  onPlace,
  onClose,
}: {
  game: PlayerView;
  site: string;
  anchor: DOMRect | null;
  move?: Destination;
  exploration?: Exploration;
  canPlace: boolean;
  onMove: () => void;
  onExplore: () => void;
  onPlace: () => void;
  onClose: () => void;
}) {
  const me = game.players.find((p) => p.id === game.me)!;
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const width = box.current?.offsetWidth ?? 260;
    const height = box.current?.offsetHeight ?? 200;
    const left = anchor
      ? anchor.right + 12 + width > innerWidth
        ? anchor.left - 12 - width
        : anchor.right + 12
      : (innerWidth - width) / 2;
    const top = anchor ? anchor.top : (innerHeight - height) / 2;
    setPlace({
      left: Math.max(8, Math.min(left, innerWidth - width - 8)),
      top: Math.max(8, Math.min(top, innerHeight - height - 8)),
    });
  }, [anchor]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    // Panning or zooming the board moves the site out from under the box.
    const moved = () => onClose();
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key);
    document.addEventListener("wheel", moved, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key);
      document.removeEventListener("wheel", moved);
    };
  }, [onClose]);
  useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, []);

  const info = game.sites[site];
  const moveCost = move
    ? /免费/.test(move.label)
      ? 0
      : Number(/(\d+) 源石/.exec(move.label)?.[1] ?? 3)
    : 0;
  const toll = exploration
    ? Number(/路费 (\d+)/.exec(exploration.label)?.[1] ?? 0)
    : 0;
  return (
    <div
      ref={box}
      className="site-action-menu"
      role="dialog"
      aria-label={`${site} 可执行的行动`}
      style={{ left: place.left, top: place.top }}
    >
      <header>
        <b>{site}</b>
        <span>
          {info?.resource
            ? `${info.amount} ${RESOURCE_NAMES[info.resource]}`
            : "等待探索"}
        </span>
      </header>
      {move && (
        <button className="site-action" onClick={onMove}>
          <strong>移动城市</strong>
          <span>
            {moveCost
              ? `花费 ${moveCost} 源石 · 移动后剩 ${me.wallet.ore - moveCost} 源石`
              : `本次免费 · 源石仍为 ${me.wallet.ore}`}
          </span>
        </button>
      )}
      {exploration && (
        <button className="site-action" onClick={onExplore}>
          <strong>探索</strong>
          <span>
            {toll
              ? `路费 ${toll} 金券 · 探索后剩 ${me.wallet.cash - toll} 金券`
              : `无需路费 · 金券仍为 ${me.wallet.cash}`}
          </span>
        </button>
      )}
      {canPlace && (
        <button className="site-action" onClick={onPlace}>
          <strong>放置影响力</strong>
          <span>部署一个影响力，确认前可改选</span>
        </button>
      )}
      <button className="site-action-cancel subtle-button" onClick={onClose}>
        取消
      </button>
    </div>
  );
}
