import { useEffect, useRef, useState, type CSSProperties } from "react";
import { PLAYER_COLORS } from "../../../../packages/rules/src/data.ts";
import type {
  PlayerView,
  RegionStanding,
} from "../../../../packages/rules/src/types.ts";

/** A region and, within it, one player's pieces to pick out on the map. */
export type RegionFocus = { region: string; playerId: string | null };

/** The region colours printed on the board. */
export const REGION_COLORS: Record<string, string> = {
  A: "#2f4f86",
  B: "#e0703a",
  C: "#5fae9c",
  D: "#9a7fd0",
  E: "#e3a22c",
  F: "#b8322e",
  G: "#3e9a63",
  R: "#c9c2b3",
};
const regionName = (region: string) =>
  region === "R" ? "航道 R" : `${region} 区`;

/**
 * What a player's count in a region is made of, naming where each piece
 * sits: 「影响力 2（A-02、A-1 帮派）+ 城市 2（A-02）+ 保罗帮派加成 1」.
 */
export function breakdown(cell: RegionStanding["players"][number]) {
  const d = cell.detail;
  if (!d)
    return [
      `影响力 ${cell.influence}`,
      cell.city ? `城市 ${cell.city}` : "",
      cell.other ? `合约／帮派 ${cell.other}` : "",
    ]
      .filter(Boolean)
      .join(" + ");
  // Two pieces on one site read 「A-01 ×2」; gang pieces are named apart.
  const counts = new Map<string, number>();
  const gang = [...d.gang];
  for (const site of d.sites) {
    const i = gang.indexOf(site);
    if (i >= 0) gang.splice(i, 1);
    const key = i >= 0 ? `${site} 帮派` : site;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const where = [...counts].map(([key, n]) => (n > 1 ? `${key} ×${n}` : key));
  return [
    `影响力 ${cell.influence}${where.length ? `（${where.join("、")}）` : ""}`,
    cell.city ? `城市 2${d.city ? `（${d.city}）` : ""}` : "",
    ...d.bonuses.map((b) => `${b.name} ${b.value}`),
  ]
    .filter(Boolean)
    .join(" + ");
}

/**
 * Every region's influence by player, as the end-game scoring counts it, and
 * who would score it. Pointing at a row picks the region out on the map with
 * its leader's pieces; pointing at a cell picks out that player's. When the
 * game is over the scorer of each region is marked.
 */
export function RegionInfluenceTable({
  game,
  focus,
  onFocus,
}: {
  game: PlayerView;
  focus: RegionFocus | null;
  onFocus: (focus: RegionFocus | null) => void;
}) {
  const [pinned, setPinned] = useState<RegionFocus | null>(null);
  const standings = game.regionStandings ?? [];
  const finished = game.phase === "finished";
  // Pointing previews a region; once one is clicked it stays put until
  // another is clicked, the same one is clicked again, or it is let go.
  const show = (next: RegionFocus | null) => {
    if (!pinned) onFocus(next);
  };
  const pin = (next: RegionFocus) => {
    const same =
      pinned?.region === next.region && pinned.playerId === next.playerId;
    setPinned(same ? null : next);
    onFocus(same ? null : next);
  };
  // A picked region stays picked only while you work in the table: a press
  // anywhere else, or Escape, lets it go.
  const table = useRef<HTMLTableElement>(null);
  const release = useRef(onFocus);
  release.current = onFocus;
  useEffect(() => {
    if (!pinned) return;
    const drop = () => {
      setPinned(null);
      release.current(null);
    };
    const press = (e: PointerEvent) => {
      if (!table.current?.contains(e.target as Node)) drop();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") drop();
    };
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("keydown", key);
    };
  }, [pinned]);
  return (
    <table
      ref={table}
      className="region-influence-table"
      onMouseLeave={() => show(null)}
    >
      <thead>
        <tr>
          <th scope="col">区域</th>
          {game.players.map((p) => (
            <th
              key={p.id}
              scope="col"
              title={p.name}
              style={{ "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties}
            >
              <span className="region-player">{p.name}</span>
            </th>
          ))}
          <th scope="col">{finished ? "得分" : "现归属"}</th>
        </tr>
      </thead>
      <tbody>
        {standings.map((r) => {
          const lead = r.winner ?? null;
          const owner = game.players.find((p) => p.id === lead);
          const rowFocus = focus?.region === r.region;
          return (
            <tr
              key={r.region}
              data-region={r.region}
              className={rowFocus ? "is-focus" : ""}
              onMouseEnter={() => show({ region: r.region, playerId: lead })}
            >
              <th scope="row">
                <button
                  className="region-chip"
                  style={
                    {
                      "--region-color": REGION_COLORS[r.region],
                    } as CSSProperties
                  }
                  onClick={() => pin({ region: r.region, playerId: lead })}
                  onFocus={() => show({ region: r.region, playerId: lead })}
                  aria-label={`在地图上标出${regionName(r.region)}`}
                >
                  {r.region}
                </button>
              </th>
              {r.players.map((cell) => {
                const p = game.players.find((v) => v.id === cell.playerId)!;
                const scorer = cell.playerId === r.winner;
                const tied = !r.winner && r.leaders.includes(cell.playerId);
                return (
                  <td
                    key={cell.playerId}
                    data-player={cell.playerId}
                    className={[
                      scorer ? "is-scorer" : "",
                      tied ? "is-tied" : "",
                      rowFocus && focus?.playerId === cell.playerId
                        ? "is-focus"
                        : "",
                    ].join(" ")}
                    style={
                      { "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties
                    }
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      show({ region: r.region, playerId: cell.playerId });
                    }}
                    onClick={() =>
                      pin({ region: r.region, playerId: cell.playerId })
                    }
                    title={`${p.name} · ${regionName(r.region)}：${breakdown(cell)}`}
                  >
                    {cell.total || "·"}
                  </td>
                );
              })}
              <td
                className="region-owner"
                title={
                  owner
                    ? `${owner.name}${finished ? "得" : "现可得"} ${r.points} 分`
                    : r.leaders.length > 1
                      ? "平局，无人得分"
                      : "无人有影响力"
                }
              >
                {owner ? (
                  <span
                    className="region-owner-points"
                    style={
                      {
                        "--seat-color": PLAYER_COLORS[owner.seat],
                      } as CSSProperties
                    }
                  >
                    {finished ? `+${r.points}` : `${r.points} 分`}
                  </span>
                ) : r.leaders.length > 1 ? (
                  "平局"
                ) : (
                  "—"
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * The table docked in the empty space right of the map when there is room,
 * otherwise a button that opens it in a window.
 */
export function RegionInfluencePanel({
  game,
  docked,
  focus,
  onFocus,
}: {
  game: PlayerView;
  docked: boolean;
  focus: RegionFocus | null;
  onFocus: (focus: RegionFocus | null) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!game.regionStandings?.length) return null;
  const table = (
    <RegionInfluenceTable game={game} focus={focus} onFocus={onFocus} />
  );
  if (docked)
    return (
      <aside className="region-influence is-docked" aria-label="区域影响力">
        <header>
          <strong>区域影响力</strong>
          <small>
            {game.phase === "finished"
              ? "终局区域得分"
              : "按终局计分统计 · 指向一格在地图上标出"}
          </small>
        </header>
        {table}
      </aside>
    );
  return (
    <>
      <button
        className="region-influence-toggle"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (open) onFocus(null);
        }}
      >
        区域影响力
      </button>
      {open && (
        <aside
          className="region-influence is-floating"
          role="dialog"
          aria-label="区域影响力"
        >
          <header>
            <strong>区域影响力</strong>
            <button
              aria-label="关闭区域影响力"
              onClick={() => {
                setOpen(false);
                onFocus(null);
              }}
            >
              ×
            </button>
          </header>
          {table}
        </aside>
      )}
    </>
  );
}
