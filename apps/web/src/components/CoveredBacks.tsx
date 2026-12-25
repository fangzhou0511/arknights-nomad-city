import {
  FAN_EXPERTS,
  onFanChange,
} from "../../../../packages/rules/src/fan/index.ts";
import type { CSSProperties, KeyboardEvent, MouseEvent } from "react";
import { ROLE_BY_ID } from "../../../../packages/rules/src/data.ts";
import type {
  CardBack,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { assetUrl } from "../resource-media.ts";
import { useHoverTip } from "./HoverTip.tsx";
import { ROLE_MODE_SHORT, ROLE_MODE_TEXT, roleName } from "../role-status.ts";

type SeatPlayer = PlayerView["players"][number];

const BACK_NAMES: Partial<Record<CardBack, string>> = {
  role: "普通角色牌",
  rhodes: "罗德岛特派",
  flow: "流形",
};
onFanChange(() => {
  for (const { back } of FAN_EXPERTS)
    if (back) BACK_NAMES[back.id] = back.label;
});

function backImage(back: CardBack, seat: number) {
  return back === "role"
    ? `/assets/role-back-${Math.max(0, Math.min(3, seat))}.webp`
    : "/assets/role-back-rhodes.webp";
}

/** 「1 张普通角色牌、1 张流形」: the face-down cards, by deck. */
export function coveredText(player: SeatPlayer) {
  const backs = player.coveredBacks ?? [];
  return (Object.keys(BACK_NAMES) as CardBack[])
    .map((back) => [back, backs.filter((v) => v === back).length] as const)
    .filter(([, n]) => n)
    .map(([back, n]) => `${n} 张${BACK_NAMES[back]}`)
    .join("、");
}

/**
 * The backs of a player's face-down role cards, as anyone at the table sees
 * them: which deck each came from, never which card it is.
 */
export function CoveredBacks({ player }: { player: SeatPlayer }) {
  const backs = player.coveredBacks ?? [];
  if (!backs.length) return null;
  return (
    <span
      className="covered-backs"
      aria-hidden="true"
      style={{ "--back-count": backs.length } as CSSProperties}
    >
      {backs.map((back, i) => (
        <span key={i} className="covered-back" data-back={back}>
          <img src={assetUrl(backImage(back, player.seat))} alt="" />
          {back !== "role" && (
            <b>{back === "rhodes" ? "罗德岛" : BACK_NAMES[back]}</b>
          )}
        </span>
      ))}
    </span>
  );
}

/**
 * Left of a seat's portrait: the role cards it used this round, face up with
 * 策 or 计 on them, then any still face down. One button for all of them,
 * which opens what each card is and which side was used.
 */
export function RoleSlot({
  player,
  open,
  onOpen,
}: {
  player: SeatPlayer;
  open: boolean;
  onOpen: (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void;
}) {
  const { show, hide, tip } = useHoverTip("compact-tip");
  const backs = player.coveredBacks ?? [];
  const played = player.played ?? [];
  const exposed =
    player.revealed &&
    player.selected &&
    !played.some((v) => v.role === player.selected) &&
    player.selected;
  if (!backs.length && !played.length && !exposed) return null;
  const parts = [
    ...(exposed ? ["已公示 " + roleName(exposed)] : []),
    ...played.map(
      (v) => `已用 ${roleName(v.role)}（${ROLE_MODE_TEXT[v.mode] ?? v.mode}）`,
    ),
    ...(backs.length ? [`盖放了 ${coveredText(player)}`] : []),
  ];
  const label = `${player.name}本回合的角色牌：${parts.join("，")}`;
  return (
    <span
      className="role-slot"
      data-seat-pop
      data-state={played.length ? "played" : "covered"}
      role="button"
      tabIndex={0}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`查看${label}`}
      onMouseEnter={(e) => !open && show(e.currentTarget, <p>点击查看详细</p>)}
      onMouseLeave={hide}
      onClick={(event) => {
        hide();
        onOpen(event);
      }}
      onKeyDown={onOpen}
    >
      {tip}
      {played.map((v, i) => (
        <span key={`${v.role}-${i}`} className="played-role" data-mode={v.mode}>
          <img src={assetUrl(ROLE_BY_ID[v.role]?.image ?? "")} alt="" />
          <b>{ROLE_MODE_SHORT[v.mode] ?? v.mode}</b>
        </span>
      ))}
      {exposed && (
        <span className="played-role">
          <img src={assetUrl(ROLE_BY_ID[exposed].image)} alt="" />
          <b>示</b>
        </span>
      )}
      <CoveredBacks player={player} />
    </span>
  );
}
