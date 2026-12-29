/**
 * Reads a QR code out of a camera picture: byte, digit and letter text, every
 * level, versions 1 to 10. Invitations are versions 2 to 6; the rest is for
 * whoever scans something else, so that they are told instead of kept waiting.
 */
export type Grey = { width: number; height: number; data: Uint8Array };
type Point = { x: number; y: number };
type Finder = Point & { unit: number; seen: number };

/** For versions 1 to 10 and L, M, Q, H: check words, then the data blocks. */
const PLAN: [ec: number, blocks: [count: number, size: number][]][][] = [
  [
    [7, [[1, 19]]],
    [10, [[1, 16]]],
    [13, [[1, 13]]],
    [17, [[1, 9]]],
  ],
  [
    [10, [[1, 34]]],
    [16, [[1, 28]]],
    [22, [[1, 22]]],
    [28, [[1, 16]]],
  ],
  [
    [15, [[1, 55]]],
    [26, [[1, 44]]],
    [18, [[2, 17]]],
    [22, [[2, 13]]],
  ],
  [
    [20, [[1, 80]]],
    [18, [[2, 32]]],
    [26, [[2, 24]]],
    [16, [[4, 9]]],
  ],
  [
    [26, [[1, 108]]],
    [24, [[2, 43]]],
    [
      18,
      [
        [2, 15],
        [2, 16],
      ],
    ],
    [
      22,
      [
        [2, 11],
        [2, 12],
      ],
    ],
  ],
  [
    [18, [[2, 68]]],
    [16, [[4, 27]]],
    [24, [[4, 19]]],
    [28, [[4, 15]]],
  ],
  [
    [20, [[2, 78]]],
    [18, [[4, 31]]],
    [
      18,
      [
        [2, 14],
        [4, 15],
      ],
    ],
    [
      26,
      [
        [4, 13],
        [1, 14],
      ],
    ],
  ],
  [
    [24, [[2, 97]]],
    [
      22,
      [
        [2, 38],
        [2, 39],
      ],
    ],
    [
      22,
      [
        [4, 18],
        [2, 19],
      ],
    ],
    [
      26,
      [
        [4, 14],
        [2, 15],
      ],
    ],
  ],
  [
    [30, [[2, 116]]],
    [
      22,
      [
        [3, 36],
        [2, 37],
      ],
    ],
    [
      20,
      [
        [4, 16],
        [4, 17],
      ],
    ],
    [
      24,
      [
        [4, 12],
        [4, 13],
      ],
    ],
  ],
  [
    [
      18,
      [
        [2, 68],
        [2, 69],
      ],
    ],
    [
      26,
      [
        [4, 43],
        [1, 44],
      ],
    ],
    [
      24,
      [
        [6, 19],
        [2, 20],
      ],
    ],
    [
      28,
      [
        [6, 15],
        [2, 16],
      ],
    ],
  ],
];
/** Centres of the small squares, besides the timing line at 6. */
const SMALL = [
  [],
  [18],
  [22],
  [26],
  [30],
  [34],
  [22, 38],
  [24, 42],
  [26, 46],
  [28, 50],
];
const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];
const EXP = new Uint8Array(510),
  LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = x < 128 ? x * 2 : (x * 2) ^ 0x11d;
}
const times = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
const over = (a: number, b: number) => (a ? EXP[LOG[a] + 255 - LOG[b]] : 0);

/** Repairs one block in place; false when too much of it is wrong. */
function repair(block: Uint8Array, ec: number): boolean {
  const n = block.length;
  const check = (i: number) => {
    let sum = 0;
    for (const b of block) sum = times(sum, EXP[i]) ^ b;
    return sum;
  };
  const signs = Array.from({ length: ec }, (_, i) => check(i));
  if (!signs.some(Boolean)) return true;
  // Berlekamp–Massey: the shortest rule that explains the signs.
  let rule = [1],
    last = [1],
    size = 0,
    gap = 1,
    lead = 1;
  for (let i = 0; i < ec; i++) {
    let off = signs[i];
    for (let k = 1; k <= size; k++) off ^= times(rule[k] ?? 0, signs[i - k]);
    if (!off) {
      gap++;
      continue;
    }
    const before = rule.slice();
    const scale = over(off, lead);
    last.forEach((v, k) => {
      rule[k + gap] = (rule[k + gap] ?? 0) ^ times(scale, v);
    });
    for (let k = 0; k < rule.length; k++) rule[k] ??= 0;
    if (2 * size <= i) {
      size = i + 1 - size;
      last = before;
      lead = off;
      gap = 1;
    } else gap++;
  }
  if (size * 2 > ec) return false;
  // Where, then by how much (Forney, first root 1).
  const value = Array.from({ length: ec }, (_, i) => {
    let sum = 0;
    for (let k = 0; k <= i; k++) sum ^= times(signs[i - k], rule[k] ?? 0);
    return sum;
  });
  let found = 0;
  for (let at = 0; at < n; at++) {
    const back = (255 - (n - 1 - at)) % 255;
    let zero = 0,
      slope = 0,
      amount = 0;
    for (let k = rule.length - 1; k >= 0; k--) {
      const term = times(rule[k], EXP[(back * k) % 255]);
      zero ^= term;
      if (k & 1) slope ^= term;
    }
    if (zero) continue;
    for (let k = 0; k < size; k++)
      amount ^= times(value[k], EXP[(back * k) % 255]);
    if (!slope) return false;
    block[at] ^= over(amount, slope);
    found++;
  }
  return found === size && signs.every((_, i) => !check(i));
}

