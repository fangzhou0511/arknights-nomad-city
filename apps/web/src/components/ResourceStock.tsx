import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import {
  BASIC,
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import type {
  PlayerView,
  Resource,
  Wallet,
} from "../../../../packages/rules/src/types.ts";
import { FlipNumber } from "./TableMotion.tsx";
import { ResourceToken } from "./TablePieces.tsx";
import { GoodsStrip } from "./ScriptParts.tsx";
import { MineralCounter } from "./MineralCounter.tsx";
import { ResourceCaption } from "./ResourceCaption.tsx";

/** Resources a site on the map can yield, and so can be lit there. */
export const SITE_RESOURCES: Resource[] = ["rock", "ore", "iron", "prime"];
export type PressProps = {
  role: "button";
  tabIndex: 0;
  "aria-pressed": boolean;
  title: string;
  onClick: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
};

/** The same public balances are used on the table and in a player's city. */
export function ResourceStock({
  wallet,
  counter = false,
  focus = null,
  onFocus,
  scoreAction,
}: {
  wallet: Wallet;
  /** A control shown in the score cell, such as a breakdown button. */
  scoreAction?: ReactNode;
  counter?: boolean;
  /** The resource whose harvestable sites are lit on the map. */
  focus?: Resource | null;
  /** Given, a site resource becomes a toggle that lights those sites. */
  onFocus?: (type: Resource | null) => void;
}) {
  const press = (type: Resource): PressProps | undefined =>
    onFocus && SITE_RESOURCES.includes(type)
      ? {
          role: "button",
          tabIndex: 0,
          "aria-pressed": focus === type,
          title:
            focus === type
              ? "再次点击取消高亮"
              : `在地图上高亮你可以采集${RESOURCE_NAMES[type]}的资源点`,
          onClick: () => onFocus(focus === type ? null : type),
          onKeyDown: (event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            onFocus(focus === type ? null : type);
          },
        }
      : undefined;
  function balance(type: Resource) {
    return (
      <div
        className={`stock-cell stock-${type}`}
        key={type}
        data-resource={type}
        role="group"
        style={
          { "--value-length": String(wallet[type]).length } as CSSProperties
        }
        aria-label={`${RESOURCE_NAMES[type]} ${wallet[type]}`}
        {...press(type)}
      >
        <ResourceToken type={type} variant="piece" />
        <div>
          <FlipNumber value={wallet[type]} />
          <ResourceCaption type={type} />
        </div>
        {type === "score" && scoreAction}
      </div>
    );
  }
  if (!counter)
    return <div className="stock-grid">{RESOURCES.map(balance)}</div>;
  return (
    <div className="stock-counter" data-focus={focus ?? undefined}>
      <div className="mineral-bank">
        {BASIC.map((type) => (
          <MineralCounter
            type={type}
            value={wallet[type]}
            key={type}
            press={press(type)}
          />
        ))}
      </div>
      <div className="stock-grid counter-purse">
        {RESOURCES.filter((type) => !BASIC.includes(type)).map(balance)}
      </div>
    </div>
  );
}

export function PlayerResourceStrip({ wallet }: { wallet: Wallet }) {
  return (
    <span className="player-stock-strip">
      {RESOURCES.filter((type) => type !== "score").map((type) => (
        <span
          className={`player-stock ${wallet[type] === 0 ? "is-empty" : ""}`}
          key={type}
          data-resource={type}
          aria-label={`${RESOURCE_NAMES[type]} ${wallet[type]}`}
          title={`${RESOURCE_NAMES[type]}：${wallet[type]}`}
        >
          <ResourceToken type={type} variant="piece" />
          <FlipNumber value={wallet[type]} />
        </span>
      ))}
    </span>
  );
}

/**
 * 「你的资源」 and what you hold, for windows that ask you to buy, pay or
 * sell, so the sidebar need not be in view.
 */
export function OwnWallet({
  wallet,
  game,
}: {
  wallet: Wallet;
  game: PlayerView;
}) {
  return (
    <div className="own-wallet" role="group" aria-label="你的资源">
      <small>你的资源</small>
      <PlayerResourceStrip wallet={wallet} />
      <GoodsStrip game={game} id={game.me} />
    </div>
  );
}

/** What you hold, score included, in the window's own bar while you choose. */
export function HeadingWallet({ game }: { game: PlayerView }) {
  const wallet = game.players.find((p) => p.id === game.me)?.wallet;
  if (!wallet) return null;
  return (
    <span className="heading-wallet" role="group" aria-label="你的资源">
      {RESOURCES.map((type) => (
        <span
          key={type}
          className={wallet[type] ? undefined : "is-empty"}
          aria-label={`${RESOURCE_NAMES[type]} ${wallet[type]}`}
        >
          <ResourceToken type={type} />
          {wallet[type]}
        </span>
      ))}
      <GoodsStrip game={game} id={game.me} />
    </span>
  );
}
