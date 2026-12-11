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
 * Points as the gold scoring badge printed on the enterprise boards: a gold
 * hexagon with a lighter inner hexagon and the amount in the middle, so a
 * level that grants 2 points shows a 2, not the same mark as a 1.
 */
function ScoreBadge({ points }: { points: string }) {
  // useId may contain colons, which break url(#…) references.
  const id = useId().replace(/[^\w-]/g, "");
  const gold = `score-badge-gold-${id}`;
  const face = `score-badge-face-${id}`;
  return (
    <span className="score-badge" role="img" aria-label={`${points} 分`}>
      <svg viewBox="0 0 40 36" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={gold} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffd97a" />
            <stop offset="0.5" stopColor="#e2a536" />
            <stop offset="1" stopColor="#a96d1d" />
          </linearGradient>
          <linearGradient id={face} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fbe3a0" />
            <stop offset="1" stopColor="#e9b54c" />
          </linearGradient>
        </defs>
        <path
          d="M10 2h20l9 16-9 16H10L1 18Z"
          fill={`url(#${gold})`}
          stroke="#7f5418"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M12 5h16l7.5 13L28 31H12L4.5 18Z"
          fill={`url(#${face})`}
          stroke="#a0691f"
          strokeWidth="1"
          strokeLinejoin="round"
        />
        {/* A heavy dark numeral with a light rim reads at a glance on gold. */}
        <text
          x="20"
          y="19"
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily="'Arial Black', 'Segoe UI Black', 'Microsoft YaHei', Arial, sans-serif"
          fontWeight="900"
          fontSize={points.length > 1 ? 17 : 22}
          fill="#3b2004"
          stroke="#fff4cf"
          strokeWidth="2"
          strokeLinejoin="round"
          paintOrder="stroke"
        >
          {points}
        </text>
      </svg>
    </span>
  );
}

/** Keep the rule wording intact while pairing amounts with official component art. */
/**
 * Terms on the boards whose effect is written nowhere else: underlined, and
 * pointing at one shows what it does.
 */
const TERMS: Record<string, string> = {
  终身安保合约:
    "回合末常规采集时，有安保影响力的资源点也算作你可以采集的点（路费照付）；终局区域计分时，一个区域每有两个安保影响力，为你计一个影响力。全场共 2 份。企业特效触发的立即采集（如雷姆必拓 4 级）不受合约影响。",
};

function Term({ term }: { term: string }) {
  const id = useId();
  return (
    <span className="rule-term" tabIndex={0} aria-describedby={id}>
      {term}
      <span className="rule-term-tip" role="tooltip" id={id}>
        <b>{term}</b>
        {TERMS[term]}
      </span>
    </span>
  );
}

export function EnterpriseRuleText({ text }: { text: string }) {
  const parts = text.split(
    new RegExp(
      `(\\d+ (?:至纯源石|源岩|源石|异铁|金券|分数|分)|${Object.keys(TERMS).join("|")})`,
      "g",
    ),
  );
  return (
    <>
      {parts.map((part, i) => {
        if (TERMS[part]) return <Term key={i} term={part} />;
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
