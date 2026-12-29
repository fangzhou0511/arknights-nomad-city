import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { siteOf } from "./influence-change.ts";
import "./harvest-access.css";

/** Eligibility at this resource node, not a promise about tolls, later
 * effects, or the extra harvests some cards grant outside the harvest phase. */
export function harvestAccess(
  game: PlayerView,
  slot: string | undefined,
  action: "remove" | "replace" | "move",
  destination?: string,
) {
  if (!slot) return null;
  const id = siteOf(slot);
  const site = game.sites[id];
  if (!site?.resource || !game.board.nodes.some((node) => node.id === id))
    return null;

  const index = Number(slot.slice(id.length + 1));
  const owner = site.slots[index];
  const security = game.oripathy?.security ?? [];
  const contracts = game.oripathy?.contracts ?? [];
  const guard = security.includes(slot);
  // Neutral pieces also appear as @stonehoove in a projected view. Only an
  // actual security marker counts for the holders of a security contract.
  const affected = game.players.filter((p) =>
    guard ? contracts.includes(p.id) : owner === p.id,
  );
  if (!affected.length) return null;
  const resource =
    (site.amount > 0 ? site.amount + " " : "") + RESOURCE_NAMES[site.resource];
  const otherGuard = security.some((key) => key !== slot && siteOf(key) === id);
  const staying = destination && siteOf(destination) === id;
  return affected.map((p) => {
    const other = site.slots.some((who, i) => i !== index && who === p.id);
    const reason =
      p.city === id
        ? "城市在此"
        : other
          ? "还有棋子"
          : staying
            ? "同点换格"
            : contracts.includes(p.id) && otherGuard
              ? "安保合约"
              : null;
    const conditional = !reason && action === "replace" && p.id === game.me;
    const origin = action === "move" && destination ? id + " · " : "";
    const who =
      guard || (action === "move" && destination)
        ? (p.id === game.me ? "你" : p.name) + " · "
        : "";
    const message = reason
      ? reason === "安保合约"
        ? "安保合约 · 回合末仍有采集资格"
        : reason + " · 保留采集资格"
      : conditional
        ? "补回己方棋子才保留采集资格"
        : (action === "move" && !destination ? "移出后" : "") +
          "失去 " +
          resource +
          "采集资格";
    return (
      <small
        key={p.id}
        className="harvest-access"
        data-site={id}
        data-owner={p.id}
        data-access={reason ? "kept" : conditional ? "conditional" : "lost"}
      >
        {origin}
        {who}
        {message}
      </small>
    );
  });
}
