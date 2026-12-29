import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { assetUrl } from "../resource-media.ts";
import { highResolutionArt } from "../art.ts";
import { FACILITIES, ROLES } from "../../../../packages/rules/src/data.ts";

/** Where a role card stops opening its picture; as in useCardPreview.ts. */
const READ_TO = 64;
const roles = ROLES.filter((role) => !role.operative).slice(0, 3);
const plant = FACILITIES[0];

function Finger({ className }: { className: string }) {
  return <i className={`demo-finger ${className}`} aria-hidden="true" />;
}
const GESTURES: [string, string, string][] = [
  ["tap", "点", "选中 · 打开"],
  ["swipe", "左右滑", "换人 · 换牌 · 换企业"],
  ["drag", "按住拖", "建设 · 移动城市"],
  ["pinch", "双指捏", "放大地图和大图"],
  ["double", "双击空白", "放大 / 还原地图"],
  ["down", "往下拉", "收手牌 · 关大图"],
];
function Gestures() {
  return (
    <ul className="demo-gestures">
      {GESTURES.map(([kind, name, use]) => (
        <li key={kind}>
          <span className={`demo-pad is-${kind}`} aria-hidden="true">
            <Finger className="one" />
            {kind === "pinch" && <Finger className="two" />}
          </span>
          <b>{name}</b>
          <small>{use}</small>
        </li>
      ))}
    </ul>
  );
}

function CardZones() {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState(false);
  const [big, setBig] = useState(false);
  const role = roles[at];
  return (
    <div className="demo-cards" data-swipe-still>
      <div className={`demo-card ${picked ? "is-picked" : ""}`}>
        <img src={assetUrl(highResolutionArt(role.image))} alt={role.name} />
        <button
          type="button"
          className="zone is-picture"
          style={{ height: `${READ_TO}%` }}
          onClick={() => setBig(true)}
        >
          点这里：看大图
        </button>
        <button
          type="button"
          className="zone is-choice"
          style={{ height: `${100 - READ_TO}%` }}
          aria-pressed={picked}
          onClick={() => setPicked(!picked)}
        >
          {picked ? "✓ 已选中" : "点这里：选中"}
        </button>
      </div>
      <p role="status">
        {big
          ? "看完点一下大图关掉。"
          : picked
            ? "选中了，再点一次取消。正式对局里还要点「确认盖放」。"
            : "上面 2/3 看大图，下面 1/3 选中。"}
      </p>
      {big && (
        <button
          type="button"
          className="demo-big"
          aria-label="关闭大图"
          onClick={() => setBig(false)}
        >
          <img src={assetUrl(highResolutionArt(role.image))} alt="" />
          <span
            onClick={(event) => {
              event.stopPropagation();
              setAt((at + 1) % roles.length);
              setPicked(false);
            }}
          >
            下一张 ›
          </span>
        </button>
      )}
    </div>
  );
}

