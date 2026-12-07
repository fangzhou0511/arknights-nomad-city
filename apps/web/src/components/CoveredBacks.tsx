import type { CSSProperties } from "react";
import type {
  CardBack,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { assetUrl } from "../resource-media.ts";

const BACK_NAMES: Record<CardBack, string> = {
  role: "普通角色牌",
  rhodes: "罗德岛特派",
  flow: "流形",
};

function backImage(back: CardBack, seat: number) {
  return back === "role"
    ? `/assets/role-back-${Math.max(0, Math.min(3, seat))}.webp`
    : "/assets/role-back-rhodes.webp";
}

/**
 * The backs of a player's face-down role cards, as anyone at the table sees
 * them: which deck each came from, never which card it is.
 */
export function CoveredBacks({
  player,
}: {
  player: PlayerView["players"][number];
}) {
  const backs = player.coveredBacks ?? [];
  if (!backs.length) return null;
  const counts = (Object.keys(BACK_NAMES) as CardBack[])
    .map((back) => [back, backs.filter((v) => v === back).length] as const)
    .filter(([, n]) => n);
  const label = `${player.name}盖放了 ${counts
    .map(([back, n]) => `${n} 张${BACK_NAMES[back]}`)
    .join("、")}`;
  return (
    <span
      className="covered-backs"
      role="img"
      aria-label={label}
      title={label}
      style={{ "--back-count": backs.length } as CSSProperties}
    >
      {backs.map((back, i) => (
        <span key={i} className="covered-back" data-back={back}>
          <img src={assetUrl(backImage(back, player.seat))} alt="" />
          {back !== "role" && <b>{back === "flow" ? "流形" : "罗德岛"}</b>}
        </span>
      ))}
    </span>
  );
}
