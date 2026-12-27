/** The editor, exported pictures and the desk all pass through paint(). */
import {
  FACE_THEMES,
  type FreeLayout,
  type LayoutLayer,
} from "../../../../../packages/rules/src/mods/faces.ts";
import { RESOURCE_NAMES } from "../../../../../packages/rules/src/data.ts";
import { bareFace } from "../../../../../packages/shared/face-text.ts";
import type { Painting } from "./draw.ts";
import { SANS, cover, picture, canvas, type G } from "./kit.ts";
import { crowded, FACES, write, withSigns } from "./rich.ts";
import { star } from "./icons.ts";

export const isImage = (l: LayoutLayer) =>
  ["image", "art", "scene"].includes(l.field);
export const layerSource = (p: Painting, l: LayoutLayer, i: number) =>
  l.field === "image"
    ? p.frames?.[i]
    : l.field === "scene"
      ? p.scene
      : (p.art ?? (p.kind === "dilemma" ? p.avatar : undefined));
const labels = (s: string[]) => s.filter(Boolean).join("\n");
const cost = (p: Painting) =>
  p.kind === "facility"
    ? [
        p.cash ? p.cash + " 金券" : "",
        ...Object.entries(p.cost).map(([k, n]) =>
          n ? n + " " + (RESOURCE_NAMES[k as "rock"] ?? k) : "",
        ),
      ]
        .filter(Boolean)
        .join("、") || "免费"
    : "";
const points = (p: Painting) =>
  p.kind === "facility"
    ? p.points + " 分"
    : p.kind === "pattern"
      ? p.score + " 分"
      : "";
function rules(p: Painting): string {
  switch (p.kind) {
    case "role":
      return labels([
        p.strategy && "策略 · " + p.strategy,
        p.tactic && "计谋 · " + p.tactic,
      ]);
    case "company":
      return labels(
        p.levels.map(({ text }, i) => text && i + 1 + " 级 · " + text),
      );
    case "event":
      return labels([
        p.amount
          ? p.amount +
            " " +
            (RESOURCE_NAMES[p.resource as "rock"] ?? p.resource)
          : "",
        ...p.options,
      ]);
    case "facility":
      return labels([cost(p) + "  /  " + points(p), p.text]);
    case "pattern":
      return labels([p.level + " 级  /  " + points(p), p.text]);
    default:
      return p.text;
  }
}
export function layerText(p: Painting, l: LayoutLayer) {
  const s = p.style;
  switch (l.field) {
    case "title":
      return p.name;
    case "rules":
      return rules(p);
    case "story":
      return s.print?.story ?? s.story ?? "";
    case "sub":
      return s.print?.sub ?? s.sub ?? "";
    case "strategy":
    case "tactic":
      return p.kind === "role" ? p[l.field] : "";
    case "cost":
      return cost(p);
    case "points":
      return points(p);
    default:
      return l.text ?? "";
  }
}

/** The font unit is one thousandth of the short side. All type is clipped
 * to its frame, with the same overflow reporting as preset faces. */
function paragraph(
  g: G,
  l: LayoutLayer,
  source: string,
  w: number,
  h: number,
  unit: number,
) {
  if (!source) return;
  const text =
    l.field === "text" || l.field === "title"
      ? source
      : bareFace(source).replace(/\*\*/g, "");
  const align = l.align ?? "left";
  const weight = l.bold ? 700 : 400;
  const face =
    l.font === "serif" ? FACES.song : l.font === "mono" ? "monospace" : SANS;
  const border = (l.outline ?? 0) * unit;
  if (l.rich) {
    const size = (l.size ?? 40) * unit;
    const content = ["text", "title", "sub", "story"].includes(l.field)
      ? source
      : withSigns(source);
    write(g, { own: content }, [border / 2, 0, Math.max(1, w - border), h], {
      size,
      least: Math.min(size, 14 * unit),
      color: l.color ?? "#ffffff",
      bold: l.bold,
      align,
      gap: 1.48,
      drop: 0.5,
      family: l.font && l.font !== "sans" ? face : undefined,
      outline: border
        ? { color: l.stroke ?? "#000000", width: border }
        : undefined,
    });
    return;
  }
  const available = w - border;
  const layout = (size: number) => {
    const px = size * unit;
    g.font = weight + " " + px + "px " + face;
    const step = px * 1.32;
    const lines: string[] = [];
    let line = "",
      width = 0,
      wide = false;
    const widths = new Map<string, number>();
    for (const ch of text) {
      const cw = widths.get(ch) ?? g.measureText(ch).width;
      widths.set(ch, cw);
      if (ch === "\n" || (line && width + cw > available)) {
        lines.push(line);
        if ((lines.length + 1) * step > h) return { lines, step, cut: true };
        line = "";
        width = 0;
        if (ch === "\n") continue;
      }
      if (cw > available) wide = true;
      line += ch;
      width += cw;
    }
    lines.push(line);
    return { lines, step, cut: wide || lines.length * step > h };
  };
  const start = l.size ?? 40;
  let low = Math.min(14, start),
    high = start;
  let fit = layout(start);
  if (fit.cut) {
    while (high - low >= 1) {
      const mid = Math.ceil((low + high) / 2);
      if (layout(mid).cut) high = mid - 1;
      else low = mid;
    }
    fit = layout(low);
    if (fit.cut || low < start * 0.62) crowded(text, fit.cut);
  }
  g.fillStyle = l.color ?? "#ffffff";
  g.strokeStyle = l.stroke ?? "#000000";
  g.lineJoin = "round";
  g.lineWidth = border;
  g.textAlign = align;
  g.textBaseline = "middle";
  const x =
    align === "center" ? w / 2 : align === "left" ? border / 2 : w - border / 2;
  let y = (h - (fit.lines.length - 1) * fit.step) / 2;
  for (const line of fit.lines) {
    if (border) g.strokeText(line, x, y);
    g.fillText(line, x, y);
    y += fit.step;
  }
}

