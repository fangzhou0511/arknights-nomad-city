/** Where the head, the story and the paper stand on a side of a dilemma. */
import { useRef, useState } from "react";
import type {
  FacePlace,
  FaceStyle,
} from "../../../../packages/rules/src/mods/compile.ts";
import { ROUNDS, dilemmaPath, sideName } from "./dilemma.ts";
import { addressOf, sideOf, type Side } from "./face/card.ts";
import type { Look } from "./face/draw.ts";
import { builtIn, VIEWS } from "./face/kit.ts";
import { Row, Tick, useEditing } from "./fields.tsx";
import { at, put } from "./model.ts";
import { openPicture, wholeArt } from "./pictures.ts";

export type Places = NonNullable<Look["places"]>;
type Box = [number, number, number, number];
/** What a finger on the card has got hold of. */
export function holdAt(
  { head, story, paper }: Places,
  x: number,
  y: number,
): "head" | "story" | "paper" | undefined {
  const within = ([a, b, w, h]: Box | [number, number, number]) =>
    x >= a && x <= a + w && y >= b && y <= b + (h ?? w);
  if (story && within(story as Box)) return "story";
  if (within(head as Box)) return "head";
  return Math.abs(y - paper) < 46 ? "paper" : undefined;
}
const clamp = (v: number, a: number, b: number) =>
  Math.round(Math.max(a, Math.min(Math.max(a, b), v)));
/** The places after a pull, with everything still on the card. */
export function pulled(
  { head, story, paper }: Places,
  own: FacePlace,
  what: "head" | "story" | "paper",
  [dx, dy]: [number, number],
  apart: boolean,
): FacePlace {
  if (what === "paper") return { ...own, paper: clamp(paper + dy, 480, 1290) };
  const size = head[2];
  const all: Record<"head" | "story", Box | undefined> = {
    head: [head[0], head[1], size, size],
    story: story && [story[0], story[1], story[2], story[3]],
  };
  const moving = (apart ? [what] : (["head", "story"] as const)).flatMap(
    (k) => all[k] ?? [],
  ) as number[];
  const boxes = Array.from({ length: moving.length / 4 }, (_, i) =>
    moving.slice(i * 4, i * 4 + 4),
  );
  const x = clamp(
    dx,
    Math.max(...boxes.map((b) => 16 - b[0])),
    Math.min(...boxes.map((b) => 1184 - b[0] - b[2])),
  );
  const y = clamp(
    dy,
    Math.max(...boxes.map((b) => 186 - b[1])),
    Math.min(...boxes.map((b) => 1270 - b[1] - b[3])),
  );
  const moved = (k: "head" | "story") =>
    !apart || k === what ? [x, y] : [0, 0];
  const [hx, hy] = moved("head");
  const [sx, sy] = moved("story");
  return {
    ...own,
    head: [Math.round(head[0] + hx), Math.round(head[1] + hy), size],
    ...(story
      ? {
          story: [
            Math.round(story[0] + sx),
            Math.round(story[1] + sy),
            story[2],
          ] as [number, number, number],
        }
      : {}),
  };
}

