import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// The printed sites' codes are baked into the raster. Only replace their
// existing nameplates, using the same calibrated bounds as the map itself.
export function adaptMap(work) {
  const src = join(work, "apps/web/src");
  const edit = (file, edits) => {
    const path = join(src, file);
    let code = readFileSync(path, "utf8");
    for (const [from, to] of edits) {
      if (code.split(from).length !== 2)
        throw Error("iPad 棋盘适配位置已变动 " + from);
      code = code.replace(from, () => to);
    }
    writeFileSync(path, code);
  };
  edit("GameRoom.tsx", [
    ["<BoardMap\n", "<BoardMap ipadPrinted={wideTable && !own}\n"],
    // Reuse the rail's prompt slot while the normal action prompt is absent.
    // Leave targeted decisions, training and the final dialog in place.
    [
      "{plannedPlacement && !interaction && (\n                <PlacementPreview",
      "{plannedPlacement && !interaction && toPad(\n                <PlacementPreview",
    ],
    [
      "                  onCommit={commit}\n                />\n              )}\n              {aimed && (",
      "                  onCommit={commit}\n                />, !own && !training ? padPrompt : null\n              )}\n              {aimed && (",
    ],
  ]);
  edit("components/BoardMap.tsx", [
    [
      "export function BoardMap({",
      "export function BoardMap({\n  ipadPrinted = false,",
    ],
    [
      "  boardChoice: boolean;",
      "  ipadPrinted?: boolean;\n  boardChoice: boolean;",
    ],
    ["ref={svgRef}", "ref={svgRef} data-ipad-map={ipadPrinted || undefined}"],
    // A floating caption above B-01 would cover its printed entry reward and
    // reach into the score track. The empty city already has its ID above it.
    [
      `<text x={site.x} y={site.y - (isNode ? 70 : 33)}>
                    {shiftEnd ? "终点" : shift ? "起点" : "待确认"} · {site.id}
                  </text>`,
      `{ipadPrinted && isNode && !city && decision?.kind === "initial-node" ? (
                    <text className="ipad-place-hint" x={site.x} y={frame.y+73}>待确认</text>
                  ) : (
                    <text x={site.x} y={site.y - (isNode ? 70 : 33)}>
                      {shiftEnd ? "终点" : shift ? "起点" : "待确认"} · {site.id}
                    </text>
                  )}`,
    ],
    [
      "{isNode && state.resource && (",
      `{ipadPrinted && isNode && layout.resource &&
                (site.tier !== "red" || game.round >= redZoneOpensAt(game.players.length, game.rules)) && (
                <g className="ipad-site-label" aria-hidden="true" pointerEvents="none" data-region={site.region}
                   transform={"translate(" + (frame.x + layout.resource.w) + " " + frame.y + ")"}>
                  <rect width={frame.w - layout.resource.w} height="18"/>
                  <text x={(frame.w - layout.resource.w)/2} y="14.3" textAnchor="middle">{site.id}</text>
                </g>
              )}
              {isNode && state.resource && (`,
    ],
  ]);
}
