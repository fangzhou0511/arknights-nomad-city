// The origin is on the table, +Y up, +Z towards the shirt front.
// All parts are modelled in the same space before the orthographic bake.
export type Vec3 = [number, number, number];
type Point = [number, number];
type Section = [y: number, width: number, depth: number, z: number];
type Knot = [x: number, y: number, z: number, radius: number];
type Finish = "satin" | "metal" | "glass" | "cloth";
function enamel(color: Vec3, finish: Finish = "satin") {
  return { color, finish };
}
export const PRESIDENT_MATERIALS = {
  porcelain: enamel([164, 194, 207]),
  throat: enamel([132, 172, 192]),
  opal: enamel([163, 191, 213]),
  shadow: enamel([68, 104, 130]),
  onyx: enamel([23, 24, 36]),
  ebony: enamel([38, 34, 42], "glass"),
  glass: enamel([11, 15, 25], "glass"),
  iris: enamel([65, 51, 44], "glass"),
  gloss: enamel([255, 255, 255]),
  ivory: enamel([255, 251, 241]),
  collar: enamel([228, 231, 228]),
  coat: enamel([39, 46, 64], "cloth"),
  wing: enamel([45, 54, 73], "cloth"),
  flight: enamel([69, 80, 99]),
  lapel: enamel([67, 76, 96]),
  band: enamel([42, 79, 127]),
  crimson: enamel([158, 30, 43]),
  scarlet: enamel([217, 52, 50]),
  ruby: enamel([204, 30, 39], "glass"),
  foot: enamel([157, 56, 58]),
  gold: enamel([242, 168, 52], "metal"),
  gilt: enamel([255, 210, 109], "metal"),
  bronze: enamel([150, 83, 35], "metal"),
  base: enamel([31, 33, 43], "glass"),
};
type Paint = keyof typeof PRESIDENT_MATERIALS;
export type SculptVertex = { position: Vec3; normal: Vec3 };
export type SculptFace = {
  vertices: [SculptVertex, SculptVertex, SculptVertex];
  material: Paint;
};
const { cos, sin, PI } = Math;
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
function turn([x, y, z]: Vec3, angle: number): Vec3 {
  return [x * cos(angle) + z * sin(angle), y, z * cos(angle) - x * sin(angle)];
}
// Interpolate authored control rings without flattening the profile at knots.
function spline<T extends number[]>(path: T[], t: number): T {
  const u = Math.min(1, Math.max(t, 0)) * (path.length - 1);
  const i = Math.min(Math.floor(u), path.length - 2),
    f = u - i;
  const a = path[Math.max(0, i - 1)],
    b = path[i],
    c = path[i + 1],
    d = path[Math.min(i + 2, path.length - 1)];
  return b.map(
    (v, j) =>
      v +
      0.5 *
        f *
        (c[j] -
          a[j] +
          f *
            (2 * a[j] -
              5 * v +
              4 * c[j] -
              d[j] +
              f * (3 * (v - c[j]) + d[j] - a[j]))),
  ) as T;
}

