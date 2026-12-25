import { useEffect, type CSSProperties } from "react";
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import type {
  PlayerView,
  Resource,
} from "../../../../packages/rules/src/types.ts";
import { scoreChanges, scoreGroups } from "../score-breakdown.ts";

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const tone = (n: number) => (n > 0 ? "is-gain" : n < 0 ? "is-loss" : "");

/**
 * Where a player's points came from: each kind of source (builds, declared
 * patterns, roles, enterprises, dilemmas, events, points rivals gave) as a
 * bar of what it gained and lost, beside every change round by round; after
 * the game, the final scoring too.
 */
export function ScoreDetail({
  game,
  playerId,
  onClose,
}: {
  game: PlayerView;
  playerId: string;
  onClose: () => void;
}) {
  const player = game.players.find((p) => p.id === playerId)!;
  const changes = scoreChanges(game, playerId);
  const groups = scoreGroups(changes);
  const gained = changes.reduce((n, c) => n + Math.max(0, c.delta), 0);
  const lost = changes.reduce((n, c) => n + Math.min(0, c.delta), 0);
  const widest = Math.max(1, ...groups.flatMap((g) => [g.gain, -g.loss]));
  const rounds = [...new Set(changes.map((c) => c.round))];
  const final = game.finalScores.find((s) => s.playerId === playerId);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <section
      className="score-detail"
      role="dialog"
      aria-label={`${player.name}的分数组成`}
    >
      <header>
        <h4>分数组成</h4>
        <strong>{player.wallet.score}</strong>
        <span className="score-chip is-gain">加分 {signed(gained)}</span>
        <span className="score-chip is-loss">扣分 {signed(lost)}</span>
        <button aria-label="关闭" title="关闭" onClick={onClose}>
          ×
        </button>
      </header>
      {changes.length === 0 ? (
        <p className="score-detail-empty">还没有得分或扣分。</p>
      ) : (
        <div className="score-detail-body">
          <section aria-label="按来源">
            <h5>按来源</h5>
            <ul className="score-bars">
              {groups.map((g) => (
                <li key={g.group}>
                  <span className="score-bar-name">{g.group}</span>
                  <span className="score-bar-loss">
                    {g.loss < 0 && (
                      <i
                        style={
                          {
                            "--share": -g.loss / widest,
                          } as CSSProperties
                        }
                      >
                        {signed(g.loss)}
                      </i>
                    )}
                  </span>
                  <span className="score-bar-gain">
                    {g.gain > 0 && (
                      <i
                        style={{ "--share": g.gain / widest } as CSSProperties}
                      >
                        {signed(g.gain)}
                      </i>
                    )}
                  </span>
                  <b className={tone(g.net)}>{signed(g.net)}</b>
                </li>
              ))}
            </ul>
          </section>
          <section aria-label="逐条记录">
            <h5>逐条记录</h5>
            <div className="score-detail-log">
              {rounds.map((round) => (
                <div className="score-round" key={round}>
                  <small>第 {round} 回合</small>
                  <ul>
                    {changes
                      .filter((c) => c.round === round)
                      .map((c, i) => (
                        <li key={i}>
                          <span>{c.source}</span>
                          <b className={`score-chip ${tone(c.delta)}`}>
                            {signed(c.delta)}
                          </b>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
      {final && (
        <section className="score-detail-final" aria-label="终局计分">
          <h5>终局计分</h5>
          <ul>
            <li>
              <span>对局中得分</span>
              <b>{signed(final.ongoing)}</b>
            </li>
            {Object.entries(final.regions).map(([region, n]) => (
              <li key={region}>
                <span>区域 {region}</span>
                <b className={tone(n)}>{signed(n)}</b>
              </li>
            ))}
            {Object.entries(final.resources).map(([type, n]) => (
              <li key={type}>
                <span>剩余{RESOURCE_NAMES[type as Resource] ?? type}</span>
                <b className={tone(n ?? 0)}>{signed(n ?? 0)}</b>
              </li>
            ))}
            {Object.entries({ ...final.expert, ...final.script }).map(
              ([name, n]) => (
                <li key={name}>
                  <span>{name}</span>
                  <b className={tone(n)}>{signed(n)}</b>
                </li>
              ),
            )}
            <li className="score-detail-total">
              <span>总分</span>
              <b>{final.total}</b>
            </li>
          </ul>
        </section>
      )}
    </section>
  );
}
