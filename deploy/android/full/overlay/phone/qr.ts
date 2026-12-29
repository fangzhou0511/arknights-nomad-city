/** A QR code for one short address: byte mode, level M, versions 1 to 6. */
const PLAN: [ec: number, ...blocks: number[]][] = [
  [10, 16],
  [16, 28],
  [26, 44],
  [18, 32, 32],
  [24, 43, 43],
  [16, 27, 27, 27, 27],
];
const EXP: number[] = [],
  LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x = x < 128 ? x * 2 : (x * 2) ^ 0x11d;
}
const times = (a: number, b: number) =>
  a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0;

function correction(data: number[], count: number) {
  let rule = [1];
  for (let i = 0; i < count; i++) {
    const next = [...rule, 0];
    rule.forEach((v, k) => (next[k + 1] ^= times(v, EXP[i])));
    rule = next;
  }
  const rest = [...data, ...Array<number>(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i];
    rule.forEach((v, k) => (rest[i + k] ^= times(v, lead)));
  }
  return rest.slice(data.length);
}

function codewords(text: string) {
  const bytes = [...new TextEncoder().encode(text)];
  const version =
    PLAN.findIndex(
      ([, ...blocks]) => blocks.reduce((a, b) => a + b) >= bytes.length + 2,
    ) + 1;
  if (!version) throw new Error("Too long for a QR code");
  const [ec, ...sizes] = PLAN[version - 1];
  const room = sizes.reduce((a, b) => a + b);
  // Mode 0100, eight bits of length, the bytes, then four zero bits.
  const half = [4, bytes.length >> 4, bytes.length & 15];
  for (const b of bytes) half.push(b >> 4, b & 15);
  half.push(0);
  const data: number[] = [];
  for (let i = 0; i < half.length; i += 2)
    data.push((half[i] << 4) | half[i + 1]);
  for (let pad = 0xec; data.length < room; pad ^= 0xec ^ 0x11) data.push(pad);
  let from = 0;
  const blocks = sizes.map((size) => data.slice(from, (from += size)));
  const checks = blocks.map((block) => correction(block, ec));
  const all: number[] = [];
  for (const set of [blocks, checks])
    for (let i = 0; i < set[0].length; i++)
      for (const block of set) all.push(block[i]);
  return { version, all };
}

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

function penalty(grid: boolean[][]) {
  const n = grid.length;
  let sum = 0,
    dark = 0;
  for (const get of [
    (a: number, b: number) => grid[a][b],
    (a: number, b: number) => grid[b][a],
  ])
    for (let a = 0; a < n; a++) {
      let run = 0,
        line = "";
      for (let b = 0; b < n; b++) {
        run = b && get(a, b) === get(a, b - 1) ? run + 1 : 1;
        if (run === 5) sum += 3;
        else if (run > 5) sum++;
        line += get(a, b) ? 1 : 0;
      }
      for (let b = 0; b + 11 <= n; b++)
        if (/^(10111010000|00001011101)$/.test(line.slice(b, b + 11)))
          sum += 40;
    }
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (grid[r][c]) dark++;
      if (
        r &&
        c &&
        grid[r][c] === grid[r - 1][c] &&
        grid[r][c] === grid[r][c - 1] &&
        grid[r][c] === grid[r - 1][c - 1]
      )
        sum += 3;
    }
  return sum + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

/** True for a dark square; the light border around it is left to the page. */
export function qrCode(text: string): boolean[][] {
  const { version, all } = codewords(text);
  const n = 17 + version * 4;
  const fixed: (boolean | null)[][] = Array.from({ length: n }, () =>
    Array<boolean | null>(n).fill(null),
  );
  const put = (r: number, c: number, on: boolean) => {
    if (r >= 0 && c >= 0 && r < n && c < n) fixed[r][c] = on;
  };
  for (const [r0, c0] of [
    [0, 0],
    [0, n - 7],
    [n - 7, 0],
  ])
    for (let r = -1; r < 8; r++)
      for (let c = -1; c < 8; c++) {
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        put(r0 + r, c0 + c, ring < 2 || ring === 3);
      }
  if (version > 1)
    for (let r = -2; r < 3; r++)
      for (let c = -2; c < 3; c++)
        put(n - 7 + r, n - 7 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  for (let i = 8; i < n - 8; i++) {
    put(6, i, i % 2 === 0);
    put(i, 6, i % 2 === 0);
  }
  /** Which mask is used, written twice beside the corners. */
  const format = (grid: (boolean | null)[][], mask: number) => {
    let rest = mask << 10;
    for (let i = 14; i >= 10; i--)
      if (rest & (1 << i)) rest ^= 0x537 << (i - 10);
    const bits = ((mask << 10) | rest) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const on = !!((bits >> i) & 1);
      const near = i < 6 ? i : i < 8 ? i + 1 : n - 15 + i;
      const far = i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i;
      grid[near][8] = on;
      grid[8][far] = on;
    }
    grid[n - 8][8] = true;
  };
  format(fixed, 0);
  const free = fixed.map((row) => row.map((v) => v === null));
  let best: boolean[][] = [],
    least = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const grid = fixed.map((row) => row.slice());
    let bit = 0;
    for (let right = n - 1; right > 0; right -= 2) {
      if (right === 6) right--;
      for (let step = 0; step < n; step++)
        for (const c of [right, right - 1]) {
          const r = ((right + 1) & 2) === 0 ? n - 1 - step : step;
          if (!free[r][c]) continue;
          const on = !!((all[bit >> 3] >> (7 - (bit & 7))) & 1);
          grid[r][c] = on !== MASKS[mask](r, c);
          bit++;
        }
    }
    format(grid, mask);
    const done = grid as boolean[][];
    const cost = penalty(done);
    if (cost < least) [best, least] = [done, cost];
  }
  return best;
}
