import type { Resource } from "../../../../packages/rules/src/types.ts";
import { useId } from "react";
import { ResourceToken } from "./TablePieces.tsx";

const resources: Record<string, Resource> = {
  至纯源石: "prime",
  源岩: "rock",
  源石: "ore",
  异铁: "iron",
  金券: "cash",
  分数: "score",
  分: "score",
};

/**
 * Points as a gold scoring badge with the amount printed inside, which reads
 * at a glance where a small outline token and a separate number did not.
 */
function ScoreBadge({ points }: { points: string }) {
  // useId may contain colons, which break url(#…) references.
  const gold = `score-badge-gold-${useId().replace(/[^\w-]/g, "")}`;
  return (
    <span className="score-badge" role="img" aria-label={`${points} 分`}>
      <svg viewBox="0 0 40 36" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={gold} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffe08a" />
            <stop offset="0.55" stopColor="#e7ae3d" />
            <stop offset="1" stopColor="#b87a22" />
          </linearGradient>
        </defs>
        <path
          d="M10 2h20l9 16-9 16H10L1 18Z"
          fill={`url(#${gold})`}
          stroke="#8a5a1c"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M12.5 6.5h15L34 18l-6.5 11.5h-15L6 18Z"
          fill="none"
          stroke="#fff1c2"
          strokeOpacity="0.85"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <circle
          cx="20"
          cy="18"
          r="8.6"
          fill="#f6c95a"
          stroke="#9a651f"
          strokeWidth="1.6"
        />
      </svg>
      <b aria-hidden="true">{points}</b>
    </span>
  );
}

/** Keep the rule wording intact while pairing amounts with official component art. */
export function EnterpriseRuleText({ text }: { text: string }) {
  const parts = text.split(/(\d+ (?:至纯源石|源岩|源石|异铁|金券|分数|分))/g);
  return (
    <>
      {parts.map((part, i) => {
        const match = /^(\d+) (至纯源石|源岩|源石|异铁|金券|分数|分)$/.exec(
          part,
        );
        if (!match) return part;
        if (resources[match[2]] === "score")
          return (
            <span className="enterprise-amount" key={i}>
              <ScoreBadge points={match[1]} />
            </span>
          );
        return (
          <span className="enterprise-amount" key={i}>
            <ResourceToken type={resources[match[2]]} />
            <b>{match[1]}</b> {match[2]}
          </span>
        );
      })}
    </>
  );
}
