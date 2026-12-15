import { useEffect, useRef, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { assetUrl } from "../resource-media.ts";
import {
  DILEMMA_STATE_TEXT,
  dilemmaActions,
  dilemmaState,
} from "../entrepreneur-markers.ts";
import {
  ALL_ENTREPRENEURS,
  oripathyArt,
} from "../../../../packages/rules/src/oripathy-data.ts";
import { dilemmaDescription } from "../../../../packages/rules/src/oripathy-experts.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";

/** What using a dilemma costs the turn, said before it is used. */
export const DILEMMA_USE_TEXT: Record<string, string> = {
  main: "主要行动 · 用掉你本轮的主要行动",
  quick: "快速行动 · 不占主要行动",
};

const WIDTH = 280;

/**
 * One dilemma card of one seat, opened from its tag in the sidebar: the card
 * face, whether it can be used now and, for your own ready card, a button that
 * says which action it takes. Closes from the corner, with Esc, on a click
 * elsewhere, or when the pointer leaves it.
 */
export function DilemmaPopover({
  game,
  playerId,
  round,
  anchor,
  onClose,
  onUse,
}: {
  game: PlayerView;
  playerId: string;
  round: number;
  anchor: DOMRect;
  onClose: () => void;
  onUse?: (action: LegalAction) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!box.current?.contains(target) && !target?.closest?.(".dilemma-chip"))
        onClose();
    };
    addEventListener("keydown", key);
    addEventListener("pointerdown", away);
    box.current?.focus();
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("pointerdown", away);
    };
  }, [onClose]);
  const p = game.players.find((v) => v.id === playerId);
  const d = p?.oripathy?.dilemmas.find((v) => v.round === round);
  const identity = ALL_ENTREPRENEURS.find(
    (v) => v.id === p?.oripathy?.entrepreneur,
  );
  if (!p || !d || !identity) return null;
  const index = (round - 1) / 2;
  const face = oripathyArt(
    identity.dilemmas[index] + (d.side === "B" ? "-back" : ""),
  );
  const state = dilemmaState(d);
  const mine = p.id === game.me;
  const uses = mine ? dilemmaActions(game.actions, round) : [];
  // Beside the sidebar, on whichever side has room, kept on screen.
  const left =
    anchor.left - WIDTH - 12 >= 8
      ? anchor.left - WIDTH - 12
      : Math.min(anchor.right + 12, innerWidth - WIDTH - 8);
  const top = Math.max(8, Math.min(anchor.top - 60, innerHeight - 480));
  const style: CSSProperties = { left, top, width: WIDTH };
  return createPortal(
    <div
      ref={box}
      className="dilemma-popover"
      role="dialog"
      aria-label={`${identity.name} · 第 ${round} 回合 ${d.side} 方案`}
      data-state={state}
      tabIndex={-1}
      style={style}
      onMouseLeave={onClose}
    >
      <header>
        <div>
          <small>
            {p.name} · {identity.name}
          </small>
          <h4>
            第 {round} 回合 · {d.side} 方案
          </h4>
        </div>
        <button
          className="dilemma-popover-close"
          aria-label="关闭抉择牌"
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <img
        src={assetUrl(face)}
        alt={`第 ${round} 回合 ${d.side} 方案牌面`}
        draggable={false}
      />
      <p className="dilemma-popover-summary">
        {dilemmaDescription(identity.id, round, d.side)}
      </p>
      <p className="dilemma-popover-state">
        <i aria-hidden="true">
          {{ ready: "●", used: "✓", passive: "∞" }[state]}
        </i>
        {DILEMMA_STATE_TEXT[state]}
      </p>
      {uses.map((a) => (
        <button
          key={a.id}
          className={`dossier-use is-${a.group}`}
          disabled={!onUse}
          onClick={() => {
            onUse?.(a);
            onClose();
          }}
        >
          <small>{DILEMMA_USE_TEXT[a.group] ?? a.group}</small>
          点击使用：{a.label} →
        </button>
      ))}
      {!uses.length && (
        <small className="dossier-use-hint">
          {state === "passive"
            ? "持续效果，一直生效，无需发动。"
            : state === "used"
              ? "本回合已经使用过。"
              : !mine
                ? `这是 ${p.name} 的抉择，只能查看。`
                : "现在不能发动。轮到你行动时可在这里或行动安排的「企业家技能」里使用；收尾阶段的效果会在收尾时询问。"}
        </small>
      )}
    </div>,
    document.body,
  );
}
