import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { EntrepreneurPortrait } from "./EntrepreneurPortrait.tsx";
import { Modal } from "./Modal.tsx";
import { ResultHeading, TeamChip } from "./ScriptParts.tsx";
import "./finish-card.css";

const sum = (v: Record<string, number | undefined> = {}) =>
  Object.values(v).reduce<number>((a, b) => a + (b ?? 0), 0);

/** The result, in the middle of the table once the last round is counted. */
export function FinishCard({
  game,
  onClose,
  onRound,
  onReview,
  onHome,
}: {
  game: PlayerView;
  onClose: () => void;
  onRound: () => void;
  onReview?: () => void;
  onHome?: () => void;
}) {
  const won = (id: string) => game.winners.includes(id);
  // On equal points the winners stand first, and share the first place.
  const ranked = [...game.finalScores].sort(
    (a, b) =>
      b.total - a.total || Number(won(b.playerId)) - Number(won(a.playerId)),
  );
  const expert = ranked.some((s) => s.expert);
  const script = ranked.some((s) => s.script);
  return (
    <Modal
      title="终局战报"
      className="dossier-window finish-window"
      paged={false}
      onClose={onClose}
    >
      <div className="finish-result">
        <small>第 {game.round} 回合 · 拓荒结束</small>
        <ResultHeading game={game} />
      </div>
      <table className="finish-table">
        <thead>
          <tr>
            <th scope="col">名次</th>
            <th scope="col">企业家</th>
            <th scope="col">局中</th>
            <th scope="col">区域</th>
            <th scope="col">资源</th>
            {expert && <th scope="col">企业家得分</th>}
            {script && <th scope="col">剧本</th>}
            <th scope="col">总分</th>
          </tr>
        </thead>
        <tbody>
          {ranked.map((s) => {
            const p = game.players.find((v) => v.id === s.playerId)!;
            const place =
              1 +
              ranked.filter(
                (v) =>
                  v.total > s.total ||
                  (v.total === s.total &&
                    won(v.playerId) &&
                    !won(s.playerId)),
              ).length;
            return (
              <tr
                key={s.playerId}
                className={won(s.playerId) ? "is-winner" : undefined}
              >
                <td className="finish-place">
                  {!game.outcome && won(s.playerId) ? 1 : place}
                </td>
                <th scope="row">
                  <span className="finish-player">
                    <EntrepreneurPortrait player={p} />
                    <span>
                      {p.name}
                      {s.playerId === game.me && <em>你</em>}
                      <TeamChip game={game} id={s.playerId} />
                    </span>
                  </span>
                </th>
                <td>{s.ongoing}</td>
                <td>{sum(s.regions)}</td>
                <td>{sum(s.resources)}</td>
                {expert && (
                  <td>
                    {s.expert ? sum(s.expert) : "—"}
                    {s.expert && (
                      <small>
                        {Object.entries(s.expert)
                          .map(([label, n]) => `${label} ${n}`)
                          .join(" · ")}
                      </small>
                    )}
                  </td>
                )}
                {script && <td>{s.script ? sum(s.script) : "—"}</td>}
                <td className="finish-total">{s.total}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="finish-actions">
        <button className="secondary-button" onClick={onRound}>
          第 {game.round} 回合小结
        </button>
        {onReview && (
          <button className="secondary-button" onClick={onReview}>
            从日志复盘
          </button>
        )}
        {onHome && (
          <button className="secondary-button" onClick={onHome}>
            返回首页
          </button>
        )}
        <button className="primary-button" onClick={onClose}>
          查看棋桌
        </button>
      </div>
    </Modal>
  );
}
