import { scriptOf } from "./fan/script.ts";
import type { PlayerView } from "./types.ts";

type Stock = Record<string, number> | undefined;

/** Only declared rates are public conversions. A zero rate can still have
 * scripted uses, but is not a promise of points. */
export function goodsPoints(view: PlayerView, stock: Stock) {
  if (!stock || !view.script) return 0;
  let total = 0;
  for (const g of scriptOf(view)?.goods ?? [])
    if (g.rate) total += Math.floor((stock[g.id] ?? 0) / g.rate);
  return total;
}

/** Each selected site pays once, up to storage capacity. Credit just the
 * additional whole points from this node, not those already in the cart. */
export function harvestGoods(view: PlayerView) {
  const goods = scriptOf(view)?.goods;
  if (!goods?.some((g) => g.rate)) return;
  const stock = { ...view.players.find((p) => p.id === view.me)?.goods };
  const add = (start: NonNullable<Stock>, node: string) => {
    const extra = view.sites[node]?.goods;
    if (!extra) return;
    for (const g of goods)
      if (extra[g.id])
        start[g.id] = Math.min(g.max, (start[g.id] ?? 0) + extra[g.id]);
  };
  for (const node of view.decision?.map?.selected ?? []) add(stock, node);
  const before = goodsPoints(view, stock);
  return (node: string) => {
    const next = { ...stock };
    add(next, node);
    return goodsPoints(view, next) - before;
  };
}
