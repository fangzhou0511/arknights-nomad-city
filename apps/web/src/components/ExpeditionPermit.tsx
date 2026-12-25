import { useRef } from "react";
import { MyGames } from "./MyGames.tsx";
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
  return (
    <section
      className={`departure-permit ${code ? "is-invited" : ""}`}
      aria-labelledby="permit-title"
    >
      <div className="permit-serial">
        <span>PIONEER REGISTRATION</span>
        <span>NO. 105</span>
      </div>
      <div className="permit-heading">
        <div>
          <span className="eyebrow">拓荒许可申请</span>
          <h2 id="permit-title">
            {code ? "赴一场拓荒之约" : "下一座城，由你铸就"}
          </h2>
        </div>
        <span className="permit-seal" aria-hidden="true">
          <small>PIONEER</small>
          <b>105</b>
          <small>COLUMBIA</small>
        </span>
      </div>
      <p className="permit-intro">
        {code
          ? "填写昵称，与朋友在这片拓荒区会合。"
          : "签下你的名字，召集同行的企业家。"}
      </p>
      {code && (
        <div className="permit-invitation">
          <span>受邀拓荒区</span>
          <b>{code}</b>
          <small>入座后查看本局配置</small>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const submitter = (e.nativeEvent as SubmitEvent)
            .submitter as HTMLButtonElement | null;
          void onEnter(!!code || submitter?.value === "join");
        }}
        aria-busy={loading}
      >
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
        {!code && (
          <label
            className={`permit-expansion permit-enterprise-slip ${expansion ? "enabled" : ""}`}
          >
            <input
              type="checkbox"
              checked={expansion}
              onChange={(e) => onExpansion(e.target.checked)}
              disabled={loading}
              aria-label="创建房间时启用企业扩展"
            />
            <span className="permit-expansion-icon" aria-hidden="true">
              I
            </span>
            <span>
              <strong>携手合作企业</strong>
              <small>企业扩展 · 八家企业、新角色与城市样式</small>
            </span>
            <b aria-hidden="true">{expansion ? "已启用" : "可选"}</b>
          </label>
        )}
        {!code && (
          <div className="permit-oripathy">
            <label className={`permit-expansion ${oripathy ? "enabled" : ""}`}>
              <input
                type="checkbox"
                checked={oripathy}
                onChange={(e) => onOripathy(e.target.checked)}
                disabled={loading}
                aria-label="创建房间时启用感染者扩展"
              />
              <span className="permit-expansion-icon" aria-hidden="true">
                II
              </span>
              <span>
                <strong>感染者 · 做出你的抉择</strong>
                <small>自动包含企业扩展 · 新干员、合作企业与城市样式</small>
              </span>
              <b aria-hidden="true">{oripathy ? "已启用" : "可选"}</b>
            </label>
            {oripathy && (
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
                    开局挑选企业家获得专属能力 · 第 1／3／5／7 回合选抉择 A／B
                    面
                  </small>
                </span>
              </label>
            )}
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
              ✦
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
              ⚙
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
          <span>
            {loading ? "正在连接…" : code ? "加入这场拓荒" : "创建新房间"}
          </span>
          <span aria-hidden="true">↗</span>
        </button>
        {!code && (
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
        )}
        {!code && (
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
                value={entryCode}
                onChange={(e) =>
                  onCode(
                    e.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase(),
                  )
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
                    if (!joinButton.current?.disabled)
                      joinButton.current?.click();
                  }
                }}
              />
              <button
                ref={joinButton}
                className="secondary-button"
                type="submit"
                value="join"
                disabled={loading || !name.trim() || entryCode.length !== 6}
              >
                加入 <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        )}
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
      {!code && onResumeGame && <MyGames onResume={onResumeGame} />}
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
