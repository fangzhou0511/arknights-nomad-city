import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  PLAYER_COLORS,
  PLAYER_SYMBOLS,
} from "../../../../packages/rules/src/data.ts";
import type {
  PlayerView,
  RegionStanding,
} from "../../../../packages/rules/src/types.ts";
import { colorOf, ownMap, regionName } from "../board-layout.ts";
import { useHoverTip } from "./HoverTip.tsx";

/** A region and, within it, one player's pieces to pick out on the map. */
export type RegionFocus = { region: string; playerId: string | null };

/**
 * What a player's count in a region is made of, naming where each piece
 * sits: 「影响力 2（A-02、A-1 帮派）+ 城市 2（A-02）+ 保罗帮派加成 1」.
 */
export function breakdown(cell: RegionStanding["players"][number]) {
  return breakdownParts(cell)
    .map((p) => `${p.label} ${p.value}${p.where ? `（${p.where}）` : ""}`)
    .join(" + ");
}

/** The same breakdown as parts: what counts, how much, and where it sits. */
export function breakdownParts(
  cell: RegionStanding["players"][number],
): { label: string; value: number; where?: string }[] {
  const d = cell.detail;
  if (!d)
    return [
      { label: "影响力", value: cell.influence },
      ...(cell.city ? [{ label: "城市", value: cell.city }] : []),
      ...(cell.other ? [{ label: "合约／帮派", value: cell.other }] : []),
    ];
  // Two pieces on one site read 「A-01 ×2」; special pieces are named apart.
  const counts = new Map<string, number>();
  const named = [
    ...d.gang.map((site) => ({ site, label: "帮派" })),
    ...(d.pieces ?? []),
  ];
  for (const site of d.sites) {
    const i = named.findIndex((v) => v.site === site);
    const [special] = i >= 0 ? named.splice(i, 1) : [];
    const key = special ? `${site} ${special.label}` : site;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const where = [...counts].map(([key, n]) => (n > 1 ? `${key} ×${n}` : key));
  return [
    {
      label: "影响力",
      value: cell.influence,
      ...(where.length ? { where: where.join("、") } : {}),
    },
    ...(cell.city
      ? [{ label: "城市", value: 2, ...(d.city ? { where: d.city } : {}) }]
      : []),
    ...d.bonuses.map((b) => ({ label: b.name, value: b.value })),
  ];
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
  // A note on the cell under the pointer, shown after a short rest and gone
  // as soon as the pointer moves off.
  const { show: showTip, hide: hideTip, tip } = useHoverTip("region-tip");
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
  const map = ownMap(game);
  return (
    <table
      ref={table}
      className="region-influence-table"
      onMouseLeave={() => {
        show(null);
        hideTip();
      }}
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
              <span className="region-player">
                {/* Six names would be one letter each. */}
                {game.players.length > 4 ? PLAYER_SYMBOLS[p.seat] : p.name}
              </span>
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
          const ownerNote = owner
            ? `${owner.name}${finished ? "得" : "现可得"} ${r.points} 分`
            : r.shared
              ? `平局，各得 ${r.points} 分`
              : r.leaders.length > 1
                ? "平局，无人得分"
                : "无人有影响力";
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
                      "--region-color": colorOf(map, r.region),
                    } as CSSProperties
                  }
                  onClick={() => pin({ region: r.region, playerId: lead })}
                  onFocus={() => show({ region: r.region, playerId: lead })}
                  aria-label={`在地图上标出${regionName(map, r.region)}`}
                >
                  {r.region}
                </button>
              </th>
              {r.players.map((cell) => {
                const p = game.players.find((v) => v.id === cell.playerId)!;
                const scorer =
                  cell.playerId === r.winner ||
                  !!r.shared?.includes(cell.playerId);
                const tied =
                  !scorer && !r.winner && r.leaders.includes(cell.playerId);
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
                      showTip(
                        e.currentTarget,
                        <CellNote
                          name={p.name}
                          seat={p.seat}
                          region={regionName(map, r.region)}
                          cell={cell}
                        />,
                      );
                    }}
                    onMouseLeave={hideTip}
                    onClick={() =>
                      pin({ region: r.region, playerId: cell.playerId })
                    }
                    aria-label={`${p.name} · ${regionName(map, r.region)}：${breakdown(cell)}`}
                  >
                    {cell.total || "·"}
                  </td>
                );
              })}
              <td
                className="region-owner"
                aria-label={ownerNote}
                onMouseEnter={(e) =>
                  showTip(
                    e.currentTarget,
                    <div className="region-tip-owner">{ownerNote}</div>,
                  )
                }
                onMouseLeave={hideTip}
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
                ) : r.shared ? (
                  `各 ${r.points}`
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
      {tip}
    </table>
  );
}

/** One player's count in one region, line by line, with the total. */
function CellNote({
  name,
  seat,
  region,
  cell,
}: {
  name: string;
  seat: number;
  region: string;
  cell: RegionStanding["players"][number];
}) {
  return (
    <>
      <header>
        <b
          className="named-player"
          style={{ "--seat-color": PLAYER_COLORS[seat] } as CSSProperties}
        >
          {name}
        </b>
        <span>{region}</span>
      </header>
      <ul>
        {breakdownParts(cell).map((part, i) => (
          <li key={i}>
            <span>{part.label}</span>
            {part.where && <small>{part.where}</small>}
            <b>{part.value}</b>
          </li>
        ))}
      </ul>
      <footer>
        <span>合计</span>
        <b>{cell.total}</b>
      </footer>
    </>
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
