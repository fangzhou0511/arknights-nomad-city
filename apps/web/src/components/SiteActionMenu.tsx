import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import { whyNot } from "../why-not.ts";

type Destination = NonNullable<PlayerView["cityDestinations"]>[number];
type Exploration = NonNullable<PlayerView["explorationTargets"]>[number];

/** 复合动力系统 is paid in 1 源石 and 3 源岩/异铁, named by its 源岩. */
export function compositeCostText(rock: number) {
  return [
    "1 源石",
    rock ? `${rock} 源岩` : "",
    rock < 3 ? `${3 - rock} 异铁` : "",
  ]
    .filter(Boolean)
    .join("、");
}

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
  composite,
  onMove,
  onComposite,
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
  /** The 源岩 counts 复合动力系统 can be paid with, when it can move here. */
  composite?: number[];
  onMove: () => void;
  onComposite: (rock: number) => void;
  onExplore: () => void;
  onPlace: () => void;
  onClose: () => void;
}) {
  const me = game.players.find((p) => p.id === game.me)!;
  const box = useRef<HTMLDivElement>(null);
  // Several ways to pay: the button opens them in place before moving.
  const [paying, setPaying] = useState(false);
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
  }, [anchor, paying]);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    openerRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) closeRef.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    // Panning or zooming the board moves the site out from under the box.
    const moved = () => closeRef.current();
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key);
    document.addEventListener("wheel", moved, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key);
      document.removeEventListener("wheel", moved);
      const opener = openerRef.current;
      if (
        opener &&
        opener.isConnected &&
        (!document.activeElement ||
          document.activeElement === document.body ||
          box.current?.contains(document.activeElement))
      ) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);
  useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, []);

  const info = game.sites[site];
  const why = whyNot(game, site);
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
      {composite && composite.length > 0 && (
        <button
          className="site-action composite-action"
          aria-expanded={composite.length > 1 ? paying : undefined}
          onClick={() =>
            composite.length > 1
              ? setPaying((v) => !v)
              : onComposite(composite[0])
          }
        >
          <strong>
            <em className="site-action-source">复合动力系统</em>
            免费移动城市
          </strong>
          <span>
            {composite.length > 1
              ? "支付 1 源石及合计 3 源岩/异铁 · 并在经过的航道放置影响力"
              : `支付 ${compositeCostText(composite[0])} · 并在经过的航道放置影响力`}
          </span>
        </button>
      )}
      {composite && paying && (
        <div
          className="composite-payments"
          role="group"
          aria-label="复合动力系统的支付方式"
        >
          {composite.map((rock) => (
            <button
              key={rock}
              className="site-action composite-payment"
              onClick={() => onComposite(rock)}
            >
              <strong>{compositeCostText(rock)}</strong>
              <span>
                付后剩 {me.wallet.ore - 1} 源石、{me.wallet.rock - rock} 源岩、
                {me.wallet.iron - (3 - rock)} 异铁
              </span>
            </button>
          ))}
        </div>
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
      {!move && why.move && (
        <p className="site-action-why">不能移动城市：{why.move}</p>
      )}
      {!exploration && why.explore && (
        <p className="site-action-why">不能探索：{why.explore}</p>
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
