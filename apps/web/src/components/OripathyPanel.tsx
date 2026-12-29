import { assetUrl } from "../resource-media.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import type { CardDetail } from "./ActionComposer.tsx";
import {
  ALL_ENTREPRENEURS,
  oripathyArt,
} from "../../../../packages/rules/src/oripathy-data.ts";

/** Large printed faces for irreversible identity and A/B decisions. */
export function OripathyChoices({
  game,
  selected,
  disabled,
  onSelect,
  onDetail,
}: {
  game: PlayerView;
  selected: LegalAction | null;
  disabled: boolean;
  onSelect: (action: LegalAction) => void;
  onDetail: (detail: CardDetail) => void;
}) {
  const dilemma = game.decision?.kind === "o:dilemma";
  const martinFive =
    dilemma &&
    game.round === 5 &&
    game.players.find((p) => p.id === game.me)?.oripathy?.entrepreneur ===
      "martin";
  const remaining = game.oripathy?.entrepreneurs.length ?? game.actions.length;
  const roster = ALL_ENTREPRENEURS.filter(
    (who) =>
      game.oripathy?.entrepreneurs.includes(who.id) ||
      game.players.some((p) => p.oripathy?.entrepreneur === who.id),
  );
  const title =
    roster.length === 5 ? "五位企业家" : roster.length + " 位企业家";
  const choices = dilemma
    ? game.actions.map((action) => {
        const option = game.decision!.options.find(
          (o) => o.id === action.command.optionId,
        )!;
        return {
          id: option.id,
          label: option.label,
          image: option.image,
          action,
          owner: undefined as string | undefined,
        };
      })
    : roster.map((who) => ({
        id: who.id,
        label: who.name,
        image: oripathyArt(who.face),
        action: game.actions.find(
          (action) => action.command.optionId === who.id,
        ),
        owner: game.players.find(
          (player) => player.oripathy?.entrepreneur === who.id,
        )?.name,
      }));
  return (
    <>
      {martinFive && (
        <div className="identity-offer-summary martin-choices" role="note">
          <strong>A · 放置 1 枚，先叠同色图纸才能置底 1 张供应牌</strong>
          <strong>B · 特殊行动付 2 金券，从图纸建设</strong>
          <span>
            两面均得 10 金券，其他企业家每次建设可用 1 金券替代 1 个基础资源。
          </span>
        </div>
      )}
      {!dilemma && (
        <div className="identity-offer-summary" role="status">
          <strong>
            {title} · 剩余 {remaining} 位可选
          </strong>
          <span>从末位玩家开始逆序选择；灰色牌已被其他玩家选走。</span>
        </div>
      )}
      <div
        className={`oripathy-choices ${dilemma ? "dilemma-choices" : "entrepreneur-choices"}`}
        aria-label={dilemma ? "抉择方案" : title + "名册"}
      >
        {choices.map(({ id, label, image, action, owner }) => {
          const picked = !!action && selected?.id === action.id;
          return (
            <article
              key={id}
              data-identity={dilemma ? undefined : id}
              className={`${picked ? "is-picked" : ""} ${owner ? "is-taken" : ""}`}
            >
              <button
                className="oripathy-choice-art"
                aria-label={
                  action?.label ??
                  `${label} · ${owner ? `已由${owner}选择` : "不可选择"}`
                }
                aria-pressed={picked}
                disabled={disabled || !action}
                onClick={() => action && onSelect(action)}
              >
                <img src={assetUrl(image)} alt={label} draggable={false} />
                <span>
                  {!action
                    ? owner
                      ? `${owner}已选`
                      : "不可选择"
                    : picked
                      ? "✓ 已选中"
                      : dilemma
                        ? `选择 ${id} 方案`
                        : "选择这位企业家"}
                </span>
              </button>
              <button
                className="oripathy-face-detail"
                onClick={() => onDetail({ title: label, image })}
              >
                查看完整牌面 ↗
              </button>
              <p>{label}</p>
            </article>
          );
        })}
      </div>
    </>
  );
}

export { EntrepreneurDossier as OripathyPanel } from "./EntrepreneurDossier.tsx";
