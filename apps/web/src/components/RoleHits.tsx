import { type CSSProperties } from "react";
import {
  ENTERPRISE_NAMES,
  PLAYER_COLORS,
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import type {
  PlayerView,
  Reward,
  RoleHit,
} from "../../../../packages/rules/src/types.ts";

/** How the resources left them, for the cards that say more than "lost". */
const LOSS: Record<string, string> = {
  passenger: "被取走",
  silverash: "售出",
  cannott: "售出",
};

const amounts = (wallet: Reward, sign: 1 | -1) =>
  RESOURCES.filter((r) => (wallet[r] ?? 0) * sign > 0)
    .map((r) => {
      const n = Math.abs(wallet[r]!);
      return r === "score" ? `${n} 分` : `${n} ${RESOURCE_NAMES[r]}`;
    })
    .join("、");

/** What one side of a role card did to one opponent, after their name. */
export function hitText(role: string, hit: RoleHit): string {
  const lost = amounts(hit.wallet ?? {}, -1);
  const won = amounts(hit.wallet ?? {}, 1);
  const parts: string[] = [];
  if (hit.borrowed)
    parts.push(
      `被借用${ENTERPRISE_NAMES[hit.borrowed.company]} ${hit.borrowed.level} 级特效`,
    );
  if (lost) parts.push(`${LOSS[role] ?? "失去"} ${lost}`);
  else if (role === "passenger") parts.push("没有该资源可取");
  if (won) parts.push(`获得 ${won}`);
  if (hit.removed?.length)
    parts.push(`${hit.removed.join("、")} 的影响力被移除`);
  if (hit.moved?.length)
    parts.push(
      `影响力被移动：${hit.moved.map((v) => `${v.from} → ${v.to}`).join("、")}`,
    );
  const levels = Object.entries(hit.enterprise ?? {}).filter(([, n]) => n);
  if (levels.length)
    parts.push(
      levels
        .map(
          ([company, n]) =>
            `${ENTERPRISE_NAMES[company]}合作等级 ${n > 0 ? "+" : "−"}${Math.abs(n)}`,
        )
        .join("、"),
    );
  if (hit.given === "card") parts.push("收下了这张角色牌");
  if (hit.given === "marker") parts.push("放置 1 个合作标记");
  return parts.join("，");
}

/**
 * Whom a used side of a role card reached, one line for each opponent, by
 * name in their seat colour. Nothing when it only touched its own player.
 */
export function RoleHits({
  game,
  role,
  hits,
}: {
  game: PlayerView;
  role: string;
  hits: RoleHit[];
}) {
  const lines = hits.flatMap((hit) => {
    const player = game.players.find((p) => p.id === hit.target);
    const text = hitText(role, hit);
    return player && text ? [{ player, text }] : [];
  });
  if (!lines.length) return null;
  return (
    <ul className="role-hits" aria-label="影响到的玩家">
      {lines.map(({ player, text }) => (
        <li
          key={player.id}
          style={
            { "--seat-color": PLAYER_COLORS[player.seat] } as CSSProperties
          }
        >
          <b className="named-player">
            {player.id === game.me ? "你" : player.name}
          </b>
          {text}
        </li>
      ))}
    </ul>
  );
}