export const layerColor = (layout: FreeLayout, l: LayoutLayer) =>
  layout.theme && l.tone
    ? FACE_THEMES[layout.theme][l.tone]
    : (l.color ?? "#ffffff");

function mask(g: G, l: LayoutLayer, w: number, h: number) {
  g.beginPath();
  const r = Math.min(w, h) * 0.135;
  if (l.mask === "ellipse")
    g.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (l.mask === "round") {
    g.moveTo(r, 0);
    g.arcTo(w, 0, w, h, r);
    g.arcTo(w, h, 0, h, r);
    g.arcTo(0, h, 0, 0, r);
    g.arcTo(0, 0, w, 0, r);
  } else if (l.mask === "cut") {
    g.moveTo(r, 0);
    g.lineTo(w, 0);
    g.lineTo(w, h - r);
    g.lineTo(w - r, h);
    g.lineTo(0, h);
    g.lineTo(0, r);
  } else g.rect(0, 0, w, h);
  g.closePath();
}
function layer(
  g: G,
  p: Painting,
  l: LayoutLayer,
  i: number,
  w: number,
  h: number,
  unit: number,
) {
  g.save();
  mask(g, l, w, h);
  g.clip();
  if (l.field === "panel") {
    if (l.gradient) {
      const shade = g.createLinearGradient(0, 0, w, h);
      shade.addColorStop(0, l.color!);
      shade.addColorStop(1, l.gradient);
      g.fillStyle = shade;
    } else g.fillStyle = l.color!;
    g.fillRect(0, 0, w, h);
  } else if (isImage(l)) {
    const src = layerSource(p, l, i),
      img = picture(src);
    if (img) {
      if (l.fit === "contain") {
        const k = Math.min(w / img.naturalWidth, h / img.naturalHeight);
        const a = img.naturalWidth * k,
          b = img.naturalHeight * k;
        g.drawImage(img, (w - a) / 2, (h - b) / 2, a, b);
      } else {
        const old = l.field === "art" ? p.style.fit : undefined;
        cover(g, img, [0, 0, w, h], src, 0.5, {
          ...old,
          zoom: l.zoom ?? old?.zoom,
          x: l.cropX === undefined ? old?.x : l.cropX / 100,
          y: l.cropY === undefined ? old?.y : l.cropY / 100,
        });
      }
    }
  } else paragraph(g, l, layerText(p, l), w, h, unit);
  if ((isImage(l) || l.field === "panel") && l.outline) {
    mask(g, l, w, h);
    g.strokeStyle = l.stroke ?? "#000000";
    g.lineWidth = l.outline * unit * 2;
    g.stroke();
  }
  g.restore();
}
export function paintLayout(
  g: G,
  p: Painting,
  layout: FreeLayout,
  width: number,
  height: number,
) {
  const design = p.style.design;
  const theme = layout.theme && FACE_THEMES[layout.theme];
  g.fillStyle = layout.fixedBackground
    ? layout.background
    : (design?.background ?? theme?.background ?? layout.background);
  g.fillRect(0, 0, width, height);
  const scene = !layout.fixedBackground && picture(p.backdrop);
  if (scene) cover(g, scene, [0, 0, width, height], p.backdrop, 0.5);
  const unit = Math.min(width, height) / 1000;
  layout.layers.forEach((item, i) => {
    const l = {
      ...item,
      font: item.font ?? design?.font,
      color: (item.tone && design?.[item.tone]) ?? layerColor(layout, item),
    };
    const w = (width * l.w) / 100,
      h = (height * l.h) / 100;
    g.save();
    g.translate((width * l.x) / 100, (height * l.y) / 100);
    g.globalAlpha = (l.opacity ?? 100) / 100;
    if (l.shadow) {
      // Composite first: the shadow follows actual image alpha and the mask.
      const scale = g.getTransform().a;
      const [surface, local] = canvas(w * scale, h * scale);
      local.scale(surface.width / w, surface.height / h);
      layer(local, p, l, i, w, h, unit);
      g.shadowBlur = l.shadow * unit * scale;
      g.shadowColor = "#0000009c";
      g.shadowOffsetY = g.shadowBlur * 0.35;
      g.drawImage(surface, 0, 0, w, h);
      surface.width = 1;
    } else layer(g, p, l, i, w, h, unit);
    g.restore();
  });
  const rarity = layout.rarity ?? design?.rarity;
  if (rarity) {
    g.save();
    const gold = design?.accent ?? theme?.accent ?? "#f4ca77";
    g.strokeStyle = gold;
    g.lineWidth = unit * 3;
    g.strokeRect(unit * 9, unit * 9, width - 18 * unit, height - 18 * unit);
    g.shadowColor = "#0c1116";
    g.shadowBlur = 4 * unit;
    for (let i = 0; i < rarity; i++)
      star(g, width - (33 + 35 * i) * unit, 36 * unit, 16 * unit, gold);
    g.restore();
  }
}
