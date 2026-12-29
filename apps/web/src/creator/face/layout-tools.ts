import {
  MAX_LAYERS,
  type LayoutLayer as Layer,
} from "../../../../../packages/rules/src/mods/faces.ts";

export function nextGroup(layers: Layer[]) {
  const used = new Set(layers.map((l) => l.group));
  for (let n = 1; n <= MAX_LAYERS; n++) if (!used.has(n)) return n;
}
export function duplicate(layers: Layer[], indices: number[]) {
  const groups = new Map<number, number | undefined>();
  const clones: Layer[] = [];
  for (const i of [...indices].sort((a, b) => a - b)) {
    const l = layers[i],
      key = l.group;
    if (key && !groups.has(key))
      groups.set(key, nextGroup([...layers, ...clones]));
    clones.push({ ...l, group: key ? groups.get(key) : undefined });
  }
  return clones;
}
export function batchPick(layers: Layer[], i: number, single: boolean) {
  const group = layers[i].group;
  return group && !single
    ? [
        i,
        ...layers.flatMap((l, j) => (l.group === group && i !== j ? [j] : [])),
      ]
    : [i];
}
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
export function bounds(list: Layer[]) {
  const x = Math.min(...list.map((l) => l.x)),
    y = Math.min(...list.map((l) => l.y));
  const w = Math.max(...list.map((l) => l.x + l.w)) - x;
  const h = Math.max(...list.map((l) => l.y + l.h)) - y;
  return { x, y, w, h };
}
type Box = ReturnType<typeof bounds>;
export type Guide = { dx: number; dy: number; x?: number; y?: number };
function match(
  box: Box,
  keys: Box[],
  offset: number,
  axis: "x" | "y",
  snap: boolean,
) {
  const size = axis === "x" ? "w" : "h";
  const marks = (v: Box) => [v[axis], v[axis] + v[size] / 2, v[axis] + v[size]];
  const min = -box[axis],
    max = 100 - box[axis] - box[size];
  const raw = clamp(offset, min, max);
  let move = raw,
    distance = 1.15,
    line: number | undefined;
  if (snap)
    for (const target of [50, 0, 100, ...keys.flatMap(marks)]) {
      for (const origin of marks(box)) {
        const found = target - origin,
          d = Math.abs(found - raw);
        if (found >= min && found <= max && d < distance) {
          distance = d;
          move = found;
          line = target;
        }
      }
    }
  return { move, line };
}
export function guides(
  layers: Layer[],
  chosen: number[],
  x: number,
  y: number,
  snap: boolean,
): Guide {
  const batch = bounds(chosen.map((i) => layers[i]));
  const rest = layers.filter((_, i) => !chosen.includes(i));
  const a = match(batch, rest, x, "x", snap),
    b = match(batch, rest, y, "y", snap);
  return { dx: a.move, dy: b.move, x: a.line, y: b.line };
}
export function translate(
  layers: Layer[],
  indices: number[],
  { dx, dy }: Guide,
) {
  const offset = (n: number, size: number) =>
    clamp(Math.round(n * 10000) / 10000, 0, 100 - size);
  return layers.map((l, i) =>
    indices.includes(i)
      ? { ...l, x: offset(l.x + dx, l.w), y: offset(l.y + dy, l.h) }
      : l,
  );
}