export function presidentSculpture(): SculptFace[] {
  const faces: SculptFace[] = [];
  function face(
    a: SculptVertex,
    b: SculptVertex,
    c: SculptVertex,
    material: Paint,
  ) {
    const n = cross(sub(b.position, a.position), sub(c.position, a.position));
    if (Math.hypot(...n) < 1e-10) return;
    // Keep winding consistent for both sides of the mirrored ornaments.
    const flip =
      n[0] * a.normal[0] + n[1] * a.normal[1] + n[2] * a.normal[2] < 0;
    faces.push({ vertices: flip ? [a, c, b] : [a, b, c], material });
  }
  function connect(lower: SculptVertex[], upper: SculptVertex[], paint: Paint) {
    lower.forEach((v, i) => {
      const j = (i + 1) % lower.length;
      face(v, upper[i], upper[j], paint);
      face(v, upper[j], lower[j], paint);
    });
  }
  // Compute smooth normals along and around each loft. The section can bend,
  // twist and taper independently of its centre line.
  function loft(rings: Vec3[][], paint: Paint) {
    let last: SculptVertex[] = [];
    rings.forEach((ring, k) => {
      const below = rings[Math.max(k - 1, 0)],
        above = rings[Math.min(k + 1, rings.length - 1)];
      const row = ring.map((position, i) => {
        const j = (i + 1) % ring.length,
          h = (i + ring.length - 1) % ring.length;
        // Only borrow a neighbouring tangent at a pole. At the rim of
        // a flat cap its neighbour is the collapsed centre, not a circle.
        const sample =
          Math.hypot(...sub(ring[j], ring[h])) > 1e-8
            ? ring
            : k === 0
              ? above
              : below;
        const normal = unit(
          cross(sub(above[i], below[i]), sub(sample[j], sample[h])),
        );
        return { position, normal };
      });
      if (k) connect(last, row, paint);
      // Close the cut ends of the cords and ribbons; fully tapered ends
      // already collapse to a point. Two-ring steps share the next rim.
      if (rings.length > 2 && (k === 0 || k === rings.length - 1)) {
        const mid: Vec3 = [0, 0, 0];
        for (const p of ring)
          for (const j of [0, 1, 2]) mid[j] += p[j] / ring.length;
        const radius = sub(ring[0], mid);
        if (Math.hypot(...radius) > 1e-5) {
          const normal = unit(cross(sub(ring[1], mid), radius));
          const cap = k === 0 ? sub([0, 0, 0], normal) : normal;
          ring.forEach((p, i) =>
            face(
              { position: mid, normal: cap },
              { position: p, normal: cap },
              { position: ring[(i + 1) % ring.length], normal: cap },
              paint,
            ),
          );
        }
      }
      last = row;
    });
  }
  function ring(n: number, fn: (a: number) => Vec3) {
    return Array.from({ length: n }, (_, i) => fn((i * 2 * PI) / n));
  }
  function body(paint: Paint, sections: Section[], n = 48) {
    const steps = (sections.length - 1) * 4;
    loft(
      Array.from({ length: steps + 1 }, (_, i) => {
        const [y, w, d, z] = spline(sections, i / steps);
        return ring(n, (a) => [w * cos(a), y, z + d * sin(a)]);
      }),
      paint,
    );
  }
  function oval(
    paint: Paint,
    [x, y, z]: Vec3,
    [w, h, d]: Vec3,
    yaw = 0,
    roll = 0,
    n = 20,
  ) {
    const steps = Math.ceil(n * 0.6);
    loft(
      Array.from({ length: steps + 1 }, (_, i) => {
        const lat = PI * (i / steps - 0.5);
        return ring(n, (a) => {
          const u = w * cos(lat) * cos(a),
            v = h * sin(lat);
          const [px, py, pz] = turn(
            [
              u * cos(roll) - v * sin(roll),
              v * cos(roll) + u * sin(roll),
              d * cos(lat) * sin(a),
            ],
            yaw,
          );
          return [px + x, py + y, pz + z];
        });
      }),
      paint,
    );
  }
  // Sweep an elliptical chisel/round wire along a spatial spline. The guide
  // fixes the thin axis so feather blades don't twist as the path curves.
  function sweep(
    paint: Paint,
    knots: Knot[],
    flat = 1,
    guide: Vec3 = [0, 0, 1],
    n = 10,
  ) {
    const steps = (knots.length - 1) * 4;
    loft(
      Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps,
          [x, y, z, r] = spline(knots, t);
        const a = spline(knots, t - 0.001),
          b = spline(knots, t + 0.001);
        const dir = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
        const u = unit(cross(dir, guide)),
          v = cross(u, dir);
        return ring(n, (angle) => {
          const l = r * cos(angle),
            h = r * flat * sin(angle);
          return [
            x + u[0] * l + v[0] * h,
            y + u[1] * l + v[1] * h,
            z + u[2] * l + v[2] * h,
          ];
        });
      }),
      paint,
    );
  }
  // Stamped relief in a tangent plane. Each edge has a vertical wall and
  // a bevel to catch a line of gold light along the silhouette.
  function relief(
    paint: Paint,
    outline: Point[],
    [x, y, z]: Vec3,
    depth: number,
    bevel: number,
    yaw = 0,
  ) {
    const project = (u: number, v: number, h: number): Vec3 => [
      x + u * cos(yaw) + h * sin(yaw),
      y + v,
      z - u * sin(yaw) + h * cos(yaw),
    ];
    function flat(a: Vec3, b: Vec3, c: Vec3) {
      const normal = unit(cross(sub(b, a), sub(c, a)));
      face(
        { position: a, normal },
        { position: b, normal },
        { position: c, normal },
        paint,
      );
    }
    const center = project(0, 0, depth);
    const back = outline.map(([u, v]) => project(u, v, 0));
    const lip = outline.map(([u, v]) => project(u, v, depth - bevel));
    const front = outline.map(([u, v]) =>
      project(
        u * (1 - bevel / (Math.hypot(u, v) || 1)),
        v * (1 - bevel / (Math.hypot(u, v) || 1)),
        depth,
      ),
    );
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length;
      flat(center, front[i], front[j]);
      flat(project(0, 0, 0), back[j], back[i]);
      for (const [lo, hi] of [
        [back, lip],
        [lip, front],
      ]) {
        flat(lo[i], lo[j], hi[j]);
        flat(lo[i], hi[j], hi[i]);
      }
    }
  }
  function inset(points: Point[], w: number, h = w): Point[] {
    return points.map(([x, y]) => [x * w, y * h]);
  }
  function plaque(w: number, h: number, b: number): Point[] {
    return [
      [w - b, h],
      [-w + b, h],
      [-w, h - b],
      [-w, -h + b],
      [b - w, -h],
      [w - b, -h],
      [w, b - h],
      [w, h - b],
    ];
  }
  function star(r: number, h = r): Point[] {
    return Array.from({ length: 8 }, (_, i) => [
      r * cos((PI * i) / 4) * (i % 2 ? 0.34 : 1),
      h * sin((PI * i) / 4) * (i % 2 ? 0.34 : 1),
    ]);
  }
  const sides = [-1, 1];

  // Turned obsidian plinth. Independent rings give the stepped metal edges
  // crisp normals. The central inlay faces the camera, like a maker's mark.
  const tiers: [number, number, Paint][] = [
    [0, 0, "base"],
    [0, 1.23, "base"],
    [0.036, 1.29, "bronze"],
    [0.066, 1.302, "gold"],
    [0.1, 1.302, "gilt"],
    [0.118, 1.279, "gold"],
    [0.135, 1.255, "base"],
    [0.242, 1.255, "base"],
    [0.263, 1.242, "gold"],
    [0.286, 1.205, "gilt"],
    [0.308, 1.17, "bronze"],
    [0.354, 1.14, "base"],
    [0.385, 1.085, "lapel"],
    [0.39, 0, "coat"],
  ];
  for (let i = 1; i < tiers.length; i++) {
    const [y, r, p] = tiers[i],
      [prevY, prevR] = tiers[i - 1];
    loft(
      [
        ring(96, (a) => [prevR * cos(a), prevY, prevR * sin(a)]),
        ring(96, (a) => [r * cos(a), y, r * sin(a)]),
      ],
      p,
    );
  }
  for (let i = -12; i <= 12; i++) {
    const a = i * 0.126 + 0.5;
    relief(
      "gold",
      star(i === 0 ? 0.13 : 0.038, i === 0 ? 0.107 : 0.043),
      [1.257 * sin(a), 0.19, 1.257 * cos(a)],
      0.014,
      0.009,
      a,
    );
  }
  for (const s of sides) {
    const x = s * 0.4;
    sweep(
      "foot",
      [
        [x, 0.41, 0.1, 0.1],
        [x, 0.57, 0.02, 0.114],
        [x, 0.8, -0.055, 0.125],
      ],
      1,
    );
    for (const toe of [-1, 0, 1]) {
      const spread = toe * 0.177,
        end = 0.66 - Math.abs(toe) * 0.08;
      sweep(
        "foot",
        [
          [x, 0.55, 0.06, 0.088],
          [x + spread * 0.6, 0.477, 0.33, 0.071],
          [x + spread, 0.446, end - 0.075, 0.055],
          [x + spread, 0.424, end, 0.012],
        ],
        0.8,
        [0, 1, 0],
      );
      sweep(
        "ebony",
        [
          [x + spread, 0.457, end - 0.084, 0.047],
          [x + spread, 0.437, end - 0.022, 0.032],
          [x + spread, 0.399, end + 0.024, 0.001],
        ],
        0.86,
        [0, 1, 0],
      );
    }
  }
  // Bell-shaped coat with a raised back and folded wing tips.
  body("coat", [
    [0.62, 0, 0, -0.14],
    [0.67, 0.67, 0.58, -0.12],
    [0.85, 0.94, 0.74, -0.1],
    [1.18, 1.035, 0.83, -0.075],
    [1.79, 1.04, 0.87, -0.018],
    [2.25, 0.965, 0.795, 0.026],
    [2.54, 0.82, 0.691, 0.047],
    [2.76, 0.626, 0.55, 0.032],
    [2.82, 0, 0, 0.05],
  ]);
  // A folded tail, tailored back seam and half-belt finish the reverse
  // when viewing the miniature away from the usual table angle.
  for (let i = -2; i <= 2; i++) {
    const k = Math.abs(i);
    sweep(
      k === 1 ? "wing" : "lapel",
      [
        [i * 0.1, 1.19, -0.54, 0.1],
        [i * 0.199, 1.036 - k * 0.031, -0.877, 0.22],
        [i * 0.241, 0.984 - k * 0.046, -1.184 + k * 0.058, 0.179],
        [i * 0.266, 0.968 - k * 0.057, -1.479 + k * 0.089, 0],
      ],
      0.46,
      [0, 1, 0],
    );
  }
  sweep("wing", [
    [0, 2.701, -0.548, 0.016],
    [0, 2.296, -0.763, 0.019],
    [0, 1.79, -0.887, 0.015],
    [0, 1.24, -0.917, 0.016],
    [0, 0.836, -0.797, 0.004],
  ]);
  sweep(
    "lapel",
    [
      [-0.629, 1.378, -0.697, 0],
      [-0.517, 1.356, -0.804, 0.087],
      [0, 1.333, -0.906, 0.086],
      [0.517, 1.356, -0.804, 0.087],
      [0.629, 1.378, -0.697, 0],
    ],
    0.465,
  );
  relief("gold", star(0.118, 0.161), [0, 2.217, -0.788], 0.048, 0.029, PI);
  for (const s of sides) {
    oval("gilt", [s * 0.486, 1.357, -0.849], [0.056, 0.056, 0.031], -s * 0.45);
    sweep(
      "lapel",
      [
        [0, 2.484, -0.666, 0.068],
        [s * 0.399, 2.524, -0.592, 0.103],
        [s * 0.668, 2.619, -0.363, 0.116],
        [s * 0.711, 2.62, -0.088, 0.058],
      ],
      0.62,
    );
    sweep("gold", [
      [0, 2.432, -0.701, 0.019],
      [s * 0.388, 2.453, -0.659, 0.02],
      [s * 0.638, 2.527, -0.467, 0.018],
      [s * 0.755, 2.555, -0.238, 0.01],
    ]);
    sweep(
      "wing",
      [
        [s * 0.67, 2.58, -0.05, 0],
        [s * 0.849, 2.36, -0.095, 0.255],
        [s * 0.995, 1.89, -0.095, 0.365],
        [s * 1.025, 1.42, -0.065, 0.391],
        [s * 1.039, 1.13, -0.14, 0.318],
        [s * 1.009, 0.97, -0.252, 0.17],
        [s * 0.966, 0.884, -0.393, 0],
      ],
      1.48,
      [0, 0, 1],
      28,
    );
    // Layered outer flight feathers & raised coverts taper towards the tail.
    for (let i = 0; i < 4; i++) {
      const u = 1.009 + i * 0.124 - i * i * 0.011,
        z = 0.412 - i * 0.092;
      sweep(
        i % 2 ? "wing" : "lapel",
        [
          [s * (u - 0.1), 1.534 + i * 0.076, z - 0.037, 0],
          [s * (u + 0.076), 1.312 + i * 0.081, z + 0.031, 0.124],
          [s * (u + 0.087), 1.161 + i * 0.072, z + 0.022, 0.104],
          [s * (u + 0.083), 1.01 + i * 0.069, z - 0.067, 0.081],
          [s * (u + 0.044), 0.881 + i * 0.069, z - 0.2, 0],
        ],
        0.7,
        [s * 0.6, 0, 1],
        14,
      );
    }
    for (let i = 0; i < 3; i++) {
      const u = 1.07 + i * 0.126,
        z = 0.416 - i * 0.126;
      sweep(
        i === 0 ? "wing" : "lapel",
        [
          [s * (u - 0.094), 1.935 + i * 0.052, z - 0.047, 0],
          [s * (u + 0.038), 1.68 + i * 0.061, z + 0.028, 0.116],
          [s * (u + 0.09), 1.458 + i * 0.067, z + 0.062, 0.105],
          [s * (u + 0.116), 1.196 + i * 0.051, z - 0.034, 0],
        ],
        0.6,
        [s * 0.673, 0, 0.823],
        18,
      );
    }
    // Two arcs of braided cord from the epaulette.
    for (let i = 0; i < 2; i++) {
      sweep(
        i ? "gilt" : "gold",
        [
          [s * 0.89, 2.382, 0.4, 0.024],
          [s * 0.951, 2.203 - i * 0.086, 0.455, 0.032],
          [s * 1.113, 2.128 - i * 0.089, 0.381, 0.03],
          [s * 1.24, 2.1 - i * 0.091, 0.213, 0.029],
          [s * 1.272, 2.129 - i * 0.095, 0.065, 0.028],
          [s * 1.166, 2.18 - i * 0.114, -0.244, 0.02],
          [s * 0.986, 2.234 - i * 0.088, -0.353, 0],
        ],
        1,
        [0, 1, 0],
      );
    }
    oval(
      "bronze",
      [s * 0.936, 2.358, 0.102],
      [0.334, 0.115, 0.423],
      0,
      -s * 0.507,
    );
    oval("gold", [s * 0.936, 2.39, 0.113], [0.33, 0.11, 0.433], 0, -s * 0.507);
    oval(
      "lapel",
      [s * 0.936, 2.419, 0.141],
      [0.3, 0.094, 0.372],
      0,
      -s * 0.507,
    );
    oval("gilt", [s * 0.956, 2.369, 0.504], [0.066, 0.067, 0.042]);
    // Split facing in the two colours of a ceremonial sash.
    const sash = s < 0 ? "band" : "crimson";
    sweep(
      sash,
      [
        [s * 0.566, 2.738, 0.51, 0.03],
        [s * 0.441, 2.462, 0.77, 0.103],
        [s * 0.285, 2.156, 0.884, 0.107],
        [s * 0.272, 1.782, 0.883, 0.105],
        [s * 0.301, 1.24, 0.816, 0.109],
        [s * 0.349, 0.71, 0.665, 0.102],
        [s * 0.351, 0.635, 0.65, 0.094],
      ],
      0.46,
    );
    sweep(
      "gilt",
      [
        [s * 0.477, 2.638, 0.598, 0.012],
        [s * 0.308, 2.373, 0.839, 0.019],
        [s * 0.176, 2.089, 0.891, 0.022],
        [s * 0.168, 1.777, 0.888, 0.023],
        [s * 0.197, 1.234, 0.819, 0.022],
        [s * 0.25, 0.657, 0.653, 0.023],
      ],
      1,
      [0, 0, 1],
      8,
    );
    // Roll of the lapels and their notched upper flaps.
    sweep(
      "lapel",
      [
        [s * 0.543, 2.823, 0.13, 0.01],
        [s * 0.648, 2.697, 0.392, 0.128],
        [s * 0.621, 2.543, 0.655, 0.155],
        [s * 0.513, 2.327, 0.781, 0.128],
        [s * 0.389, 2.058, 0.867, 0.008],
      ],
      0.42,
      [0, 0, 1],
      20,
    );
    sweep(
      "wing",
      [
        [s * 0.537, 2.795, 0.328, 0.014],
        [s * 0.707, 2.613, 0.478, 0.134],
        [s * 0.837, 2.511, 0.496, 0.012],
      ],
      0.52,
    );
    sweep("gold", [
      [s * 0.668, 2.71, 0.3, 0.01],
      [s * 0.742, 2.583, 0.592, 0.018],
      [s * 0.649, 2.394, 0.734, 0.015],
      [s * 0.4, 2.063, 0.867, 0.009],
    ]);
    sweep(
      "collar",
      [
        [s * 0.476, 2.748, 0.465, 0.03],
        [s * 0.323, 2.576, 0.708, 0.128],
        [s * 0.173, 2.433, 0.823, 0.133],
        [s * 0.111, 2.21, 0.878, 0],
      ],
      0.5,
    );
  }
  relief(
    "onyx",
    [
      [0, 0.14],
      [-0.14, 0.093],
      [-0.085, -0.05],
      [0, -0.12],
      [0.085, -0.05],
      [0.14, 0.093],
    ],
    [0, 2.387, 0.827],
    0.105,
    0.025,
  );
  oval("gilt", [0, 2.405, 0.951], [0.069, 0.069, 0.027]);
  oval("ruby", [0, 2.405, 0.968], [0.046, 0.046, 0.026]);
  // Suspended long tablet. A cut-out clasp, rays, and enamel inlay are
  // large enough to stay distinct at the table's normal viewing distance.
  const t = -0.074;
  for (const s of sides) {
    sweep("gold", [
      [0, 2.333, 0.94, 0.04],
      [t + s * 0.091, 2.241, 0.967, 0.043],
      [t + s * 0.11, 2.12, 0.98, 0.038],
      [t + s * 0.081, 2.03, 0.995, 0.038],
    ]);
  }
  relief("bronze", plaque(0.248, 0.636, 0.09), [t, 1.482, 0.832], 0.164, 0.055);
  relief("gilt", plaque(0.238, 0.625, 0.088), [t, 1.482, 0.988], 0.054, 0.039);
  relief("onyx", plaque(0.19, 0.551, 0.071), [t, 1.479, 1.04], 0.014, 0.009);
  relief("gold", plaque(0.169, 0.443, 0.06), [t, 1.404, 1.053], 0.021, 0.017);
  relief("onyx", plaque(0.106, 0.05, 0.015), [t, 1.942, 1.048], 0.027, 0.012);
  relief("gilt", plaque(0.048, 0.108, 0.016), [t, 2.05, 1.062], 0.038, 0.018);
  relief("bronze", star(0.139, 0.2), [t, 1.532, 1.073], 0.015, 0.009);
  relief("gilt", star(0.094, 0.144), [t, 1.532, 1.083], 0.026, 0.019);
  for (let i = 0; i < 3; i++)
    relief(
      "bronze",
      plaque(0.094 - i * 0.022, 0.011, 0.006),
      [t, 1.262 - i * 0.074, 1.073],
      0.01,
      0.005,
    );
  // Highlight the hinge pin and round out the edges of the bail.
  for (const s of sides)
    oval("gilt", [t + s * 0.122, 1.944, 1.087], [0.022, 0.022, 0.016]);
  // Medal worn on the near breast, staggered service ribbons above it.
  const shield: Point[] = [
    [0, 0.302],
    [-0.172, 0.32],
    [-0.307, 0.19],
    [-0.273, 0.022],
    [-0.296, -0.132],
    [-0.253, -0.229],
    [-0.093, -0.324],
    [0, -0.406],
    [0.093, -0.324],
    [0.253, -0.229],
    [0.296, -0.132],
    [0.273, 0.022],
    [0.307, 0.19],
    [0.172, 0.32],
  ];
  const medalYaw = 0.38;
  const badge = (x: number, y: number, h: number): Vec3 => [
    0.683 + x * cos(medalYaw) + h * sin(medalYaw),
    1.534 + y,
    0.751 - x * sin(medalYaw) + h * cos(medalYaw),
  ];
  for (let i = 0; i < 2; i++) {
    const y = 0.408 + i * 0.138;
    relief(
      "onyx",
      plaque(0.292, 0.072, 0.02),
      badge(0, y, -0.127),
      0.149,
      0.019,
      medalYaw,
    );
    relief(
      i ? "gilt" : "gold",
      plaque(0.273, 0.049, 0.012),
      badge(0, y, 0.02),
      0.031,
      0.012,
      medalYaw,
    );
    for (const j of [-1, 0, 1])
      relief(
        j === 0 ? "crimson" : "onyx",
        plaque(j === 0 ? 0.043 : 0.018, 0.049, 0.006),
        badge(j * 0.171, y, 0.05),
        0.009,
        0.004,
        medalYaw,
      );
  }
  relief("bronze", shield, badge(0, 0, -0.156), 0.197, 0.048, medalYaw);
  relief("gilt", inset(shield, 0.99), badge(0, 0, 0.04), 0.065, 0.05, medalYaw);
  relief(
    "gold",
    inset(shield, 0.805),
    badge(0, 0, 0.103),
    0.032,
    0.02,
    medalYaw,
  );
  relief(
    "onyx",
    star(0.205, 0.251),
    badge(0, 0.008, 0.133),
    0.025,
    0.013,
    medalYaw,
  );
  relief(
    "ruby",
    [
      [0, 0.108],
      [-0.078, 0],
      [0, -0.108],
      [0.078, 0],
    ],
    badge(0, 0.01, 0.154),
    0.052,
    0.048,
    medalYaw,
  );
  for (const s of sides) {
    for (let i = 0; i < 3; i++) {
      const v = 0.14 - i * 0.123;
      relief(
        "gilt",
        [
          [0, 0.044],
          [-0.024, 0],
          [0, -0.044],
          [0.024, 0],
        ],
        badge(s * 0.176, v, 0.134),
        0.019,
        0.015,
        medalYaw,
      );
    }
  }

  // One profile from the cravat to the crown. The changing centre of
  // each ring gives the breast its forward lean without a separate neck.
  body(
    "porcelain",
    [
      [2.43, 0, 0, 0.083],
      [2.566, 0.493, 0.475, 0.113],
      [2.749, 0.662, 0.568, 0.095],
      [2.944, 0.689, 0.602, 0.116],
      [3.183, 0.736, 0.689, 0.176],
      [3.475, 0.763, 0.738, 0.193],
      [3.834, 0.702, 0.677, 0.183],
      [4.073, 0.563, 0.551, 0.166],
      [4.227, 0.346, 0.349, 0.138],
      [4.291, 0.15, 0.162, 0.132],
      [4.3, 0, 0, 0.13],
    ],
    64,
  );
  // Overlapping throat vanes follow the breast instead of forming a
  // separate neck. Their tips only just break the smooth profile.
  for (const s of sides) {
    for (let i = 0; i < 4; i++) {
      const a = i * 0.148;
      sweep(
        i % 2 ? "opal" : "throat",
        [
          [s * (0.284 + a * 0.82), 3.02, 0.492 - a * 0.71, 0],
          [s * (0.24 + a * 0.84), 2.849 + a * 0.283, 0.659 - a * 0.579, 0.062],
          [s * (0.095 + a * 0.9), 2.73 + a * 0.234, 0.68 - a * 0.434, 0.083],
          [s * (0.04 + a * 0.93), 2.648 + a * 0.165, 0.681 - a * 0.329, 0.055],
          [s * (0.01 + a * 0.922), 2.568 + a * 0.26, 0.657 - a * 0.225, 0],
        ],
        0.34,
        [s * a, 0, 1],
      );
    }
  }
  for (const s of sides) {
    // Lacquered crest. Multiple leaves, recurved silhouette and inner red vein.
    sweep(
      "onyx",
      [
        [s * 0.319, 4.11, 0.309, 0.131],
        [s * 0.505, 4.269, 0.264, 0.143],
        [s * 0.697, 4.414, 0.161, 0.139],
        [s * 0.815, 4.627, 0.108, 0.114],
        [s * 0.81, 4.843, 0.072, 0.071],
        [s * 0.744, 5.022, 0.04, 0],
      ],
      0.74,
      [0, 0, 1],
      24,
    );
    sweep(
      "crimson",
      [
        [s * 0.387, 4.166, 0.405, 0.014],
        [s * 0.58, 4.307, 0.333, 0.065],
        [s * 0.758, 4.487, 0.239, 0.085],
        [s * 0.85, 4.683, 0.171, 0.062],
        [s * 0.819, 4.846, 0.116, 0.034],
        [s * 0.744, 5.018, 0.048, 0],
      ],
      0.55,
      [0, 0, 1],
      16,
    );
    sweep(
      "scarlet",
      [
        [s * 0.698, 4.411, 0.288, 0],
        [s * 0.78, 4.545, 0.233, 0.021],
        [s * 0.859, 4.725, 0.189, 0.018],
        [s * 0.78, 4.95, 0.082, 0],
      ],
      0.57,
    );
    sweep(
      "ebony",
      [
        [s * 0.287, 4.129, 0.391, 0.088],
        [s * 0.411, 4.369, 0.285, 0.124],
        [s * 0.482, 4.506, 0.151, 0.094],
        [s * 0.429, 4.588, 0.048, 0],
      ],
      0.73,
    );
    sweep(
      "lapel",
      [
        [s * 0.238, 4.162, 0.467, 0.017],
        [s * 0.362, 4.304, 0.401, 0.066],
        [s * 0.385, 4.477, 0.304, 0],
      ],
      0.63,
    );
    // Eyes are inset into the face, with a slim porcelain ring and a
    // domed glass pupil. Specular points remain visible on small screens.
    const theta = s * 0.624;
    const eye = (p: Paint, r: number, d: number, h: number) => {
      oval(
        p,
        [s * 0.431 + h * sin(theta), 3.662, 0.731 + h * cos(theta)],
        [r, r * 1.034, d],
        theta,
        0,
        32,
      );
    };
    eye("shadow", 0.241, 0.062, 0);
    eye("ivory", 0.221, 0.064, 0.015);
    eye("iris", 0.157, 0.055, 0.043);
    eye("glass", 0.143, 0.058, 0.058);
    oval(
      "gloss",
      [
        s * 0.431 + 0.112 * sin(theta) - 0.046 * cos(theta),
        3.719,
        0.731 + 0.112 * cos(theta) + 0.046 * sin(theta),
      ],
      [0.037, 0.037, 0.011],
      theta,
    );
    oval(
      "ivory",
      [
        s * 0.431 + 0.116 * sin(theta) + 0.046 * cos(theta),
        3.607,
        0.731 + 0.116 * cos(theta) - 0.046 * sin(theta),
      ],
      [0.014, 0.014, 0.006],
      theta,
    );
    oval(
      "ivory",
      [s * 0.093, 3.567, 0.901],
      [0.086, 0.06, 0.065],
      s * 0.22,
      -s * 0.322,
      24,
    );
  }
  // Curved upper and lower bill. The edge of the upper mandible turns
  // down past the lower at the tip rather than ending in a flat polygon.
  sweep(
    "onyx",
    [
      [0, 3.392, 0.841, 0.106],
      [0, 3.375, 0.987, 0.126],
      [0, 3.391, 1.115, 0.061],
      [0, 3.346, 1.178, 0],
    ],
    0.53,
    [0, 1, 0],
    20,
  );
  sweep(
    "ebony",
    [
      [0, 3.48, 0.839, 0.145],
      [0, 3.504, 0.965, 0.154],
      [0, 3.468, 1.11, 0.131],
      [0, 3.383, 1.204, 0.083],
      [0, 3.269, 1.241, 0],
    ],
    0.57,
    [0, 1, 0],
    28,
  );
  return faces;
}
