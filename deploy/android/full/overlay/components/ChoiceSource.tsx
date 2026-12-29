import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import {
  ROLE_BY_ID,
  FACILITY_BY_ID,
  ENTERPRISE_IMAGES,
  ENTERPRISE_NAMES,
  ENTERPRISE_TEXT,
} from "../../../../packages/rules/src/data.ts";
import {
  oripathyEnterpriseImage,
  ORIPATHY_ENTERPRISE_TEXT,
} from "../../../../packages/rules/src/oripathy-data.ts";
import { facilityDetail } from "./HubsLeft.tsx";
import type { CardDetail } from "./enterprise-content.ts";

/** What put the question on the table; the phone's own server adds it. */
export type ChoiceOrigin = { text: string; owner?: string; why?: string };

/** Left out where the question already names it, and for older saves. */
export function choiceOrigin(game: PlayerView | null): ChoiceOrigin | null {
  const decision = game?.decision as
    | (NonNullable<PlayerView["decision"]> & { source?: ChoiceOrigin })
    | null
    | undefined;
  const source = decision?.source;
  if (!decision || !source) return null;
  const said = source.text
    .split(" · ")
    .every((part) => part === "探索事件" || decision.title.includes(part));
  return said && !source.owner && !source.why && !sourceCard(game!, source)
    ? null
    : source;
}

// Older hosts only provide a label. Open a card only for a unique, exact match.
function sourceCard(game: PlayerView, origin: ChoiceOrigin): CardDetail | null {
  const match =
    /^(.+) · (策略|计谋|持续效果|入场效果|(\d+) 级(?:奖励|特效))$/.exec(
      origin.text,
    );
  if (!match) return null;
  const [, name, kind, level] = match;
  const sourceLabel = kind;
  if (level) {
    const ids = Object.keys(ENTERPRISE_NAMES).filter(
      (id) => ENTERPRISE_NAMES[id] === name,
    );
    if (ids.length !== 1) return null;
    const id = ids[0];
    return {
      title: name,
      sourceLabel,
      sourceLevel: Number(level),
      image:
        (game.oripathy && oripathyEnterpriseImage(id)) || ENTERPRISE_IMAGES[id],
      text:
        (game.oripathy && ORIPATHY_ENTERPRISE_TEXT[id]) || ENTERPRISE_TEXT[id],
      ...(id === "rhine" && game.activeLab != null
        ? { rhineLab: game.activeLab }
        : {}),
    };
  }
  if (kind === "入场效果") {
    const ids = Object.keys(FACILITY_BY_ID).filter(
      (id) => FACILITY_BY_ID[id].name === name,
    );
    if (ids.length !== 1) return null;
    return {
      title: name,
      sourceLabel,
      image: FACILITY_BY_ID[ids[0]].image,
      text: facilityDetail(game, ids[0]),
    };
  }
  const roles = Object.values(ROLE_BY_ID).filter((c) => c.name === name);
  if (roles.length !== 1) return null;
  const card = roles[0];
  return {
    title: name,
    sourceLabel,
    image: card.image,
    text: `策略：${card.strategy}\n计谋：${card.tactic}`,
  };
}

/** 「来源 艾玛·霍普金斯 · 深化合作（人机企业家 2）」, and why it came now. */
export function ChoiceSource({
  origin,
  game,
  onDetail,
  compact,
}: {
  origin: ChoiceOrigin;
  game: PlayerView;
  onDetail: (detail: CardDetail) => void;
  compact?: boolean;
}) {
  const card = sourceCard(game, origin);
  const content = compact ? (
    <>
      来源 · {origin.text}
      {origin.owner && `（${origin.owner}）`}
    </>
  ) : (
    <>
      <i>来源</i>
      <span>
        <b>{origin.text}</b>
        {origin.owner && `（${origin.owner}）`}
      </span>
      {origin.why && <span>{origin.why}</span>}
    </>
  );
  if (!card) return <span className="choice-source">{content}</span>;
  return (
    <button
      type="button"
      className="choice-source"
      onClick={() => onDetail(card)}
      aria-label={`查看来源 ${origin.text}`}
    >
      {content}
      <em aria-hidden="true">查看 ›</em>
    </button>
  );
}
