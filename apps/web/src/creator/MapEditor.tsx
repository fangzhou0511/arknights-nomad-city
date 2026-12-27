import { TerrainMoment } from "./TerrainMoment.tsx";
import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ask } from "../components/Ask.tsx";
import { Modal } from "../components/Modal.tsx";
import "./touch-map.css";
import {
  EDGES,
  GROUNDS,
  isGround,
  isNode,
  MAP_LIMITS,
  regionOf,
  shapeOf,
  startsFor,
  TRACK,
  viewOf,
  wayOf,
  BUILT,
  NATURE,
  OWN_PROP,
  type GroundKind,
  type PropKind,
} from "../../../../packages/rules/src/board-map.ts";
import {
  DEFAULT_REGION_POINTS,
  OFFICIAL_NUMBERS,
} from "../../../../packages/rules/src/data.ts";
import { ALL_SEATS } from "../../../../packages/rules/src/scenario.ts";
import { SCENARIO_EXAMPLES } from "../../../../packages/rules/src/mods/examples-scenario.ts";
import type {
  MapDef,
  MapNode,
  MapProp,
  MapRoad,
} from "../../../../packages/rules/src/types.ts";
import { dustOf } from "../board-fog.ts";
import {
  EDGE_NAMES,
  GROUND_NAMES,
  groundPicture,
  landsOf,
  pictureOf,
  useGround,
} from "../board-ground.ts";
import {
  grownProps,
  isOwn,
  isProp,
  PROP_KINDS,
  propName,
  propPicture,
  propSize,
  propSource,
  SHADOW,
  stacked,
  stampOf,
  toneOf,
} from "../board-props.ts";
import {
  boardFade,
  colorOf,
  drawsSites,
  imageBox,
  isPrinted,
  isWider,
  officialMap,
  PLAIN_GROUND,
  printedBoard,
  smoothPath,
} from "../board-layout.ts";
import { MapSites, RedSoil } from "../components/MapSchematic.tsx";
import { assetUrl } from "../resource-media.ts";
import {
  Picture,
  Resources,
  Row,
  Stepper,
  Text,
  Tick,
  useEditing,
} from "./fields.tsx";
import { idsOf } from "./model.ts";
import {
  addNode,
  addRoad,
  bendAt,
  bendsOf,
  changeSite,
  emptyMap,
  isRoad,
  moveSite,
  named,
  nextId,
  plainMap,
  randomGrounds,
  reframe,
  removeSite,
  rescaled,
  setBends,
  setProp,
  SIZES,
  stretch,
  widerMap,
  addProp,
  fitsView,
  isFixed,
  keepGrown,
  moreEvents,
  type Side,
  renameSite,
  setGround,
  siteOf,
  starterMap,
  tierCounts,
  toggleEnd,
  type Tier,
  viewFor,
} from "./map-edit.ts";
import {
  draftSize,
  paintingBrief,
  saveDraft,
  wholeGround,
} from "./map-draft.ts";
import { openPicture, propArt } from "./pictures.ts";

type Tool = "move" | "road" | "prop" | Tier;
const TOOLS: [Tool, string, string][] = [
  [
    "move",
    "选择和移动",
    "拖动资源点、航道盒换位置，按住航道的线拖一下就弯；方向键微调，Delete 删除。",
  ],
  ["green", "＋ 绿色点", "点地图放一个绿色资源点，玩家在这里起步。"],
  ["yellow", "＋ 黄色点", "点地图放一个黄色资源点。"],
  ["red", "＋ 红色点", "点地图放一个红色资源点，红区开放前去不了。"],
  [
    "road",
    "连航道",
    "先后点两个资源点就连上；接着点第三个，同一条航道多连一头。点空白处结束。",
  ],
  [
    "prop",
    "摆元素",
    "右边选一种或导入自己的图，点地图放下；已经放下的可以拖动、改大小、删除。",
  ],
];
/** What the next piece of scenery is. */
type Brush = Pick<MapProp, "kind" | "look" | "image">;
/** One of the points a road is led through on its way from a place. */
type Bend = { road: string; node: string; index: number };
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

/** An author's map as it looks on the table, for reading only. */
export function MapPicture({
  map,
  images,
}: {
  map: MapDef;
  images: Record<string, string>;
}) {
  const view = viewOf(map);
  return (
    <svg
      className="mk-map-picture"
      viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      role="img"
      aria-label={`地图：${map.nodes.length} 个资源点`}
    >
      <Ground map={map} images={images} scale={0.9} />
    </svg>
  );
}
function Ground({
  map,
  images,
  dust = true,
  still = map,
  scale = 2,
}: {
  map: MapDef;
  images: Record<string, string>;
  dust?: boolean;
  /** The map before a place is being dragged; the ground waits for the drop. */
  still?: MapDef;
  scale?: number;
}) {
  const own = useGround(still, scale);
  const src = map.image?.startsWith("/")
    ? assetUrl(map.image)
    : map.image && images[map.image];
  const shroud = dust ? dustOf(map) : null;
  const id = useId().replaceAll(":", "");
  const printed = printedBoard(map.image ?? "");
  const g = printed ? { x: 0, y: 0, size: 1 } : PLAIN_GROUND;
  const view = viewOf(map);
  const seen = viewOf(still);
  const fade = boardFade(still);
  const box = imageBox(map);
  const tone = useMemo(() => toneOf(still), [still]);
  return (
    // What reaches past the map on show is cut off here.
    <svg
      x={view.x}
      y={view.y}
      width={view.w}
      height={view.h}
      viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
    >
      {own ? (
        <image
          href={own}
          x={seen.x}
          y={seen.y}
          width={seen.w}
          height={seen.h}
          preserveAspectRatio="none"
        />
      ) : (
        <svg
          width="1000"
          height="1000"
          viewBox={`${g.x * 1000} ${g.y * 1000} ${g.size * 1000} ${g.size * 1000}`}
        >
          <image
            href={assetUrl("/assets/terrain-margin-v1.webp")}
            width="1000"
            height="1000"
          />
        </svg>
      )}
      <RedSoil map={map} />
      {printed &&
        // Its edge fades where more land joins it, as on the table.
        [
          ["x", 45, fade.left, fade.right, 960],
          ["y", 46, fade.top, fade.bottom, 959],
        ].map(([way, ...stops]) => (
          <Fragment key={way}>
            <linearGradient
              id={`${id}-${way}`}
              gradientUnits="userSpaceOnUse"
              x2={way === "x" ? 1000 : 0}
              y2={way === "x" ? 0 : 1000}
            >
              {stops.map((at, i) => (
                <stop
                  key={i}
                  offset={Number(at) / 1000}
                  stopColor={i % 3 ? "#fff" : "#000"}
                />
              ))}
            </linearGradient>
            <mask
              id={`${id}-fade-${way}`}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width="1000"
              height="1000"
            >
              <rect width="1000" height="1000" fill={`url(#${id}-${way})`} />
            </mask>
          </Fragment>
        ))}
      {printed && (
        // Without the frame, as on the table.
        <mask id={`${id}-board`} style={{ maskType: "alpha" }}>
          <image
            href={assetUrl(`/assets/board-mask-${printed}.svg`)}
            width="1000"
            height="1000"
          />
        </mask>
      )}
      {src && (
        <g mask={printed && `url(#${id}-fade-x)`}>
          <g mask={printed && `url(#${id}-fade-y)`}>
            <image
              href={src}
              x={box.x}
              y={box.y}
              width={box.w}
              height={box.h}
              preserveAspectRatio="xMidYMid slice"
              mask={printed && `url(#${id}-board)`}
            />
          </g>
        </g>
      )}
      {map.props && (
        <g
          pointerEvents="none"
          style={{
            filter: `drop-shadow(${SHADOW.x}px ${SHADOW.y}px ${SHADOW.blur}px #0c09069e)`,
          }}
        >
          {stacked(map.props).map(({ prop, index }) => (
            <PropPicture
              key={index}
              prop={prop}
              images={images}
              tone={tone(prop.x, prop.y)}
            />
          ))}
        </g>
      )}
      {drawsSites(map) && <MapSites map={map} ids />}
      {shroud && (
        <path
          d={shroud.outline}
          fill="#8f2a1f"
          fillOpacity=".38"
          stroke="#ff9d7a"
          strokeOpacity=".5"
          strokeDasharray="6 5"
          pointerEvents="none"
        />
      )}
    </svg>
  );
}

