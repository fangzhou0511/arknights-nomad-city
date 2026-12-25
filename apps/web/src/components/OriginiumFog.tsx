import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { redZoneOpensAt } from "../../../../packages/rules/src/data.ts";
import type {
  MapDef,
  TableRules,
} from "../../../../packages/rules/src/types.ts";
import { dustOf, PRINTED_DUST } from "../board-fog.ts";
import "../originium-fog.css";

const PARTICLES = Array.from({ length: 42 }, (_, i) => ({
  x: 62 + ((i * 79) % 416),
  y: 171 + ((i * 137) % 598),
  size: 1.1 + (i % 4) * 0.45,
  delay: `${-(i % 13) * 0.71}s`,
  duration: `${6 + (i % 5)}s`,
}));

export function OriginiumFog({
  playerCount,
  round,
  rules,
  map,
}: {
  /** The scenario's own map, if it is not played on a printed one. */
  map?: MapDef;
  playerCount: number;
  round: number;
  rules?: TableRules;
}) {
  const id = useId().replaceAll(":", ""),
    opensAt = redZoneOpensAt(playerCount, rules),
    open = round >= opensAt;
  const previous = useRef(open);
  const [clearing, setClearing] = useState(false);
  useEffect(() => {
    const crossing = open && !previous.current;
    previous.current = open;
    if (!open) setClearing(false);
    if (!crossing) return;
    setClearing(true);
    const timer = setTimeout(() => setClearing(false), 1900);
    return () => clearTimeout(timer);
  }, [open]);
  const dust = map ? dustOf(map) : PRINTED_DUST[playerCount === 4 ? 4 : 3];
  if (!dust) return null;
  const { box, sign, outline } = dust;
  const printed = PRINTED_DUST[3].box;
  // The clouds and specks are laid out for the printed boards.
  const fit =
    box === printed
      ? undefined
      : `translate(${box.x} ${box.y}) scale(${(box.w / printed.w).toFixed(3)} ${(box.h / printed.h).toFixed(3)}) translate(${-printed.x} ${-printed.y})`;
  const spread = (x: number, y: number) =>
    box === printed
      ? `${x} ${y}`
      : `${(box.x + ((x - printed.x) / printed.w) * box.w).toFixed(1)} ${(box.y + ((y - printed.y) / printed.h) * box.h).toFixed(1)}`;
  // Reconnecting to an already open map never replays a historical dust storm.
  if (open && !clearing && previous.current) return null;
  return (
    <g
      className={`originium-fog ${open ? "is-clearing" : "is-sealed"}`}
      data-opens-at={opensAt}
      role="img"
      aria-label={
        open
          ? "源石尘正在消散，红区已开放"
          : `红区资源点第 ${opensAt} 回合开放，航道不受封锁影响`
      }
      pointerEvents="none"
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && open) setClearing(false);
      }}
    >
      <defs>
        <clipPath id={`${id}-territory`}>
          <path d={outline} />
        </clipPath>
        <radialGradient id={`${id}-cloud`}>
          <stop offset="0" stopColor="#a72e22" stopOpacity="0.68" />
          <stop offset="0.55" stopColor="#642019" stopOpacity="0.44" />
          <stop offset="1" stopColor="#341715" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-haze`} x2="1" y2="0.6">
          <stop stopColor="#271715" stopOpacity="0.72" />
          <stop offset="1" stopColor="#8f3025" stopOpacity="0.34" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${id}-territory)`}>
        <path d={outline} fill={`url(#${id}-haze)`} />
        <g transform={fit}>
          <g className="originium-clouds" fill={`url(#${id}-cloud)`}>
            <ellipse cx="185" cy="340" rx="225" ry="185" />
            <ellipse cx="300" cy="530" rx="210" ry="195" />
            <ellipse cx="135" cy="705" rx="205" ry="155" />
          </g>
        </g>
        <g className="originium-dust">
          {PARTICLES.map((p, i) => (
            <g key={i} transform={`translate(${spread(p.x, p.y)})`}>
              <path
                className="originium-particle"
                d={`M0 ${-p.size * 2}L${p.size} 0 0 ${p.size * 2} ${-p.size} 0Z`}
                style={
                  {
                    "--dust-delay": p.delay,
                    "--dust-duration": p.duration,
                  } as CSSProperties
                }
              />
            </g>
          ))}
        </g>
      </g>
      <g
        className="originium-warning"
        transform={`translate(${sign.x} ${sign.y})`}
      >
        <path d="M-60-17H60L66-11V17H-66V-11Z" />
        <text y="-3" textAnchor="middle">
          {open ? "源石尘消散 · 红区开放" : "红区资源点 · 封锁"}
        </text>
        <text className="originium-opening" y="10" textAnchor="middle">
          {open ? "现在可探索与停靠" : `第 ${opensAt} 回合开放 · 航道可用`}
        </text>
      </g>
    </g>
  );
}