export function DilemmaLook({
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
  const { def, set, pack, addPicture } = useEditing();
  const file = useRef<HTMLInputElement>(null);
  const [bad, setBad] = useState("");
  const S = side.half!.toUpperCase() as "A" | "B";
  const path = `${side.path}.face.place.${S}`;
  const own: FacePlace = at(def, path) ?? {};
  const places = look?.places;
  const scene: string =
    at(def, `${side.path}.face.scene`) ?? def.expert?.face?.scene ?? "dossier";
  const scenes: [string, string, string | undefined][] = [
    ["dossier", "官方文件桌面", builtIn("dossier")],
    ["desk", "棕色桌面", builtIn("desk")],
    ...VIEWS.map(([id, name]): [string, string, string | undefined] => [
      `view-${id}`,
      name,
      builtIn(`view-${id}`),
    ]),
    ...(scenes_(scene)
      ? [
          ["own", "自己的图", addressOf(pack.images, scene)] as [
            string,
            string,
            string | undefined,
          ],
        ]
      : []),
  ];
  const choose = (v: string) =>
    set(
      `${side.path}.face.scene`,
      v === (def.expert?.face?.scene ?? "dossier") ? undefined : v,
    );
  /** One background or one arrangement for the whole set. */
  const everywhere = (key: "scene" | "place") => {
    let next = def;
    if (key === "scene")
      next = put(next, "expert.face", {
        ...next.expert!.face,
        scene: scene === "dossier" ? undefined : scene,
      } as FaceStyle);
    for (const round of ROUNDS) {
      const home = `${dilemmaPath(round)}.face`;
      if (key === "scene") next = put(next, `${home}.scene`, undefined);
      else
        next = put(
          next,
          `${home}.place`,
          Object.keys(own).length
            ? { A: structuredClone(own), B: structuredClone(own) }
            : undefined,
        );
    }
    set("", next);
  };
  const step = (what: "head" | "story", by: number) => {
    if (!places) return;
    const { head, story } = places;
    const next: FacePlace = {
      ...own,
      head: [Math.round(head[0]), Math.round(head[1]), Math.round(head[2])],
      ...(story
        ? {
            story: [
              Math.round(story[0]),
              Math.round(story[1]),
              Math.round(story[2]),
            ] as [number, number, number],
          }
        : {}),
    };
    if (what === "head") next.head![2] = clamp(next.head![2] + by, 120, 460);
    else next.story![2] = clamp(next.story![2] + by, 320, 1100);
    // A larger one stays on the card.
    if (next.head) next.head[0] = clamp(next.head[0], 16, 1184 - next.head[2]);
    if (next.story)
      next.story[0] = clamp(next.story[0], 16, 1184 - next.story[2]);
    set(path, next);
  };
  const size = (label: string, what: "head" | "story", now?: number) => (
    <div className="mk-sizer" role="group" aria-label={label}>
      <span>{label}</span>
      <button
        type="button"
        aria-label={`${label}减小`}
        disabled={!now}
        onClick={(e) => step(what, e.shiftKey ? -50 : -10)}
      >
        −
      </button>
      <b>{now ? Math.round(now) : "—"}</b>
      <button
        type="button"
        aria-label={`${label}加大`}
        disabled={!now}
        onClick={(e) => step(what, e.shiftKey ? 50 : 10)}
      >
        +
      </button>
    </div>
  );
  async function take(picked: File | undefined) {
    if (!picked) return;
    try {
      setBad("");
      choose(
        addPicture(`${side.key}-scene`, wholeArt(await openPicture(picked))),
      );
    } catch (e) {
      setBad(e instanceof Error ? e.message : "图片打不开");
    }
  }
  return (
    <>
      <Row label="背景" path={`${side.path}.face.scene`} wide>
        <div className="mk-scenes" role="group" aria-label="背景">
          {scenes.map(([id, name, src]) => (
            <button
              type="button"
              key={id}
              title={name}
              aria-label={`背景：${name}`}
              aria-pressed={id === "own" ? scenes_(scene) : scene === id}
              onClick={() => id !== "own" && choose(id)}
            >
              {src && <img src={src} alt="" draggable={false} />}
            </button>
          ))}
          <button
            type="button"
            className="mk-upload"
            onClick={() => file.current?.click()}
          >
            上传…
          </button>
          <input
            hidden
            ref={file}
            type="file"
            accept="image/*"
            aria-label="上传背景"
            onChange={(e) => {
              void take(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
        <button
          type="button"
          className="mk-link"
          onClick={() => everywhere("scene")}
        >
          企业家牌和 8 面都用这个背景
        </button>
        {bad && <em className="mk-bad">{bad}</em>}
      </Row>
      <Row label="头像和故事的位置" path={path} wide>
        <small>
          直接在左边的牌上拖动头像或故事框；拖白纸的边，可以改白纸从哪开始。文字太长时，白纸会自己往上长。
        </small>
        <div className="mk-placing">
          {size("头像大小", "head", places?.head[2])}
          {places?.story && size("故事框宽度", "story", places.story[2])}
        </div>
        <Tick
          label="头像和故事框分开拖"
          value={apart}
          onChange={(v) => onApart(!!v)}
        />
        <span className="mk-placing">
          {Object.keys(own).length > 0 && (
            <button type="button" onClick={() => set(path, undefined)}>
              放回原位
            </button>
          )}
          <button
            type="button"
            title={`${sideName(sideOf(side.path, side.half)!)}的位置用到全部 8 面`}
            onClick={() => everywhere("place")}
          >
            8 面都用这个位置
          </button>
        </span>
      </Row>
    </>
  );
}
/** The author's own picture, not one of the built ones. */
const scenes_ = (v: string) => !/^(dossier|desk|view-[a-z]+)$/.test(v);
