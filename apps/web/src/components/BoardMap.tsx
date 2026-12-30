import { createPortal } from "react-dom";
import { UnitRoutes } from "./UnitRoutes.tsx";
import { entityKinds } from "../../../../packages/rules/src/mods/entities.ts";
import { goodsText } from "../../../../packages/rules/src/fan/script.ts";
import { SiteGoods } from "./ScriptParts.tsx";
import { assetUrl } from "../resource-media.ts";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type CSSProperties,
} from "react";
import {
  ROLE_BY_ID,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import { gameAudio } from "../audio.ts";
import { useQuickActivate } from "../useQuickActivate.ts";
import {
  colorOf,
  displayBoard,
  drawsSites,
  mapBounds,
  ownMap,
  siteLayout,
} from "../board-layout.ts";
import type {
  InfluencePlacement,
  LegalAction,
  PlayerView,
  Resource,
} from "../../../../packages/rules/src/types.ts";
import { influenceLook, TablePiece } from "./TablePieces.tsx";
import { RouteOverlay } from "./MapRoutes.tsx";
import { RemovalAlerts } from "./RemovalAlerts.tsx";
import { ScoreTrack } from "./TableMotion.tsx";
import { MapSchematic } from "./MapSchematic.tsx";
import { OriginiumFog } from "./OriginiumFog.tsx";
import {
  OripathyMarkerTip,
  OripathyMapMarkers,
  type MarkerTip,
} from "./OripathyMapMarkers.tsx";
import type { RegionFocus } from "./RegionInfluence.tsx";
import { deploymentOutlook } from "./deployment-outlook.ts";
import {
  useInfluenceDrag,
  useInfluenceTravel,
  influencePoint,
  type InfluenceTransfer,
} from "./InfluenceDrag.tsx";
export function BoardMap({
  game,
  schematic,
  drawn,
  confirm,
  target,
  placement,
  placements,
  choosePlacement,
  boardChoice,
  chooseSite,
  quickSite,
  quickPlacement,
  disabled,
  onCityDrop,
  onCityKeyboard,
  onInfluenceDrop,
  onInfluenceKeyboard,
  regionFocus = null,
  resourceFocus = null,
  quiet = false,
}: {
  game: PlayerView;
  schematic?: boolean;
  /** A picture below already shows what an author's map would draw. */
  drawn?: boolean;
  confirm: LegalAction | null;
  target: string;
  placement: InfluencePlacement | null;
  placements: InfluencePlacement[];
  choosePlacement: (choice: InfluencePlacement) => void;
  boardChoice: boolean;
  chooseSite: (id: string) => void;
  quickSite: (id: string) => void;
  quickPlacement: (choice: InfluencePlacement) => void;
  disabled: boolean;
  onCityDrop: (target: string, optionId: string) => void;
  onCityKeyboard: () => void;
  onInfluenceDrop: (move: InfluenceTransfer) => void;
  onInfluenceKeyboard: (from: string) => void;
  /** A region, and a player's pieces in it, picked out from the region table. */
  regionFocus?: RegionFocus | null;
  /** A resource picked in your stock: light the sites you can harvest it from. */
  resourceFocus?: Resource | null;
  /** In a review: no note when the table changes. */
  quiet?: boolean;
}) {
  const source = game;
  game = useMemo(() => displayBoard(source), [source]);
  const me = game.players.find((p) => p.id === game.me);
  const quick = useQuickActivate();
  const decision = game.decision;
  const bounds = mapBounds(game);
  const own = ownMap(game);
  const previousCities = useRef(
    Object.fromEntries(game.players.map((p) => [p.id, p.city])),
  );
  const [unitSite, showUnits] = useState<string>();
  const [markerTip, setMarkerTip] = useState<MarkerTip | null>(null);
  const [landings, setLandings] = useState<
    Record<
      string,
      { kind: "city-arrival" | "city-travel"; style?: CSSProperties }
    >
  >({});
  const [released, setReleased] = useState<{
    target: string;
    x: number;
    y: number;
  } | null>(null);
  useEffect(() => {
    if (!released) return;
    const timer = window.setTimeout(() => setReleased(null), 1100);
    return () => window.clearTimeout(timer);
  }, [released]);
  const cityLocations = game.players.map((p) => `${p.id}:${p.city}`).join("|");
  useLayoutEffect(() => {
    const previous = previousCities.current;
    previousCities.current = Object.fromEntries(
      game.players.map((p) => [p.id, p.city]),
    );
    if (me?.city === released?.target) setReleased(null);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const changes = Object.fromEntries(
      game.players
        .filter((p) => p.city && p.city !== previous[p.id])
        .map((p) => {
          const old = previous[p.id];
          if (!old) return [p.id, { kind: "city-arrival" }] as const;
          const end = siteLayout(game, p.city!);
          const hand =
            p.id === game.me && released?.target === p.city ? released : null;
          const start = hand ?? siteLayout(game, old);
          const road =
            !hand &&
            game.board.roads.find(
              (r) => r.nodes.includes(old) && r.nodes.includes(p.city!),
            );
          const middle = road || {
            x: (start.x + end.x) / 2,
            y: (start.y + end.y) / 2,
          };
          return [
            p.id,
            {
              kind: "city-travel",
              style: {
                "--depart-x": `${start.x - end.x}px`,
                "--depart-y": `${start.y - end.y}px`,
                // Quadratic control point puts the city over the road at half distance.
                "--bend-x": `${2 * (middle.x - end.x) - (start.x - end.x) / 2}px`,
                "--bend-y": `${2 * (middle.y - end.y) - (start.y - end.y) / 2}px`,
                "--drive-tilt": start.x < end.x ? "-2deg" : "2deg",
                "--drive-time": hand ? "300ms" : "720ms",
              } as CSSProperties,
            },
          ] as const;
        }),
    );
    if (Object.keys(changes).length)
      setLandings((existing) => ({ ...existing, ...changes }));
  }, [cityLocations]);
  function clearLanding(playerId: string) {
    setLandings((existing) => {
      if (!(playerId in existing)) return existing;
      const remaining = { ...existing };
      delete remaining[playerId];
      return remaining;
    });
  }
  const svgRef = useRef<SVGSVGElement>(null);
  const influence = useInfluenceDrag(
    game,
    svgRef,
    disabled,
    onInfluenceDrop,
    onInfluenceKeyboard,
  );
  const travel = useInfluenceTravel(game);
  const [drag, setDrag] = useState<{
    seat: number;
    x: number;
    y: number;
    startX: number;
    startY: number;
    gripX: number;
    gripY: number;
    moved: boolean;
    target: string;
  } | null>(null);
  const destinations =
    decision?.kind === "city" && decision.playerId === game.me
      ? game.actions
          .filter((a) => a.target)
          .map((a) => ({ target: a.target!, optionId: a.command.optionId! }))
      : (game.cityDestinations ?? []);
  useEffect(() => {
    setDrag(null);
  }, [game.revision, disabled]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrag(null);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  function mapPoint(x: number, y: number) {
    const point = svgRef.current!.createSVGPoint();
    point.x = x;
    point.y = y;
    return point.matrixTransform(svgRef.current!.getScreenCTM()!.inverse());
  }
  function moveCity(e: PointerEvent<SVGSVGElement>) {
    if (!drag) return;
    const p = mapPoint(e.clientX, e.clientY);
    if (!drag.moved && Math.hypot(p.x - drag.startX, p.y - drag.startY) > 5)
      void gameAudio.play("lift");
    const node = game.board.nodes.find((n) => {
      const f = siteLayout(game, n.id).frame;
      return (
        destinations.some((d) => d.target === n.id) &&
        p.x >= f.x &&
        p.x <= f.x + f.w &&
        p.y >= f.y &&
        p.y <= f.y + f.h
      );
    });
    setDrag({
      ...drag,
      x: p.x,
      y: p.y,
      moved: drag.moved || Math.hypot(p.x - drag.startX, p.y - drag.startY) > 5,
      target: node?.id ?? "",
    });
  }
  function dropCity(e: PointerEvent<SVGSVGElement>) {
    if (!drag) return;
    const dest = destinations.find((d) => d.target === drag.target);
    setDrag(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    if (drag.moved && dest) {
      setReleased({
        target: dest.target,
        x: drag.x + drag.gripX,
        y: drag.y + drag.gripY - 21,
      });
      void gameAudio.play("select");
      onCityDrop(dest.target, dest.optionId);
    } else if (!drag.moved) onCityKeyboard();
  }
  return (
    <>
      <svg
        ref={svgRef}
        viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`}
        onPointerMove={(e) => {
          moveCity(e);
          influence.onMove(e);
        }}
        onPointerUp={(e) => {
          dropCity(e);
          influence.onUp(e);
        }}
        onPointerCancel={() => {
          setDrag(null);
          influence.cancel();
        }}
        role="group"
        aria-label="第 105 号拓荒区棋盘"
        className={
          [
            regionFocus && "has-region-focus",
            resourceFocus && "has-resource-focus",
          ]
            .filter(Boolean)
            .join(" ") || undefined
        }
        data-region-focus={regionFocus?.region}
      >
        {(schematic || (own && drawsSites(own))) && !drawn && (
          <MapSchematic game={game} whole={schematic} />
        )}
        <OriginiumFog
          map={own}
          playerCount={game.players.length}
          round={game.round}
          rules={game.rules}
        />
        <RouteOverlay
          game={game}
          target={target || confirm?.target || ""}
          optionId={confirm?.command.optionId}
          dragging={!!drag}
          dragTarget={drag?.target ?? ""}
        />
        {[...game.board.roads, ...game.board.nodes].map((site) => {
          const isNode = "tier" in site;
          const state = game.sites[site.id];
          const actions = boardChoice
            ? game.actions.filter((a) => a.target === site.id)
            : [];
          const reachable =
            !!drag && destinations.some((m) => m.target === site.id);
          const deployable =
            !disabled &&
            !drag &&
            !influence.active &&
            placements.some((p) => p.target === site.id);
          const explorable =
            !disabled &&
            game.explorationTargets?.some((p) => p.target === site.id);
          const units = game.modEntities?.filter((e) => e.site === site.id);
          const city = game.players.find((p) => p.city === site.id);
          const layout = siteLayout(game, site.id),
            frame = layout.frame;
          const inFocus = regionFocus?.region === site.region;
          // Harvest takes every site holding your influence or your city.
          const harvestFocus =
            !!resourceFocus &&
            isNode &&
            !state.modLocked &&
            state.resource === resourceFocus &&
            (state.slots.includes(game.me) || me?.city === site.id);
          const previewSlot =
            placement?.target === site.id
              ? /:(\d+)$/.exec(placement.optionId)?.[1]
              : confirm?.target === site.id
                ? /:(\d+)$/.exec(confirm.command.optionId ?? "")?.[1]
                : undefined;
          return (
            <g key={site.id}>
              {harvestFocus && (
                <rect
                  className="resource-focus-frame"
                  pointerEvents="none"
                  x={frame.x - 6}
                  y={frame.y - 6}
                  width={frame.w + 12}
                  height={frame.h + 12}
                  rx="8"
                />
              )}
              {inFocus && (
                <rect
                  className="region-focus-frame"
                  pointerEvents="none"
                  x={frame.x - 5}
                  y={frame.y - 5}
                  width={frame.w + 10}
                  height={frame.h + 10}
                  rx="7"
                  style={
                    {
                      "--region-color": colorOf(own, site.region),
                    } as CSSProperties
                  }
                />
              )}
              <rect
                className={`board-hit ${actions.length || reachable || deployable || explorable ? "legal" : ""} ${explorable ? "explorable" : ""} ${deployable ? "deployable" : ""} ${drag?.target === site.id ? "drop-target" : ""} ${confirm?.target === site.id || target === site.id ? "selected" : ""}`}
                x={frame.x - 1}
                y={frame.y}
                width={frame.w}
                height={frame.h}
                rx="3"
                role="button"
                data-site-id={site.id}
                tabIndex={0}
                aria-label={`${site.id}${state.resource ? `，${state.amount} ${RESOURCE_NAMES[state.resource]}${state.goods ? `、${goodsText(game, state.goods)}` : ""}` : ""}${city ? `，${city.name}的城市` : ""}${deployable ? "，可放置影响力" : actions.length ? "，可以操作" : ""}`}
                onClick={(event) => {
                  if (!quick.quiet(site.id) && event.detail < 2)
                    chooseSite(site.id);
                }}
                onDoubleClick={(event) => {
                  if (!disabled)
                    quick.double(site.id, event, () => quickSite(site.id));
                }}
                onPointerUp={(event) => {
                  if (!disabled)
                    quick.touch(site.id, event, () => quickSite(site.id));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    if (decision?.kind === "initial-node" && e.key === "Enter")
                      quickSite(site.id);
                    else chooseSite(site.id);
                  }
                }}
              />
              {(confirm?.target === site.id ||
                placement?.target === site.id ||
                (target === site.id && actions.length)) && (
                <g pointerEvents="none" className="placement-preview">
                  <rect
                    x={frame.x - 3}
                    y={frame.y - 3}
                    width={frame.w + 6}
                    height={frame.h + 6}
                    rx="6"
                  />
                  <text x={site.x} y={site.y - (isNode ? 70 : 33)}>
                    待确认 · {site.id}
                  </text>
                </g>
              )}
              {isNode && state.resource && (
                <g
                  pointerEvents="none"
                  className={`map-resource-token resource-${state.resource}`}
                  key={`${site.id}:${state.resource}:${state.amount}`}
                >
                  <rect
                    x={layout.resource!.x}
                    y={layout.resource!.y}
                    width={layout.resource!.w}
                    height={layout.resource!.h}
                    rx="4"
                    fill="#29231fee"
                    stroke="#e3c890"
                  />
                  <image
                    href={assetUrl(
                      `/assets/table-resource-${state.resource}.webp`,
                    )}
                    x={layout.resource!.x + 3}
                    y={layout.resource!.y + 1}
                    width="35"
                    height="30"
                  />
                  <text
                    x={layout.resource!.x + 20.6}
                    y={layout.resource!.y + 37}
                    className="board-resource count"
                  >
                    ×{state.amount}
                  </text>
                  {state.goods && (
                    <SiteGoods
                      game={game}
                      goods={state.goods}
                      x={layout.resource!.x + layout.resource!.w / 2}
                      y={layout.resource!.y - 5}
                    />
                  )}
                </g>
              )}
              {state.slots.map((owner, i) => {
                if (!owner) return null;
                const look = influenceLook(game, owner, `${site.id}:${i}`);
                const handle = influence.handle(`${site.id}:${i}`);
                return (
                  <g
                    key={`${i}:${owner}`}
                    {...handle}
                    className={[
                      "className" in handle
                        ? handle.className
                        : `map-piece ${travel.entering.includes(`${site.id}:${i}`) ? "influence-deposit" : ""}`,
                      "influence-piece",
                      inFocus && regionFocus?.playerId === owner
                        ? "region-focus-piece"
                        : "",
                    ].join(" ")}
                    style={{
                      opacity: travel.arrival === `${site.id}:${i}` ? 0 : 1,
                    }}
                  >
                    <TablePiece
                      kind="influence"
                      {...look}
                      x={influencePoint(game, `${site.id}:${i}`).x}
                      y={influencePoint(game, `${site.id}:${i}`).y}
                    />
                    {game.influenceMoves?.some(
                      (m) => m.from === `${site.id}:${i}`,
                    ) &&
                      !disabled && (
                        <rect
                          x={influencePoint(game, `${site.id}:${i}`).x - 12}
                          y={influencePoint(game, `${site.id}:${i}`).y - 23}
                          width="24"
                          height="31"
                          fill="transparent"
                        />
                      )}
                  </g>
                );
              })}
              {state.publicRoad && (
                // Over the printed box, starting just right of the region
                // triangle printed at its left end (which reaches further in
                // on a two-slot box).
                <g pointerEvents="none" className="public-road-tag">
                  <rect
                    x={frame.x + (frame.w > 40 ? 3 : -1)}
                    y={frame.y}
                    width="42"
                    height={frame.h}
                    fill="#222b2b"
                    stroke="#d2b25c"
                  />
                  <text
                    x={frame.x + (frame.w > 40 ? 24 : 20)}
                    y={frame.y + frame.h / 2 + 4}
                    className="board-resource"
                  >
                    公路 ▰
                  </text>
                </g>
              )}
              {(state.modClosed || state.modLocked || state.modBuilding) && (
                <g
                  pointerEvents="none"
                  transform={`translate(${site.x},${frame.y - 6})`}
                >
                  <rect
                    x="-38"
                    y="-13"
                    width="76"
                    height="15"
                    rx="3"
                    fill={
                      state.modClosed || state.modLocked ? "#8d3024" : "#23564e"
                    }
                  />
                  <text
                    x="0"
                    y="-2"
                    textAnchor="middle"
                    fontSize={10}
                    fill="white"
                  >
                    {state.modClosed
                      ? "航道关闭"
                      : state.modLocked
                        ? "区块关闭"
                        : state.modBuilding?.name.slice(0, 6)}
                  </text>
                  {state.modBuilding && !state.modLocked && (
                    <text
                      y="-16"
                      textAnchor="middle"
                      fontSize={10}
                      fill="#ffedbf"
                      stroke="#1f3233"
                      strokeWidth={2}
                      paintOrder="stroke"
                    >
                      {RESOURCE_NAMES[state.modBuilding.resource]} +
                      {state.modBuilding.count}
                    </text>
                  )}
                </g>
              )}
              {!!units?.length && (
                <g
                  role="button"
                  tabIndex={0}
                  style={{ cursor: "pointer" }}
                  aria-label={site.id + " · 查看 " + units.length + " 个实体"}
                  transform={`translate(${frame.x + frame.w - 8},${frame.y + frame.h + 8})`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    showUnits(site.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.stopPropagation();
                      e.preventDefault();
                      showUnits(site.id);
                    }
                  }}
                >
                  <title>
                    {units
                      .map((v) => v.name + " · 耐久 " + v.stats.hp)
                      .join(" / ")}
                  </title>
                  <rect
                    x="-20"
                    y="-10"
                    rx="8"
                    width="40"
                    height="20"
                    fill="#152327"
                    stroke={units[0].color ?? "#edc981"}
                    strokeWidth={2}
                  />
                  <text
                    x="-8"
                    y="4"
                    fontSize={11}
                    textAnchor="middle"
                    fill="white"
                  >
                    {Array.from(units[0].icon || "◆")[0]}
                  </text>
                  <text
                    x="8"
                    y="4"
                    fontSize={10}
                    textAnchor="middle"
                    fill="#ffdc91"
                  >
                    {units.length > 1 ? "×" + units.length : units[0].stats.hp}
                  </text>
                </g>
              )}
              {previewSlot !== undefined &&
                me &&
                (placement ||
                  ["place", "shift-to", "replace"].includes(
                    decision?.kind ?? "",
                  )) && (
                  <TablePiece
                    kind="influence"
                    seat={me.seat}
                    ghost
                    x={influencePoint(game, `${site.id}:${previewSlot}`).x}
                    y={influencePoint(game, `${site.id}:${previewSlot}`).y}
                  />
                )}
            </g>
          );
        })}
        {game.regionWarnings?.flatMap((w) =>
          game.board.nodes
            .filter((n) => n.region === w.region)
            .map((n) => {
              const f = siteLayout(game, n.id).frame;
              const label =
                ROLE_BY_ID[w.role].name +
                " · 收尾清除 " +
                w.region +
                " 区对手影响力";
              return (
                <g
                  key={w.owner + n.id}
                  aria-label={label}
                  className="region-warning"
                >
                  <title>{label}</title>
                  <rect
                    x={f.x - 3}
                    y={f.y - 3}
                    width={f.w + 6}
                    height={f.h + 6}
                    fill="none"
                    stroke="#f66b48"
                    strokeWidth="3"
                    strokeDasharray="8 4"
                  />
                  <text
                    x={f.x + f.w / 2}
                    y={f.y - 7}
                    textAnchor="middle"
                    stroke="#44201f"
                    strokeWidth="3"
                    paintOrder="stroke"
                    fill="#ffdeac"
                    fontSize="12"
                  >
                    收尾清除
                  </text>
                </g>
              );
            }),
        )}
        <OripathyMapMarkers game={game} tip={markerTip} onTip={setMarkerTip} />
        {game.players
          .filter((p) => p.city)
          .map((p) => {
            const node = game.board.nodes.find((n) => n.id === p.city)!;
            const canDrag =
              p.id === game.me && destinations.length > 0 && !disabled;
            const held =
              p.id === game.me && released && released.target !== p.city
                ? released
                : null;
            return (
              <g
                key={p.id}
                className={`city-position ${regionFocus?.playerId === p.id && node.region === regionFocus.region ? "region-focus-piece" : ""} ${canDrag ? "city-drag-handle" : ""} ${drag?.moved && drag.seat === p.seat ? "city-lifted" : ""}`}
                style={{
                  transform: `translate(${held?.x ?? node.x}px,${(held?.y ?? node.y) + 12}px)`,
                }}
                data-player={p.id}
                data-city={p.city}
                role={canDrag ? "button" : undefined}
                tabIndex={canDrag ? 0 : undefined}
                aria-label={
                  canDrag
                    ? `拖动${p.name}的城市，或按回车选择目的地`
                    : undefined
                }
                onKeyDown={(e) => {
                  if (canDrag && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onCityKeyboard();
                  }
                }}
                onPointerDown={(e) => {
                  if (!canDrag || e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const point = mapPoint(e.clientX, e.clientY);
                  setDrag({
                    seat: p.seat,
                    x: point.x,
                    y: point.y,
                    startX: point.x,
                    startY: point.y,
                    gripX: node.x - point.x,
                    gripY: node.y + 12 - point.y,
                    moved: false,
                    target: "",
                  });
                  svgRef.current?.setPointerCapture(e.pointerId);
                }}
                onClick={() => {
                  if (!canDrag) chooseSite(p.city!);
                }}
              >
                <g
                  key={p.city}
                  className={landings[p.id]?.kind}
                  style={landings[p.id]?.style}
                  onAnimationEnd={(e) => {
                    if (
                      e.animationName === "city-touchdown" ||
                      e.animationName === "city-travel-settle"
                    )
                      clearLanding(p.id);
                  }}
                >
                  {landings[p.id] && (
                    <g
                      className="city-landing-dust"
                      aria-hidden="true"
                      pointerEvents="none"
                    >
                      <path d="m-25 8-8 1m-2-5-4-1m10 9-3 2m62-6 7 2m-4-6 5-1m-17 9 4 2" />
                      <circle cx="-38" cy="10" r="1.1" />
                      <circle cx="34" cy="13" r="1.4" />
                    </g>
                  )}
                  <TablePiece kind="city" seat={p.seat} />
                </g>
                {canDrag && (
                  <rect
                    className="city-grab-area"
                    x="-40"
                    y="-48"
                    width="80"
                    height="58"
                    fill="transparent"
                  />
                )}
              </g>
            );
          })}
        {!disabled &&
          !drag &&
          !influence.active &&
          // Free slots on one site are interchangeable: offer the first.
          placements
            .filter(
              (choice, i, all) =>
                all.findIndex((c) => c.target === choice.target) === i,
            )
            .map((choice) => {
              const p = influencePoint(game, choice.optionId);
              const picked = placement?.optionId === choice.optionId;
              const swing = deploymentOutlook(game, choice)?.swing;
              return (
                <g
                  key={choice.optionId}
                  className={`deployment-slot ${picked ? "picked" : ""}`}
                  data-placement-slot={choice.optionId}
                  data-swing={swing}
                  transform={`translate(${p.x},${p.y - 7})`}
                  role="button"
                  tabIndex={0}
                  aria-label={`在 ${choice.target} 放置影响力${swing ? `，可${swing}` : ""}`}
                  aria-pressed={picked}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    if (!quick.quiet(choice.optionId) && event.detail < 2)
                      choosePlacement(choice);
                  }}
                  onDoubleClick={(event) =>
                    quick.double(choice.optionId, event, () =>
                      quickPlacement(choice),
                    )
                  }
                  onPointerUp={(event) =>
                    quick.touch(choice.optionId, event, () =>
                      quickPlacement(choice),
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      choosePlacement(choice);
                    }
                  }}
                >
                  {swing && (
                    <title>
                      {swing === "反超"
                        ? "放在这里就能反超，成为区块领先"
                        : "放在这里就能追平领先的对手"}
                    </title>
                  )}
                  <circle r="10" />
                  {!picked &&
                    (swing ? (
                      <text className="deployment-badge" y="4.5">
                        {swing === "反超" ? "超" : "平"}
                      </text>
                    ) : (
                      <path d="M-4 0H4 M0-4V4" />
                    ))}
                </g>
              );
            })}
        {drag?.moved && (
          <g className="drag-city" pointerEvents="none">
            <ellipse
              cx={drag.x + drag.gripX}
              cy={drag.y + drag.gripY + 3}
              rx="29"
              ry="11"
              fill="#231e18"
              opacity=".3"
            />
            <TablePiece
              kind="city"
              seat={drag.seat}
              x={drag.x + drag.gripX}
              y={drag.y + drag.gripY - 9}
            />
            <text x={drag.x} y={drag.y - 62} textAnchor="middle">
              {drag.target
                ? `停靠 ${drag.target} · 松手移动`
                : "沿虚线选择停靠点"}
            </text>
          </g>
        )}
        {influence.overlay}
        {travel.overlay}
        <RemovalAlerts game={game} quiet={quiet} />
        <ScoreTrack game={game} bounds={bounds} />
      </svg>
      <OripathyMarkerTip game={game} tip={markerTip} />
      {unitSite && (
        <EntityList
          game={game}
          site={unitSite}
          close={() => showUnits(undefined)}
        />
      )}
    </>
  );
}
function EntityList({
  game,
  site,
  close,
}: {
  game: PlayerView;
  site: string;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const units = game.modEntities?.filter((e) => e.site === site);
  return createPortal(
    <dialog
      className="ask"
      ref={ref}
      aria-label={"地点 " + site + " 的实体"}
      style={{ width: "min(440px,92vw)" }}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <h2>{site} · 地图实体</h2>
      <section
        style={{
          maxHeight: "56dvh",
          overflowY: "auto",
          overflowWrap: "anywhere",
        }}
      >
        {!units?.length && <p>当前地点已无实体</p>}
        {units?.map((e) => {
          const owner = game.players.find((p) => p.id === e.owner);
          return (
            <article
              key={e.id}
              style={{
                borderLeft: "4px solid " + (e.color ?? "#65a2b1"),
                paddingLeft: 12,
                marginBottom: 16,
              }}
            >
              <strong>
                {e.icon || "◆"} {e.name} · {e.id}
              </strong>
              <br />
              <small>
                {[
                  entityKinds[e.kind],
                  e.faction,
                  owner?.name ?? "中立",
                  e.module,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              <div>
                {Object.entries(e.stats)
                  .map(([k, v]) => (k === "hp" ? "耐久" : k) + " " + v)
                  .join(" · ")}
              </div>
              {e.profile && <UnitRoutes game={game} unit={e} />}
              {!!e.capacity && (
                <div>
                  货舱 ·{" "}
                  {Object.entries(e.cargo ?? {})
                    .filter(([, v]) => v)
                    .map(([k, v]) => RESOURCE_NAMES[k as Resource] + " " + v)
                    .join("、") || "空"}{" "}
                  / {e.capacity}
                </div>
              )}
            </article>
          );
        })}
      </section>
      <div>
        <button type="button" onClick={close}>
          返回地图
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
