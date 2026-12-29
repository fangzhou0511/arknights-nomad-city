/** Dressing a card: its template, illustration, colours and printed words. */
import { studioPulse } from "./StudioFeedback.tsx";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type {
  FacePlace,
  FaceStyle,
} from "../../../../packages/rules/src/mods/compile.ts";
import { originals } from "../../../../packages/rules/src/mods/originals.ts";
import { ask } from "../components/Ask.tsx";
import { LayoutButton } from "./face/LayoutEditor.tsx";
import { Modal } from "../components/Modal.tsx";
import { assetUrl } from "../resource-media.ts";
import { addressOf, needs, sideOf, sidesOf, type Side } from "./face/card.ts";
import {
  LAYOUT,
  lookOf,
  type Look,
  ownFigure,
  ownTint,
  paint,
  TINTS,
  type FaceKind,
  dilemmaWords,
} from "./face/draw.ts";
import { drawIcon, ICONS } from "./face/icons.ts";
import {
  builtIn,
  canvas,
  FIGURES,
  mix,
  prepare,
  prepareKit,
  VIEWS,
  type Fit,
  type Spot,
} from "./face/kit.ts";
import {
  Framing,
  FramingSize,
  kept,
  type Framed,
  type Rect,
} from "./Framing.tsx";
import { withSigns } from "./face/rich.ts";
import { CardText } from "./CardText.tsx";
import { refreshFace } from "./follow-words.ts";
import { RichText } from "./RichText.tsx";
import { DilemmaLook, holdAt, pulled, type Places } from "./DilemmaLook.tsx";
import { ImportWindow } from "./ImportWindow.tsx";
import {
  officialFaces,
  printedLike,
  printedSide,
  templatesOf,
} from "./templates.ts";
import {
  Cutter,
  type Cut,
  Picture,
  Row,
  Text,
  Tick,
  useEditing,
} from "./fields.tsx";
import { at, put as change, renamed } from "./model.ts";
import { cutAgain, openPicture, wholeArt, type Shape } from "./pictures.ts";
import { saveFile } from "./save-file.ts";

/** Frame of a whole face, and of the illustration a template asks for. */
const FRAMES: Record<FaceKind, [whole: Shape, art: Shape]> = {
  role: ["card", "figure"],
  facility: ["tile", "scene"],
  pattern: ["wide", "scene"],
  company: ["board", "logo"],
  expert: ["card", "figure"],
  dilemma: ["card", "square"],
  award: ["card", "figure"],
  event: ["wide", "scene"],
};
/** An official card of the same kind, to hold the own one against. */
const SAMPLES: Record<FaceKind, string> = {
  role: "/assets/role-1231-hd.webp",
  facility: "/assets/cards-166/10.webp",
  pattern: "/assets/cards-165/2.webp",
  company: "/assets/cards-625/6-hd.webp",
  expert: "/assets/oripathy/1397.webp",
  dilemma: "/assets/oripathy/1346.webp",
  award: "/assets/oripathy/1184.webp",
  event: "/assets/cards-154/0.webp",
};
/** Scans whose illustration the templates know how to cut out. */
const LENDS =
  /^\/assets\/(role-|operatives\/|oripathy\/|cards-166\/|cards-625\/)/;

/** How wide a card is on the table, where it can be measured. */
const ON_TABLE: Partial<Record<FaceKind, [px: number, where: string]>> = {
  role: [200, "手牌"],
  facility: [140, "供应区"],
};
/** Ready colours of a plain figure, besides that of the card. */
const INKS = [
  ["#b9b8b5", "灰"],
  ["#f3ede2", "白"],
  ["#1d1b1a", "黑"],
  ["#a98351", "铜"],
] as const;

const same = (a: Side, path: string, half?: string) =>
  a.path === path && (a.half ?? "a") === (half ?? "a");

