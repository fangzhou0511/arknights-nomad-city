import { useEffect, useRef } from "react";
import { resourceScoring } from "../../../../packages/rules/src/engine.ts";
import { hasDilemma } from "../../../../packages/rules/src/oripathy-experts.ts";
import {
  lastRound,
  redZoneOpensAt,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { EntrepreneurPortrait } from "./EntrepreneurPortrait.tsx";
import { entrepreneurAbility } from "./entrepreneur-ability.ts";
import { TableChanges } from "./ScriptParts.tsx";
import { ResourceToken } from "./TablePieces.tsx";

const MAIN_ACTIONS: [string, string][] = [
  ["部署", "在地图合法地点放置影响力"],
  ["调度", "至多移动两次影响力"],
  ["探索", "支付路费并结算事件"],
  ["城市移动", "支付费用，选择城市停靠点"],
  ["建设", "支付资源或金券修建城市设施"],
];

/**
 * Single-screen mobile quick-reference card opened from the top-right menu.
 * Covers end-game resource rates, icons, and active entrepreneurs' leads.
 */
export function PhoneQuickRef({
  game,
  open,
  onClose,
}: {
  game: PlayerView;
  open: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const me = game.players.find((p) => p.id === game.me);
  const rates = me ? resourceScoring(me, game.players.length, game.rules) : [];
  const extra =
    (rates.find((r) => r.resource === "iron")?.have ?? 0) -
    (me?.wallet.iron ?? 0);
  const martin =
    me?.oripathy?.entrepreneur === "martin" && hasDilemma(me, 3, "A");
  const experts = game.players.filter((p) => p.oripathy?.entrepreneur);
  const redOpen = redZoneOpensAt(game.players.length, game.rules);

  return (
    <dialog
      ref={ref}
      className="phone-quick-ref"
      aria-label="一屏速查卡"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <section className="quick-ref-card">
        <header>
          <strong>一屏速查卡</strong>
          <small>
            第 {game.round}/{lastRound(game)} 回合 · 第 {redOpen} 回合开红区
          </small>
          <button
            type="button"
            className="quick-ref-close"
            onClick={onClose}
            aria-label="关闭速查卡"
          >
            ×
          </button>
        </header>
        <TableChanges game={game} />
        <div className="quick-ref-grid">
          <div className="quick-ref-col">
            <h3 className="score-forecast">
              我的终局资源折分{" "}
              {me && (
                <b>预计 {rates.reduce((total, r) => total + r.points, 0)} 分</b>
              )}
            </h3>
            <ul className="quick-ref-rates">
              {rates
                .filter((r) => r.per !== null)
                .map(({ resource, per, have, points, toNext }) => (
                  <li key={resource} data-resource={resource}>
                    <ResourceToken type={resource} />
                    <div>
                      <span>
                        每 {per}{" "}
                        {resource === "prime"
                          ? "至纯"
                          : RESOURCE_NAMES[resource]}{" "}
                        = 1 分
                      </span>
                      <strong>
                        {have} 个 · {points} 分
                      </strong>
                      {toNext !== null && (
                        <small>再得 {toNext} 个加 1 分</small>
                      )}
                    </div>
                  </li>
                ))}
            </ul>
            <p className="quick-ref-note">
              {!me
                ? "请查看玩家个人折分。"
                : rates
                    .filter((r) => r.per === null)
                    .map((r) => RESOURCE_NAMES[r.resource] + "不折分。")
                    .join("")}
              {martin
                ? "每个叠建格按额外 1 异铁计，当前 +" + extra + "。"
                : "城市通常计 2 影响力，区域归属见影响力表。"}
            </p>
            <h3>常用标记</h3>
            <p className="quick-ref-icons">
              <span><b>超</b> 可反超</span>
              <span><b>平</b> 可追平</span>
              <span><b>＋</b> 可部署，单点看预览</span>
              <span>
                <b>⌖</b> 定位地点
              </span>
              <span>
                <b>●○</b> 样式进度
              </span>
              <span>
                <b>态势</b> 区域领先差
              </span>
              <span>
                <b>△/◇</b> 专属标记
              </span>
            </p>
            <h3>手势</h3>
            <p className="quick-ref-icons is-gestures">
              <span>
                <b>牌上半张</b> 看大图
              </span>
              <span>
                <b>牌下半张</b> 选中
              </span>
              <span>
                <b>左右滑</b> 换人换牌
              </span>
              <span>
                <b>按住拖</b> 建设、移动
              </span>
              <span>
                <b>双指 / 双击</b> 放大地图
              </span>
              <span>
                <b>往下拉</b> 关大图
              </span>
            </p>
          </div>
          <div className="quick-ref-col">
            {experts.length > 0 ? (
              <>
                <h3>本局企业家速查</h3>
                <ul className="quick-ref-experts">
                  {experts.map((p) => {
                    const id = p.oripathy!.entrepreneur!;
                    const ab = entrepreneurAbility(id);
                    return (
                      <li key={p.id}>
                        <EntrepreneurPortrait player={p} />
                        <div>
                          <strong>
                            {p.name}
                            {p.id === game.me ? "（你）" : ""}
                          </strong>
                          <small>{ab.lead || "点角色卡查看详情"}</small>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <>
                <h3>五大主要行动</h3>
                <ul className="quick-ref-actions">
                  {MAIN_ACTIONS.map(([name, desc]) => (
                    <li key={name}>
                      <b>{name}</b>
                      <span>
                        {name === "调度" && game.legacyShift
                          ? "移动两次影响力"
                          : desc}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </section>
    </dialog>
  );
}
