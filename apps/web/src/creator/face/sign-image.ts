/** The signs of rule texts as small pictures, to stand between letters. */
import { drawIcon, ICONS } from "./icons.ts";
import { SANS, TAGS } from "./rich.ts";

const made = new Map<string, string>();
/** Once the pictures of the kit are there; `name` as in `[3分]`. */
export function signImage(name: string): string {
  const known = made.get(name);
  if (known) return known;
  const el = document.createElement("canvas");
  const g = el.getContext("2d")!;
  const tag = TAGS[name];
  if (tag) {
    const font = `700 40px ${SANS}`;
    g.font = font;
    const wide = Math.ceil(g.measureText(name).width) + 24;
    el.width = wide + (tag[1] ? 64 : 0);
    el.height = 60;
    g.fillStyle = tag[0];
    g.fillRect(0, 0, wide, 60);
    g.font = font;
    g.fillStyle = "#fff9ee";
    g.fillText(name, 12, 45);
    if (tag[1]) drawIcon(g, tag[1], wide + 8, 4, 52);
  } else {
    const points = /^(.+?)\s*分$/.exec(name)?.[1] ?? "";
    const icon = points ? "分" : name;
    el.width = Math.ceil(56 * ICONS[icon].w) + 8;
    el.height = 64;
    drawIcon(g, icon, 4, 4, 56, points);
  }
  const url = el.toDataURL();
  if (made.size > 200) made.clear();
  made.set(name, url);
  return url;
}
