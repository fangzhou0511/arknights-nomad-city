import { RESOURCES } from "../../../../packages/rules/src/data.ts";
import { RHINE_DEPARTMENTS } from "../../../../packages/rules/src/original-labs.ts";
import type {
  PlayerView,
  Reward,
} from "../../../../packages/rules/src/types.ts";
import { labEffectShort, rewardText } from "./enterprise-content.ts";
import { ResourceToken } from "./TablePieces.tsx";

export function Tokens({ reward }: { reward: Reward }) {
  return (
    <>
      {RESOURCES.filter((r) => reward[r]).map((r) => (
        <span key={r} className="lab-gain-token">
          <ResourceToken type={r} />
          <b>{reward[r]}</b>
        </span>
      ))}
    </>
  );
}

/**
 * What switching to a department gives the one switching: that department's
 * reward at their own Rhine level. The opening pick gives nothing, so it shows
 * nothing.
 */
export function LabSwitchGain({
  game,
  lab,
}: {
  game: PlayerView;
  lab: number;
}) {
  if (game.activeLab == null) return null;
  const me = game.players.find((p) => p.id === game.me);
  const level = me?.enterprise.rhine ?? 0;
  const reward =
    level > 1 ? RHINE_DEPARTMENTS[lab]?.rewards[String(level)] : undefined;
  if (!reward)
    return (
      <span className="lab-gain is-none">
        <small>你 {level} 级</small>无奖励
      </span>
    );
  const effect = labEffectShort(reward);
  return (
    <span
      className="lab-gain"
      aria-label={`你 ${level} 级：${rewardText(reward)}`}
    >
      <small>你 {level} 级</small>
      {reward.cost && (
        <>
          <span className="lab-gain-pay">可付</span>
          <Tokens reward={reward.cost} />
          <i aria-hidden="true">→</i>
        </>
      )}
      {reward.gain && <Tokens reward={reward.gain} />}
      {effect && <em>{effect}</em>}
    </span>
  );
}
