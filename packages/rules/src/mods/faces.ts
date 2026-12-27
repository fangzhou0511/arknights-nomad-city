/** The short name the entrepreneur tables use for a picture, front and back. */
export function expertFace(front: string, back?: string) {
  const own = /^\/assets\/oripathy\/(\w+)\.webp$/.exec(front)?.[1];
  if (own) return own;
  const [a, b] = [front, back ?? front].map(
    (v) => /^\/assets\/fan\/([\w-]+)\.webp$/.exec(v)?.[1],
  );
  return a && b ? `fan/${a}/${b}` : undefined;
}
/** Relative geometry keeps a shared design portable between card sizes.
 * A field points at printed card content, never at live game state. */
export const layerFields = {
  panel: "色块",
  art: "本牌插画",
  scene: "自选背景图",
  image: "包内图片",
  title: "牌名",
  rules: "效果文字",
  sub: "副标题",
  story: "故事",
  strategy: "策略",
  tactic: "计谋",
  cost: "设施费用",
  points: "分数",
  text: "固定文字",
} as const;
export const FACE_THEMES = {
  slate: {
    label: "深港",
    background: "#192e39",
    ink: "#edf4f4",
    accent: "#7ee1de",
    border: "#618895",
  },
  jade: {
    label: "松岚",
    background: "#173c38",
    ink: "#fff7db",
    accent: "#abd99a",
    border: "#6eab95",
  },
  ember: {
    label: "赤炉",
    background: "#48251d",
    ink: "#fff1d5",
    accent: "#ffb354",
    border: "#db8067",
  },
  aurora: {
    label: "极光",
    background: "#252444",
    ink: "#f8f3ff",
    accent: "#c8b7ff",
    border: "#868eda",
  },
  parchment: {
    label: "旧卷",
    background: "#f3e6cc",
    ink: "#312b24",
    accent: "#962e1c",
    border: "#b08a5a",
  },
} as const;
export type FaceTheme = keyof typeof FACE_THEMES;

export type LayoutLayer = {
  group?: number;
  tone?: "background" | "ink" | "accent" | "border";
  rich?: boolean;
  mask?: "round" | "ellipse" | "cut";
  gradient?: string;
  shadow?: number;
  opacity?: number;
  cropX?: number;
  cropY?: number;
  zoom?: number;
  field: keyof typeof layerFields;
  x: number;
  y: number;
  w: number;
  h: number;
  lock?: boolean;
  color?: string;
  stroke?: string;
  outline?: number;
  image?: string;
  fit?: "cover" | "contain";
  text?: string;
  font?: "sans" | "serif" | "mono";
  size?: number;
  bold?: boolean;
  align?: "left" | "center" | "right";
};
export type FreeLayout = {
  background: string;
  layers: LayoutLayer[];
  theme?: FaceTheme;
  /** Local background override survives a theme change. */
  fixedBackground?: boolean;
  rarity?: number;
};
export const MAX_LAYERS = 32;
export function checkLayout(
  raw: unknown,
  at: string,
  say: (at: string, text: string) => void,
  picture: (v: unknown, at: string) => void,
) {
  const record = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object" && !Array.isArray(v);
  const color = (v: unknown) =>
    typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
  const between = (v: unknown, low: number, high: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= low && v <= high;
  if (!record(raw)) return say(at, "自由排版应包含底色和图层");
  for (const k of Object.keys(raw))
    if (
      !["background", "layers", "theme", "rarity", "fixedBackground"].includes(
        k,
      )
    )
      say(at, "多出了「" + k + "」");
  if (
    raw.theme !== undefined &&
    (typeof raw.theme !== "string" || !Object.hasOwn(FACE_THEMES, raw.theme))
  )
    say(at + ".theme", "没有这个主题");
  if (
    raw.fixedBackground !== undefined &&
    typeof raw.fixedBackground !== "boolean"
  )
    say(at + ".fixedBackground", "应为开关");
  if (
    raw.rarity !== undefined &&
    (!Number.isInteger(raw.rarity) || !between(raw.rarity, 0, 6))
  )
    say(at + ".rarity", "稀有度为 0–6 颗星");
  if (!color(raw.background))
    say(at + ".background", "底色应为六位十六进制颜色");
  if (!Array.isArray(raw.layers) || raw.layers.length > MAX_LAYERS)
    return say(at + ".layers", "自由排版最多 " + MAX_LAYERS + " 层");
  raw.layers.forEach((v: unknown, i: number) => {
    const path = at + ".layers." + i;
    if (!record(v)) return say(path, "图层格式不正确");
    if (typeof v.field !== "string" || !Object.hasOwn(layerFields, v.field))
      say(path + ".field", "没有这个排版内容");
    for (const k of Object.keys(v))
      if (
        ![
          "x",
          "y",
          "w",
          "h",
          "field",
          "lock",
          "color",
          "stroke",
          "outline",
          "image",
          "fit",
          "text",
          "font",
          "size",
          "bold",
          "align",
          "group",
          "tone",
          "rich",
          "mask",
          "gradient",
          "shadow",
          "opacity",
          "cropX",
          "cropY",
          "zoom",
        ].includes(k)
      )
        say(path, "多出了「" + k + "」");
    for (const [a, b] of [
      ["x", "w"],
      ["y", "h"],
    ])
      if (
        !between(v[a], 0, 99) ||
        !between(v[b], 1, 100) ||
        Number(v[a]) + Number(v[b]) > 100.00001
      )
        say(path + "." + a, "图层须在牌面内，宽高至少为 1%");
    for (const k of ["color", "stroke", "gradient"])
      if (v[k] !== undefined && !color(v[k]))
        say(path + "." + k, "颜色应为六位十六进制值");
    for (const k of ["lock", "bold", "rich"])
      if (v[k] !== undefined && typeof v[k] !== "boolean")
        say(path + "." + k, "应为开关");
    if (
      v.group !== undefined &&
      (!Number.isInteger(v.group) || !between(v.group, 1, MAX_LAYERS))
    )
      say(path + ".group", "图层组编号须为 1–32 的整数");
    for (const [key, low, high] of [
      ["shadow", 0, 36],
      ["opacity", 0, 100],
      ["cropX", -400, 400],
      ["cropY", -400, 400],
      ["zoom", 1, 5],
    ] as const)
      if (v[key] !== undefined && !between(v[key], low, high))
        say(path + "." + key, "须在 " + low + "–" + high + " 之间");
    if (v.size !== undefined && !between(v.size, 12, 200))
      say(path + ".size", "字号须在 12–200 之间");
    if (v.outline !== undefined && !between(v.outline, 0, 16))
      say(path + ".outline", "描边须在 0–16 之间");
    if (
      v.text !== undefined &&
      (typeof v.text !== "string" || v.text.length > 1000)
    )
      say(path + ".text", "固定文字最长 1000 字");
    for (const [k, opts] of Object.entries({
      mask: ["round", "ellipse", "cut"],
      tone: ["background", "ink", "accent", "border"],
      fit: ["cover", "contain"],
      font: ["sans", "serif", "mono"],
      align: ["left", "center", "right"],
    }))
      if (
        v[k] !== undefined &&
        (typeof v[k] !== "string" || !opts.includes(v[k] as string))
      )
        say(path + "." + k, "没有这个排版选项");
    if (v.field === "image" || v.image !== undefined)
      picture(v.image, path + ".image");
  });
}
