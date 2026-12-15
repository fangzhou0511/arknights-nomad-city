import { fed } from "../../../../packages/rules/src/fan/cards/mizuki.ts";
import { assetUrl } from "../resource-media.ts";
import {
  DILEMMA_MARKER_NOTE,
  DILEMMA_STATE_TEXT,
  ENTREPRENEUR_MARKER_NAMES,
  MARKER_NOTES,
  dilemmaActions,
  dilemmaState,
} from "../entrepreneur-markers.ts";
import { useState, type CSSProperties } from "react";
import {
  ALL_ENTREPRENEURS,
  oripathyArt,
} from "../../../../packages/rules/src/oripathy-data.ts";
import {
  PATTERN_BY_ID,
  ENTERPRISE_NAMES,
  RESOURCE_NAMES,
  FACILITY_BY_ID,
  PLAYER_COLORS,
  PLAYER_SYMBOLS,
  ROLE_BY_ID,
  facilityText,
} from "../../../../packages/rules/src/data.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import type { CardDetail } from "./ActionComposer.tsx";
import { EntrepreneurPortrait } from "./EntrepreneurPortrait.tsx";

export function EntrepreneurDossier({
  game,
  onDetail,
  onUse,
}: {
  game: PlayerView;
  onDetail: (d: CardDetail) => void;
  /** Start one of this seat's legal actions in the action window. */
  onUse?: (action: LegalAction) => void;
}) {
  const [playerId, setPlayerId] = useState(game.me);
  const p = game.players.find((p) => p.id === playerId) ?? game.players[0];
  const e = p.oripathy!;
  const identity = ALL_ENTREPRENEURS.find((who) => who.id === e.entrepreneur);
  const markerName = ENTREPRENEUR_MARKER_NAMES[e.entrepreneur ?? ""];
  const hasContract = game.oripathy!.contracts.includes(p.id);
  const cardButton = (
    id: string,
    title: string,
    image: string,
    text?: string,
  ) => (
    <button
      key={id}
      className="oripathy-reference"
      onClick={() => onDetail({ title, image, text })}
    >
      <img src={assetUrl(image)} alt={title} loading="lazy" draggable={false} />
      <span>{title} ↗</span>
    </button>
  );
  return (
    <section
      className="oripathy-dossier"
      style={{ "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties}
    >
      <nav className="oripathy-roster" aria-label="查看玩家的感染者档案">
        {game.players.map((player) => (
          <button
            key={player.id}
            aria-pressed={p.id === player.id}
            onClick={() => setPlayerId(player.id)}
            style={
              { "--tab-color": PLAYER_COLORS[player.seat] } as CSSProperties
            }
          >
            <i aria-hidden="true">{PLAYER_SYMBOLS[player.seat]}</i>
            <span>
              {player.name}
              {player.id === game.me ? " · 你" : ""}
            </span>
            <small>0{player.seat + 1}</small>
          </button>
        ))}
      </nav>
      <article className="dossier-sheet" key={p.id}>
        <div className="dossier-registration">
          <span>COLUMBIA / ENTREPRENEUR RECORD</span>
          <span>第 105 号拓荒区 · 第 {game.round} 回合</span>
        </div>
        <header className="oripathy-dossier-heading">
          <div>
            <small>感染者 · 企业家档案</small>
            <h3>{identity?.name ?? p.name}</h3>
            <p>
              {p.name} <span>/</span> {identity ? "企业家与抉择" : "常规拓荒"}
            </p>
          </div>
          <span className="dossier-file-seal" aria-hidden="true">
            <small>已建档</small>
            <b>0{p.seat + 1}</b>
            <small>DISTRICT 105</small>
          </span>
        </header>
        <div className="dossier-spread">
          <aside className="dossier-identity">
            <span className="dossier-section-label">01 / 企业家能力</span>
            {identity ? (
              cardButton(identity.id, "企业家能力", oripathyArt(identity.face))
            ) : (
              <div className="dossier-standard-portrait">
                <EntrepreneurPortrait player={p} variant="portrait" />
                <span>常规拓荒 · 无专属能力</span>
              </div>
            )}
            <div className="dossier-counter-rack" aria-label="个人特殊标记">
              {markerName && (
                <div className="dossier-counter">
                  <span>{markerName}</span>
                  <b>{e.markers}</b>
                  <p className="dossier-counter-note">
                    {MARKER_NOTES[e.entrepreneur!]}
                  </p>
                </div>
              )}
              {e.entrepreneur === "paul" && (
                <div className="dossier-counter">
                  <span>场上帮派影响力</span>
                  <b className="dossier-counter-limit">
                    {e.gangSlots.length}
                    <small>/ 4</small>
                  </b>
                  <p className="dossier-counter-note">{MARKER_NOTES.paul}</p>
                </div>
              )}
              {identity && (
                <p className="dossier-counter-note is-general">
                  {DILEMMA_MARKER_NOTE}
                </p>
              )}
              {hasContract && (
                <div className="security-contract">
                  <span aria-hidden="true">✚</span>
                  <b>终身安保合约</b>
                  <small>岩蹄安保 · 已签署</small>
                </div>
              )}
            </div>
          </aside>
          <section
            className="dossier-decisions"
            aria-labelledby="dossier-decisions-title"
          >
            <div className="dossier-section-heading">
              <div>
                <span className="dossier-section-label">
                  02 / {p.instructions ? "指令卡" : "抉择记录"}
                </span>
                <h4 id="dossier-decisions-title">在荒野留下你的选择</h4>
              </div>
              <small>{e.dilemmas.length} / 4</small>
            </div>
            <p>
              {identity
                ? "第 1、3、5、7 回合，各留下一张抉择。点击已归档的牌面查看效果；可使用的抉择在下方直接发动。"
                : "本局使用常规规则。专属企业家与抉择可在创建房间时开启。"}
            </p>
            <div className="oripathy-dilemma-history">
              {[1, 3, 5, 7].map((round, index) => {
                const d = e.dilemmas.find((d) => d.round === round);
                const face =
                  identity && d
                    ? oripathyArt(
                        identity.dilemmas[index] +
                          (d.side === "B" ? "-back" : ""),
                      )
                    : null;
                const food = p.instructions?.[round];
                const state = d ? dilemmaState(d) : null;
                const uses =
                  d && p.id === game.me
                    ? dilemmaActions(game.actions, round)
                    : [];
                return (
                  <div
                    className="dossier-decision-slot"
                    key={round}
                    data-dilemma-state={state ?? undefined}
                  >
                    <span className="dossier-round">
                      <b>{String(round).padStart(2, "0")}</b> 回合
                    </span>
                    {d && face ? (
                      <button
                        className={`dossier-decision-card is-${state}`}
                        aria-label={`查看第 ${round} 回合 ${d.side} 方案（${DILEMMA_STATE_TEXT[state!]}）`}
                        onClick={() =>
                          onDetail({
                            title: `第 ${round} 回合 · ${d.side} 方案`,
                            image: face,
                          })
                        }
                      >
                        <img
                          src={assetUrl(face)}
                          alt={`第 ${round} 回合 ${d.side} 方案牌面`}
                          draggable={false}
                        />
                        <b className="dossier-choice-seal">{d.side}</b>
                        {state === "used" && (
                          <b className="dossier-used-stamp" aria-hidden="true">
                            已使用
                          </b>
                        )}
                        <span className="dossier-decision-status">
                          <i aria-hidden="true">
                            {{ ready: "●", used: "✓", passive: "∞" }[state!]}
                          </i>
                          {DILEMMA_STATE_TEXT[state!]}
                        </span>
                      </button>
                    ) : (
                      <div className="dossier-empty-card">
                        <span aria-hidden="true">◇</span>
                        <b>{identity ? "待抉择" : "常规规则"}</b>
                        <small>
                          {identity ? `第 ${round} 回合开启` : "未启用抉择"}
                        </small>
                      </div>
                    )}
                    {food && (
                      <section
                        className="instruction-stock"
                        data-fed={fed(food)}
                      >
                        <strong>
                          {fed(food) ? "进食" : "未进食"}
                          {round === 7 && p.freezeRound === game.round
                            ? " · 分数冻结"
                            : ""}
                        </strong>
                        {food.city && <span>移动城市离图</span>}
                        {food.company && (
                          <span>{ENTERPRISE_NAMES[food.company]}</span>
                        )}
                        {food.pattern && (
                          <span>
                            {PATTERN_BY_ID[food.pattern].name} ·{" "}
                            {game.players.reduce(
                              (n, v) =>
                                n +
                                v.claims.filter(
                                  (c) => c.patternId === food.pattern,
                                ).length,
                              0,
                            )}{" "}
                            个标记
                          </span>
                        )}
                        {game.players.map((v) => {
                          const count = food.owners.filter(
                            (o) => o === v.id,
                          ).length;
                          return count ? (
                            <span key={v.id}>
                              {v.name} × {count}
                            </span>
                          ) : null;
                        })}
                        {food.resources.length > 0 && (
                          <span>
                            {food.resources
                              .map((r) => RESOURCE_NAMES[r])
                              .join("、")}
                          </span>
                        )}
                        {food.roles.map((r, i) =>
                          ROLE_BY_ID[r] ? (
                            <button
                              key={i}
                              onClick={() =>
                                onDetail({
                                  title: ROLE_BY_ID[r].name,
                                  image: ROLE_BY_ID[r].image,
                                })
                              }
                            >
                              {ROLE_BY_ID[r].name} ↗
                            </button>
                          ) : (
                            <span key={i}>秘密盖牌</span>
                          ),
                        )}
                        {round === 3 &&
                          p.disabledTactics?.map((r) => (
                            <span key={r}>{ROLE_BY_ID[r].name} · 计谋已用</span>
                          ))}
                        {food.facilities.map((f, i) => {
                          const c = FACILITY_BY_ID[f.cardId];
                          return (
                            <button
                              key={i}
                              onClick={() =>
                                onDetail({ title: c.name, image: c.image })
                              }
                            >
                              <img src={assetUrl(c.image)} alt="" />
                              {
                                {
                                  red: "红",
                                  yellow: "黄",
                                  blue: "蓝",
                                  wild: "彩",
                                }[f.color]
                              }{" "}
                              · {c.name}
                              {f.inverted ? " · 倒置" : ""}
                            </button>
                          );
                        })}
                        {food.spent.length > 0 && (
                          <span>
                            已用颜色 ·{" "}
                            {food.spent
                              .map(
                                (c) =>
                                  ({
                                    red: "红",
                                    yellow: "黄",
                                    blue: "蓝",
                                    wild: "彩",
                                  })[c],
                              )
                              .join("、")}
                          </span>
                        )}
                      </section>
                    )}
                    {uses.map((a) => (
                      <button
                        key={a.id}
                        className={`dossier-use is-${a.group}`}
                        disabled={!onUse}
                        onClick={() => onUse?.(a)}
                      >
                        <small>
                          {a.group === "main" ? "主要行动" : "快速行动"}
                        </small>
                        去使用：{a.label} →
                      </button>
                    ))}
                    {state === "ready" && p.id === game.me && !uses.length && (
                      <small className="dossier-use-hint">
                        现在不能发动。轮到你行动时，会出现在行动安排的「企业家技能」里；收尾阶段的效果会在收尾时询问。
                      </small>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
        {!!e.awards.length && (
          <section className="dossier-attachments">
            <h4>
              <span>03</span> 获得的授勋 <small>{e.awards.length} 枚</small>
            </h4>
            <div className="oripathy-reference-list">
              {e.awards.map((face) =>
                cardButton(face, "梅兰德授勋", oripathyArt(face)),
              )}
            </div>
          </section>
        )}
        {!!e.blueprint.length && (
          <section className="dossier-attachments">
            <h4>
              <span>附件</span> 城市化区域 · 私有建设图纸{" "}
              <small>{e.blueprint.length} 张</small>
            </h4>
            <p>
              图纸不在公共供应里，普通建设不能直接拿来建。第 1、5
              回合的抉择可把图纸换到、叠到同色供应设施上；第 5 回合选 B 面可支付
              2 金券从图纸中建设。
            </p>
            <div className="oripathy-reference-list">
              {e.blueprint.map((instance) => {
                const c = FACILITY_BY_ID[instance.split("@")[0]];
                return cardButton(
                  instance,
                  c.name +
                    " · " +
                    { red: "红", blue: "蓝", yellow: "黄", wild: "彩" }[
                      c.color
                    ],
                  c.image,
                  facilityText(c.id),
                );
              })}
            </div>
          </section>
        )}
        {p.id === game.me && !!p.coveredFlows?.length && (
          <section className="dossier-attachments">
            <h4>
              <span>私密</span> 额外盖放的角色牌
            </h4>
            <div className="oripathy-reference-list">
              {p.coveredFlows.map((id) => {
                const c = ROLE_BY_ID[id];
                return cardButton(
                  id,
                  c.name,
                  c.image,
                  `策略：${c.strategy}\n计谋：${c.tactic}`,
                );
              })}
            </div>
          </section>
        )}
        <footer className="dossier-footer">
          <span>ORIPATHY DILEMMA</span>
          <i aria-hidden="true" />
          <span>档案随对局更新</span>
        </footer>
      </article>
    </section>
  );
}
