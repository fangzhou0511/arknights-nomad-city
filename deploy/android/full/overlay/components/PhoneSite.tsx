import { pieceAt } from "../../../../packages/rules/src/fan/pieces.ts";
import { goodsText } from "../../../../packages/rules/src/fan/script.ts";
import { whyNot } from "../phone/why-not.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import {
  PLAYER_COLORS,
  PLAYER_SYMBOLS,
  RESOURCE_NAMES,
  redZoneOpensAt,
} from "../../../../packages/rules/src/data.ts";

// Use only the same public site and marker data rendered on the board.
export function PhoneSite({
  game,
  id,
  locate,
  preview, share,
}: {
  game: PlayerView;
  id: string;
  locate: () => void;
  preview: boolean; share?:()=>void;
}) {
  const site = game.sites[id];
  const node = game.board.nodes.find((n) => n.id === id);
  const road = game.board.roads.find((n) => n.id === id);
  if (!site || (!node && !road)) return null;
  const opens = redZoneOpensAt(game.players.length, game.rules);
  const why = preview ? {} : whyNot(game, id);
  const security = site.slots.filter((_, i) =>
    game.oripathy?.security.includes(id + ":" + i),
  ).length;
  // What a card pack put here, by name; pieces with an owner count above too.
  const special: Record<string, number> = {};
  for (const i of site.slots.keys()) {
    const label = pieceAt(game, `${id}:${i}`)?.piece.label;
    if (label) special[label] = (special[label] ?? 0) + 1;
  }
  const city = game.players.find((p) => p.city === id);
  const people = game.players
    .map((p) => ({
      ...p,
      count: site.slots.filter((owner) => owner === p.id).length,
    }))
    .filter((p) => p.count);
  return (
    <aside className="phone-site-readout" aria-label="地点详情">
      <div aria-live="polite">
        <header>
          <strong>{id}</strong>
          <span>{node ? "资源点" : "航道"}</span>
        </header>
        <b>
          {node
            ? site.resource
              ? RESOURCE_NAMES[site.resource] +
                " × " +
                site.amount +
                (site.goods ? "，" + goodsText(game, site.goods) : "")
              : "待探索"
            : site.publicRoad
              ? "公路免费通行"
              : "连接 " + road?.nodes.join(" · ")}
        </b>
        {node?.tier === "red" && (
          <span className="site-risk">
            {game.round < opens ? "第 " + opens + " 回合开放" : "红区已开放"}
          </span>
        )}
        {city && (
          <span className="site-owner">
            {city.id === game.me ? "我的城市" : city.name + "的城市"}
          </span>
        )}
        <span className="site-occupation">
          影响力 {site.slots.filter(Boolean).length} / {site.slots.length}
        </span>
        <div className="site-markers">
          {people.map((p) => (
            <span key={p.id} aria-label={p.name + " " + p.count}>
              <i style={{ color: PLAYER_COLORS[p.seat] }}>
                {PLAYER_SYMBOLS[p.seat]}
              </i>{" "}
              {p.count}
            </span>
          ))}
          {security > 0 && <span>安保 {security}</span>}
          {Object.entries(special).map(([label, count]) => (
            <span key={label}>
              {label} {count}
            </span>
          ))}
        </div>
        {(why.move || why.explore) && (
          <dl className="site-why">
            {why.move && (
              <div>
                <dt>不能移动</dt>
                <dd>{why.move}</dd>
              </div>
            )}
            {why.explore && (
              <div>
                <dt>不能探索</dt>
                <dd>{why.explore}</dd>
              </div>
            )}
          </dl>
        )}
      </div>
      {share&&<button className="share64" onClick={share}>分享位置</button>}
      {preview && <button onClick={locate}>◎ 定位 {id}</button>}
    </aside>
  );
}
