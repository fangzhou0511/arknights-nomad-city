import { companyLimit } from "../../../../packages/rules/src/fan/index.ts";
import {
  awardPool,
  scriptAward,
} from "../../../../packages/rules/src/fan/script.ts";
import { assetUrl } from "../resource-media.ts";
import {
  AWARD_DETAIL,
  AWARD_TEXT,
  oripathyArt,
  oripathyEnterpriseImage,
  ORIPATHY_ENTERPRISE_TEXT,
} from "../../../../packages/rules/src/oripathy-data.ts";
import type { CSSProperties } from "react";
import {
  ENTERPRISE_IMAGES,
  ENTERPRISE_NAMES,
  ENTERPRISE_TEXT,
  PLAYER_COLORS,
  PLAYER_SYMBOLS,
} from "../../../../packages/rules/src/data.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { TablePiece } from "./TablePieces.tsx";
import { EnterpriseRuleText } from "./EnterpriseRuleText.tsx";
import { enterpriseLevels, type CardDetail } from "./enterprise-content.ts";
import { EntrepreneurPortrait } from "./EntrepreneurPortrait.tsx";

export function EnterpriseTrack({
  game,
  company,
  viewer,
  lab,
  onDetail,
}: {
  game: PlayerView;
  company: string;
  viewer: PlayerView["players"][number];
  lab: number | null;
  /** Opens a card's face large (the 授勋 cards). */
  onDetail?: (detail: CardDetail) => void;
}) {
  const limit = companyLimit(company, game.round);
  const current = viewer.enterprise[company];
  return (
    <ol
      className="enterprise-track"
      aria-label={`${ENTERPRISE_NAMES[company]}等级与能力`}
    >
      {enterpriseLevels(company, lab, !!game.oripathy).map(
        ({ level, kind, text }) => (
          <li
            key={level}
            style={
              level > limit
                ? {
                    background:
                      "repeating-linear-gradient(135deg,#665b4620 0 6px,transparent 6px 12px)",
                    color: "#726854",
                  }
                : undefined
            }
            data-level={level}
            data-kind={kind}
            className={`enterprise-step ${current !== undefined && level <= current ? "is-reached" : ""} ${level === current ? "is-current" : ""} ${level <= limit && current !== undefined && level === current + 1 ? "is-next" : ""}`}
          >
            <span className="enterprise-level-flag" aria-label={`${level} 级`}>
              <b>{level}</b>
            </span>
            <div className="enterprise-step-copy">
              <div className="enterprise-step-label">
                <strong>
                  {kind === "effect"
                    ? "企业特效"
                    : kind === "reward"
                      ? "升级奖励"
                      : kind === "lab"
                        ? "科室奖励"
                        : level === 0
                          ? "合作起点"
                          : "合作等级"}
                </strong>
                {game.companyStocks?.[company]?.[level] != null && (
                  <span className="award-pile-left">
                    剩余 {game.companyStocks[company][level]} 张
                  </span>
                )}
                {level > limit ? (
                  <span className="next-level-label">
                    🔒 第 {level} 回合开放
                  </span>
                ) : current !== undefined && level === current + 1 ? (
                  <span className="next-level-label">下一等级</span>
                ) : level === current ? (
                  <span className="current-level-label">当前等级</span>
                ) : kind === "effect" &&
                  current !== undefined &&
                  level <= current ? (
                  <span>已解锁</span>
                ) : null}
                {game.oripathy && company === "maylander" && level === 4 && (
                  <span className="award-pile-left">
                    剩余授勋 <b>{game.oripathy.awards.length}</b> /{" "}
                    {awardPool(game).length}
                  </span>
                )}
              </div>
              <p>
                <EnterpriseRuleText text={text} />
              </p>
              {game.oripathy && company === "maylander" && level === 4 && (
                <AwardPile game={game} onDetail={onDetail} />
              )}
            </div>
            <div
              className="enterprise-level-markers"
              aria-label={`${level} 级玩家`}
            >
              {game.players
                .filter((p) => p.enterprise[company] === level)
                .map((p) => (
                  <span
                    key={p.id}
                    role="img"
                    className={`enterprise-level-token ${p.id === viewer.id ? "is-viewer" : ""}`}
                    title={`${p.name} · ${level} 级`}
                    aria-label={`${p.name} · ${level} 级`}
                    style={
                      { "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties
                    }
                  >
                    <svg viewBox="-15 -24 30 34" aria-hidden="true">
                      <TablePiece kind="influence" seat={p.seat} />
                    </svg>
                  </span>
                ))}
            </div>
          </li>
        ),
      )}
    </ol>
  );
}

/** What a 授勋 card is called, does and looks like, a scenario's own too. */
export function awardFace(game: PlayerView, id: string) {
  const own = scriptAward(game, id);
  return own
    ? { name: own.name, detail: own.detail, image: own.image }
    : {
        name: AWARD_TEXT[id],
        detail: AWARD_DETAIL[id],
        image: oripathyArt(id) as string | undefined,
      };
}
/**
 * The 授勋 cards beside the 4 级 text: the ones left, and the taken ones
 * greyed with their taker's seat mark; pointing at one shows its face and
 * where it went. Older saves did not record takers; there a card still held
 * shows its holder.
 */
function AwardPile({
  game,
  onDetail,
}: {
  game: PlayerView;
  onDetail?: (detail: CardDetail) => void;
}) {
  const left = game.oripathy!.awards;
  const taker = (award: string) => {
    const id =
      game.oripathy!.awardsTaken?.[award] ??
      game.players.find((p) => p.oripathy?.awards.includes(award))?.id;
    return game.players.find((p) => p.id === id);
  };
  return (
    <ul className="award-pile" aria-label="梅兰德授勋牌">
      {awardPool(game).map((award) => {
        const { name: text, detail, image } = awardFace(game, award);
        const taken = !left.includes(award);
        const p = taken ? taker(award) : undefined;
        const status = !taken
          ? "仍可选择"
          : p
            ? `已被 ${PLAYER_SYMBOLS[p.seat]} ${p.name} 取走`
            : "已被取走";
        return (
          <li
            key={award}
            data-award={award}
            className={taken ? "is-taken" : undefined}
            style={
              p
                ? ({ "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties)
                : undefined
            }
          >
            <button
              type="button"
              aria-label={`${text}：${status}。查看大图`}
              onClick={() =>
                onDetail?.({
                  title: `梅兰德授勋 · ${text}`,
                  image: image ?? "",
                  text: `${detail}\n${status}`,
                })
              }
            >
              {image ? (
                <img src={assetUrl(image)} alt="" />
              ) : (
                <em className="award-blank">{text.slice(0, 4)}</em>
              )}
              {p && (
                <i className="award-taker" aria-hidden="true">
                  {PLAYER_SYMBOLS[p.seat]}
                </i>
              )}
            </button>
            <span className="award-tip" aria-hidden="true">
              {image && <img src={assetUrl(image)} alt="" />}
              <b>{text}</b>
              <span>{detail}</span>
              <small>{status}</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function EnterpriseComparison({
  game,
  onDetail,
}: {
  game: PlayerView;
  onDetail: (detail: CardDetail) => void;
}) {
  return (
    <table className="enterprise-levels">
      <caption>企业合作等级</caption>
      <thead>
        <tr>
          <th scope="col">合作企业</th>
          {game.players.map((p) => (
            <th key={p.id} scope="col">
              <EntrepreneurPortrait player={p} className="comparison-avatar" />
              <span
                className="marker"
                style={{ color: PLAYER_COLORS[p.seat] }}
                aria-hidden="true"
              >
                {PLAYER_SYMBOLS[p.seat]}
              </span>
              {p.name}
              {p.id === game.me ? "（你）" : ""}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {game.activeEnterprises.map((company) => (
          <tr key={company}>
            <th scope="row">
              <button
                className="subtle-button"
                onClick={() =>
                  onDetail({
                    title: ENTERPRISE_NAMES[company],
                    image: game.oripathy
                      ? (oripathyEnterpriseImage(company) ??
                        ENTERPRISE_IMAGES[company])
                      : ENTERPRISE_IMAGES[company],
                    text: game.oripathy
                      ? (ORIPATHY_ENTERPRISE_TEXT[company] ??
                        ENTERPRISE_TEXT[company])
                      : ENTERPRISE_TEXT[company],
                  })
                }
              >
                {ENTERPRISE_NAMES[company]}
              </button>
            </th>
            {game.players.map((p) => (
              <td
                key={p.id}
                className={p.id === game.me ? "own-enterprise-level" : ""}
              >
                <span
                  aria-label={`${p.name}，${ENTERPRISE_NAMES[company]}，合作等级 ${p.enterprise[company] ?? "—"}`}
                >
                  {p.enterprise[company] ?? "—"}
                  <small>级</small>
                </span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