/** One side, drawn anew whenever something about it changes. */
export function Drawn({
  side,
  scale = 1,
  onLook,
  onFit,
  onPlace,
  apart = false,
}: {
  /** Takes new places for head, story and paper of a dilemma. */
  onPlace?: (place: FacePlace) => void;
  /** Head and story are moved one by one. */
  apart?: boolean;
  side: Side;
  scale?: number;
  /** Told what drawing the card has shown about it. */
  onLook?: (look: Look | undefined) => void;
  /** Takes a new place for the illustration, dragged there. */
  onFit?: (fit: Fit) => void;
}) {
  const el = useRef<HTMLCanvasElement>(null);
  const look = useRef<Look | undefined>(undefined);
  const drag = useRef<{ x: number; y: number; fit: Fit; to?: Fit } | null>(
    null,
  );
  const frame = useRef(0);
  const [w, h, own] = LAYOUT[side.kind];
  const key = JSON.stringify(side.painting);
  const first = useRef(true);
  useEffect(() => {
    let here = true;
    const timer = setTimeout(
      () => {
        first.current = false;
        void prepare(needs(side)).then(() => {
          const to = el.current;
          if (!here || !to) return;
          const from = paint(side.painting, own * scale);
          to.width = from.width;
          to.height = from.height;
          to.getContext("2d")!.drawImage(from, 0, 0);
          to.dataset.ready = "true";
          look.current = lookOf(from);
          onLook?.(look.current);
        });
      },
      first.current ? 0 : 160,
    );
    return () => {
      here = false;
      clearTimeout(timer);
    };
  }, [key, scale]);
  const pull = useRef<{
    x: number;
    y: number;
    what: "head" | "story" | "paper";
    places: Places;
    to?: FacePlace;
  } | null>(null);
  /** Coarse, but as fast as the hand. */
  function follow(fit?: Fit, place?: FacePlace) {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const to = el.current;
      if (!to) return;
      const { painting } = side;
      const from = paint(
        (place
          ? { ...painting, place }
          : {
              ...painting,
              style: { ...painting.style, fit },
            }) as typeof painting,
        own * scale * 0.5,
      );
      to.getContext("2d")!.drawImage(from, 0, 0, to.width, to.height);
      look.current = lookOf(from);
    });
  }
  const spotOf = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const seen = e.currentTarget.getBoundingClientRect();
    const k = Math.min(seen.width / w, seen.height / h);
    return [
      (e.clientX - seen.left - (seen.width - w * k) / 2) / k,
      (e.clientY - seen.top - (seen.height - h * k) / 2) / k,
      k,
    ] as const;
  };
  const place =
    side.painting.kind === "dilemma" ? (side.painting.place ?? {}) : {};
  const mover = onPlace && {
    onPointerDown: (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const places = look.current?.places;
      if (!places || e.button) return;
      const [x, y] = spotOf(e);
      const what = holdAt(places, x, y);
      if (!what) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      pull.current = { x, y, what, places };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const [x, y, k] = spotOf(e);
      const from = pull.current;
      if (!from) {
        const what = look.current?.places && holdAt(look.current.places, x, y);
        e.currentTarget.style.cursor = !what
          ? "default"
          : what === "paper"
            ? "ns-resize"
            : "move";
        return;
      }
      const by: [number, number] = [x - from.x, y - from.y];
      if (!from.to && Math.hypot(...by) * k < 4) return;
      from.to = pulled(from.places, place, from.what, by, apart);
      follow(undefined, from.to);
    },
    onPointerUp: () => {
      const to = pull.current?.to;
      pull.current = null;
      if (to) onPlace(to);
    },
    onPointerCancel: () => {
      if (pull.current?.to) follow(undefined, place);
      pull.current = null;
    },
  };
  const hand = onFit && {
    onPointerDown: (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const spot = look.current?.spot;
      if (!spot || e.button) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const fit = { ...side.painting.style.fit, x: spot.x, y: spot.y };
      drag.current = { x: e.clientX, y: e.clientY, fit };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const from = drag.current;
      const spot = look.current?.spot;
      if (!from || !spot) return;
      const seen = e.currentTarget.getBoundingClientRect();
      const k = Math.min(seen.width / w, seen.height / h);
      const [dx, dy] = [(e.clientX - from.x) / k, (e.clientY - from.y) / k];
      if (!from.to && Math.hypot(dx, dy) * k < 4) return;
      const [, , bw, bh] = spot.box;
      const share = (n: number) =>
        Math.round(Math.max(-spot.far, Math.min(spot.far, n)) * 1000) / 1000;
      from.to = {
        ...from.fit,
        x: share(from.fit.x! + dx / bw),
        y: share(from.fit.y! + dy / bh),
      };
      follow(from.to);
    },
    onPointerUp: () => {
      const to = drag.current?.to;
      drag.current = null;
      if (to) onFit(to);
    },
    onPointerCancel: () => {
      if (drag.current?.to) follow(drag.current.fit);
      drag.current = null;
    },
  };
  return (
    <canvas
      ref={el}
      {...hand}
      {...mover}
      className={onFit ? "mk-movable" : onPlace ? "mk-placed" : undefined}
      role="img"
      aria-label={`${side.label}的牌面`}
      width={w * own * scale}
      height={h * own * scale}
      style={{ aspectRatio: `${w} / ${h}` }}
    />
  );
}
/** The side as players get it, drawn or the author's own picture. */
function Shown({
  side,
  ...more
}: Omit<Parameters<typeof Drawn>[0], "side"> & { side: Side }) {
  const { pack } = useEditing();
  return side.whole ? (
    <img src={addressOf(pack.images, side.whole)} alt={side.label} />
  ) : (
    <Drawn side={side} {...more} />
  );
}
/** Leaves out what is as it would be anyway. */
const plainFit = ({ x, y, zoom, flip }: Fit): Fit | undefined => {
  const out: Fit = {
    ...(x ? { x } : {}),
    ...(y ? { y } : {}),
    ...(zoom && zoom !== 1 ? { zoom } : {}),
    ...(flip ? { flip } : {}),
  };
  return Object.keys(out).length ? out : undefined;
};
export const useSides = () => {
  const { pack, def } = useEditing();
  return useMemo(() => sidesOf(pack, def), [pack, def]);
};