/** Pixels to a unit for scenery in the drawing. */
const DRAWN = 2.5;
/** One piece of scenery in the drawing. */
function PropPicture({
  prop,
  images,
  tone,
}: {
  prop: MapProp;
  images: Record<string, string>;
  tone: readonly number[] | undefined;
}) {
  const size = propSize(prop);
  const look = prop.look ?? 0;
  const src = propSource(prop, (image) => ownPicture(image, images));
  // As the table shows it. In small steps, or a drag would redraw it at
  // every move.
  const [r, g, b] = (tone ?? []).map((v) => Math.round(v / 8) * 8);
  const { turn, flip } = prop;
  const [made, setMade] = useState({ url: "", side: 0 });
  useEffect(() => {
    let left = false;
    pictureOf(src).then(
      (image) => {
        if (left) return;
        const ground = r === undefined ? undefined : ([r, g, b] as const);
        const piece = { ...prop, x: 0, y: 0 };
        const el = stampOf(image, piece, DRAWN, ground);
        setMade({ url: el.toDataURL(), side: el.width / DRAWN });
      },
      () => {},
    );
    return () => {
      left = true;
    };
  }, [src, prop.kind, size, look, turn, flip, r, g, b]);
  if (made.url)
    return (
      <image
        href={made.url}
        x={prop.x - made.side / 2}
        y={prop.y - made.side / 2}
        width={made.side}
        height={made.side}
      />
    );
  return (
    <g
      transform={`translate(${prop.x} ${prop.y}) rotate(${prop.turn ?? 0}) scale(${prop.flip ? -1 : 1} 1)`}
    >
      {isOwn(prop) ? (
        <image
          href={ownPicture(prop.image!, images)}
          x={-size / 2}
          y={-size / 2}
          width={size}
          height={size}
        />
      ) : (
        <svg
          x={-size / 2}
          y={-size / 2}
          width={size}
          height={size}
          viewBox={`${look % 2} ${Math.floor(look / 2)} 1 1`}
        >
          <image
            href={propPicture(prop.kind as PropKind)}
            width="2"
            height="2"
          />
        </svg>
      )}
    </g>
  );
}
const ownPicture = (image: string, images: Record<string, string>) =>
  image.startsWith("/") ? assetUrl(image) : images[image];
/** Pictures brought along as scenery carry this in front of their name. */
const OWN_NAME = "prop";
const ownPictures = (images: Record<string, string>) =>
  Object.keys(images).filter((key) => /^prop(-\d+)?$/.test(key));
const freeName = (images: Record<string, string>) => {
  let n = 1;
  while (images[`${OWN_NAME}-${n}`]) n++;
  return `${OWN_NAME}-${n}`;
};
/** Opens pictures from files; what goes wrong is told by the caller. */
function PickFile({
  children,
  className,
  many,
  onPick,
}: {
  children: ReactNode;
  className?: string;
  many?: boolean;
  onPick: (files: File[]) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => file.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          onPick([...e.dataTransfer.files]);
        }}
      >
        {children}
      </button>
      <input
        hidden
        ref={file}
        type="file"
        accept="image/*"
        multiple={many}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) onPick(files);
        }}
      />
    </>
  );
}
const reason = (e: unknown) => (e instanceof Error ? e.message : "图片打不开");
/** The map in the shape of a picture, with all of that picture below it. */
async function onPicture(
  map: MapDef,
  file: File,
  add: (name: string, data: string) => string,
): Promise<MapDef> {
  const picture = await openPicture(file);
  const own = printedBoard(map.image ?? "") ? plainMap(map) : map;
  // A picture hides the ground, and all that goes with it.
  const { image: _, printed: __, edge: ___, decor: ____, ...plain } = own;
  const next = reframe(plain, viewFor(picture.width, picture.height));
  return { ...next, image: add("map", wholeGround(picture, next)) };
}
/** The four looks of a kind, or one of them, as buttons show them. */
const lookStyle = (kind: PropKind, look: number) => ({
  backgroundImage: `url("${propPicture(kind)}")`,
  backgroundPosition: `${(look % 2) * 100}% ${Math.floor(look / 2) * 100}%`,
});

/** Puts together a scenario's maps by clicking and dragging. */
export function MapEditor({ focus }: { focus?: string }) {
  const { def, set, addPicture, say } = useEditing();
  const maps = def.scenario!.maps ?? [];
  const [, wanted] = /^(\d+)/.exec(focus ?? "") ?? [];
  const [index, setIndex] = useState(Number(wanted ?? 0));
  const at = Math.min(index, maps.length - 1);
  const taken = new Set(maps.flatMap((m) => m.seats));
  const bring = (map: MapDef) => {
    const seats = map.seats.filter((n) => !taken.has(n));
    set("scenario.maps", [...maps, { ...map, seats }]);
    setIndex(maps.length);
  };
  const starts = (
    <div className="mk-map-starts">
      <PickFile
        className="mk-map-own"
        onPick={([file]) =>
          void onPicture(emptyMap(), file, addPicture)
            .then(bring)
            .catch((e) => say(reason(e)))
        }
      >
        <span>
          ＋<small>选一张图，或者拖进来</small>
        </span>
        导入自己的背景图
      </PickFile>
      {(
        [
          ["6 个点的小图", starterMap],
          [
            "示例：孤岛矿区",
            () => structuredClone(SCENARIO_EXAMPLES.island.scenario!.maps![0]),
          ],
          ["照着官方 3 人图改", () => plainMap(officialMap(3))],
          ["照着官方 4 人图改", () => plainMap(officialMap(4))],
          ["官方 3 人图旁边接新地", () => widerMap(3)],
          ["官方 4 人图旁边接新地", () => widerMap(4)],
        ] as const
      ).map(([name, make]) => (
        <button type="button" key={name} onClick={() => bring(make())}>
          <MapPicture map={make()} images={{}} />
          {name}
        </button>
      ))}
    </div>
  );
  if (!maps.length)
    return (
      <div className="mk-map-none">
        <p>
          现在用官方地图。可以导入自己的背景图，在上面放资源点、连航道；也可以选一张现成的开始改。
        </p>
        {starts}
      </div>
    );
  return (
    <MapDesk
      key={at}
      index={at}
      map={maps[at]}
      focus={index === Number(wanted ?? -1) ? focus : undefined}
      tabs={
        <>
          {maps.map((m, i) => (
            <button
              type="button"
              key={i}
              aria-pressed={i === at}
              onClick={() => setIndex(i)}
            >
              {m.name || `地图 ${i + 1}`}
              <small> {m.seats.join("、") || "?"} 人</small>
            </button>
          ))}
          {maps.length < MAP_LIMITS.maps && taken.size < 3 && (
            <details className="mk-map-more">
              <summary>＋ 再加一张</summary>
              {starts}
            </details>
          )}
        </>
      }
      onRemove={() => {
        const rest = maps.filter((_, i) => i !== at);
        set("scenario.maps", rest.length ? rest : undefined);
        setIndex(0);
      }}
    />
  );
}

