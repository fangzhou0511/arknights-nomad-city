import { useLayoutEffect, useRef, useState } from "react";
import { dilemmaRoundOf } from "../../../../packages/rules/src/data.ts";
import {
  ALL_ENTREPRENEURS,
  oripathyArt,
} from "../../../../packages/rules/src/oripathy-data.ts";
import { dilemmaDescription } from "../../../../packages/rules/src/oripathy-experts.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { assetUrl } from "../resource-media.ts";
import { dilemmaInShort, entrepreneurAbility } from "./entrepreneur-ability.ts";
import { EntrepreneurPortrait } from "./EntrepreneurPortrait.tsx";

/** What A and B of one round do, as one line where the two read the same. */
const sides = (who: string, round: number) => {
  const [a, b] =
    dilemmaInShort(who, round) ??
    ["A", "B"].map((side) =>
      dilemmaDescription(who, round, side).replace(/^[AB] 方案 · /, ""),
    );
  return a === b
    ? [["A、B", a]]
    : [
        ["A", a],
        ["B", b],
      ];
};

const shortName = (name: string) => name.split("·")[0];

/**
 * Choosing an entrepreneur on a phone: the faces in one row, and below them
 * the one being looked at. A face only shows; the button with the name on it
 * chooses. Faces taken by others can still be read.
 */
export function EntrepreneurDraft({
  game,
  disabled,
  onChoose,
}: {
  game: PlayerView;
  disabled: boolean;
  onChoose: (action: LegalAction) => void;
}) {
  const roster = ALL_ENTREPRENEURS.map((who) => ({
    ...who,
    action: game.actions.find((a) => a.command.optionId === who.id),
    owner: game.players.find((p) => p.oripathy?.entrepreneur === who.id),
  })).filter(
    (who) => who.owner || game.oripathy?.entrepreneurs.includes(who.id),
  );
  const [viewed, setViewed] = useState<string>();
  const who =
    roster.find((v) => v.id === viewed) ??
    roster.find((v) => v.action) ??
    roster[0];
  // The window opens by itself: a tap meant for the table chooses nobody.
  const openedAt = useRef(performance.now());
  const row = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    row.current
      ?.querySelector("[aria-pressed=true]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (text.current) text.current.scrollTop = 0;
  }, [who?.id]);
  if (!who) return null;
  const { lead, rules } = entrepreneurAbility(who.id);
  return (
    <div className="entrepreneur-draft">
      <div className="draft-faces" ref={row} aria-label="企业家名册">
        {roster.map((v) => (
          <button
            key={v.id}
            className={v.owner ? "is-taken" : undefined}
            aria-pressed={v.id === who.id}
            aria-label={v.name + (v.owner ? ` · 已由${v.owner.name}选择` : "")}
            onClick={() => setViewed(v.id)}
          >
            <span>
              <EntrepreneurPortrait
                player={{ seat: 0, oripathy: { entrepreneur: v.id } }}
              />
              {v.owner && <small>已选</small>}
            </span>
            <b>{shortName(v.name)}</b>
          </button>
        ))}
      </div>
      <div className="draft-sheet">
        <figure className="draft-card">
          <img
            src={assetUrl(oripathyArt(who.face))}
            alt={who.name}
            draggable={false}
          />
          <figcaption>点图放大</figcaption>
        </figure>
        <div className="draft-text" ref={text}>
          <section>
            <h3>{who.name}</h3>
            <p className="draft-lead">{lead}</p>
            {rules.map(([when, what]) => (
              <p key={when}>
                <b>{when}</b>
                {what}
              </p>
            ))}
          </section>
          <section className="draft-dilemmas" aria-label="四次抉择">
            <h4>四次抉择，每次二选一</h4>
            {[1, 3, 5, 7]
              .filter((v) => dilemmaRoundOf(game.rules, v))
              .map((round) => (
                <div key={round}>
                  <b>
                    第 {dilemmaRoundOf(game.rules, round)}
                    <br />
                    回合
                  </b>
                  {sides(who.id, round).map(([side, what]) => (
                    <p key={side}>
                      <i>{side}</i>
                      {what}
                    </p>
                  ))}
                </div>
              ))}
          </section>
        </div>
        <button
          className="primary-button"
          disabled={disabled || !who.action}
          onClick={() => {
            if (who.action && performance.now() - openedAt.current > 600)
              onChoose(who.action);
          }}
        >
          {disabled
            ? "正在结算…"
            : who.owner
              ? `${who.owner.name} 已选走`
              : `选择 ${shortName(who.name)}`}
        </button>
      </div>
    </div>
  );
}
