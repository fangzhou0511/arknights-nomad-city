import { useState, type CSSProperties } from "react";
import { assetUrl } from "../resource-media.ts";
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import type {
  PlayerView,
  Resource,
} from "../../../../packages/rules/src/types.ts";

/**
 * Selling at a trade city, the black market and the trade street ask one
 * amount at a time. They get the exchange desk instead: set every
 * resource's amount, confirm once, and the client sends those single choices
 * in turn (the rules are untouched).
 */
export const TRADE_KINDS = ["sell", "fan:buy", "fan:trade"];
const ORDER: Resource[] = ["rock", "ore", "iron", "prime"];
const TEXT: Record<
  string,
  { title: string; hint: string; confirm: string; done: string }
> = {
  sell: {
    title: "出售资源",
    hint: "按牌面单价卖出，可自由搭配，无需卖完。",
    confirm: "确认出售",
    done: "不出售",
  },
  "fan:buy": {
    title: "“非法”黑市 · 购买资源",
    hint: "按单价用金券买入，可自由搭配。",
    confirm: "确认购买",
    done: "不购买",
  },
  "fan:trade": {
    title: "商贸大街 · 买卖资源",
    hint: "＋ 买入、− 卖出；同一种资源这次只能买或只能卖。",
    confirm: "确认交易",
    done: "不交易",
  },
};
/** One queued deal: an option id prefix and how many are still to go. */
export type TradeStep = { prefix: string; left: number };

type Deal = { price: number; sell: number; buy: number };
/** What each resource can do now, read from the decision's own options. */
function deals(game: PlayerView) {
  const kind = game.decision!.kind!;
  const wallet = game.players.find((p) => p.id === game.me)!.wallet;
  const out: Partial<Record<Resource, Deal>> = {};
  for (const option of game.decision!.options) {
    const parts = option.id.split(":");
    const [side, resource, n] =
      kind === "fan:trade"
        ? parts
        : [kind === "sell" ? "sell" : "buy", ...parts];
    const count = Number(n);
    if (!ORDER.includes(resource as Resource) || !(count > 0)) continue;
    const numbers = option.label.match(/\d+/g)?.map(Number) ?? [];
    const deal = (out[resource as Resource] ??= { price: 0, sell: 0, buy: 0 });
    if (numbers[1]) deal.price = numbers[1] / numbers[0];
    if (side === "sell")
      deal.sell = Math.max(deal.sell, wallet[resource as Resource]);
    else deal.buy = Math.max(deal.buy, count);
  }
  return out;
}

