import { FACE_THEMES, type FaceTheme } from "./faces.ts";

/** A theme is plain data. Fonts are installed families, never files or URLs. */
export type Design = {
  theme?: FaceTheme;
  font?: "sans" | "serif" | "mono";
  ink?: string;
  accent?: string;
  border?: string;
  background?: string;
  frame?: "none" | "line" | "double";
  rarity?: number;
  icon?: string;
  backdrop?: string;
  independent?: boolean;
};
export const designColors = ["background", "ink", "accent", "border"] as const;
export function checkDesign(
  value: unknown,
  at: string,
  say: (at: string, msg: string) => void,
  picture: (value: unknown, at: string) => void,
) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return say(at, "请使用主题设置");
  for (const [key, v] of Object.entries(value)) {
    const here = at + "." + key;
    switch (key) {
      case "theme":
        if (typeof v !== "string" || !Object.hasOwn(FACE_THEMES, v))
          say(here, "请选择已有色板");
        break;
      case "font":
        if (!["sans", "serif", "mono"].includes(v))
          say(here, "请选择黑体、宋体或等宽字体");
        break;
      case "frame":
        if (!["none", "line", "double"].includes(v)) say(here, "请选择边框");
        break;
      case "rarity":
        if (!Number.isInteger(v) || v < 0 || v > 6) say(here, "星级请填 0～6");
        break;
      case "independent":
        if (typeof v !== "boolean" || at === "design")
          say(here, "只有单卡可以停用全包主题");
        break;
      case "icon":
      case "backdrop":
        picture(v, here);
        break;
      case "ink":
      case "accent":
      case "border":
      case "background":
        if (typeof v !== "string" || !/^#[0-9a-f]{6}$/i.test(v))
          say(here, "请用六位十六进制颜色");
        break;
      default:
        say(here, "未知主题属性");
    }
  }
}

export function resolveDesign(pack?: Design, local?: Design) {
  if (!pack && !local) return;
  const base = local?.independent ? undefined : pack;
  const theme = local?.theme ?? base?.theme;
  const palette =
    theme && Object.hasOwn(FACE_THEMES, theme) ? FACE_THEMES[theme] : undefined;
  const d: Design = { ...base, ...local };
  for (const key of designColors) {
    const value =
      local?.[key] ??
      (local?.theme ? undefined : base?.[key]) ??
      palette?.[key];
    if (value) d[key] = value;
  }
  return d;
}
