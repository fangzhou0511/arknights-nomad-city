import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  PLAYER_COLORS,
  PLAYER_SYMBOLS,
  ROLE_BY_ID,
} from "../../../../packages/rules/src/data.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import {
  roleActivationsForTransition,
  ROLE_SKILL_NAMES,
  type RoleActivation,
} from "../role-skills.ts";
import { assetUrl } from "../resource-media.ts";

export function RoleSkillReveal({ game }: { game: PlayerView }) {
  const previous = useRef(game);
  const [queue, setQueue] = useState<RoleActivation[]>([]);
  const current = queue[0];
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = previous.current;
    previous.current = game;
    if (before.me !== game.me || document.hidden) {
      setQueue([]);
      return;
    }
    const added = roleActivationsForTransition(before, game);
    if (added.length) setQueue((items) => [...items, ...added].slice(-4));
  }, [game]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) setQueue([]);
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  useLayoutEffect(() => {
    if (!current) return;
    const element = layer.current!;
    // A noninteractive popover stays visible over a choice dialog without taking focus.
    element.showPopover?.();
    const timer = setTimeout(
      () => setQueue((items) => items.filter((item) => item.id !== current.id)),
      1700,
    );
    return () => {
      clearTimeout(timer);
      element.hidePopover?.();
    };
  }, [current?.id]);
  if (!current) return null;
  const role = ROLE_BY_ID[current.roleId];
  const actor = game.players.find((player) => player.id === current.actor);
  if (!role || !actor) return null;
  const names = ROLE_SKILL_NAMES[role.id];
  return (
    <div
      ref={layer}
      popover="manual"
      className="role-skill-layer"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <div
        className="role-skill-reveal"
        key={current.id}
        data-role={role.id}
        style={{ "--skill-seat": PLAYER_COLORS[actor.seat] } as CSSProperties}
      >
        <div className="skill-print" aria-hidden="true" style={{backgroundImage:`url("${assetUrl(role.image)}")`}}/>
        <div
          className={`role-skill-portrait ${role.id === "dorothy" ? "portrait-dorothy" : ""}`}
          aria-hidden="true"
        >
          <img src={assetUrl(role.image)} alt="" />
        </div>
        <div className="role-skill-body">
          <div className="role-skill-player">
            <span>{PLAYER_SYMBOLS[actor.seat]}</span> {actor.name}
            <i>角色技能</i>
          </div>
          <strong className="role-skill-name">{role.name}</strong>
          <div className="role-skill-titles">
            {current.kinds.map((kind, index) => (
              <span className={`role-skill-title ${kind}`} key={kind}>
                {index > 0 && (
                  <span className="skill-chain" aria-label="随后">
                    →
                  </span>
                )}
                <small>{kind === "strategy" ? "策略" : "计谋"}</small>
                <b>
                  {names?.[kind === "strategy" ? 0 : 1] ??
                    (kind === "strategy" ? "策略" : "计谋")}
                </b>
              </span>
            ))}
          </div>
          <span className="role-skill-rule" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