function MapDesk({
  index,
  map,
  focus,
  tabs,
  onRemove,
}: {
  index: number;
  map: MapDef;
  focus?: string;
  tabs: React.ReactNode;
  onRemove: () => void;
}) {
  const { def, set, base, problems, pack, addPicture, change, say, phone } =
    useEditing();
  const path = `scenario.maps.${index}`;
  const first = () => {
    const found = /^\d+\.(nodes|roads)\.(\d+)/.exec(focus ?? "");
    return found
      ? (map[found[1] as "nodes" | "roads"][Number(found[2])]?.id ?? "")
      : "";
  };
  const [tool, setTool] = useState<Tool>(map.nodes.length ? "move" : "green");
  const [picked, setPicked] = useState(first);
  /** The place or road the next click is joined to. */
  const [from, setFrom] = useState("");
  const [region, setRegion] = useState("A");
  const [dust, setDust] = useState(true);
  const [brush, setBrush] = useState<Brush>({ kind: "crystal", look: 0 });
  /** Every new piece in another look, turned another way. */
  const [mixed, setMixed] = useState(true);
  /** The piece of scenery at hand, by its place in the list. */
  const [prop, setPropAt] = useState(-1);
  const [carry, setCarry] = useState<{
    grip: { x: number; y: number };
    map: MapDef;
    moved: boolean;
  } | null>(null);
  /** The bend of a road at hand, and the one being dragged. */
  const [held, setHeld] = useState<Bend | null>(null);
  const [pull, setPull] = useState<
    | (Bend & {
        fresh: boolean;
        from: { x: number; y: number };
        map: MapDef;
        moved: boolean;
      })
    | null
  >(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{
    id: string;
    grip: { x: number; y: number };
    map: MapDef;
    moved: boolean;
  } | null>(null);
  const [details, showDetails] = useState(false);
  const [scale, zoom] = useState(1);
  const [pan, moveView] = useState<{ x: number; y: number }>();
  const [moving, move] = useState(false);
  const [bend, aimBend] = useState<(Bend & { fresh: boolean }) | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const shown = drag?.map ?? carry?.map ?? pull?.map ?? map;
  const view = viewOf(map);
  const site = siteOf(shown, picked);
  const save = (next: MapDef) => next !== map && set(path, next);
  const here = problems.filter((p) => p.at.startsWith(`${base}.${path}`));
  const troubled = new Set(
    here.flatMap((p) => {
      const found = /^\.(nodes|roads)\.(\d+)/.exec(
        p.at.slice(`${base}.${path}`.length),
      );
      const id =
        found && map[found[1] as "nodes" | "roads"][Number(found[2])]?.id;
      return id ? [id] : [];
    }),
  );
  function spot(e: { clientX: number; clientY: number }) {
    const p = svg.current!.createSVGPoint();
    [p.x, p.y] = [e.clientX, e.clientY];
    const { x, y } = p.matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return { x, y };
  }
  function clearMove() {
    move(false);
    aimBend(null);
  }
  function choose(next: Tool) {
    clearMove();
    setTool(next);
    setPropAt(-1);
    setHeld(null);
    if (next === "prop") setPicked("");
    setFrom("");
    setPointer(null);
  }
  function press(e: PointerEvent, id: string) {
    if (e.button !== 0 || (phone && !e.isPrimary)) return;
    clearMove();
    e.stopPropagation();
    const at = siteOf(map, id)!;
    setPropAt(-1);
    setHeld(null);
    if (tool === "road") {
      const start = siteOf(map, from);
      if (!start || isRoad(at)) {
        setFrom(id);
        setPicked(id);
        return;
      }
      if (start.id === id) return setFrom("");
      if (isRoad(start)) {
        save(toggleEnd(map, from, id));
        setPicked(from);
        return;
      }
      const [next, road] = addRoad(map, from, id);
      save(next);
      setFrom(road);
      setPicked(road);
      return;
    }
    setPicked(id);
    if (tool !== "move") return choose("move");
    if (phone || isFixed(map, id)) return;
    const p = spot(e);
    svg.current!.setPointerCapture(e.pointerId);
    setDrag({
      id,
      grip: { x: at.x - p.x, y: at.y - p.y },
      map,
      moved: false,
    });
  }
  /** Takes hold of a road's line, at a bend or where one is to be. */
  function pressWay(e: PointerEvent, road: string, node: string, at?: number) {
    if ((phone && !e.isPrimary) || e.button !== 0 || tool !== "move") return;
    e.stopPropagation();
    const from = spot(e);
    const way = wayOf(map, siteOf(map, road) as MapRoad, node);
    const { index, fresh } =
      at === undefined ? bendAt(way, from) : { index: at, fresh: false };
    setPropAt(-1);
    setPicked(road);
    setHeld(fresh ? null : { road, node, index });
    if (phone) {
      move(false);
      aimBend({ road, node, index, fresh });
      return;
    }
    setPull({ road, node, index, fresh, from, map, moved: false });
  }
  function dropBend({ road, node, index }: Bend) {
    const bends = bendsOf(map, siteOf(map, road) as MapRoad, node);
    save(
      setBends(
        map,
        road,
        node,
        bends.filter((_, i) => i !== index),
      ),
    );
    setHeld(null);
  }
  /** Pictures dragged in: scenery with that tool, else the ground. */
  async function bringIn(files: File[], at: { x: number; y: number }) {
    if (!files.length) return;
    try {
      if (tool === "prop") {
        let next = map;
        for (const [i, file] of files.entries()) {
          const data = propArt(await openPicture(file), true);
          next = addProp(next, {
            kind: OWN_PROP,
            image: addPicture(OWN_NAME, data),
            x: at.x + i * 30,
            y: at.y,
          });
        }
        save(next);
      } else save(await onPicture(map, files[0], addPicture));
    } catch (e) {
      say(reason(e));
    }
  }
  function pressProp(e: PointerEvent, index: number) {
    if (
      (phone && !e.isPrimary) ||
      e.button !== 0 ||
      (tool !== "prop" && tool !== "move")
    )
      return;
    clearMove();
    e.stopPropagation();
    setPicked("");
    setHeld(null);
    setPropAt(index);
    if (phone) return;
    const [p, at] = [spot(e), map.props![index]];
    svg.current!.setPointerCapture(e.pointerId);
    setCarry({ grip: { x: at.x - p.x, y: at.y - p.y }, map, moved: false });
  }
  function ground(e: PointerEvent) {
    if (e.button !== 0 || (phone && !e.isPrimary)) return;
    svg.current?.focus({ preventScroll: true });
    if (phone) {
      const p = spot(e);
      if (
        p.x < camera.x ||
        p.x > camera.x + camera.w ||
        p.y < camera.y ||
        p.y > camera.y + camera.h
      )
        return;
      if (bend) {
        const road = siteOf(map, bend.road);
        if (road && isRoad(road) && road.nodes.includes(bend.node)) {
          const points = [...bendsOf(map, road, bend.node)];
          points.splice(bend.index, bend.fresh ? 0 : 1, [p.x, p.y]);
          save(setBends(map, bend.road, bend.node, points));
        }
        clearMove();
        setHeld(null);
        return;
      }
      if (moving) {
        if (chosen) save(setProp(map, prop, p));
        else if (site && !isFixed(map, site.id)) {
          const old = center(site);
          save(
            moveSite(map, site.id, {
              x: site.x + p.x - old.x,
              y: site.y + p.y - old.y,
            }),
          );
        }
        clearMove();
        return;
      }
    }
    if (tool === "road") return setFrom("");
    if (tool === "prop") {
      const next = addProp(map, {
        ...brush,
        ...spot(e),
        ...(mixed && !isOwn(brush)
          ? {
              look: Math.floor(Math.random() * 4),
              turn: isBuilt(brush.kind)
                ? Math.floor(Math.random() * 4) * 90
                : Math.floor(Math.random() * 24) * 15,
            }
          : {}),
      });
      save(next);
      if (next !== map) setPropAt(next.props!.length - 1);
      return;
    }
    if (tool === "move") {
      setPropAt(-1);
      setHeld(null);
      return setPicked("");
    }
    const [next, id] = addNode(map, region, tool, spot(e));
    if (!id) return;
    save(next);
    setPicked(id);
  }
  function glide(e: PointerEvent) {
    if (phone) return;
    if (tool === "road" && from) setPointer(spot(e));
    if (carry) {
      const p = spot(e);
      const start = map.props![prop];
      const hold = (n: number, low: number, size: number) =>
        Math.max(low, Math.min(low + size, n));
      const x = hold(p.x + carry.grip.x, view.x, view.w);
      const y = hold(p.y + carry.grip.y, view.y, view.h);
      if (carry.moved || Math.hypot(x - start.x, y - start.y) >= 3)
        setCarry({ ...carry, map: setProp(map, prop, { x, y }), moved: true });
      return;
    }
    if (pull) {
      const { road, node, index, fresh, from } = pull;
      const p = spot(e);
      if (!pull.moved && Math.hypot(p.x - from.x, p.y - from.y) < 3) return;
      // Not before it moves: captured, a double click would miss the bend.
      if (!pull.moved) svg.current!.setPointerCapture(e.pointerId);
      const bends = [...bendsOf(map, siteOf(map, road) as MapRoad, node)];
      bends.splice(index, fresh ? 0 : 1, [p.x, p.y]);
      setPull({
        ...pull,
        map: setBends(map, road, node, bends),
        moved: true,
      });
      return;
    }
    if (!drag) return;
    const p = spot(e);
    const to = { x: p.x + drag.grip.x, y: p.y + drag.grip.y };
    const start = siteOf(map, drag.id)!;
    if (!drag.moved && Math.hypot(to.x - start.x, to.y - start.y) < 3) return;
    setDrag({ ...drag, map: moveSite(map, drag.id, to), moved: true });
  }
  function drop() {
    if (carry?.moved) save(carry.map);
    setCarry(null);
    if (pull?.moved) {
      save(pull.map);
      setHeld({ road: pull.road, node: pull.node, index: pull.index });
    }
    setPull(null);
    if (drag?.moved) save(drag.map);
    setDrag(null);
  }
  function remove(id: string) {
    save(removeSite(map, id));
    setPicked("");
    setFrom("");
  }
  const chosen = map.props?.[prop];
  function turnProp(by: number) {
    save(setProp(map, prop, { turn: ((chosen!.turn ?? 0) + by + 360) % 360 }));
  }
  function copyProp() {
    const next = addProp(map, {
      ...chosen!,
      x: Math.min(view.x + view.w, chosen!.x + 34),
      y: Math.min(view.y + view.h, chosen!.y + 26),
    });
    save(next);
    if (next !== map) setPropAt(next.props!.length - 1);
  }
  function dropProp() {
    save(setProp(map, prop, null));
    setPropAt(-1);
  }
  // One listener for the whole page: the map itself rarely has the focus.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (
      (e.target as HTMLElement).matches?.("input, textarea, select") ||
      document.querySelector("dialog[open]")
    )
      return;
    if (e.key === "Escape") {
      setDrag(null);
      setCarry(null);
      setPull(null);
      if (held) setHeld(null);
      else if (chosen) setPropAt(-1);
      else if (tool !== "move") choose("move");
      else setPicked("");
      return;
    }
    if ((!site && !chosen) || drag || carry || pull) return;
    const far = e.shiftKey ? 10 : 1;
    const step = {
      ArrowLeft: [-far, 0],
      ArrowRight: [far, 0],
      ArrowUp: [0, -far],
      ArrowDown: [0, far],
    }[e.key];
    if (chosen) {
      if (step)
        save(
          setProp(map, prop, { x: chosen.x + step[0], y: chosen.y + step[1] }),
        );
      else if (e.key === "Delete" || e.key === "Backspace") dropProp();
      else if (/^[qe]$/i.test(e.key) && !e.ctrlKey && !e.metaKey)
        turnProp(/q/i.test(e.key) ? -15 : 15);
      else return;
    } else if (!site) return;
    else if (held && /^(Delete|Backspace)$/.test(e.key)) dropBend(held);
    else if (step)
      save(moveSite(map, picked, { x: site.x + step[0], y: site.y + step[1] }));
    else if (e.key === "Delete" || e.key === "Backspace") remove(picked);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const press = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
  useEffect(() => {
    if (phone) {
      clearMove();
      setHeld(null);
    }
  }, [phone, map]);
  const linking = tool === "road" ? siteOf(shown, from) : undefined;
  const center = (s: MapNode | MapRoad) => {
    const f = shapeOf(s).frame;
    return { x: f.x + f.w / 2, y: f.y + f.h / 2 };
  };
  const w = view.w / scale,
    h = view.h / scale;
  const camera = {
    x: Math.max(
      view.x,
      Math.min(view.x + view.w - w, (pan?.x ?? view.x + view.w / 2) - w / 2),
    ),
    y: Math.max(
      view.y,
      Math.min(view.y + view.h - h, (pan?.y ?? view.y + view.h / 2) - h / 2),
    ),
    w,
    h,
  };
  const panBy = (dx: number, dy: number) =>
    moveView({ x: camera.x + w * (0.5 + dx), y: camera.y + h * (0.5 + dy) });
  const detailName = site
    ? site.id + " 属性"
    : chosen || tool === "prop"
      ? "元素设置"
      : "地图设置";
  function done() {
    setPicked("");
    setPropAt(-1);
    clearMove();
    showDetails(false);
  }
  return (
    <div className={phone ? "mk-map mk-touch-map" : "mk-map"}>
      <div className="mk-map-main">
        <div className="mk-seg mk-map-tabs">{tabs}</div>
        <div className="mk-seg" role="group" aria-label="画地图的工具">
          {TOOLS.map(([id, name]) => (
            <button
              type="button"
              key={id}
              data-tool={id}
              aria-pressed={tool === id}
              onClick={() => choose(id)}
            >
              {name}
            </button>
          ))}
          <Tick label="看尘雾" value={dust} onChange={setDust} />
        </div>
        {phone && (
          <div
            className="mk-touch-tools"
            role="group"
            aria-label="地图视图与点选"
          >
            <button
              type="button"
              className="mk-red"
              onClick={() => {
                clearMove();
                showDetails(true);
              }}
            >
              {detailName}
              {here.length ? " · " + here.length + " 处提示" : ""}
            </button>
            {moving || bend ? (
              <button type="button" onClick={clearMove}>
                取消移动
              </button>
            ) : (
              (chosen ||
                (site && !isFixed(map, site.id) && tool !== "road")) && (
                <button type="button" onClick={() => move(true)}>
                  移到…
                </button>
              )
            )}
            {bend && !bend.fresh && (
              <button
                type="button"
                onClick={() => {
                  dropBend(bend);
                  clearMove();
                }}
              >
                删弯点
              </button>
            )}
            <button
              type="button"
              aria-label="放大地图"
              disabled={scale >= 4}
              onClick={() => {
                if (site || chosen) moveView(site ? center(site) : chosen);
                zoom(scale + 1);
              }}
            >
              ＋
            </button>
            <button
              type="button"
              onClick={() => {
                zoom(1);
                moveView(undefined);
              }}
              title="查看全图"
            >
              {scale}× 全图
            </button>
            <button
              type="button"
              aria-label="缩小地图"
              disabled={scale === 1}
              onClick={() => zoom(scale - 1)}
            >
              －
            </button>
            {scale > 1 &&
              (["左", "上", "下", "右"] as const).map((label, i) => (
                <button
                  type="button"
                  key={label}
                  aria-label={"向" + label + "看"}
                  onClick={() =>
                    panBy([-0.4, 0, 0, 0.4][i], [0, -0.4, 0.4, 0][i])
                  }
                >
                  {["←", "↑", "↓", "→"][i]}
                </button>
              ))}
          </div>
        )}
        <p className="mk-map-hint">
          {phone && (moving || bend)
            ? "点空白处放下" + (bend ? "航道弯点" : chosen ? "元素" : "选中项")
            : phone && tool === "move"
              ? "点选位置或元素后点「移到…」，点航道线可调整弯点。"
              : phone && tool === "prop"
                ? "点「元素设置」选图，点空白处放下。"
                : linking
                  ? isRoad(linking)
                    ? `${linking.id} 连着 ${linking.nodes.join("、")}。再点一个资源点加上或拿掉，点空白处结束。`
                    : `从 ${linking.id} 出发，点另一个资源点。`
                  : TOOLS.find(([id]) => id === tool)![2]}
        </p>
        <div className="mk-map-stage">
          <svg
            ref={svg}
            tabIndex={-1}
            className={`tool-${tool}`}
            viewBox={`${camera.x} ${camera.y} ${camera.w} ${camera.h}`}
            role="group"
            aria-label="正在编辑的地图"
            onPointerDown={ground}
            onPointerMove={glide}
            onPointerUp={drop}
            onPointerCancel={() => {
              setDrag(null);
              setCarry(null);
              setPull(null);
            }}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("Files")) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              void bringIn([...e.dataTransfer.files], spot(e));
            }}
          >
            <Ground
              map={shown}
              still={map}
              images={pack.images}
              dust={dust && !drag}
            />
            <path
              d={`M${view.x} ${view.y + view.h - TRACK.bottom}H${view.x + view.w - TRACK.right}V${view.y}H${view.x + view.w}V${view.y + view.h}H${view.x}Z`}
              fill="#192724"
              opacity=".9"
              pointerEvents="none"
            />
            <text
              x={view.x + 12}
              y={view.y + view.h - 8}
              className="mk-map-track"
            >
              右边和下边留给得分轨道
            </text>
            {linking && pointer && (
              <line
                className="mk-map-link"
                x1={center(linking).x}
                y1={center(linking).y}
                x2={pointer.x}
                y2={pointer.y}
              />
            )}
            {shown.roads
              .filter((r) => !isPrinted(shown, r))
              .flatMap((r) =>
                r.nodes.map((node) => (
                  <path
                    key={`${r.id} ${node}`}
                    className={`mk-map-way ${r.id === picked ? "picked" : ""}`}
                    data-way={`${r.id} ${node}`}
                    d={smoothPath(wayOf(shown, r, node))}
                    onPointerDown={(e) => pressWay(e, r.id, node)}
                  />
                )),
              )}
            {shown.props?.map((p, i) => (
              <circle
                key={i}
                className={`mk-map-prop ${i === prop ? "picked" : ""}`}
                data-prop={i}
                role="button"
                aria-label={propName(p.kind)}
                cx={p.x}
                cy={p.y}
                r={propSize(p) * 0.4}
                onPointerDown={(e) => pressProp(e, i)}
              />
            ))}
            {[...shown.roads, ...shown.nodes].map((s) => {
              const f = shapeOf(s).frame;
              const pad = isRoad(s) ? 5 : 0;
              return (
                <rect
                  key={s.id}
                  className={[
                    "mk-map-site",
                    s.id === picked && "picked",
                    isPrinted(shown, s) && "fixed",
                    s.id === from && "from",
                    linking &&
                      isRoad(linking) &&
                      linking.nodes.includes(s.id) &&
                      "joined",
                    troubled.has(s.id) && "bad",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  data-site={s.id}
                  role="button"
                  aria-label={`${isRoad(s) ? "航道" : "资源点"} ${s.id}`}
                  x={f.x - pad}
                  y={f.y - pad}
                  width={f.w + pad * 2}
                  height={f.h + pad * 2}
                  rx="4"
                  onPointerDown={(e) => press(e, s.id)}
                />
              );
            })}
            {tool === "move" &&
              site &&
              isRoad(site) &&
              !isPrinted(shown, site) &&
              site.nodes.flatMap((node) =>
                bendsOf(shown, site, node).map(([x, y], index) => (
                  <circle
                    key={`${node} ${index}`}
                    className={`mk-map-bend ${held?.node === node && held.index === index ? "picked" : ""}`}
                    data-bend={`${node} ${index}`}
                    cx={x}
                    cy={y}
                    r="8"
                    onPointerDown={(e) => pressWay(e, site.id, node, index)}
                    onDoubleClick={
                      phone
                        ? undefined
                        : () => dropBend({ road: site.id, node, index })
                    }
                  >
                    <title>
                      {phone ? "点选后再点新位置" : "拖动改弧度，双击去掉"}
                    </title>
                  </circle>
                )),
              )}
          </svg>
        </div>
      </div>
      <MapPanel
        phone={phone}
        open={details}
        title={detailName}
        close={() => showDetails(false)}
      >
        <aside className="mk-map-side">
          {here.length > 0 && (
            <ul className="mk-map-bad" aria-label="地图要改的地方">
              {here.slice(0, 6).map((p, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => {
                      const found = /\.(nodes|roads)\.(\d+)/.exec(p.at);
                      const list = found && map[found[1] as "nodes" | "roads"];
                      const item = list?.[Number(found![2])];
                      choose("move");
                      setPicked(item?.id ?? "");
                      if (phone && item) {
                        showDetails(false);
                        moveView(center(item));
                      }
                    }}
                  >
                    {p.text}
                  </button>
                </li>
              ))}
              {here.length > 6 && <li>还有 {here.length - 6} 处</li>}
            </ul>
          )}
          {tool === "prop" || chosen ? (
            <PropForm
              map={map}
              brush={chosen ?? brush}
              prop={chosen}
              onPick={(next) => {
                setBrush(next);
                if (!chosen) return;
                save(
                  setProp(map, prop, {
                    image: undefined,
                    look: 0,
                    ...next,
                    // Only one's own can be as large as that.
                    size: isOwn(next)
                      ? chosen.size
                      : Math.min(250, chosen.size ?? 100),
                  }),
                );
              }}
              onForget={(image) => {
                const { [image]: _, ...images } = pack.images;
                const left = JSON.parse(JSON.stringify(pack.cards), (_, v) =>
                  Array.isArray(v)
                    ? v.filter(
                        (p) => !(p?.kind === OWN_PROP && p.image === image),
                      )
                    : v,
                );
                setPropAt(-1);
                setBrush({ kind: "crystal", look: 0 });
                change(
                  { ...pack, images, cards: left },
                  "删元素",
                  "删了一种元素",
                );
              }}
              onChange={(v) => save(setProp(map, prop, v))}
              onRemove={dropProp}
              onCopy={copyProp}
              mixed={mixed}
              onMixed={setMixed}
              onDone={() => {
                choose("move");
                showDetails(false);
              }}
            />
          ) : site && isPrinted(map, site) ? (
            <div className="mk-map-form">
              <h3>
                {isRoad(site) ? "航道" : "资源点"} {site.id}
                <button type="button" onClick={done}>
                  完成
                </button>
              </h3>
              <p>
                这是官方图上印好的，位置和内容都不能改。用「连航道」可以从资源点连到新放的点。
              </p>
            </div>
          ) : site ? (
            <SiteForm
              key={site.id}
              map={map}
              site={site}
              onChange={save}
              onRename={(id) => {
                save(renameSite(map, site.id, id));
                setPicked(id);
                setRegion(regionOf(id));
              }}
              onRemove={() => remove(site.id)}
              onDone={done}
            />
          ) : (
            <MapForm
              path={path}
              map={map}
              region={region}
              onRegion={setRegion}
              points={def.scenario!.rules?.regionPoints}
              onRemove={async () => {
                if (await ask({ title: "删除这张地图？", yes: "删除" }))
                  onRemove();
              }}
            />
          )}
        </aside>
      </MapPanel>
    </div>
  );
}

