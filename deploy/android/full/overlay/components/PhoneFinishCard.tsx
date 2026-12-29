import { EntrepreneurPortrait } from "./EntrepreneurPortrait.tsx";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";

/**
 * Single-screen 20:9 landscape end-of-game summary card for phones:
 * rank, avatar, name, total score and public score breakdown with zero scroll.
 */
export function PhoneFinishCard({
  game,
  onAgain,onPoster,
  onDetails,
  onBoard,
  onHome,
}: {
  game: PlayerView;
  onAgain?:()=>void;onPoster?:()=>void;
  onDetails: () => void;
  onBoard: () => void;
  onHome?: () => void;
}) {
  const won = (id: string) => game.winners.includes(id);
  // On equal points the winners stand first, and share the first place.
  const ranked = [...game.finalScores].sort(
    (a, b) =>
      b.total - a.total || Number(won(b.playerId)) - Number(won(a.playerId)),
  );
  const winners = game.winners
    .map((id) => game.players.find((p) => p.id === id)?.name)
    .filter(Boolean)
    .join("、");
  return (
    <div
      className="phone-finish-overlay"
      role="dialog"
      aria-label="本局战报摘要"
    >
      <section className="phone-finish-card">
        <header>
          <div>
            <small>第 {game.round} 回合终局战报</small>
            <h2>{winners} 获胜</h2>
          </div>
        </header>
        <ol>
          {ranked.map((s, idx) => {
            const p = game.players.find((v) => v.id === s.playerId)!;
            const regionPts = Object.values(s.regions).reduce(
              (a, b) => a + b,
              0,
            );
            const resPts = Object.values(s.resources).reduce(
              (a, b) => a + (b ?? 0),
              0,
            );
            const expPts = s.expert
              ? Object.values(s.expert).reduce((a, b) => a + b, 0)
              : 0;
            const isWin = game.winners.includes(s.playerId);
            return (
              <li
                key={s.playerId}
                className={`${isWin ? "is-winner" : ""}${s.playerId === game.me ? " is-me" : ""}`}
              >
                <span className="finish-rank">
                  {won(s.playerId) ? 1 : idx + 1}
                </span>
                <EntrepreneurPortrait player={p} />
                <div className="finish-player">
                  <strong>
                    {p.name}
                    {s.playerId === game.me && <em>（你）</em>}
                  </strong>
                  <small>
                    对局 {s.ongoing} · 区域 {regionPts} · 资源 {resPts}
                    {s.expert ? ` · 企业家 ${expPts}` : ""}
                  </small>
                </div>
                <b className="finish-total">{s.total} 分</b>
              </li>
            );
          })}
        </ol>
        <footer>
          <button
            type="button"
            className="secondary-button"
            aria-haspopup="dialog"
            onClick={onDetails}
          >
            详细结算
          </button>
          <button type="button" className="secondary-button" onClick={onBoard}>
            查看棋盘
          </button>
          {onPoster&&<button className="secondary-button" onClick={onPoster}>分享战报</button>}
          {onAgain&&<button className="primary-button" onClick={onAgain}>再来一局</button>}
          {onHome && (
            <button type="button" className="primary-button" onClick={onHome}>
              返回大厅
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