/** Follows a finger from where it is put down; `drop` names what lies there. */
function useDrag(drop: (target: string) => void) {
  const [at, setAt] = useState<{ x: number; y: number; over: string } | null>(
    null,
  );
  const from = useRef({ x: 0, y: 0 });
  // Only the places themselves: what is being dragged may still lie in one.
  const over = (e: PointerEvent) =>
    document
      .elementsFromPoint(e.clientX, e.clientY)
      .find((el): el is HTMLElement => el.matches("[data-demo-drop]"))?.dataset
      .demoDrop ?? "";
  return {
    at,
    bind: {
      onPointerDown: (e: PointerEvent) => {
        from.current = { x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        setAt({ x: 0, y: 0, over: "" });
      },
      onPointerMove: (e: PointerEvent) =>
        at &&
        setAt({
          x: e.clientX - from.current.x,
          y: e.clientY - from.current.y,
          over: over(e),
        }),
      onPointerUp: (e: PointerEvent) => {
        if (at) drop(over(e));
        setAt(null);
      },
      onPointerCancel: () => setAt(null),
    },
  };
}

const SPOTS: Record<string, [number, number]> = {
  start: [16, 72],
  near: [50, 34],
  far: [84, 70],
};
function MapDrag() {
  const [city, setCity] = useState("start");
  const [said, setSaid] = useState("按住红色城市，拖到亮着的那一点。");
  const { at, bind } = useDrag((to) => {
    if (!to || to === city) return setSaid("没拖到地方，城市回到原处。");
    if (
      (city === "start" && to === "far") ||
      (city === "far" && to === "start")
    )
      return setSaid("不相邻，要先到中间那一点。");
    setCity(to);
    setSaid("到了！正式对局会付 3 源石。");
  });
  return (
    <div className="demo-map" data-swipe-still>
      <div className="demo-board">
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d="M16 72 50 34 84 70" />
        </svg>
        {Object.entries(SPOTS).map(([id, [x, y]]) => {
          const open = id !== city && (city === "near" || id === "near");
          return (
            <span
              key={id}
              data-demo-drop={id}
              className={`demo-spot ${open ? "is-open" : ""} ${at?.over === id && id !== city ? (open ? "is-over" : "is-no") : ""}`}
              style={{ left: `${x}%`, top: `${y}%` }}
            />
          );
        })}
        <img
          {...bind}
          className="demo-city"
          src={assetUrl("/assets/city-model-0.svg")}
          alt="你的城市"
          draggable={false}
          style={{
            left: `${SPOTS[city][0]}%`,
            top: `${SPOTS[city][1]}%`,
            transform: `translate(calc(-50% + ${at?.x ?? 0}px), calc(-72% + ${at?.y ?? 0}px))`,
          }}
        />
      </div>
      <p role="status">{said}</p>
    </div>
  );
}

function BuildDrag() {
  const [cell, setCell] = useState("");
  const { at, bind } = useDrag((to) => to && to !== "4" && setCell(to));
  const card = (
    <img
      {...bind}
      className="demo-build-card"
      src={assetUrl(plant.image)}
      alt={plant.name}
      draggable={false}
      style={{
        transform: at ? `translate(${at.x}px, ${at.y}px)` : undefined,
      }}
    />
  );
  return (
    <div className="demo-build" data-swipe-still>
      <div className="demo-supply">
        {cell ? <span>已拿走</span> : card}
        <small>{plant.name}</small>
      </div>
      <span className="demo-arrow" aria-hidden="true">
        →
      </span>
      <div className="demo-cells">
        {Array.from({ length: 6 }, (_, i) => String(i)).map((id) => (
          <div
            key={id}
            data-demo-drop={id}
            className={`${at?.over === id && id !== "4" ? "is-over" : ""} ${id === "4" ? "is-core" : ""}`}
          >
            {id === "4" ? "核心" : cell === id ? card : "+"}
          </div>
        ))}
      </div>
      <p role="status">
        {cell
          ? "放好了。按住它，可以再拖到别的格。"
          : "按住左边的牌，拖到右边的格子里。"}
      </p>
    </div>
  );
}

const PAGES = [0, 1, 2, 3];
function SwipePages() {
  const [page, setPage] = useState(0);
  const [by, setBy] = useState(0);
  const start = useRef<number | null>(null);
  const end = () => {
    if (start.current === null) return;
    start.current = null;
    if (Math.abs(by) > 36)
      setPage(
        Math.max(0, Math.min(PAGES.length - 1, page + (by < 0 ? 1 : -1))),
      );
    setBy(0);
  };
  return (
    <div className="demo-swipe" data-swipe-still>
      <div
        className="demo-window"
        onPointerDown={(e) => {
          start.current = e.clientX;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) =>
          start.current !== null && setBy(e.clientX - start.current)
        }
        onPointerUp={end}
        onPointerCancel={end}
      >
        <div className="demo-tabs" aria-hidden="true">
          {PAGES.map((i) => (
            <i key={i} data-on={i === page || undefined} />
          ))}
        </div>
        <div
          className={`demo-strip ${by ? "" : "is-settling"}`}
          style={{ transform: `translateX(calc(${-page * 100}% + ${by}px))` }}
        >
          {PAGES.map((i) => (
            <figure key={i}>
              <img
                src={assetUrl(`/assets/entrepreneur-${i}.webp`)}
                alt=""
                draggable={false}
              />
              <figcaption>
                第 {i + 1} 位玩家
                <small>他的城市、资源和档案</small>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
      <p role="status">
        {page === 0 && !by
          ? "在上面左右滑，换一位玩家。"
          : `第 ${page + 1} / 4 位`}
      </p>
    </div>
  );
}

function StartSteps() {
  return (
    <div className="demo-start">
      {["人机数量", "人机难度"].map((name, row) => (
        <div key={name}>
          <small>{name}</small>
          {(row ? ["简单", "普通", "困难"] : ["1 个", "2 个", "3 个"]).map(
            (text, i) => (
              <span key={text} data-on={i === 1 || undefined}>
                {text}
              </span>
            ),
          )}
        </div>
      ))}
      <b>直接开局 →</b>
      <p>选人数 → 选难度 → 开局</p>
    </div>
  );
}

/** The demonstrations made for a finger; the rest stay with HelpCenter. */
export const PHONE_DEMOS: Record<string, () => ReactNode> = {
  START: StartSteps,
  GESTURES: Gestures,
  CARDS: CardZones,
  MAP: MapDrag,
  BUILD: BuildDrag,
  WINDOWS: SwipePages,
};