/** In the form: how the card looks, and the way to change it. */
export function FaceCard({
  path,
  half,
  children,
}: {
  path: string;
  half?: "a" | "b";
  /** More to do with this side, beside the button for its looks. */
  children?: ReactNode;
}) {
  const { openFace } = useEditing();
  const side = useSides().find((s) => same(s, path, half));
  if (!side) return null;
  return (
    <div className="mk-picture mk-facecard" data-path={side.image}>
      <button
        type="button"
        aria-label={`编辑牌面：${side.label}`}
        style={{
          aspectRatio: `${LAYOUT[side.kind][0]} / ${LAYOUT[side.kind][1]}`,
        }}
        onClick={() => openFace(path, half)}
      >
        <Shown side={side} scale={0.3} />
      </button>
      <span>
        <b>{half ? `${half.toUpperCase()} 面牌面` : "牌面"}</b>
        <small>
          {!side.whole
            ? "按模板画，改了设定会跟着变"
            : side.whole.startsWith("/")
              ? "用官方的整张牌面"
              : "用你上传的整张图"}
        </small>
        <button
          type="button"
          className="mk-red"
          onClick={() => openFace(path, half)}
        >
          编辑牌面
        </button>
        {children}
      </span>
    </div>
  );
}
/** One side, small, inside a button that says what it is. */
export function Thumb({
  path,
  half,
  scale,
}: {
  path: string;
  half?: "a" | "b";
  scale: number;
}) {
  const side = useSides().find((s) => same(s, path, half));
  return side ? <Shown side={side} scale={scale} /> : null;
}
/** One side beside its effect, and the way to change its looks. */
export function FacePicture({
  path,
  half,
}: {
  path: string;
  half?: "a" | "b";
}) {
  const { openFace, pack, def, base, change: apply, say } = useEditing();
  const [importing, setImporting] = useState(false);
  const side = useSides().find((s) => same(s, path, half));
  if (!side) return null;
  const fresh = refreshFace(def, path, half);
  async function refresh() {
    if (!fresh) return;
    if (JSON.stringify(fresh.def) === JSON.stringify(def))
      return say("牌面已经是最新的");
    if (
      fresh.laid &&
      !(await ask({
        title: "换回自动写的牌面文字？",
        text: "这一面现在印的是你自己排版的文字，刷新后会按技能重新写。",
        yes: "刷新",
      }))
    )
      return;
    const kept = fresh.kept.length;
    apply(
      change(pack, base, fresh.def),
      "刷新牌面",
      kept
        ? `牌面已刷新；有 ${kept} 个技能太复杂，保留了原来的写法`
        : "牌面已按技能刷新",
    );
  }
  return (
    <div className="mk-pane-face" data-path={side.image}>
      <button
        type="button"
        title="点开看大图、改牌面"
        aria-label={`看牌面：${side.label}`}
        onClick={() => openFace(path, half)}
      >
        <Shown side={side} scale={0.6} />
      </button>
      <div className="mk-pane-tools">
        {!["event", "award"].includes(side.kind) && (
          <button
            type="button"
            title="用一张官方牌的技能和文字，外观不变"
            onClick={() => setImporting(true)}
          >
            导入牌面
          </button>
        )}
        <button
          type="button"
          className="mk-red"
          onClick={() => openFace(path, half)}
        >
          编辑牌面
        </button>
        {fresh && (
          <button
            type="button"
            title="按现在的技能和效果重新写牌面文字"
            onClick={() => void refresh()}
          >
            刷新牌面
          </button>
        )}
      </div>
      {importing && (
        <ImportWindow
          kind={side.kind}
          path={path}
          half={half}
          onClose={() => setImporting(false)}
        />
      )}
      {fresh?.laid && (
        <small>牌面印的是你自己排版的文字，改技能不会自动更新它。</small>
      )}
    </div>
  );
}
/** Beside the form: every side of the card, each a way into the studio. */
export function FaceList({ path }: { path?: string }) {
  const { openFace } = useEditing();
  const all = useSides();
  const sides = path ? all.filter((s) => s.path === path) : all;
  return sides.map((s) => (
    <figure key={`${s.path}${s.half ?? ""}`}>
      <button
        type="button"
        title="点开看大图、改牌面"
        aria-label={`看牌面：${s.label}`}
        onClick={() => openFace(s.path, s.half)}
      >
        <Shown side={s} scale={sides.length > 4 ? 0.45 : 0.75} />
      </button>
      {sides.length > 1 && <figcaption>{s.label}</figcaption>}
    </figure>
  ));
}

