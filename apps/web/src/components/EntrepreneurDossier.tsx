import { awardFace } from "./EnterpriseTrack.tsx";
import {
  dilemmaRoundOf,
  dilemmaRounds,
} from "../../../../packages/rules/src/data.ts";
import { fanExpert } from "../../../../packages/rules/src/fan/index.ts";
import { assetUrl } from "../resource-media.ts";
import {
  DILEMMA_MARKER_NOTE,
  DILEMMA_STATE_TEXT,
  tableMarkers,
  entrepreneurCounter,
  MARKER_NOTES,
  blueprintNote,
  pieceMarkers,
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

import { useHoverTip } from "./HoverTip.tsx";

function MarkerSource({
  player,
  count,
}: {
  player: PlayerView["players"][number];
  count: number;
}) {
  return (
    <span
      className="instruction-source"
      style={{ "--marker-color": PLAYER_COLORS[player.seat] } as CSSProperties}
    >
      <i aria-hidden="true">{PLAYER_SYMBOLS[player.seat]}</i>
      <b>{player.name}</b> × {count}
    </span>
  );
}

function PatternMarkers({
  game,
  patternId,
}: {
  game: PlayerView;
  patternId: string;
}) {
  const { show, hide, tip } = useHoverTip("instruction-marker-tip");
  const name = PATTERN_BY_ID[patternId].name;
  const sources = game.players
    .map((player) => ({
      player,
      count: player.claims.filter((c) => c.patternId === patternId).length,
    }))
    .filter((source) => source.count > 0);
  const total = sources.reduce((n, source) => n + source.count, 0);
  if (!total) return <span>{name} · 0 个标记</span>;
  const explain = (target: HTMLElement) =>
    show(
      target,
      <>
        <header>
          <b>{name}</b>
          <span>共 {total} 个标记</span>
        </header>
        {sources.map(({ player, count }) => (
          <MarkerSource key={player.id} player={player} count={count} />
        ))}
      </>,
    );
  return (
    <>
      <span
        className="pattern-note-label"
        tabIndex={0}
        aria-description={sources
          .map(({ player, count }) => `${player.name} × ${count}`)
          .join("，")}
        onMouseEnter={(event) => explain(event.currentTarget)}
        onMouseLeave={hide}
        onFocus={(event) => explain(event.currentTarget)}
        onBlur={hide}
        onKeyDown={(event) => {
          if (event.key === "Escape") hide();
        }}
      >
        {name} · {total} 个标记
      </span>
      {tip}
    </>
  );
}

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
  const dossier = fanExpert(e.entrepreneur)?.presentation?.dossier;
  const counter = entrepreneurCounter(e.entrepreneur);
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
              {tableMarkers(p).map((m) => (
                <div key={m.label} className="dossier-counter">
                  <span>{m.label}</span>
                  {m.image && (
                    <img
                      style={{ width: 42, height: 42 }}
                      src={assetUrl(m.image)}
                      alt={m.label}
                    />
                  )}
                  <b>{m.value}</b>
                  <p className="dossier-counter-note">{m.note}</p>
                </div>
              ))}
              {counter && (
                <div className="dossier-counter">
                  <span>{counter.label}</span>
                  <b>{e.markers}</b>
                  <p className="dossier-counter-note">{counter.note}</p>
                </div>
              )}
              {pieceMarkers(game, p).map((m) => (
                <div className="dossier-counter" key={`piece:${m.label}`}>
                  <span>场上{m.label}</span>
                  <b className="dossier-counter-limit">
                    {m.placed}
                    <small>/ {m.cap}</small>
                  </b>
                  <p className="dossier-counter-note">{m.note}</p>
                </div>
              ))}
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
                  02 / {dossier?.title ?? "抉择记录"}
                </span>
                <h4 id="dossier-decisions-title">在荒野留下你的选择</h4>
              </div>
              <small>{e.dilemmas.length} / 4</small>
            </div>
            <p>
              {identity
                ? `第 ${dilemmaRounds(game.rules).filter(Boolean).join("、")} 回合，各留下一张抉择。点击已归档的牌面查看效果；可使用的抉择在下方直接发动。`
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
                const slot = dossier?.slot(p, round, game.round);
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
                      <b>
                        {String(
                          dilemmaRoundOf(game.rules, round) || round,
                        ).padStart(2, "0")}
                      </b>{" "}
                      回合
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
                        <b>
                          {!identity
                            ? "常规规则"
                            : dilemmaRoundOf(game.rules, round)
                              ? "待抉择"
                              : "跳过"}
                        </b>
                        <small>
                          {!identity
                            ? "未启用抉择"
                            : dilemmaRoundOf(game.rules, round)
                              ? `第 ${dilemmaRoundOf(game.rules, round)} 回合开启`
                              : "本局不做这次抉择"}
                        </small>
                      </div>
                    )}
                    {slot && (
                      <section
                        className="instruction-stock"
                        data-active={slot.active}
                      >
                        <strong>{slot.status}</strong>
                        {slot.note && <span>{slot.note}</span>}
                        {slot.stock.company && (
                          <span>{ENTERPRISE_NAMES[slot.stock.company]}</span>
                        )}
                        {slot.stock.pattern && (
                          <PatternMarkers
                            game={game}
                            patternId={slot.stock.pattern}
                          />
                        )}
                        {game.players.map((v) => {
                          const count = slot.stock.owners.filter(
                            (o) => o === v.id,
                          ).length;
                          return count ? (
                            <MarkerSource key={v.id} player={v} count={count} />
                          ) : null;
                        })}
                        {slot.stock.resources.length > 0 && (
                          <span>
                            {slot.stock.resources
                              .map((r) => RESOURCE_NAMES[r])
                              .join("、")}
                          </span>
                        )}
                        {slot.stock.roles.map((r, i) =>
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
                        {slot.disabledTactics?.map((r) => (
                          <span key={r}>{ROLE_BY_ID[r].name} · 计谋已用</span>
                        ))}
                        {slot.stock.facilities.map((f, i) => {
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
                        {slot.stock.spent.length > 0 && (
                          <span>
                            本回合已用颜色 ·{" "}
                            {slot.stock.spent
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
              {e.awards.map((id) => {
                const { name, detail, image } = awardFace(game, id);
                return image ? (
                  cardButton(id, `梅兰德授勋 · ${name}`, image, detail)
                ) : (
                  <p key={id}>
                    <b>{name}</b>：{detail}
                  </p>
                );
              })}
            </div>
          </section>
        )}
        {!!e.blueprint.length && (
          <section className="dossier-attachments">
            <h4>
              <span>附件</span>{" "}
              {e.entrepreneur === "martin"
                ? "城市化区域 · 私有建设图纸"
                : "自己的图纸"}{" "}
              <small>{e.blueprint.length} 张</small>
            </h4>
            <p>
              {e.entrepreneur === "martin"
                ? "图纸不在公共供应里，普通建设不能直接拿来建。第 1、5 回合的抉择可把图纸换到、叠到同色供应设施上；第 5 回合选 B 面可支付 2 金券从图纸中建设。"
                : blueprintNote(p)}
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