function readText(data: Uint8Array, version: number): string | null {
  let at = 0;
  const take = (count: number) => {
    let value = 0;
    for (; count; count--, at++)
      value = (value << 1) | ((data[at >> 3] >> (7 - (at & 7))) & 1);
    return value;
  };
  const left = () => data.length * 8 - at;
  const wide = version > 9;
  const bytes: number[] = [];
  const letters = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
  const add = (text: string) => {
    for (const c of text) bytes.push(c.charCodeAt(0));
  };
  while (left() >= 4) {
    const mode = take(4);
    if (!mode) break;
    if (mode === 7) {
      // Which alphabet the bytes are in; ours is always UTF-8.
      const first = take(8);
      if (first & 128) take(first & 64 ? 16 : 8);
      continue;
    }
    if (mode === 4) {
      const count = take(wide ? 16 : 8);
      if (count * 8 > left()) return null;
      for (let i = 0; i < count; i++) bytes.push(take(8));
    } else if (mode === 1) {
      for (let count = take(wide ? 12 : 10); count > 0; count -= 3) {
        const size = Math.min(3, count);
        if (left() < size * 3 + 1) return null;
        add(String(take(size * 3 + 1)).padStart(size, "0"));
      }
    } else if (mode === 2) {
      for (let count = take(wide ? 11 : 9); count > 0; count -= 2) {
        if (left() < (count > 1 ? 11 : 6)) return null;
        const v = take(count > 1 ? 11 : 6);
        add(
          count > 1
            ? letters.charAt(Math.floor(v / 45)) + letters.charAt(v % 45)
            : letters.charAt(v),
        );
      }
    } else return null;
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

const count1 = (v: number) => {
  let n = 0;
  for (; v; v &= v - 1) n++;
  return n;
};
/** The fifteen bits beside the corners, for each level and mask. */
const FORMATS = Array.from({ length: 32 }, (_, data) => {
  let rest = data << 10;
  for (let i = 14; i >= 10; i--) if (rest & (1 << i)) rest ^= 0x537 << (i - 10);
  return ((data << 10) | rest) ^ 0x5412;
});

/** The text in a square of dark and light, or null. */
export function readGrid(
  n: number,
  dark: (r: number, c: number) => boolean,
): string | null {
  const version = (n - 17) / 4;
  let near = 0,
    far = 0;
  for (let i = 0; i < 15; i++) {
    if (dark(i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8)) near |= 1 << i;
    if (dark(8, i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i)) far |= 1 << i;
  }
  let format = -1,
    least = 4;
  FORMATS.forEach((bits, k) => {
    const off = Math.min(count1(bits ^ near), count1(bits ^ far));
    if (off < least) [format, least] = [k, off];
  });
  if (format < 0) return null;
  // Written as 1 for L, 0 for M, 3 for Q, 2 for H.
  const [ec, groups] = PLAN[version - 1][[1, 0, 3, 2][format >> 3]];
  const mask = MASKS[format & 7];
  const small = [6, ...SMALL[version - 1]];
  const taken = (r: number, c: number) => {
    if (r === 6 || c === 6) return true;
    if (r < 9 && (c < 9 || c > n - 9)) return true;
    if (r > n - 9 && c < 9) return true;
    if (version > 6 && ((r < 6 && c > n - 12) || (c < 6 && r > n - 12)))
      return true;
    return (
      version > 1 &&
      small.some(
        (a) =>
          Math.abs(a - r) < 3 &&
          small.some(
            (b) =>
              Math.abs(b - c) < 3 &&
              !(a === 6 && (b === 6 || b === n - 7)) &&
              !(a === n - 7 && b === 6),
          ),
      )
    );
  };
  const words: number[] = [];
  let word = 0,
    bits = 0;
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let step = 0; step < n; step++)
      for (const c of [right, right - 1]) {
        const r = ((right + 1) & 2) === 0 ? n - 1 - step : step;
        if (taken(r, c)) continue;
        word = (word << 1) | (dark(r, c) !== mask(r, c) ? 1 : 0);
        if (++bits === 8) {
          words.push(word);
          word = bits = 0;
        }
      }
  }
  const sizes = groups.flatMap(([count, size]) =>
    Array<number>(count).fill(size),
  );
  const blocks = sizes.map((size) => new Uint8Array(size + ec));
  let from = 0;
  const longest = Math.max(...sizes);
  for (let i = 0; i < longest; i++)
    blocks.forEach((block, k) => {
      if (i < sizes[k]) block[i] = words[from++];
    });
  for (let i = 0; i < ec; i++)
    blocks.forEach((block, k) => (block[sizes[k] + i] = words[from++]));
  if (!blocks.every((block) => repair(block, ec))) return null;
  const all: number[] = [];
  blocks.forEach((block, k) => all.push(...block.subarray(0, sizes[k])));
  return readText(new Uint8Array(all), version);
}