function MapPanel({
  phone,
  open,
  title,
  children,
  close,
}: {
  phone: boolean;
  open: boolean;
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  if (!phone) return <>{children}</>;
  if (!open) return null;
  return (
    <Modal
      title={title}
      className="dossier-window mk-window mk-touch-settings"
      paged={false}
      onClose={close}
    >
      {children}
    </Modal>
  );
}

/** The regions in use, and the next letter free for a new one. */
function regionChoices(map: MapDef) {
  const used = [
    ...new Set([...map.nodes, ...map.roads].map((v) => regionOf(v.id))),
  ].sort();
  const next = LETTERS.find((v) => v !== "R" && !used.includes(v));
  return { used, next };
}
function SiteForm({
  map,
  site,
  onChange,
  onRename,
  onRemove,
  onDone,
}: {
  map: MapDef;
  site: MapNode | MapRoad;
  onChange: (map: MapDef) => void;
  onRename: (id: string) => void;
  onRemove: () => void;
  onDone: () => void;
}) {
  const road = !isNode(site);
  const { used, next } = regionChoices(map);
  const own = regionOf(site.id);
  const number = Number(site.id.slice(2));
  const change = (v: Parameters<typeof changeSite>[2]) =>
    onChange(changeSite(map, site.id, v));
  return (
    <div className="mk-map-form">
      <h3>
        {road ? "航道" : "资源点"} {site.id}
        <button type="button" onClick={onDone}>
          完成
        </button>
      </h3>
      <TerrainMoment key={site.id} map={map} site={site} />
      <Row label="属于哪个区块">
        <span className="mk-seg">
          {[
            ...used,
            ...(next ? [next] : []),
            ...(used.includes("R") ? [] : ["R"]),
          ]
            .sort()
            .map((r) => (
              <button
                type="button"
                key={r}
                aria-pressed={r === own}
                aria-label={`${r} 区${used.includes(r) ? "" : "（新）"}`}
                onClick={() => r !== own && onRename(nextId(map, r, road))}
              >
                <i style={{ background: colorOf(map, r) }} />
                {r}
                {!used.includes(r) && "＋"}
              </button>
            ))}
        </span>
      </Row>
      <Row label="编号" hint="在区块里排第几，不能和别的重复">
        <Stepper
          label="编号"
          min={1}
          max={99}
          value={number}
          onChange={(n) => {
            // Steps over the numbers others have.
            const way = n < number ? -1 : 1;
            for (let i = n; i > 0 && i < 100; i += way)
              if (!siteOf(map, named(own, i, road)))
                return onRename(named(own, i, road));
          }}
        />
      </Row>
      <Row label="影响力位" hint={road ? undefined : "官方资源点都是 2 个"}>
        <Stepper
          label="影响力位"
          min={1}
          max={MAP_LIMITS.slots}
          value={site.slots}
          onChange={(slots) => change({ slots })}
        />
      </Row>
      {isNode(site) ? (
        <>
          <Row label="颜色">
            <span className="mk-seg">
              {(
                [
                  ["green", "绿 · 起步"],
                  ["yellow", "黄"],
                  ["red", "红区"],
                ] as const
              ).map(([tier, name]) => (
                <button
                  type="button"
                  key={tier}
                  aria-pressed={site.tier === tier}
                  onClick={() =>
                    change({
                      tier,
                      ...(tier === "green" ? {} : { start: undefined }),
                    })
                  }
                >
                  {name}
                </button>
              ))}
            </span>
          </Row>
          {site.tier === "green" && (
            <>
              <Row label="在这里起步额外获得">
                <Resources
                  fixed
                  label="起步获得"
                  names={[]}
                  value={site.start?.gain}
                  onChange={(v) => {
                    const gain = Object.keys(v as object).length
                      ? (v as MapNode["start"] & object)
                      : undefined;
                    const start = {
                      ...(site.start?.closed
                        ? { closed: site.start.closed }
                        : {}),
                      ...(gain ? { gain: gain as never } : {}),
                    };
                    change({
                      start: Object.keys(start).length ? start : undefined,
                    });
                  }}
                />
              </Row>
              <Row label="哪些局不能从这里起步">
                <span className="mk-map-ticks">
                  {map.seats.map((n) => (
                    <Tick
                      key={n}
                      label={`${n} 人局`}
                      value={site.start?.closed?.includes(n)}
                      onChange={(v) => {
                        const closed = (site.start?.closed ?? [])
                          .filter((x) => x !== n)
                          .concat(v ? [n] : [])
                          .sort();
                        const start = {
                          ...(site.start?.gain
                            ? { gain: site.start.gain }
                            : {}),
                          ...(closed.length ? { closed } : {}),
                        };
                        change({
                          start: Object.keys(start).length ? start : undefined,
                        });
                      }}
                    />
                  ))}
                </span>
              </Row>
            </>
          )}
          <Row label="连着的航道">
            <p>
              {map.roads
                .filter((r) => r.nodes.includes(site.id))
                .map((r) => r.id)
                .join("、") || "还没有，用「连航道」连上"}
            </p>
          </Row>
        </>
      ) : (
        <Row
          label="连着的资源点"
          hint={
            site.nodes.length > 2
              ? "点 × 拿掉一头"
              : "至少连两头。用「连航道」先点这条航道，再点资源点，可以多连几头"
          }
        >
          <span className="mk-seg">
            {site.nodes.map((id) => (
              <button
                type="button"
                key={id}
                disabled={site.nodes.length <= 2}
                aria-label={`${site.id} 不再连 ${id}`}
                onClick={() => onChange(toggleEnd(map, site.id, id))}
              >
                {id}
                {site.nodes.length > 2 && " ×"}
              </button>
            ))}
          </span>
        </Row>
      )}
      {!isNode(site) && (
        <Row
          label="航道怎么走"
          hint="在地图上按住线拖动，拖哪里弯哪里；圆点是拐点，拖它改弧度，双击去掉"
        >
          <ul className="mk-map-ways">
            {site.nodes.map((id) => {
              const own = site.paths?.[id];
              const bends = bendsOf(map, site, id).length;
              return (
                <li key={id}>
                  <b>{id}</b>
                  <small>
                    {!own ? "自动" : bends ? `${bends} 个拐点` : "直线"}
                  </small>
                  <button
                    type="button"
                    aria-label={`通往 ${id} 的航道拉直`}
                    disabled={!bends}
                    onClick={() => onChange(setBends(map, site.id, id, []))}
                  >
                    拉直
                  </button>
                  <button
                    type="button"
                    aria-label={`通往 ${id} 的航道恢复自动`}
                    disabled={!own}
                    onClick={() => onChange(setBends(map, site.id, id, null))}
                  >
                    自动
                  </button>
                </li>
              );
            })}
          </ul>
        </Row>
      )}
      <button type="button" className="mk-del" onClick={onRemove}>
        删除 {site.id}
      </button>
    </div>
  );
}

function MapForm({
  path,
  map,
  region,
  onRegion,
  points,
  onRemove,
}: {
  path: string;
  map: MapDef;
  region: string;
  onRegion: (region: string) => void;
  points: Record<string, number> | undefined;
  onRemove: () => void;
}) {
  const { def, set, pack } = useEditing();
  const { used, next } = regionChoices(map);
  const elsewhere = new Set(
    def.scenario!.maps!.filter((m) => m !== map).flatMap((m) => m.seats),
  );
  const put = (change: Partial<MapDef>) => {
    const made = { ...map, ...change };
    for (const key of Object.keys(change) as (keyof MapDef)[])
      if (made[key] === undefined) delete made[key];
    set(path, made);
  };
  const dress = (id: string, change: { name?: string; color?: string }) => {
    const made = { ...map.regions?.[id], ...change };
    if (!made.name) delete made.name;
    const regions = { ...map.regions, [id]: made };
    if (!Object.keys(made).length) delete regions[id];
    put({ regions: Object.keys(regions).length ? regions : undefined });
  };
  return (
    <div className="mk-map-form">
      <h3>整张地图</h3>
      <p className="mk-need">
        {tierCounts(map, def.scenario!.events).map((v) => (
          <span key={v.tier} className={v.cards < v.places ? "mk-bad" : ""}>
            {v.name} {v.places} 个（事件 {v.cards} 张）{" "}
          </span>
        ))}
        {tierCounts(map, def.scenario!.events).some(
          (v) => v.cards < v.places,
        ) && (
          <button
            type="button"
            className="mk-more-events"
            title="把官方事件再抄几张放进来，之后可以在「内容」里改"
            onClick={() =>
              set(
                "scenario.events",
                moreEvents(map, def.scenario!.events, idsOf(pack)),
              )
            }
          >
            补上缺的事件
          </button>
        )}
      </p>
      <Row label="名字">
        <Text
          label="地图名字"
          max={16}
          value={map.name}
          onChange={(v) => put({ name: v || undefined })}
        />
      </Row>
      <Row label="几个人玩" path={`${path}.seats`}>
        <span className="mk-map-ticks">
          {ALL_SEATS.map((n) =>
            elsewhere.has(n) ? (
              <small key={n}>{n} 人局在另一张地图</small>
            ) : (
              <Tick
                key={n}
                label={`${n} 人（起步点 ${startsFor(map, n).length}）`}
                value={map.seats.includes(n)}
                onChange={(v) =>
                  put({
                    seats: map.seats
                      .filter((x) => x !== n)
                      .concat(v ? [n] : [])
                      .sort(),
                  })
                }
              />
            ),
          )}
        </span>
      </Row>
      <BackgroundForm path={path} map={map} put={put} />
      <div className="mk-field">
        <span className="mk-label">区块</span>
        <ul className="mk-map-regions">
          {used.map((r) => {
            const usual =
              OFFICIAL_NUMBERS.regionPoints[r] ?? DEFAULT_REGION_POINTS;
            return (
              <li key={r}>
                <input
                  type="color"
                  aria-label={`${r} 区颜色`}
                  value={colorOf(map, r)}
                  onChange={(e) => dress(r, { color: e.target.value })}
                />
                <b>{r}</b>
                <input
                  aria-label={`${r} 区名字`}
                  maxLength={8}
                  placeholder={`${r} 区`}
                  value={map.regions?.[r]?.name ?? ""}
                  onChange={(e) => dress(r, { name: e.target.value })}
                />
                <Stepper
                  label={`${r} 区分数`}
                  max={20}
                  value={points?.[r] ?? usual}
                  onChange={(n) => {
                    const { [r]: _, ...rest } = points ?? {};
                    const all = n === usual ? rest : { ...rest, [r]: n };
                    const { regionPoints: __, ...rules } =
                      def.scenario!.rules ?? {};
                    set(
                      "scenario.rules",
                      Object.keys(all).length
                        ? { ...rules, regionPoints: all }
                        : rules,
                    );
                  }}
                />
                分
              </li>
            );
          })}
        </ul>
      </div>
      <SizeForm path={path} map={map} put={put} />
      <GroundForm map={map} put={put} />
      <DecorForm map={map} put={put} onMap={(next) => set(path, next)} />
      <Row label="新放的资源点归">
        <span className="mk-seg">
          {[...used.filter((r) => r !== "R"), ...(next ? [next] : [])].map(
            (r) => (
              <button
                type="button"
                key={r}
                aria-pressed={r === region}
                onClick={() => onRegion(r)}
              >
                <i style={{ background: colorOf(map, r) }} />
                {r} 区{!used.includes(r) && "＋"}
              </button>
            ),
          )}
        </span>
      </Row>
      <DraftForm map={map} />
      <button type="button" className="mk-del" onClick={onRemove}>
        删除这张地图
      </button>
    </div>
  );
}
/** The picture the whole map lies on, from the author's own files. */
function BackgroundForm({
  path,
  map,
  put,
}: {
  path: string;
  map: MapDef;
  put: (change: Partial<MapDef>) => void;
}) {
  const { set, addPicture, say } = useEditing();
  const printed = !!printedBoard(map.image ?? "");
  const own = map.image && !printed;
  return (
    <Row
      label="地图背景"
      hint={
        own
          ? undefined
          : "整张图都会用上，地图跟着图片的长宽走。图片也可以直接拖到左边的地图上"
      }
    >
      {printed && (
        <p>
          下面是官方图，印好的资源点和航道固定不动，新放的由程序画上去。换成自己的背景后都可以拖动。
        </p>
      )}
      <span className="mk-seg">
        <PickFile
          onPick={([file]) =>
            void onPicture(map, file, addPicture)
              .then((next) => set(path, next))
              .catch((e) => say(reason(e)))
          }
        >
          {own ? "换一张背景图" : "导入背景图"}
        </PickFile>
        {printed && (
          <button
            type="button"
            onClick={async () => {
              if (
                await ask({
                  title: "去掉官方图？",
                  text: "所有资源点都会改由程序画，可以随便拖动。",
                  yes: "去掉官方图",
                })
              )
                set(path, plainMap(map));
            }}
          >
            去掉官方图，全部自己改
          </button>
        )}
      </span>
      {own && (
        <>
          <Picture
            optional
            label="现在的背景"
            name="map"
            shape="map"
            size={draftSize(map)}
            value={map.image}
            onChange={(v) =>
              put({ image: v, ...(v ? {} : { printed: undefined }) })
            }
          />
          <Tick
            label="图上已经画好资源点和航道，不用再画"
            value={map.printed}
            onChange={(v) => put({ printed: v || undefined })}
          />
        </>
      )}
    </Row>
  );
}
/** How large the map is, and what it is cut out to. */
function SizeForm({
  path,
  map,
  put,
}: {
  path: string;
  map: MapDef;
  put: (change: Partial<MapDef>) => void;
}) {
  const view = viewOf(map);
  const same = (v: typeof view) =>
    v.x === view.x && v.y === view.y && v.w === view.w && v.h === view.h;
  const side = (at: Side, name: string) => (
    <span className={`mk-side-${at}`} role="group" aria-label={`${name}边`}>
      {([-50, 50] as const).map((by) => (
        <button
          type="button"
          key={by}
          aria-label={`${name}边${by > 0 ? "加长" : "缩短"}`}
          title={`${name}边${by > 0 ? "加长" : "缩短"}`}
          onClick={() => put(stretch(map, at, by))}
        >
          {by > 0 ? "＋" : "−"}
        </button>
      ))}
    </span>
  );
  if (map.image && !printedBoard(map.image) && isWider(map))
    return (
      <Row
        label="资源点多大"
        hint="背景图不变，资源点和航道跟着变大变小，还留在图上原来的地方"
        path={`${path}.view`}
      >
        <span className="mk-seg" role="group" aria-label="资源点多大">
          {(
            [
              ["小一点", 1.1],
              ["大一点", 0.9],
            ] as const
          ).map(([name, by]) => {
            const next = rescaled(map, by);
            return (
              <button
                type="button"
                key={name}
                disabled={next === map}
                onClick={() => put(next)}
              >
                {name}
              </button>
            );
          })}
        </span>
      </Row>
    );
  return (
    <>
      <Row label="地图大小" path={`${path}.view`}>
        <span className="mk-seg">
          {SIZES.map(([name, v]) => (
            <button
              type="button"
              key={name}
              aria-pressed={same(v)}
              disabled={!fitsView(map, v)}
              title={fitsView(map, v) ? undefined : "有资源点放不下"}
              onClick={() => put({ view: { ...v } })}
            >
              {name}
            </button>
          ))}
        </span>
        <div className="mk-sides">
          {side("top", "上")}
          {side("left", "左")}
          <b style={{ aspectRatio: `${view.w} / ${view.h}` }}>
            {view.w} × {view.h}
          </b>
          {side("right", "右")}
          {side("bottom", "下")}
        </div>
      </Row>
      {(!map.image || printedBoard(map.image)) && (
        <Row label="边缘形状">
          <span className="mk-seg" role="group" aria-label="边缘形状">
            {[undefined, ...EDGES].map((id) => (
              <button
                type="button"
                key={id ?? "none"}
                data-edge={id ?? "none"}
                aria-pressed={map.edge === id}
                onClick={() => put({ edge: id })}
              >
                {id ? EDGE_NAMES[id] : "直边"}
              </button>
            ))}
          </span>
        </Row>
      )}
    </>
  );
}
/** How much stands on the ground by itself, and a way to put more there. */
function DecorForm({
  map,
  put,
  onMap,
}: {
  map: MapDef;
  put: (change: Partial<MapDef>) => void;
  onMap: (map: MapDef) => void;
}) {
  const grown = grownProps(map).length;
  const own = map.props?.length ?? 0;
  return (
    <Row
      label="地形元素"
      hint="建筑用上面的「摆元素」自己放。自动摆的只铺石头、树、源石这些，会避开资源点和航道；要它摆别的，在下面勾选"
    >
      {(!map.image || printedBoard(map.image)) && (
        <span className="mk-seg" role="group" aria-label="自动摆多少">
          {["不自动摆", "少", "中", "多"].map((name, n) => (
            <button
              type="button"
              key={name}
              data-decor={n}
              aria-pressed={(map.decor ?? 0) === n}
              onClick={() => put({ decor: n || undefined })}
            >
              {name}
            </button>
          ))}
        </span>
      )}
      {!!map.decor && (
        <details className="mk-grows">
          <summary>
            自动摆哪些：
            {map.grows
              ? map.grows
                  .filter(isProp)
                  .map((k) => PROP_KINDS[k].name)
                  .join("、")
              : "按地面自己选"}
          </summary>
          <span className="mk-looks mk-kinds">
            {[...NATURE, ...BUILT].map((k) => (
              <button
                type="button"
                key={k}
                data-grow={k}
                aria-pressed={!!map.grows?.includes(k)}
                onClick={() => {
                  const now = map.grows ?? [];
                  const next = now.includes(k)
                    ? now.filter((v) => v !== k)
                    : [...now, k];
                  put({ grows: next.length ? next : undefined });
                }}
              >
                <i style={lookStyle(k, 0)} />
                {PROP_KINDS[k].name}
              </button>
            ))}
          </span>
        </details>
      )}
      <span className="mk-seg">
        {!!map.decor && (
          <button
            type="button"
            onClick={() => put({ scatter: ((map.scatter ?? 0) + 1) % 1000 })}
          >
            换一批
          </button>
        )}
        {grown > 0 && (
          <button type="button" onClick={() => onMap(keepGrown(map))}>
            把自动摆的 {grown} 个变成能改的
          </button>
        )}
        {own > 0 && (
          <button type="button" onClick={() => put({ props: undefined })}>
            清掉自己摆的 {own} 个
          </button>
        )}
      </span>
    </Row>
  );
}
const GROUPS: [string, readonly PropKind[]][] = [
  ["工业建筑", BUILT],
  ["自然", NATURE],
];
const isBuilt = (kind: string) => (BUILT as readonly string[]).includes(kind);
/** The scenery to put down next, or the piece at hand. */
function PropForm({
  map,
  brush,
  prop,
  onPick,
  onForget,
  onChange,
  onRemove,
  onCopy,
  mixed,
  onMixed,
  onDone,
}: {
  map: MapDef;
  brush: Brush;
  prop: MapProp | undefined;
  onPick: (brush: Brush) => void;
  onForget: (image: string) => void;
  onChange: (change: Partial<MapProp>) => void;
  onRemove: () => void;
  onCopy: () => void;
  mixed: boolean;
  onMixed: (on: boolean) => void;
  onDone: () => void;
}) {
  const { pack, change, addPicture, say } = useEditing();
  const [cut, setCut] = useState(true);
  const full = (map.props?.length ?? 0) >= MAP_LIMITS.props;
  const { look = 0 } = brush;
  const kind = isProp(brush.kind) ? brush.kind : undefined;
  const own = ownPictures(pack.images);
  async function bring(files: File[]) {
    try {
      const images = { ...pack.images };
      let last = "";
      for (const file of files) {
        const data = propArt(await openPicture(file), cut);
        last =
          Object.keys(images).find((key) => images[key] === data) ??
          freeName(images);
        images[last] = data;
      }
      change(
        { ...pack, images },
        "导入元素",
        files.length > 1 ? `导入了 ${files.length} 个元素` : "导入了一个元素",
      );
      if (!prop) onPick({ kind: OWN_PROP, image: last });
    } catch (e) {
      say(reason(e));
    }
  }
  return (
    <div className="mk-map-form mk-prop-form">
      <h3>
        {prop ? propName(brush.kind) : "摆元素"}
        <button type="button" onClick={onDone}>
          完成
        </button>
      </h3>
      <p className={full ? "mk-bad" : undefined}>
        {full
          ? `已经摆了 ${MAP_LIMITS.props} 个，满了`
          : prop
            ? "拖动换位置，Q、E 键转方向，Delete 删除。点空白处再放一个。"
            : "选一种，点地图放下。自己画的图也可以导入。"}
      </p>
      {prop && (
        <Row label="大小">
          <span className="mk-prop-size">
            <input
              type="range"
              aria-label="元素大小"
              min={40}
              max={isOwn(prop) ? 1000 : 250}
              step={10}
              value={prop.size ?? 100}
              onChange={(e) => onChange({ size: Number(e.target.value) })}
            />
            {prop.size ?? 100}%
          </span>
          <span className="mk-label">角度</span>
          <span className="mk-prop-size">
            <input
              type="range"
              aria-label="元素角度"
              min={0}
              max={345}
              step={15}
              value={prop.turn ?? 0}
              onChange={(e) => onChange({ turn: Number(e.target.value) })}
            />
            {prop.turn ?? 0}°
          </span>
          <span className="mk-seg">
            <button type="button" disabled={full} onClick={onCopy}>
              再来一个
            </button>
            <button
              type="button"
              aria-pressed={!!prop.flip}
              onClick={() => onChange({ flip: !prop.flip })}
            >
              左右翻转
            </button>
            <button type="button" className="mk-del" onClick={onRemove}>
              删除
            </button>
          </span>
        </Row>
      )}
      <Row
        label="自己的元素"
        hint="透明底的 PNG 最好；从正上方看、光从左上角照下来的图，和官方元素最搭"
      >
        <span className="mk-looks mk-own-looks">
          {own.map((image, i) => (
            <span key={image}>
              <button
                type="button"
                data-own={image}
                aria-label={`自己的元素 ${i + 1}`}
                aria-pressed={brush.image === image}
                onClick={() => onPick({ kind: OWN_PROP, image })}
              >
                <img src={pack.images[image]} alt="" draggable={false} />
              </button>
              <button
                type="button"
                className="mk-x"
                aria-label={`删除自己的元素 ${i + 1}`}
                onClick={async () => {
                  const used = JSON.stringify(pack.cards).split(
                    `"image":"${image}"`,
                  ).length;
                  if (
                    used === 1 ||
                    (await ask({
                      title: "删除这个元素？",
                      text: `地图上摆了 ${used - 1} 个，会一起删掉。`,
                      yes: "删除",
                    }))
                  )
                    onForget(image);
                }}
              >
                ×
              </button>
            </span>
          ))}
          <PickFile many className="mk-own-add" onPick={(f) => void bring(f)}>
            ＋ 导入
          </PickFile>
        </span>
        <Tick
          label="导入时去掉纯色的底"
          value={cut}
          onChange={(v) => setCut(!!v)}
        />
      </Row>
      {kind && (
        <Row label="样子">
          {!prop && (
            <Tick
              label="每次随机换样子和角度"
              value={mixed}
              onChange={(v) => onMixed(!!v)}
            />
          )}
          <span className="mk-looks">
            {[0, 1, 2, 3].map((n) => (
              <button
                type="button"
                key={n}
                aria-label={`${PROP_KINDS[kind].name} ${n + 1}`}
                aria-pressed={n === look && (!!prop || !mixed)}
                onClick={() => {
                  onMixed(false);
                  onPick({ kind, look: n });
                }}
              >
                <i style={lookStyle(kind, n)} />
              </button>
            ))}
          </span>
        </Row>
      )}
      {GROUPS.map(([name, kinds]) => (
        <Row key={name} label={name}>
          <span className="mk-looks mk-kinds">
            {kinds.map((k) => (
              <button
                type="button"
                key={k}
                data-kind={k}
                aria-pressed={k === kind}
                onClick={() => onPick({ kind: k, look: k === kind ? look : 0 })}
              >
                <i style={lookStyle(k, 0)} />
                {PROP_KINDS[k].name}
              </button>
            ))}
          </span>
        </Row>
      ))}
    </div>
  );
}
/** Picks the ground of every region, and what lies around them all. */
function GroundForm({
  map,
  put,
}: {
  map: MapDef;
  put: (change: Partial<MapDef>) => void;
}) {
  const [at, setAt] = useState("all");
  const lands = landsOf(map);
  const printed = !!printedBoard(map.image ?? "");
  const target =
    at === "all" || at === "around" || lands.includes(at) ? at : "all";
  const groundOf = (id: string) => {
    const kind = id === "around" ? map.around : map.regions?.[id]?.ground;
    return isGround(kind) ? kind : undefined;
  };
  const painted = !!map.around || lands.some(groundOf);
  /** A region nobody chose for keeps the ground of the printed boards. */
  const shown = (id: string) =>
    groundOf(id) ?? (painted && id !== "around" ? "wild" : undefined);
  const same = new Set(lands.map(shown)).size === 1;
  const now = target !== "all" ? shown(target) : same && shown(lands[0]);
  const choose = (kind: GroundKind | undefined) =>
    put(setGround(map, target, kind));
  const swatch = (kind: GroundKind | undefined) =>
    kind ? { backgroundImage: `url("${groundPicture(kind)}")` } : undefined;
  if (map.image && !printed)
    return (
      <Row label="地面">
        <p className="mk-ground-none">
          下面放了底图，地面被它盖住了。去掉底图就能给每个区块选地面。
        </p>
      </Row>
    );
  return (
    <div className="mk-field mk-ground">
      <span className="mk-label">地面</span>
      {printed && (
        <p>
          官方图上的地面不变，往外接的地自动用官方荒地。
          {!lands.length && "放了新的资源点后，可以给它的区块换别的地面。"}
        </p>
      )}
      <span className="mk-seg" role="group" aria-label="改哪里的地面">
        {[
          ["all", "全部"],
          ...lands.map((r) => [r, `${r} 区`]),
          ["around", "四周"],
        ].map(([id, name]) => (
          <button
            type="button"
            key={id}
            data-ground-of={id}
            aria-pressed={target === id}
            onClick={() => setAt(id)}
          >
            {id !== "all" && <i style={swatch(shown(id))} />}
            {name}
          </button>
        ))}
      </span>
      <div className="mk-grounds" role="group" aria-label="选地面">
        {(target === "all" || target === "around") && (
          <button
            type="button"
            aria-pressed={target === "all" ? !painted : now === undefined}
            onClick={() => choose(undefined)}
          >
            <i
              style={
                target === "all"
                  ? {
                      backgroundImage: `url("${assetUrl("/assets/terrain-margin-v1.webp")}")`,
                    }
                  : undefined
              }
            />
            {target === "all" ? "原来的" : "没有"}
          </button>
        )}
        {GROUNDS.map((kind) => (
          <button
            type="button"
            key={kind}
            data-ground={kind}
            aria-pressed={now === kind}
            onClick={() => choose(kind)}
          >
            <i style={swatch(kind)} />
            {GROUND_NAMES[kind]}
          </button>
        ))}
      </div>
      <span className="mk-seg">
        <button type="button" onClick={() => put(randomGrounds(map))}>
          随便配一套
        </button>
        <button
          type="button"
          disabled={!painted}
          onClick={() => put({ grain: ((map.grain ?? 0) + 1) % 1000 })}
        >
          换一种边界
        </button>
      </span>
    </div>
  );
}
/** Hands the map out as a picture to paint over, and tells an AI how. */
function DraftForm({ map }: { map: MapDef }) {
  const { pack } = useEditing();
  const [note, setNote] = useState("");
  const give = async (places: boolean) => {
    setNote("正在画……");
    try {
      setNote(await saveDraft(map, pack.images, places));
    } catch {
      setNote("没存成，再点一次试试");
    }
  };
  return (
    <details className="mk-map-draft">
      <summary>想自己画底图？先导出底稿</summary>
      <p>
        底稿是整张地图，画完直接选作上面的「底图」，位置自动对齐。资源点和航道由程序画在上面，底图里不用画。
      </p>
      <span className="mk-seg">
        <button type="button" onClick={() => void give(true)}>
          带点位的底稿
        </button>
        <button type="button" onClick={() => void give(false)}>
          只要地面
        </button>
        <button
          type="button"
          onClick={() =>
            navigator.clipboard.writeText(paintingBrief(map)).then(
              () => setNote("说明已复制，连同带点位的底稿一起发给画图的 AI"),
              () => setNote("浏览器不让复制"),
            )
          }
        >
          复制给 AI 的说明
        </button>
      </span>
      {note && <p role="status">{note}</p>}
    </details>
  );
}
