import { useRef } from "react";
import { createPortal } from "react-dom";
import { useDisplayMode } from "../display-mode.ts";
import { BoxArt } from "./DuskCover.tsx";
import { optionalAssetUrl } from "../resource-media.ts";
import { MyGames, type OwnGame } from "./MyGames.tsx";
import { RecruitmentOptions } from "./RecruitmentOptions.tsx";
import type { PlayerCount } from "../../../../packages/shared/lobby.ts";
import {
  chosenScenario,
  fanCounts,
} from "../../../../packages/shared/fan-cards.ts";
import {
  ruleDifferences,
  seatsOf,
  type Scenario,
} from "../../../../packages/rules/src/scenario.ts";

export function ExpeditionPermit({
  games,
  joinDock,
  code,
  name,
  entryCode,
  expansion,
  oripathy,
  expert,
  pendingRulings,
  onPendingRulings,
  fanCards,
  onFanCards,
  scenario,
  scenarioProblem,
  onScenario,
  onOripathy,
  onExpert,
  loading,
  error,
  onName,
  onCode,
  onExpansion,
  onEnter,
  onResumeGame,
  onHome,
  isPublic,
  targetPlayers,
  onPublic,
  onPlayers,
  onDiscover,
}: {
  games: OwnGame[];
  joinDock: HTMLElement | null;
  code: string;
  name: string;
  entryCode: string;
  expansion: boolean;
  oripathy: boolean;
  expert: boolean;
  /** Trial rulings for 阿米娅, 缪尔赛思 and 百炼嘉维尔, off by default. */
  pendingRulings: boolean;
  onPendingRulings: (enabled: boolean) => void;
  /** Ids of the fan-made cards chosen for the new room. */
  fanCards: string[];
  onFanCards: () => void;
  /** Changed rules for the new room, or none for the printed ones. */
  scenario: Scenario | null;
  /** Why no room can be opened with them yet. */
  scenarioProblem?: string;
  onScenario: () => void;
  onOripathy: (enabled: boolean) => void;
  onExpert: (enabled: boolean) => void;
  loading: boolean;
  error: string;
  onName: (value: string) => void;
  onCode: (value: string) => void;
  onExpansion: (value: boolean) => void;
  onEnter: (join: boolean) => Promise<void>;
  onHome: () => void;
  /** Opens a game saved in this browser; lists them when given. */
  onResumeGame?: (id: string) => void;
  isPublic: boolean;
  targetPlayers: PlayerCount;
  onPublic: (value: boolean) => void;
  onPlayers: (value: PlayerCount) => void;
  onDiscover: (tab: "match" | "rooms") => void;
}) {
  const joinButton = useRef<HTMLButtonElement>(null);
  const { portrait } = useDisplayMode();
  const dock = portrait ? null : joinDock;
  const join = !code && import.meta.env.MODE !== "android" && (
    <section className="dusk-invitation" aria-label="加入房间">
      <div className="permit-discovery">
        <button
          className="secondary-button"
          type="button"
          onClick={() => onDiscover("match")}
          disabled={loading}
        >
          <span>
            <small>FIND FELLOW PIONEERS</small>匹配同行者
          </span>
          <b aria-hidden="true">⌖</b>
        </button>
        <button
          className="secondary-button"
          type="button"
          onClick={() => onDiscover("rooms")}
          disabled={loading}
        >
          <span>
            <small>OPEN EXPEDITIONS</small>找房间
          </span>
          <b aria-hidden="true">↗</b>
        </button>
      </div>

      <div className="permit-join">
        <div className="join-ticket-heading">
          <span className="join-ticket-mark" aria-hidden="true">
            ▥
          </span>
          <label htmlFor="room-code">
            房间码 <small>持邀约入座 / INVITATION PASS</small>
          </label>
          <span className="join-ticket-number" aria-hidden="true">
            06<small>位代码</small>
          </span>
        </div>
        <div className="join-row">
          <input
            id="room-code"
            form="room-form"
            value={entryCode}
            onChange={(e) =>
              onCode(e.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase())
            }
            maxLength={6}
            placeholder="六位房间码"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            disabled={loading}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (!joinButton.current?.disabled) joinButton.current?.click();
              }
            }}
          />
          <button
            ref={joinButton}
            className="secondary-button"
            type="button"
            onClick={() => void onEnter(true)}
            disabled={loading || !name.trim() || entryCode.length !== 6}
          >
            加入 <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </section>
  );
  return (
    <section
      className={`departure-permit ${code ? "is-invited" : "is-album"}`}
      aria-labelledby="permit-title"
    >
      {code && (
        <div className="permit-heading">
          <h2 id="permit-title">赴一场拓荒之约</h2>
        </div>
      )}
      {code && (
        <div className="permit-invitation">
          <span>受邀拓荒区</span>
          <b>{code}</b>
          <small>入座后查看本局配置</small>
        </div>
      )}
      <form
        id="room-form"
        onSubmit={(e) => {
          e.preventDefault();
          void onEnter(!!code);
        }}
        aria-busy={loading}
      >
        {code ? (
          <>
            <label htmlFor="nickname">
              企业家昵称 <span>YOUR NAME</span>
            </label>
            <input
              id="nickname"
              maxLength={20}
              value={name}
              onChange={(e) => onName(e.target.value)}
              autoComplete="nickname"
              placeholder="你的朋友怎么称呼你"
              required
              disabled={loading}
            />
          </>
        ) : (
          <header className="album-heading">
            <div>
              <small>EXPEDITION</small>
              <h2 id="permit-title">
                {import.meta.env.MODE === "android" ? "本机拓荒" : "创建房间"}
              </h2>
            </div>
            <div className="album-name">
              <PermitMark kind="name" />
              <label htmlFor="nickname">企业家昵称</label>
              <input
                id="nickname"
                maxLength={20}
                value={name}
                onChange={(e) => onName(e.target.value)}
                autoComplete="nickname"
                placeholder="你的朋友怎么称呼你"
                required
                disabled={loading}
              />
              <PermitMark kind="pen" />
            </div>
          </header>
        )}
        {!code && (
          <div className="edition-cards" role="group" aria-label="选择桌游版本">
            <button
              type="button"
              className="edition-card base-version"
              onClick={() => onExpansion(false)}
              aria-pressed={!expansion}
              disabled={loading}
            >
              <span className="album-photo">
                <BoxArt />
              </span>
              <strong>
                铸基者 <em>基础版</em>
              </strong>
              <small>探索荒野，建设城市</small>
            </button>
            <label className="edition-card">
              <input
                type="checkbox"
                checked={expansion && !oripathy}
                onChange={(e) =>
                  oripathy ? onOripathy(false) : onExpansion(e.target.checked)
                }
                disabled={loading}
                aria-label="创建房间时启用企业扩展"
              />

              <span className="album-photo">
                <img
                  className="edition-company"
                  alt=""
                  src={optionalAssetUrl(
                    "/assets/role-1272-hd.webp",
                    "/assets/role-1272.webp",
                  )}
                />
              </span>
              <strong>铸基者 ＋ 企业扩展</strong>
              <small>八家企业协同经营</small>
            </label>
            <label className="edition-card">
              <input
                type="checkbox"
                checked={oripathy}
                onChange={(e) => onOripathy(e.target.checked)}
                disabled={loading}
                aria-label="创建房间时启用感染者扩展"
              />

              <span className="album-photo">
                <img
                  className="edition-dlc"
                  alt=""
                  src={optionalAssetUrl(
                    "/assets/oripathy-poster.jpg",
                    "/assets/role-1307.webp",
                  )}
                />
              </span>
              <strong>
                感染者 <em>含企业扩展</em>
              </strong>
              <small>
                {oripathy && !expert ? "常规玩法" : "企业家与专属抉择"}
              </small>
            </label>
          </div>
        )}
        {!code && oripathy && (
          <div className="permit-oripathy">
            <label className="permit-expert">
              <input
                type="checkbox"
                checked={expert}
                onChange={(e) => onExpert(e.target.checked)}
                disabled={loading}
                aria-label="感染者专家规则：企业家与抉择"
              />
              <span>
                感染者专家规则：企业家与抉择
                <small>
                  开局挑选企业家获得专属能力 · 第 1／3／5／7 回合选抉择 A／B 面
                </small>
              </span>
            </label>
            {/*
              「待定角色裁定（试行）」开关暂时隐藏（2026-12-10）。
              作者已确认按原版读法：阿米娅的合作协议在下一张角色牌强制发动；
              百炼嘉维尔的丛林之魂没有距离限制，可移至任意已探索资源点；
              缪尔赛思暂时沿用原版，流形用完后仍保持持续。
              关闭开关就是原版读法，所以新开的房间都按原版进行。
              试行读法的规则代码仍在引擎里，由 pendingRulings 控制，
              测试也照常覆盖（见 engine.ts 的 pendingRulings）。
              以后要重新试行，取消下面这段注释即可，服务器和存档都已支持。
            {oripathy && (
              <label className="permit-expert">
                <input
                  type="checkbox"
                  checked={pendingRulings}
                  onChange={(e) => onPendingRulings(e.target.checked)}
                  disabled={loading}
                />
                <span>
                  待定角色裁定（试行）
                  <small>
                    阿米娅自选回合使用 · 缪尔赛思流形用完进弃牌区 ·
                    百炼嘉维尔按普通移动距离
                  </small>
                </span>
              </label>
            )}
            */}
          </div>
        )}
        {!code && (
          <button
            type="button"
            className={`permit-expansion permit-fan ${fanCards.length ? "enabled" : ""}`}
            aria-haspopup="dialog"
            onClick={onFanCards}
            disabled={loading}
          >
            <span className="permit-expansion-icon" aria-hidden="true">
              <PermitMark kind="cards" />
            </span>
            <span>
              <strong>应用同人</strong>
              <small>
                {fanCards.length
                  ? [chosenScenario(fanCards)?.name, ...fanCounts(fanCards)]
                      .filter(Boolean)
                      .join(" · ")
                  : "挑选同人企业家、合作企业、角色、设施、城市样式与剧本"}
              </small>
            </span>
            <b aria-hidden="true">
              {fanCards.length ? `MOD · 已选 ${fanCards.length}` : "挑选"}
            </b>
          </button>
        )}
        {!code && (
          <button
            type="button"
            className={`permit-expansion permit-fan permit-rules ${scenario ? "enabled" : ""}`}
            aria-haspopup="dialog"
            onClick={onScenario}
            disabled={loading}
          >
            <span className="permit-expansion-icon" aria-hidden="true">
              <PermitMark kind="rules" />
            </span>
            <span>
              <strong>改规则</strong>
              <small>
                {scenarioProblem ??
                  (scenario
                    ? ruleDifferences(scenario.rules, targetPlayers)
                        .map((v) => `${v.label} ${v.to}`)
                        .join(" · ")
                    : "改回合数、金券、计分等数值，禁用官方卡")}
              </small>
            </span>
            <b aria-hidden="true">{scenario ? scenario.name : "官方规则"}</b>
          </button>
        )}
        {!code && (
          <p className="permit-edition" aria-live="polite">
            本次启航{" "}
            <strong>
              {oripathy
                ? `感染者${expert ? " · 企业家抉择" : " · 常规玩法"}`
                : expansion
                  ? "铸基者 + 企业扩展"
                  : "铸基者 · 基础版"}
            </strong>
          </p>
        )}
        {!code && (
          <RecruitmentOptions
            album
            isPublic={isPublic}
            players={targetPlayers}
            seats={seatsOf(fanCards)}
            disabled={loading}
            onPublic={onPublic}
            onPlayers={onPlayers}
          />
        )}
        <button
          className="primary-button permit-submit"
          type="submit"
          value={code ? "join" : "create"}
          disabled={loading || !name.trim()}
        >
          {!code && <PermitMark kind="city" />}
          <span>
            {loading
              ? "正在连接…"
              : code
                ? "加入这场拓荒"
                : import.meta.env.MODE === "android"
                  ? "创建本机对局"
                  : "创建新房间"}
          </span>
          <span aria-hidden="true">{code ? "↗" : "⟶"}</span>
        </button>
        {join && (dock ? createPortal(join, dock) : join)}
        {error && (
          <p className="error permit-error" role="alert">
            {error}
          </p>
        )}
      </form>
      {code && (
        <button className="permit-home" onClick={onHome} disabled={loading}>
          ← 返回入口，创建自己的房间
        </button>
      )}
      {!code && onResumeGame && (
        <MyGames games={games} onResume={onResumeGame} />
      )}
      <div className="permit-bottom">
        <span aria-hidden="true">◇</span>
        <p>
          对局自动保存，回来即可继续。
          <br />
          <span>叫上朋友，下一站是共同的荒野。</span>
        </p>
      </div>
      <div className="permit-tear" aria-hidden="true">
        <span>NOMAD CITY</span>
        <i />
        <span>THE FOUNDERS</span>
      </div>
    </section>
  );
}
const marks = {
  pen: "M5 14 17 2l5 5L10 19l-7 2zM5 14l5 5M15 4l5 5M14 21h8",
  name: "M8 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0M3 21v-3q0-5 9-5t9 5v3",
  cards: "M2 8 12 3l10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5",
  rules: "M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15",
  city: "M1 15h22l-4 4H5zM5 15v-4h4V8h3V3l5 2-5 1M13 11h6v4M2 22h20",
};
function PermitMark({ kind }: { kind: keyof typeof marks }) {
  return (
    <svg
      width="22"
      height="22"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
    >
      <path d={marks[kind]} />
    </svg>
  );
}