/** Dark or light against the neighbourhood, so shadows and glare may differ. */
function split({ width: w, height: h, data }: Grey): Uint8Array {
  const sum = new Uint32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += data[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const reach = Math.max(12, Math.round(Math.min(w, h) / 12));
  const dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const top = Math.max(0, y - reach) * (w + 1),
      low = Math.min(h, y + reach + 1) * (w + 1);
    const tall = (low - top) / (w + 1);
    for (let x = 0; x < w; x++) {
      const a = Math.max(0, x - reach),
        b = Math.min(w, x + reach + 1);
      const mean =
        (sum[low + b] - sum[low + a] - sum[top + b] + sum[top + a]) /
        (tall * (b - a));
      if (data[y * w + x] < mean - 6) dark[y * w + x] = 1;
    }
  }
  return dark;
}

/** The three big squares: 1 dark, 1 light, 3 dark, 1 light, 1 dark. */
function corners(dark: Uint8Array, w: number, h: number): Finder[] {
  const found: Finder[] = [];
  const shaped = (run: number[]) => {
    const unit = (run[0] + run[1] + run[2] + run[3] + run[4]) / 7;
    return (
      unit >= 1 &&
      [1, 1, 3, 1, 1].every(
        (k, i) => Math.abs(run[i] - k * unit) <= k * unit * 0.55 + 0.6,
      )
    );
  };
  /** The same pattern through a point in another direction. */
  const across = (x: number, y: number, dx: number, dy: number) => {
    const run = [0, 0, 0, 0, 0];
    const at = (k: number) => {
      const px = x + dx * k,
        py = y + dy * k;
      return px < 0 || py < 0 || px >= w || py >= h ? -1 : dark[py * w + px];
    };
    if (at(0) !== 1) return null;
    let up = 0,
      down = 0;
    while (at(-up - 1) === 1) up++;
    while (at(down + 1) === 1) down++;
    run[2] = up + down + 1;
    let a = -up - 1,
      b = down + 1;
    for (const [i, want] of [
      [1, 0],
      [0, 1],
    ]) {
      while (at(a) === want) {
        a--;
        run[i]++;
      }
      while (at(b) === want) {
        b++;
        run[4 - i]++;
      }
    }
    return shaped(run)
      ? { off: (down - up) / 2, unit: run.reduce((p, v) => p + v) / 7 }
      : null;
  };
  const step = h > 500 ? 2 : 1;
  for (let y = 0; y < h; y += step) {
    const run = [0, 0, 0, 0, 0];
    let state = 0;
    for (let x = 0; x <= w; x++) {
      const on = x < w ? dark[y * w + x] : -1;
      if (on === (state & 1 ? 0 : 1)) {
        run[state]++;
        continue;
      }
      if (state < 4) {
        if (state || run[0]) run[++state] = 1;
        continue;
      }
      if (shaped(run)) {
        const cx = Math.round(x - run[4] - run[3] - run[2] / 2 - 0.5);
        const v = across(cx, y, 0, 1);
        const cy = v ? Math.round(y + v.off) : 0;
        const side = v && across(cx, cy, 1, 0);
        const unit = v && side ? (v.unit + side.unit) / 2 : 0;
        if (
          v &&
          side &&
          Math.max(v.unit, side.unit) < 2 * Math.min(v.unit, side.unit)
        ) {
          const px = cx + side.off,
            py = y + v.off;
          const same = found.find(
            (f) => Math.hypot(f.x - px, f.y - py) < 2.5 * f.unit,
          );
          if (same) {
            const n = same.seen++;
            same.x = (same.x * n + px) / (n + 1);
            same.y = (same.y * n + py) / (n + 1);
            same.unit = (same.unit * n + unit) / (n + 1);
          } else found.push({ x: px, y: py, unit, seen: 1 });
        }
      }
      // The last three runs may begin the next pattern.
      run[0] = run[2];
      run[1] = run[3];
      run[2] = run[4];
      run[3] = 1;
      run[4] = 0;
      state = 3;
    }
  }
  return found.sort((a, b) => b.seen - a.seen).slice(0, 8);
}