export function TradeDesk({
  game,
  disabled,
  note,
  onCommit,
  onDone,
}: {
  game: PlayerView;
  disabled: boolean;
  note?: string;
  onCommit: (steps: TradeStep[]) => void;
  onDone: () => void;
}) {
  const decision = game.decision!;
  const kind = decision.kind!;
  const text = TEXT[kind];
  const wallet = game.players.find((p) => p.id === game.me)!.wallet;
  const cash = wallet.cash;
  const offer = deals(game);
  // Sells hold a negative amount, buys a positive one.
  const [plan, setPlan] = useState<Partial<Record<Resource, number>>>({});
  // Selling shows all four, 至纯源石 last; buying has only the basic three.
  const shown = ORDER.filter((r) => kind === "sell" || r !== "prime");
  const amount = (r: Resource) => plan[r] ?? 0;
  const earned = shown.reduce(
    (n, r) => n + Math.max(0, -amount(r)) * (offer[r]?.price ?? 0),
    0,
  );
  const spent = shown.reduce(
    (n, r) => n + Math.max(0, amount(r)) * (offer[r]?.price ?? 0),
    0,
  );
  const left = cash + earned - spent;
  const busy = shown.some((r) => amount(r) !== 0);
  const done = decision.options.find((o) => o.id === "done");
  const set = (r: Resource, n: number) => setPlan({ ...plan, [r]: n });
  return (
    <section className="batch-choices trade-desk" aria-label={text.title}>
      <div className="batch-options">
        <div className="batch-heading">
          <div className="exchange-heading">
            <h3>{text.title}</h3>
            <span>
              金券 {cash} → {left}
            </span>
          </div>
          <p>{note ?? text.hint}</p>
        </div>
        <div
          className="batch-resource-grid exchange-grid"
          style={{ "--trade-columns": shown.length } as CSSProperties}
        >
          {shown.map((r) => {
            const deal = offer[r];
            const n = amount(r);
            const name = RESOURCE_NAMES[r];
            const canSell = kind !== "fan:buy" && !!deal?.sell;
            const canBuy = kind !== "sell" && !!deal?.price;
            // Selling counts below zero, buying above it.
            const sellOne =
              n > 0 || (canSell && -n < deal!.sell) ? n - 1 : undefined;
            const buyOne =
              n < 0 || (canBuy && left >= deal!.price) ? n + 1 : undefined;
            // Where only one way is open, ＋ always means one more of it.
            const [less, more] =
              kind === "sell" ? [buyOne, sellOne] : [sellOne, buyOne];
            return (
              <article
                key={r}
                className={`${n ? "is-picked" : ""}${deal ? "" : " is-empty"}`}
              >
                <img
                  src={assetUrl(`/assets/table-resource-${r}.webp`)}
                  alt=""
                />
                <strong>{name}</strong>
                <small>
                  {deal?.price
                    ? `单价 ${deal.price} 金券 · 持有 ${wallet[r]}`
                    : kind === "fan:buy"
                      ? `金券不足 · 持有 ${wallet[r]}`
                      : "没有可卖的"}
                </small>
                <div className="batch-stepper">
                  <button
                    aria-label={
                      kind === "fan:trade"
                        ? n > 0
                          ? `少买 1 ${name}`
                          : `卖出 1 ${name}`
                        : `减少 1 ${name}`
                    }
                    disabled={disabled || less === undefined}
                    onClick={() => set(r, less!)}
                  >
                    −
                  </button>
                  <output aria-label={`已选${name}`}>{Math.abs(n)}</output>
                  <button
                    aria-label={
                      kind === "fan:trade"
                        ? n < 0
                          ? `少卖 1 ${name}`
                          : `买入 1 ${name}`
                        : `增加 1 ${name}`
                    }
                    disabled={disabled || more === undefined}
                    onClick={() => set(r, more!)}
                  >
                    ＋
                  </button>
                </div>
                <b>
                  {n < 0
                    ? `卖出 ${-n} · +${-n * deal!.price} 金券`
                    : n > 0
                      ? `买入 ${n} · −${n * deal!.price} 金券`
                      : kind === "sell"
                        ? "未出售"
                        : kind === "fan:buy"
                          ? "未购买"
                          : "不交易"}
                </b>
              </article>
            );
          })}
        </div>
      </div>
      <div className="batch-confirm">
        <span role="status">
          {earned ? `获得 ${earned} 金券` : ""}
          {earned && spent ? " · " : ""}
          {spent ? `花费 ${spent} 金券` : ""}
          {!earned && !spent ? "还没有选择数量" : ""}
        </span>
        {done && (
          <button
            type="button"
            className="secondary-button"
            disabled={disabled}
            onClick={onDone}
          >
            {text.done}
          </button>
        )}
        <button
          className="secondary-button"
          disabled={disabled || !busy}
          onClick={() => setPlan({})}
        >
          清空选择
        </button>
        <button
          className="primary-button"
          disabled={disabled || !busy || left < 0}
          onClick={() =>
            onCommit(
              // Sell first, so the cash is there for what is bought after.
              [
                ...shown
                  .filter((r) => amount(r) < 0)
                  .map((r) => ({
                    prefix: kind === "fan:trade" ? `sell:${r}:` : `${r}:`,
                    left: -amount(r),
                  })),
                ...shown
                  .filter((r) => amount(r) > 0)
                  .map((r) => ({
                    prefix: kind === "fan:trade" ? `buy:${r}:` : `${r}:`,
                    left: amount(r),
                  })),
              ],
            )
          }
        >
          {text.confirm} →
        </button>
      </div>
    </section>
  );
}