/** The large view with everything about the face next to it. */
export function FaceWindow({
  start,
  onClose,
}: {
  start: { path: string; half?: "a" | "b" };
  onClose: () => void;
}) {
  const { pack, def, set, say } = useEditing();
  const sides = useSides();
  const [open, setOpen] = useState(start);
  const [beside, setBeside] = useState(false);
  const [small, setSmall] = useState(false);
  const [apart, setApart] = useState(false);
  const [against, setAgainst] = useState("");
  const [look, setLook] = useState<Look | undefined>();
  const index = Math.max(
    0,
    sides.findIndex((s) => same(s, open.path, open.half)),
  );
  const side = sides[index];
  if (!side) return null;
  const table = ON_TABLE[side.kind];
  const real = small && !!table;
  const go = (n: number) => {
    setLook(undefined);
    const next = sides[(index + n + sides.length) % sides.length];
    if (side !== next) studioPulse("flip");
    setOpen({ path: next.path, half: next.half });
  };
  const own =
    def.replaces && side.kind === def.kind
      ? originals()[def.kind as "role"]?.find((v) => v.id === def.replaces)
          ?.image
      : printedLike(def, side);
  const faces = officialFaces(side.kind);
  // The one chosen, as long as it is a card of this kind.
  const shown = faces.some((g) => g.list.some((v) => v.src === against))
    ? against
    : (own ??
      (side.half
        ? printedSide(
            templatesOf("entrepreneur").find((t) => t.id === "martin")!,
            sideOf(side.path, side.half),
          )
        : SAMPLES[side.kind]));
  async function download() {
    const { painting } = side;
    let from: HTMLCanvasElement;
    if (side.whole) {
      const image = new Image();
      image.src = addressOf(pack.images, side.whole)!;
      await image.decode();
      const [el, g] = canvas(image.naturalWidth, image.naturalHeight);
      g.drawImage(image, 0, 0);
      from = el;
    } else {
      await prepare(needs(side));
      from = paint(painting, 1);
    }
    const blob = await new Promise<Blob | null>((done) => from.toBlob(done));
    if (!blob) return;
    say(
      saveFile(
        `${side.label.replace(/[\\/:*?"<>|\s]+/g, "-")}.png`,
        new Uint8Array(await blob.arrayBuffer()),
        "image/png",
      ),
    );
  }
  /** The template instead of a whole picture, which may serve it. */
  function redraw() {
    const owner = at(def, side.path);
    const art = side.whole!;
    const lends =
      side.kind !== "dilemma" &&
      side.kind !== "pattern" &&
      (!art.startsWith("/") || LENDS.test(art));
    const next = {
      ...owner,
      image: "",
      ...(lends && !owner.face?.art ? { face: { ...owner.face, art } } : {}),
    };
    if (side.half) delete next.back;
    if (["event", "award"].includes(side.kind)) delete next.image;
    set(side.path, next);
  }
  return (
    <Modal
      title={`牌面 · ${side.label}`}
      className="dossier-window mk-window mk-studio"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-studio-body">
        <div
          className={`mk-stage k-${side.kind} ${real ? "real" : ""}`}
          style={{ "--real": `${table?.[0]}px` } as CSSProperties}
        >
          <div className="mk-stage-view">
            {beside && (
              <figure>
                <img src={assetUrl(shown)} alt="官方牌" />
                {faces.length ? (
                  <select
                    aria-label="和哪张官方牌对照"
                    value={shown}
                    onChange={(e) => setAgainst(e.target.value)}
                  >
                    {!faces.some((g) =>
                      g.list.some((v) => v.src === shown),
                    ) && <option value={shown}>官方牌</option>}
                    {faces.map((g) => (
                      <optgroup key={g.group} label={g.group}>
                        {g.list.map((v) => (
                          <option key={v.src} value={v.src}>
                            {faces.length > 1
                              ? `${g.group.split("·")[0]} · ${v.name}`
                              : v.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                ) : (
                  <figcaption>官方牌</figcaption>
                )}
              </figure>
            )}
            <figure>
              <Shown
                key={side.path + side.half}
                side={side}
                onLook={setLook}
                onFit={
                  side.painting.style.layout ||
                  side.kind === "dilemma" ||
                  side.kind === "pattern"
                    ? undefined
                    : (fit) => set(`${side.path}.face.fit`, plainFit(fit))
                }
                apart={apart}
                onPlace={
                  !side.painting.style.layout && side.half
                    ? (place) =>
                        set(
                          `${side.path}.face.place.${side.half!.toUpperCase()}`,
                          place,
                        )
                    : undefined
                }
              />
              {beside && <figcaption>你的牌</figcaption>}
            </figure>
          </div>
          {!side.whole && !!look?.tight.length && (
            <p className="mk-tight" role="status">
              {look.tight.slice(0, 3).map((v, i) => (
                <span key={i}>{tightWords(v)}</span>
              ))}
            </p>
          )}
          <div className="mk-stage-bar">
            {sides.length > 1 && (
              <>
                <button
                  type="button"
                  data-sound="none"
                  aria-label="上一张牌面"
                  onClick={() => go(-1)}
                >
                  ‹
                </button>
                <select
                  aria-label="看哪张牌面"
                  value={index}
                  onChange={(e) => go(Number(e.target.value) - index)}
                >
                  {sides.map((s, i) => (
                    <option key={i} value={i}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-sound="none"
                  aria-label="下一张牌面"
                  onClick={() => go(1)}
                >
                  ›
                </button>
              </>
            )}
            <button
              type="button"
              aria-pressed={beside}
              onClick={() => setBeside(!beside)}
            >
              和官方牌对照
            </button>
            {table && (
              <button
                type="button"
                aria-pressed={small}
                title={`${table[1]}里大约这么大`}
                onClick={() => setSmall(!small)}
              >
                游戏里的大小
              </button>
            )}
            <button type="button" onClick={() => void download()}>
              存成图片
            </button>
          </div>
        </div>
        <div className="mk-studio-side" key={side.path + side.half}>
          {side.whole ? (
            <div className="mk-form">
              <p className="mk-need">
                {side.whole.startsWith("/")
                  ? "现在用的是官方的整张牌面，名字、数值和文字改了也不会变。"
                  : "现在用的是你上传的整张图，名字、数值和文字改了也不会变。"}
              </p>
              <button type="button" className="mk-red wide" onClick={redraw}>
                改用模板画
              </button>
              <Whole side={side} />
            </div>
          ) : (
            <Controls
              side={side}
              look={look}
              apart={apart}
              onApart={setApart}
            />
          )}
        </div>
      </div>
    </Modal>
  );
}
function Whole({ side }: { side: Side }) {
  const { set } = useEditing();
  const gone = side.half === "b" || ["event", "award"].includes(side.kind);
  return (
    <Picture
      label="整张牌面"
      name={side.key}
      shape={FRAMES[side.kind][0]}
      value={side.whole}
      onChange={(v) => set(side.image, v || (gone ? undefined : ""))}
    />
  );
}

export const tightWords = ({ words, cut }: Look["tight"][number]) =>
  cut
    ? `「${words}…」放不下，后面的印不出来，请写短一点`
    : `「${words}…」字缩得很小，在游戏里会看不清`;

function Controls({
  side,
  look,
  apart,
  onApart,
}: {
  side: Side;
  look?: Look;
  apart: boolean;
  onApart: (v: boolean) => void;
}) {
  const [sharing, setSharing] = useState(false);
  const { pack, def, set } = useEditing();
  const { kind, path } = side;
  const owner = at(def, path);
  const style: FaceStyle = owner.face ?? {};
  const put = (key: string, v: unknown) =>
    set(`${path}.face.${key}`, v === "" ? undefined : v);
  const S = side.half?.toUpperCase();
  const field = (
    label: string,
    key: string,
    most: number,
    more: { long?: boolean; hint?: string; at?: string } = {},
  ) => {
    const spot = `${more.at ?? `${path}.face`}.${key}`;
    return (
      <Row label={label} hint={more.hint} path={spot} wide={more.long}>
        <Text
          label={label}
          long={more.long}
          max={most}
          value={at(def, spot)}
          onChange={(v) =>
            set(spot, v === "" && !more.at?.endsWith(path) ? undefined : v)
          }
        />
      </Row>
    );
  };
  const tints = TINTS[kind];
  const shared = def.expert?.face?.tint;
  const now =
    style.tint ??
    (kind === "dilemma" ? shared : undefined) ??
    ownTint(side.painting);
  /** A dilemma is printed with labels and rules between its skills. */
  const printedWords = (from?: string) => {
    const words = String((from && at(def, from)) ?? "");
    const p = side.painting;
    return p.kind === "dilemma"
      ? dilemmaWords({ ...p, text: words, raw: false })
      : words;
  };
  /** The small print, once there is any. */
  const layout = (label: string, key: "sub" | "story") =>
    (style[key] || style.print?.[key] !== undefined) && (
      <Row label="" wide>
        <Wording
          label={label}
          own={
            key === "sub" && kind === "expert" && !style.plain
              ? withSigns(style.sub ?? "")
              : (style[key] ?? "")
          }
          plain
          tint={now}
          value={style.print?.[key]}
          onChange={(v) => put(`print.${key}`, v)}
        />
      </Row>
    );
  /** A rule text of the card itself, and another wording for the face. */
  const words = (
    label: string,
    print: string,
    most: number,
    from?: string,
    own?: string,
  ) => (
    <Row key={print} label={label} path={from} wide>
      {from && <CardText path={from} label={label} max={most} />}
      <Wording
        label={label}
        own={own ?? printedWords(from)}
        plain={!!style.plain}
        tint={now}
        value={style.print?.[print]}
        onChange={(v) => put(`print.${print}`, v)}
      />
    </Row>
  );
  const story =
    kind === "dilemma" ? (
      <Row
        label="头像旁的故事"
        hint="印在头像旁边的框里，没有效果，可以不写"
        path={`${path}.face.print.story${S}`}
        wide
      >
        <RichText
          label="头像旁的故事"
          tint={now}
          value={style.print?.[`story${S}`] ?? ""}
          onChange={(v) => put(`print.story${S}`, v || undefined)}
        />
      </Row>
    ) : (
      <>
        {field(kind === "event" ? "事件经过" : "小故事", "story", 200, {
          long: true,
          hint: "没有效果的描述，可以不写",
        })}
        {layout("小故事", "story")}
      </>
    );
  const levels = side.painting.kind === "company" ? side.painting.levels : [];
  const options = side.painting.kind === "event" ? side.painting.options : [];
  return (
    <div className="mk-form">
      <LayoutButton side={side} />
      {kind !== "dilemma" ? (
        <Row label="名字" path={`${path}.name`}>
          <Text
            label="牌面上的名字"
            max={24}
            value={owner.name}
            onChange={(v) =>
              owner.name === def.name && kind !== "event" && kind !== "award"
                ? set("", renamed(def, v))
                : set(`${path}.name`, v)
            }
          />
        </Row>
      ) : (
        field("抉择的名字", `print.title${S}`, 12)
      )}
      <Row label="颜色" path={`${path}.face.tint`} wide>
        <div className="mk-tints" role="group" aria-label="牌面颜色">
          {tints.map(([color, name]) => (
            <button
              type="button"
              key={color}
              title={name}
              aria-label={name}
              aria-pressed={now === color}
              style={{ background: color }}
              onClick={() =>
                put(
                  "tint",
                  color ===
                    (kind === "dilemma" && shared
                      ? shared
                      : ownTint(side.painting))
                    ? undefined
                    : color,
                )
              }
            />
          ))}
          <label title="自己调颜色">
            <input
              type="color"
              aria-label="自己调颜色"
              value={now}
              onChange={(e) => put("tint", e.target.value.toLowerCase())}
            />
            自己调
          </label>
        </div>
      </Row>
      <Art side={side} style={style} tint={now} look={look} />
      {kind === "dilemma" && (
        <>
          <DilemmaLook
            side={side}
            look={look}
            apart={apart}
            onApart={onApart}
          />
          {story}
          {/* With a button, the stamp is a setting of that skill. */}
          {!def.expert?.actions?.some(
            (a) =>
              a.uses === Number(path.split(".")[2]) * 2 + 1 &&
              (!a.side || a.side === S),
          ) && (
            <Row label="" wide>
              <Tick
                label="印上「未使用 / 已使用」标记"
                value={!!owner.marked?.includes(S)}
                onChange={(v) => {
                  const next = ["A", "B"].filter((x) =>
                    x === S ? v : owner.marked?.includes(x),
                  );
                  set(`${path}.marked`, next.length ? next : undefined);
                }}
              />
            </Row>
          )}
        </>
      )}
      {["role", "expert"].includes(kind) &&
        field(kind === "role" ? "名字旁的小字" : "一句话能力", "sub", 60, {
          long: true,
          hint:
            kind === "role"
              ? "例如 黑钢国际的特派干员，可以分两行"
              : "印在中间的色带上",
        })}
      {["role", "expert"].includes(kind) &&
        layout(kind === "role" ? "小字" : "一句话能力", "sub")}
      {kind === "role" && (
        <>
          {[0, 1].map((n) => (
            <Row
              key={n}
              label={n ? "计谋的名字" : "策略的名字"}
              path={`${path}.skills.${n}`}
            >
              <Text
                label={n ? "计谋的名字" : "策略的名字"}
                max={10}
                placeholder="可以不写"
                value={owner.skills?.[n]}
                onChange={(v) => {
                  const next = [...(owner.skills ?? ["", ""])];
                  next[n] = v;
                  set(
                    `${path}.skills`,
                    next.some((x) => x.trim()) ? next : undefined,
                  );
                }}
              />
            </Row>
          ))}
          {words("策略文字", "strategy", 300, `${path}.strategyText`)}
          {words("计谋文字", "tactic", 300, `${path}.tacticText`)}
        </>
      )}
      {kind === "facility" && words("牌面文字", "text", 600, `${path}.text`)}
      {kind === "pattern" &&
        words("牌面文字", "text", 300, `${path}.description`)}
      {kind === "award" && words("效果文字", "text", 600, `${path}.text`)}
      {kind === "expert" && words("能力文字", "text", 200, "note")}
      {kind === "dilemma" &&
        words("抉择文字", side.half!, 600, `${path}.${side.half}`)}
      {kind === "company" && (
        <>
          <Row
            label="各级说明"
            hint="一行一级：「1 级：……」是企业特效，「2 级升级奖励：……」是奖励"
            path={`${path}.text`}
            wide
          >
            <CardText path={`${path}.text`} label="各级说明" max={600} />
          </Row>
          {levels.map((v, i) =>
            words(`${i + 1} 级`, `${i + 1}`, 400, undefined, v.text),
          )}
        </>
      )}
      {options.map((v, i) =>
        words(`选项 ${i + 1}`, `o${i}`, 60, `${path}.options.${i}.label`, v),
      )}
      {kind !== "dilemma" && story}
      {["role", "award", "company"].includes(kind) &&
        field(
          kind === "company" ? "标志里的字" : "背后的大字",
          "mark",
          kind === "company" ? 3 : 16,
          {
            hint:
              kind === "company"
                ? "没有放标志图时用，最多 3 个字"
                : "英文最好看，例如 LISKARM",
          },
        )}
      {kind !== "event" && (
        <Row label="文字位置">
          <div className="mk-seg" role="group" aria-label="文字位置">
            {(
              [
                [undefined, "照官方"],
                ["left", "靠左"],
                ["center", "居中"],
              ] as const
            ).map(([way, name]) => (
              <button
                type="button"
                key={name}
                aria-pressed={style.align === way}
                onClick={() => put("align", way)}
              >
                {name}
              </button>
            ))}
          </div>
        </Row>
      )}
      {field("角标", "badge", 3, { hint: "名字旁的小牌子，例如 EX" })}
      <Row label="">
        <Tick
          label="文字不换成图标"
          value={style.plain}
          onChange={(v) => put("plain", v || undefined)}
        />
      </Row>
      <details className="mk-section wide">
        <summary>
          <b>不用模板，整张用自己的图</b>
        </summary>
        <div className="mk-form">
          <Whole side={side} />
        </div>
      </details>
      {kind !== "dilemma" && (
        <button
          type="button"
          className="mk-link"
          onClick={() => setSharing(true)}
        >
          把这套外观用到其他牌…
        </button>
      )}
      {sharing && (
        <ShareLook side={side} tint={now} onClose={() => setSharing(false)} />
      )}
      {Object.keys(style).length > 0 && (
        <button
          type="button"
          className="mk-link"
          onClick={() => set(`${path}.face`, undefined)}
        >
          牌面恢复成刚开始的样子
        </button>
      )}
    </div>
  );
}

const LOOKS = [
  ["tint", "颜色"],
  ["align", "文字位置"],
  ["plain", "文字换不换图标"],
  ["ink", "剪影颜色"],
  ["badge", "角标"],
] as const;
/** The same colours and habits for other cards of the pack. */
function ShareLook({
  side,
  tint,
  onClose,
}: {
  side: Side;
  tint: string;
  onClose: () => void;
}) {
  const { pack, base, change: apply } = useEditing();
  const [parts, setParts] = useState<string[]>(["tint", "align", "plain"]);
  const [all, setAll] = useState(false);
  const others = useMemo(
    () =>
      pack.cards.flatMap((card, i) =>
        sidesOf(pack, card)
          .filter((s) => s.kind !== "dilemma" && !s.whole)
          .map((s) => ({ kind: s.kind, at: `cards.${i}.${s.path}` })),
      ),
    [pack],
  ).filter((v) => v.at !== `${base}.${side.path}`);
  const alike = others.filter((v) => v.kind === side.kind);
  const chosen = all ? others : alike;
  function share() {
    const { style } = side.painting;
    let next = pack;
    for (const { at: place } of chosen) {
      const face: Record<string, unknown> = { ...at(next, `${place}.face`) };
      for (const key of parts) {
        const v = key === "tint" ? tint : style[key as "align"];
        if (v === undefined) delete face[key];
        else face[key] = v;
      }
      next = change(
        next,
        `${place}.face`,
        Object.keys(face).length ? face : undefined,
      );
    }
    apply(next, "套用外观", `已用到 ${chosen.length} 张牌`);
    onClose();
  }
  return (
    <Modal
      title="用到其他牌"
      className="dossier-window mk-window mk-setup"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-setup-body">
        <div className="mk-seg" role="group" aria-label="用到哪些牌">
          <button
            type="button"
            aria-pressed={!all}
            onClick={() => setAll(false)}
          >
            同类的牌（{alike.length} 张）
          </button>
          <button type="button" aria-pressed={all} onClick={() => setAll(true)}>
            整个卡包（{others.length} 张）
          </button>
        </div>
        <div className="mk-looks">
          {LOOKS.map(([key, name]) => (
            <Tick
              key={key}
              label={name}
              value={parts.includes(key)}
              onChange={(on) =>
                setParts(on ? [...parts, key] : parts.filter((v) => v !== key))
              }
            />
          ))}
        </div>
        <small>名字、文字和图片不会动。用整张图片的牌不受影响。</small>
        <button
          type="button"
          className="mk-red"
          disabled={!chosen.length || !parts.length}
          onClick={share}
        >
          {chosen.length ? `用到这 ${chosen.length} 张` : "没有别的牌"}
        </button>
      </div>
    </Modal>
  );
}

/** Another wording for the face, laid out by its author. */
function Wording({
  label,
  own,
  plain,
  tint,
  value,
  onChange,
}: {
  label: string;
  /** What the card shows by itself, or nothing where there is no such text. */
  own?: string;
  plain?: boolean;
  tint: string;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
}) {
  const [writing, setWriting] = useState(value !== undefined);
  if (value === undefined && !writing)
    return (
      <button
        type="button"
        className="mk-layout"
        onClick={() => {
          // Stays open while all of it is deleted to begin anew.
          setWriting(true);
          if (own !== undefined) onChange(plain ? own : withSigns(own));
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h11M4 11h7M4 16h5M13 19l1-4 6-6 3 3-6 6z" />
        </svg>
        <span>
          <b>排版{label}</b>
          <small>字号、颜色、粗体、方框、换行和图标</small>
        </span>
      </button>
    );
  return (
    <div className="mk-wording">
      <RichText
        label={label}
        value={value ?? ""}
        tint={tint}
        onChange={(v) => onChange(own === undefined && !v ? undefined : v)}
      />
      <small>
        先选中文字再点按钮；没有选中时，对接下来打的字生效。
        {own !== undefined && "这里只改牌面，不改上面的说明。"}
      </small>
      <button
        type="button"
        className="mk-link"
        onClick={() => {
          setWriting(false);
          onChange(undefined);
        }}
      >
        {own === undefined ? "不要这段" : "恢复自动写法"}
      </button>
    </div>
  );
}

function Art({
  side,
  style,
  tint,
  look,
}: {
  side: Side;
  style: FaceStyle;
  tint: string;
  look?: Look;
}) {
  const { pack, set, addPicture, def } = useEditing();
  const { kind, path } = side;
  const [choosing, setChoosing] = useState(false);
  const [cutting, setCutting] = useState<Cut | null>(null);
  const [placing, setPlacing] = useState(false);
  const [bad, setBad] = useState("");
  const file = useRef<HTMLInputElement>(null);
  if (kind === "pattern") return null;
  const shape = FRAMES[kind][1];
  // The dilemmas show the head of their entrepreneur.
  const head = kind === "dilemma";
  const value = head ? def.expert?.avatar : style.art;
  const seed = side.painting.seed;
  const figure = head
    ? (style.figure ?? def.expert?.face?.figure ?? ownFigure("expert", seed))
    : (style.figure ??
      (["company", "award", "event"].includes(kind)
        ? ""
        : ownFigure(kind, seed)));
  const src = value ? addressOf(pack.images, value) : builtIn(figure);
  const name = head ? "头像" : kind === "company" ? "标志" : "插画";
  const ownInk =
    kind === "company" ? "#fffdf8" : kind === "event" ? "#6b5d50" : "#b9b8b5";
  const ink = style.ink ?? ownInk;
  const move = (part: Fit) =>
    set(`${path}.face.fit`, plainFit({ ...style.fit, ...part }));
  function put(art?: string, plain?: string) {
    if (head) {
      if (art || !plain) return set("expert.avatar", art);
      return set("expert", {
        ...def.expert,
        avatar: undefined,
        face: { ...def.expert!.face, figure: plain },
      });
    }
    // Another picture starts in the middle again.
    const { art: _, figure: __, fit: ___, ...rest } = style;
    set(`${path}.face`, {
      ...rest,
      ...(art ? { art } : {}),
      ...(plain ? { figure: plain } : {}),
    });
  }
  async function take(picked: File | undefined) {
    if (!picked) return;
    try {
      setBad("");
      const opened = await openPicture(picked);
      // A head has its fixed square; the rest is placed on the card itself.
      if (head) return setCutting({ picture: opened });
      put(addPicture(`${side.key}-art`, wholeArt(opened)));
      setPlacing(true);
    } catch (e) {
      setBad(e instanceof Error ? e.message : "图片打不开");
    }
  }
  return (
    <Row label={name} path={head ? "expert.avatar" : `${path}.face.art`} wide>
      <div
        className="mk-art"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void take(e.dataTransfer.files[0]);
        }}
      >
        <button
          type="button"
          aria-label={`选${name}`}
          onClick={() => setChoosing(true)}
        >
          {src ? <img src={src} alt="" draggable={false} /> : <span>无</span>}
        </button>
        <span>
          <button type="button" onClick={() => file.current?.click()}>
            上传图片…
          </button>
          <button type="button" onClick={() => setChoosing(true)}>
            选现成的…
          </button>
          {look?.spot && !head && (
            <button type="button" onClick={() => setPlacing(true)}>
              选区域…
            </button>
          )}
          {head && src && value && !value.startsWith("/") && (
            <button
              type="button"
              onClick={() => void cutAgain(src).then(setCutting)}
            >
              选区域…
            </button>
          )}
          {(value || (!head && style.figure)) && (
            <button
              type="button"
              className="mk-link"
              onClick={() => put(undefined)}
            >
              去掉
            </button>
          )}
          <small>
            {kind === "role" || kind === "expert"
              ? "透明底的立绘会站在标题前面；没有图时用剪影"
              : "也可以把图片拖进来"}
          </small>
          {bad && <em className="mk-bad">{bad}</em>}
        </span>
        {look?.spot && !head && (
          <div className="mk-fit">
            <label>
              大小
              <input
                type="range"
                aria-label={`${name}大小`}
                min={look.spot.least}
                max={3}
                step={0.05}
                value={style.fit?.zoom ?? 1}
                onChange={(e) => move({ zoom: Number(e.target.value) })}
              />
            </label>
            <button
              type="button"
              aria-pressed={!!style.fit?.flip}
              onClick={() => move({ flip: !style.fit?.flip })}
            >
              左右翻转
            </button>
            {style.fit && (
              <button
                type="button"
                className="mk-link"
                onClick={() => set(`${path}.face.fit`, undefined)}
              >
                放回原位
              </button>
            )}
            <small>
              按住牌上的图拖动，可以换位置；要看着整张图选，点「选区域…」
            </small>
          </div>
        )}
        {!head && !value && figure.startsWith("figure-") && (
          <div className="mk-tints" role="group" aria-label="剪影颜色">
            {[...INKS, [mix(tint, "#ffffff", 0.35), "和牌面同色"] as const].map(
              ([color, title]) => (
                <button
                  type="button"
                  key={title}
                  title={title}
                  aria-label={`剪影${title}`}
                  aria-pressed={ink === color}
                  style={{ background: color }}
                  onClick={() =>
                    set(
                      `${path}.face.ink`,
                      color === ownInk ? undefined : color,
                    )
                  }
                />
              ),
            )}
            <label title="自己调颜色">
              <input
                type="color"
                aria-label="自己调剪影颜色"
                value={ink}
                onChange={(e) =>
                  set(`${path}.face.ink`, e.target.value.toLowerCase())
                }
              />
              剪影颜色
            </label>
          </div>
        )}
        <input
          hidden
          ref={file}
          type="file"
          accept="image/*"
          aria-label={`上传${name}`}
          onChange={(e) => {
            void take(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {cutting && (
        <Cutter
          cut={cutting}
          shape={shape}
          onClose={() => setCutting(null)}
          onDone={(data) => {
            put(addPicture(`${side.key}-art`, data));
            setCutting(null);
          }}
        />
      )}
      {placing && (
        <RegionWindow side={side} onClose={() => setPlacing(false)} />
      )}
      {choosing && (
        <ArtWindow
          kind={kind}
          current={value ?? figure}
          onPick={(art, plain) => {
            put(art, plain);
            setChoosing(false);
          }}
          onClose={() => setChoosing(false)}
        />
      )}
    </Row>
  );
}
/** The whole illustration with the card's frame on it, and the card beside. */
function RegionWindow({ side, onClose }: { side: Side; onClose: () => void }) {
  const { set } = useEditing();
  const { painting } = side;
  const [spot, setSpot] = useState<Spot>();
  const [fit, setFit] = useState<Fit>(painting.style.fit ?? {});
  const key = JSON.stringify([painting.art, painting.style.figure]);
  useEffect(() => {
    let here = true;
    void prepare(needs(side)).then(() => {
      if (here) setSpot(lookOf(paint(painting, 0.1))?.spot);
    });
    return () => void (here = false);
  }, [key]);
  if (!spot) return null;
  const whole = spot.place({}).w;
  const on: Framed = {
    image: spot.image,
    part: spot.part,
    frame: [spot.box[2], spot.box[3]],
    least: whole * spot.least,
    most: whole * 4,
    free: spot.free,
  };
  const at = kept(spot.place(fit), on);
  const move = (r: Rect) => setFit({ ...spot.fit(r), flip: fit.flip });
  const chosen: Side = {
    ...side,
    painting: { ...painting, style: { ...painting.style, fit } },
  };
  return (
    <Modal
      title={`选区域 · ${side.label}`}
      className="dossier-window mk-window mk-region"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-cut">
        <Framing on={on} rect={at} flip={fit.flip} onRect={move} />
        <div>
          <div className="mk-region-card">
            <Drawn side={chosen} scale={0.45} />
          </div>
          <p>
            亮框里的会印到牌上，右边是印出来的样子。拖动图片换位置，滚轮或双指放大缩小
            {on.free ? "" : "；拖不动说明已经到边，放大一点就能再移"}。
          </p>
          <FramingSize on={on} rect={at} onRect={move} />
          <div className="mk-region-row">
            <button
              type="button"
              aria-pressed={!!fit.flip}
              onClick={() => setFit({ ...fit, flip: !fit.flip })}
            >
              左右翻转
            </button>
            <button type="button" onClick={() => setFit({})}>
              放回原位
            </button>
          </div>
          <button
            type="button"
            className="mk-red"
            onClick={() => {
              set(`${side.path}.face.fit`, plainFit(fit));
              onClose();
            }}
          >
            用这个区域
          </button>
        </div>
      </div>
    </Modal>
  );
}
type Offer = { key: string; name: string; src: string; plain?: boolean };
/** Illustrations at hand: plain figures, views, official cards, the pack's. */
function ArtWindow({
  kind,
  current,
  onPick,
  onClose,
}: {
  kind: FaceKind;
  current: string;
  onPick: (art?: string, plain?: string) => void;
  onClose: () => void;
}) {
  const { pack } = useEditing();
  const [query, setQuery] = useState("");
  const groups = useMemo(() => {
    const all = originals();
    const official = (list: { name: string; image: string }[]): Offer[] =>
      list
        .filter((v) => LENDS.test(v.image))
        .map((v) => ({ key: v.image, name: v.name, src: assetUrl(v.image) }));
    const built = (list: readonly (readonly [string, string])[], to: string) =>
      list.map(([id, name]) => ({
        key: `${to}-${id}`,
        name,
        src: builtIn(`${to}-${id}`),
        plain: true,
      }));
    const out: [string, Offer[]][] = [
      ["剪影", built(FIGURES, "figure")],
      ["场景", built(VIEWS, "view")],
      ["官方角色", official(all.role)],
      ["官方设施", official(all.facility)],
      ["官方企业家", official(all.entrepreneur)],
      ["官方企业", official(all.company)],
      [
        "卡包里的图",
        Object.entries(pack.images).map(([key, src]) => ({
          key,
          name: key,
          src,
        })),
      ],
    ];
    const wanted: Record<FaceKind, string[]> = {
      role: ["剪影", "官方角色", "官方企业家", "场景"],
      expert: ["剪影", "官方企业家", "官方角色", "场景"],
      dilemma: ["剪影", "官方企业家"],
      facility: ["场景", "官方设施", "剪影"],
      event: ["场景", "官方设施", "剪影"],
      award: ["剪影", "官方企业", "场景"],
      company: ["官方企业", "剪影"],
      pattern: [],
    };
    return [...wanted[kind], "卡包里的图"]
      .map((name) => out.find(([v]) => v === name)!)
      .filter(([, list]) => list.length);
  }, [kind, pack.images]);
  const [open, setOpen] = useState(
    () =>
      groups.find(([, list]) => list.some((v) => v.key === current))?.[0] ??
      groups[0][0],
  );
  const list = groups.find(([name]) => name === open)?.[1] ?? [];
  return (
    <Modal
      title="选现成的图"
      className="dossier-window mk-window mk-add mk-arts"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-add-body">
        <div className="mk-bar">
          <div className="mk-seg" role="group" aria-label="图从哪来">
            {groups.map(([name]) => (
              <button
                type="button"
                key={name}
                aria-pressed={open === name}
                onClick={() => setOpen(name)}
              >
                {name}
              </button>
            ))}
          </div>
          {list.length > 14 && (
            <input
              type="search"
              aria-label="搜索名字"
              placeholder="搜索名字"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          )}
        </div>
        <div className={`mk-cards ${open === "剪影" ? "mk-figures" : ""}`}>
          {list
            .filter((v) => list.length <= 14 || v.name.includes(query.trim()))
            .map((v) => (
              <button
                type="button"
                key={v.key}
                aria-pressed={v.key === current}
                onClick={() =>
                  v.plain ? onPick(undefined, v.key) : onPick(v.key)
                }
              >
                <img src={v.src} alt="" loading="lazy" />
                {v.name}
              </button>
            ))}
        </div>
      </div>
    </Modal>
  );
}