/** Maps the unit square's corners onto four points. */
function warp([a, b, c, d]: Point[]) {
  const dx = a.x - b.x + c.x - d.x,
    dy = a.y - b.y + c.y - d.y;
  const x1 = b.x - c.x,
    y1 = b.y - c.y,
    x2 = d.x - c.x,
    y2 = d.y - c.y;
  const det = x1 * y2 - x2 * y1;
  const g = (dx * y2 - x2 * dy) / det,
    h = (x1 * dy - dx * y1) / det;
  return (u: number, v: number): Point => {
    const z = g * u + h * v + 1;
    return {
      x: ((b.x - a.x + g * b.x) * u + (d.x - a.x + h * d.x) * v + a.x) / z,
      y: ((b.y - a.y + g * b.y) * u + (d.y - a.y + h * d.y) * v + a.y) / z,
    };
  };
}

function readAt(
  image: Grey,
  dark: Uint8Array,
  [top, right, low]: Finder[],
): string | null {
  const { width: w, height: h } = image;
  const unit = (top.unit + right.unit + low.unit) / 3;
  const wide = Math.hypot(right.x - top.x, right.y - top.y),
    tall = Math.hypot(low.x - top.x, low.y - top.y);
  /** Squares between two corners, by their own size and not the average. */
  const guess = Math.round(
    (wide / (top.unit + right.unit) + tall / (top.unit + low.unit) - 10) / 4,
  );
  const isDark = (p: Point) => {
    const x = Math.floor(p.x + 0.5),
      y = Math.floor(p.y + 0.5);
    return x >= 0 && y >= 0 && x < w && y < h && dark[y * w + x] === 1;
  };
  const tries = [guess, guess + 1, guess - 1, guess + 2, guess - 2];
  for (const version of tries) {
    if (version < 1 || version > 10) continue;
    const n = 17 + version * 4;
    const flat = {
      x: right.x + low.x - top.x,
      y: right.y + low.y - top.y,
    };
    /** From squares to the picture, with one point besides the corners. */
    const through = (point: Point, at: number) => {
      const map = warp([top, right, point, low]);
      if (at === n - 3.5) {
        const span = n - 7;
        return (r: number, c: number) =>
          map((c + 0.5 - 3.5) / span, (r + 0.5 - 3.5) / span);
      }
      // Not a rectangle in the code's own plane: go through both.
      const span = n - 7,
        k = (at - 3.5) / span;
      const plane = warp([
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: k, y: k },
        { x: 0, y: 1 },
      ]);
      // Invert the plane's map numerically: it is smooth and near identity.
      return (r: number, c: number) => {
        const x = (c + 0.5 - 3.5) / span,
          y = (r + 0.5 - 3.5) / span;
        let u = x,
          v = y;
        for (let i = 0; i < 6; i++) {
          const p = plane(u, v);
          const e = 1e-4;
          const pu = plane(u + e, v),
            pv = plane(u, v + e);
          const ax = (pu.x - p.x) / e,
            ay = (pu.y - p.y) / e,
            bx = (pv.x - p.x) / e,
            by = (pv.y - p.y) / e;
          const det = ax * by - bx * ay;
          u += ((x - p.x) * by - bx * (y - p.y)) / det;
          v += (ax * (y - p.y) - (x - p.x) * ay) / det;
        }
        return map(u, v);
      };
    };
    const maps: ((r: number, c: number) => Point)[] = [];
    if (version > 1) {
      // The small square near the fourth corner says how the paper leans.
      const at = n - 6.5;
      const k = (at - 3.5) / (n - 7);
      const near = {
        x: top.x + (flat.x - top.x) * k,
        y: top.y + (flat.y - top.y) * k,
      };
      const ax = (right.x - top.x) / (n - 7),
        ay = (right.y - top.y) / (n - 7),
        bx = (low.x - top.x) / (n - 7),
        by = (low.y - top.y) / (n - 7);
      const spots: { p: Point; cost: number }[] = [];
      const reach = Math.min(9, 3 + n / 8) * unit;
      const pace = Math.max(1, unit / 4);
      for (let y = near.y - reach; y <= near.y + reach; y += pace)
        for (let x = near.x - reach; x <= near.x + reach; x += pace) {
          let cost = 0;
          for (let r = -2; r < 3 && cost < 7; r++)
            for (let c = -2; c < 3; c++)
              if (
                isDark({ x: x + ax * c + bx * r, y: y + ay * c + by * r }) !==
                (Math.max(Math.abs(r), Math.abs(c)) !== 1)
              )
                cost++;
          if (cost < 7)
            spots.push({
              p: { x, y },
              cost: cost + Math.hypot(x - near.x, y - near.y) / reach,
            });
        }
      spots.sort((p, q) => p.cost - q.cost);
      const kept: { p: Point; cost: number; n: number }[] = [];
      for (const { p, cost } of spots) {
        const same = kept.find(
          (q) => Math.hypot(q.p.x - p.x, q.p.y - p.y) < 1.5 * unit,
        );
        // Several hits on one square: its middle is where they average.
        if (!same) kept.push({ p, cost, n: 1 });
        else if (cost < same.cost + 1) {
          same.p = {
            x: (same.p.x * same.n + p.x) / (same.n + 1),
            y: (same.p.y * same.n + p.y) / (same.n + 1),
          };
          same.n++;
        }
      }
      for (const { p } of kept.slice(0, 3)) maps.push(through(p, at));
    }
    maps.push(through(flat, n - 3.5));
    for (const map of maps) {
      const seen = new Int8Array(n * n).fill(-1);
      const cell = (r: number, c: number) => {
        const i = r * n + c;
        if (seen[i] < 0) seen[i] = isDark(map(r, c)) ? 1 : 0;
        return seen[i] === 1;
      };
      let wrong = 0;
      for (let i = 8; i < n - 8; i++) {
        if (cell(6, i) !== (i % 2 === 0)) wrong++;
        if (cell(i, 6) !== (i % 2 === 0)) wrong++;
      }
      if (wrong > (n - 16) * 0.5) continue;
      const text = readGrid(n, cell);
      if (text) return text;
    }
  }
  return null;
}

