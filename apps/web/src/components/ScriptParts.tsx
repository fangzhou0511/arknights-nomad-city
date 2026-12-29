import type { CSSProperties } from "react";
import {
  goodsOf,
  teamName,
  teamOf,
  teamsOf,
  teamStandings,
} from "../../../../packages/rules/src/fan/script.ts";
import { ruleDifferences } from "../../../../packages/rules/src/scenario.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { assetUrl } from "../resource-media.ts";
import "../script-parts.css";

/** What only tables with a scenario show; nothing at any other table. */
const TEAM_COLORS = ["#d8a13d", "#5aa0c8", "#b56fae"];

export function TeamChip({ game, id }: { game: PlayerView; id: string }) {
  const team = teamOf(game, id);
  if (team === undefined || teamsOf(game)!.count < 2) return null;
  return (
    <span
      className="team-chip"
      style={{ "--team": TEAM_COLORS[team] } as CSSProperties}
    >
      {teamName(game, team)}
    </span>
  );
}
/** The points of each team so far; at the end, the ones that count. */
export function TeamScores({ game }: { game: PlayerView }) {
  const teams = teamsOf(game);
  if (!teams) return null;
  if (teams.goal)
    return (
      <p className="team-scores is-goal">
        <small>共同目标</small>
        <b>{teams.goal.text}</b>
      </p>
    );
  const lines = game.finalScores.length
    ? game.finalScores
    : game.players.map((p) => ({ playerId: p.id, total: p.wallet.score }));
  return (
    <p className="team-scores" aria-label="各队分数">
      {teamStandings(game, lines).map((v) => (
        <span
          key={v.team}
          className="team-chip"
          style={{ "--team": TEAM_COLORS[v.team] } as CSSProperties}
        >
          {teamName(game, v.team)} <b>{v.total}</b>
        </span>
      ))}
      <small>{teams.score === "lowest" ? "按最低的队员算" : "队员相加"}</small>
    </p>
  );
}

function GoodMark({
  good,
}: {
  good: { name: string; color: string; image?: string; icon?: string };
}) {
  return good.image ? (
    <img className="good-mark" src={assetUrl(good.image)} alt="" />
  ) : (
    <i
      className="good-mark"
      style={{ background: good.color }}
      aria-hidden="true"
    >
      {good.icon || Array.from(good.name)[0]}
    </i>
  );
}
/** A player's own kinds of resources, beside the printed ones. */
export function GoodsStrip({
  game,
  id,
  names = false,
}: {
  game: PlayerView;
  id: string;
  names?: boolean;
}) {
  const kinds = goodsOf(game);
  const player = game.players.find((p) => p.id === id);
  const have = player?.goods;
  if (!kinds.length || !have) return null;
  return (
    <span className={`goods-strip ${names ? "with-names" : ""}`}>
      {kinds.map((good) => (
        <span
          key={good.id}
          className={
            have[good.id] || player?.economyDebt?.[good.id]
              ? undefined
              : "is-empty"
          }
          title={`${good.name}：${have[good.id] ?? 0}（最多 ${player?.economyCaps?.[good.id] ?? good.max}）${player?.economyDebt?.[good.id] ? ` · 欠款 ${player.economyDebt[good.id]}` : ""}${good.rate ? ` · 终局每 ${good.rate} 个 1 分` : ""}`}
          aria-label={`${good.name} ${have[good.id] ?? 0}${player?.economyDebt?.[good.id] ? `，欠款 ${player.economyDebt[good.id]}` : ""}`}
        >
          <GoodMark good={good} />
          {names && <small>{good.name}</small>}
          <b>
            {have[good.id] ?? 0}
            {player?.economyCaps?.[good.id] !== undefined
              ? "/" + player.economyCaps[good.id]
              : ""}
          </b>
          {!!player?.economyDebt?.[good.id] && (
            <small>欠 {player.economyDebt[good.id]}</small>
          )}
        </span>
      ))}
    </span>
  );
}
/** What an explored place yields besides its printed resource, on the map. */
export function SiteGoods({
  game,
  goods,
  x,
  y,
}: {
  game: PlayerView;
  goods: Record<string, number>;
  x: number;
  y: number;
}) {
  return (
    <g className="site-goods" pointerEvents="none">
      {goodsOf(game)
        .filter((v) => goods[v.id])
        .map((v, i) => (
          <g key={v.id} transform={`translate(${x} ${y + i * 15})`}>
            <title>
              {goods[v.id]} {v.name}
            </title>
            <rect
              x="-13"
              y="-7"
              width="26"
              height="14"
              rx="7"
              fill={v.color}
              stroke="#fff3d2"
              strokeWidth="1"
            />
            <text
              y="3.6"
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="800"
              fill="#fffdf4"
              stroke="#241d14"
              strokeWidth="1.8"
              paintOrder="stroke"
            >
              {v.name[0]}
              {goods[v.id]}
            </text>
          </g>
        ))}
    </g>
  );
}
/** What this table plays by instead of the printed rules. */
export function TableChanges({ game }: { game?: PlayerView | null }) {
  const changed = ruleDifferences(game?.rules, game?.players.length);
  if (!changed.length) return null;
  return (
    <p className="table-changes">
      <strong>本局改了规则，以此为准：</strong>
      {changed.map((v) => `${v.label} ${v.to}`).join("；")}
    </p>
  );
}
/** Who won, as this table counts it. */
export function ResultHeading({ game }: { game: PlayerView }) {
  const { outcome } = game;
  if (outcome)
    return (
      <>
        <h3>{outcome.won ? "合作成功" : "合作失败"}</h3>
        <p className="team-scores is-goal">
          <small>共同目标</small>
          <b>{outcome.text}</b>
        </p>
      </>
    );
  const teams = teamsOf(game);
  const winners = teams
    ? [...new Set(game.winners.map((id) => teamName(game, teamOf(game, id)!)))]
    : game.winners.map((id) => game.players.find((p) => p.id === id)!.name);
  return (
    <>
      <h3>{winners.join("、")} 获胜</h3>
      {teams && <TeamScores game={game} />}
    </>
  );
}
