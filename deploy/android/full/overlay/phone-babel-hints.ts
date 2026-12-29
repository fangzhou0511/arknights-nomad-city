import type { PlayerView } from "../../../packages/rules/src/types.ts";
// Only explain sides already absent from legal actions. Never gate actions here.
export function babelClosedReason(
  game: PlayerView,
  role: string,
  side: string,
) {
  const me = game.players.find((p) => p.id === game.me);
  if (!me) return;
  if (side === "strategy" && role === "fan-babel-theresa")
    return me.city ? "需将外区己方影响力移入本城" : "城市未在地图上";
  if (side !== "tactic") return;
  switch (role) {
    case "fan-babel-wisadel":
      return !me.city
        ? "己方城市未在地图上"
        : !game.players.some((p) => p.id !== me.id && p.city)
          ? "对手城市均已离图"
          : undefined;
    case "fan-babel-amiya":
      return "当前无可建的未来设施";
    case "fan-babel-hoederer":
      if (me.persistent.some((e) => e.roleId === role)) return "已持续留场";
      if (me.availableMarkers < 4)
        return "还缺 " + (4 - me.availableMarkers) + " 枚标记";
      if (me.wallet.cash < 10) return "还缺 " + (10 - me.wallet.cash) + " 金券";
  }
}