/** What the QR code in this picture says, or null when none can be read. */
export function readQr(image: Grey): string | null {
  const dark = split(image);
  const all = corners(dark, image.width, image.height);
  const sets: { set: Finder[]; cost: number }[] = [];
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++)
      for (let k = j + 1; k < all.length; k++) {
        const three = [all[i], all[j], all[k]];
        const units = three.map((f) => f.unit);
        if (Math.max(...units) > 2 * Math.min(...units)) continue;
        // The one across from the longest side is the top left.
        const away = (a: Finder, b: Finder) => Math.hypot(a.x - b.x, a.y - b.y);
        const sides = [
          away(three[1], three[2]),
          away(three[0], three[2]),
          away(three[0], three[1]),
        ];
        const at = sides.indexOf(Math.max(...sides));
        const top = three[at];
        let [right, low] = three.filter((f) => f !== top);
        if (
          (right.x - top.x) * (low.y - top.y) -
            (right.y - top.y) * (low.x - top.x) <
          0
        )
          [right, low] = [low, right];
        const a = away(top, right),
          b = away(top, low);
        if (Math.min(a, b) < 9 * Math.min(...units)) continue;
        const cost =
          Math.abs(Math.log(a / b)) +
          Math.abs(Math.log((a * a + b * b) / sides[at] ** 2)) +
          Math.log(Math.max(...units) / Math.min(...units));
        if (cost < 1.6) sets.push({ set: [top, right, low], cost });
      }
  sets.sort((a, b) => a.cost - b.cost);
  for (const { set } of sets.slice(0, 6)) {
    const text = readAt(image, dark, set);
    if (text) return text;
  }
  return null;
}
