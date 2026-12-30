import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Reuse the standings and the map's own focus and pin logic. Only a wide
// iPad has a right rail into which the whole floating inspector can move.
export function adaptRegional(work) {
  const src = join(work, "apps/web/src");
  const patch = (name, edits) => {
    const file = join(src, name);
    let code = readFileSync(file, "utf8");
    for (const [from, to] of edits) {
      if (code.split(from).length !== 2)
        throw Error("区域影响力组件已变更 " + from.slice(0, 48));
      code = code.replace(from, () => to);
    }
    writeFileSync(file, code);
  };
  patch("GameRoom.tsx", [
    [
      "  const [padDock, setPadDock]",
      "  const [padRegions,setPadRegions]=useState<HTMLDivElement|null>(null);\n  const [padDock, setPadDock]",
    ],
    [
      '          <aside\n            className="game-sidebar"',
      `          {wideTable && <div className="ipad-region-dock" ref={setPadRegions}/>}
          <aside
            className="game-sidebar"`,
    ],
    [
      "<RegionInfluencePanel\n",
      `<RegionInfluencePanel
              renderPanel={wideTable && game.players.length<=4 && padRegions ? el=>createPortal(el,padRegions) : undefined}
`,
    ],
  ]);
  patch("components/RegionInfluence.tsx", [
    [
      "export function RegionInfluenceTable({",
      "export function RegionInfluenceTable({\n  pad=false,",
    ],
    ["  onLocateRegion,\n}: {", "  onLocateRegion,\n}: {\n  pad?:boolean;"],
    [
      "  beside,\n}: {",
      "  beside,\n  renderPanel,\n}: {\n  renderPanel?: (panel:ReactNode)=>ReactNode;",
    ],
    [
      "  const table = (\n    <RegionInfluenceTable",
      `  const present=renderPanel ?? ((node:ReactNode)=>node);
  const table = (
    <RegionInfluenceTable pad={!!renderPanel && !docked}`,
    ],
    [
      '{open && (\n        <aside\n          className="region-influence is-floating"',
      `{open && present(
        <aside
          className="region-influence is-floating"`,
    ],
    [
      "  const map = ownMap(game);\n  return (\n    <table",
      `  const map = ownMap(game);
  const region=pad && pinned ? standings.find(r=>r.region===pinned.region):undefined;
  const player=region && game.players.find(p=>p.id===pinned?.playerId);
  const detail=player && region?.players.find(c=>c.playerId===player.id);
  const leader=region && game.players.find(p=>p.id===region.winner);
  return (
    <table`,
    ],
    [
      "{game.players.length > 4 ? PLAYER_SYMBOLS[p.seat] : p.name}",
      `{pad ? <><b>{PLAYER_SYMBOLS[p.seat]}</b>{p.id===game.me ? "你" : (p.seat+1)+"席"}</> : game.players.length > 4 ? PLAYER_SYMBOLS[p.seat] : p.name}`,
    ],
    [
      "                    onMouseEnter={(e) => {\n                      e.stopPropagation();",
      `                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      if (pad) return;`,
    ],
    [
      "                onMouseEnter={(e) =>\n                  showTip(",
      `                onMouseEnter={(e) =>
                  !pad && showTip(`,
    ],
    [
      "              onMouseEnter={() => show({ region: r.region, playerId: lead })}",
      "              onMouseEnter={() => {if (!pad) show({ region: r.region, playerId: lead });}}",
    ],
    [
      '                    {cell.total || "·"}',
      `                    {pad ? (
                      <button type="button" className="ipad-region-cell"
                        aria-pressed={pinned?.region===r.region && pinned.playerId===p.id}
                        aria-label={p.name+" · "+regionName(map,r.region)+" · "+breakdown(cell)}>
                        {cell.total || "·"}
                      </button>
                    ) : cell.total || "·"}`,
    ],
    [
      "      {tip}\n    </table>",
      `      {pad ? (
        <tfoot>
          <tr><td colSpan={game.players.length+2}>
            <section className="ipad-region-detail" aria-live="polite">
              {region ? <>
                {player && detail ?
                  <CellNote name={player.name} seat={player.seat} region={regionName(map,region.region)} cell={detail}/> :
                  <strong>{regionName(map,region.region)}</strong>}
                <p>{leader ? leader.name+(finished?" 得 ":" 现可得 ")+region.points+" 分" :
                  region.shared ? "平局，各得 "+region.points+" 分" :
                  region.leaders.length>1 ? "平局，无人得分" : "无人有影响力"}</p>
              </> : <>
                <strong>点数值查看来源</strong>
                <p>点区名在地图上定位，再点一次取消。</p>
              </>}
            </section>
            <section className="ipad-region-totals">
              <strong>{finished ? "终局区域分" : "按当前归属估算区域分"}</strong>
              <ul>{game.players.map(p=>{
                const wins=standings.filter(r=>r.winner===p.id || r.shared?.includes(p.id));
                return <li key={p.id}>
                  <b style={{color:PLAYER_COLORS[p.seat]}}>{PLAYER_SYMBOLS[p.seat]} {p.seat+1} 席</b>
                  <span>{p.name}</span>
                  <strong>{wins.reduce((sum,r)=>sum+r.points,0)} 分</strong>
                </li>;
              })}</ul>
            </section>
          </td></tr>
        </tfoot>
      ) : tip}
    </table>`,
    ],
  ]);
}
