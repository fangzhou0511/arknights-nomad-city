// Editable miniature, in centimetre-like model units, Y up and +Z forward.
// The bird, formal coat and medallion follow the tabletop president's silhouette.
export type Vec3 = [number, number, number];
export type SculptVertex = { position: Vec3; normal: Vec3 };
export type SculptFace = {
  vertices: [SculptVertex, SculptVertex, SculptVertex];
  material: string;
};
export const PRESIDENT_MATERIALS: Record<
  string,
  { color: Vec3; shine: number }
> = {
  pewter: { color: [137, 164, 173], shine: 0.2 },
  throat: { color: [113, 148, 154], shine: 0.15 },
  coat: { color: [42, 49, 53], shine: 0.18 },
  lapel: { color: [64, 70, 72], shine: 0.28 },
  black: { color: [19, 26, 29], shine: 0.35 },
  red: { color: [129, 49, 54], shine: 0.2 },
  white: { color: [221, 227, 217], shine: 0.18 },
  gold: { color: [211, 168, 70], shine: 0.7 },
  brass: { color: [140, 108, 54], shine: 0.55 },
  pedestal: { color: [31, 38, 41], shine: 0.32 },
};
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return v.map((n) => n / l) as Vec3;
};
const sub = (a: Vec3, b: Vec3): Vec3 => a.map((n, i) => n - b[i]) as Vec3;
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export function presidentSculpture(): SculptFace[] {
  const faces: SculptFace[] = [];
  function triangle(a: Vec3, b: Vec3, c: Vec3, material: string) {
    const normal = unit(cross(sub(b, a), sub(c, a)));
    faces.push({
      vertices: [a, b, c].map((position) => ({
        position,
        normal,
      })) as SculptFace["vertices"],
      material,
    });
  }
  function sphere(center: Vec3, radius: Vec3, material: string, tilt = 0) {
    const rotate = (v: Vec3): Vec3 => [
      v[0] * Math.cos(tilt) - v[1] * Math.sin(tilt),
      v[0] * Math.sin(tilt) + v[1] * Math.cos(tilt),
      v[2],
    ];
    const vertex = (lat: number, lon: number): SculptVertex => {
      const angle = (lat * Math.PI) / 18,
        theta = (lon * Math.PI) / 14;
      const p: Vec3 = [
        Math.sin(angle) * Math.cos(theta),
        Math.cos(angle),
        Math.sin(angle) * Math.sin(theta),
      ];
      return {
        position: rotate(p.map((n, i) => n * radius[i]) as Vec3).map(
          (n, i) => n + center[i],
        ) as Vec3,
        normal: unit(rotate(p.map((n, i) => n / radius[i]) as Vec3)),
      };
    };
    for (let lat = 0; lat < 18; lat++)
      for (let lon = 0; lon < 28; lon++) {
        const a = vertex(lat, lon),
          b = vertex(lat + 1, lon),
          c = vertex(lat + 1, lon + 1),
          d = vertex(lat, lon + 1);
        if (lat !== 0) faces.push({ vertices: [a, b, d], material });
        if (lat !== 17) faces.push({ vertices: [b, c, d], material });
      }
  }
  function tube(
    path: { center: Vec3; radius: number }[],
    material: string,
    sides = 20,
  ) {
    // The rings follow Y. Used for the plinth, toes, and swept crown feathers.
    for (let j = 0; j < path.length - 1; j++)
      for (let i = 0; i < sides; i++) {
        const ring = (n: number, angle: number): Vec3 => [
          path[n].center[0] + Math.cos(angle) * path[n].radius,
          path[n].center[1],
          path[n].center[2] + Math.sin(angle) * path[n].radius,
        ];
        const a = ring(j, (i * 2 * Math.PI) / sides),
          b = ring(j + 1, (i * 2 * Math.PI) / sides),
          c = ring(j + 1, ((i + 1) * 2 * Math.PI) / sides),
          d = ring(j, ((i + 1) * 2 * Math.PI) / sides);
        triangle(a, c, b, material);
        triangle(a, d, c, material);
      }
  }
  function plate(
    points: [number, number][],
    z: number,
    depth: number,
    material: string,
  ) {
    const front = points.map(([x, y]): Vec3 => [x, y, z]);
    const back = points.map(([x, y]): Vec3 => [x, y, z - depth]);
    for (let i = 1; i < front.length - 1; i++)
      triangle(front[0], front[i], front[i + 1], material);
    for (let i = 0; i < front.length; i++) {
      const j = (i + 1) % front.length;
      triangle(front[i], back[i], back[j], material);
      triangle(front[i], back[j], front[j], material);
    }
  }
  // Three turned plinth levels with a narrow brass reveal.
  tube(
    [
      { center: [0, 0.02, 0], radius: 0 },
      { center: [0, 0.02, 0], radius: 1.02 },
      { center: [0, 0.12, 0], radius: 1.02 },
      { center: [0, 0.18, 0], radius: 0.96 },
      { center: [0, 0.18, 0], radius: 0 },
    ],
    "pedestal",
    48,
  );
  tube(
    [
      { center: [0, 0.18, 0], radius: 0.96 },
      { center: [0, 0.205, 0], radius: 0.96 },
    ],
    "gold",
    48,
  );
  tube(
    [
      { center: [0, 0.205, 0], radius: 0 },
      { center: [0, 0.205, 0], radius: 0.93 },
      { center: [0, 0.28, 0], radius: 0.88 },
      { center: [0, 0.28, 0], radius: 0 },
    ],
    "lapel",
    48,
  );
  for (const s of [-1, 1]) {
    sphere([s * 0.32, 0.39, 0.12], [0.16, 0.23, 0.14], "red");
    for (let i = -1; i <= 1; i++)
      sphere(
        [s * 0.32 + i * 0.095, 0.31, 0.29],
        [0.055, 0.048, 0.24],
        "red",
        i * 0.08,
      );
  }
  sphere([0, 1.45, -0.04], [0.87, 1.08, 0.61], "coat");
  sphere([0, 1.44, 0.49], [0.38, 0.93, 0.18], "black");
  // Short wing sleeves and layered feather tips.
  for (const s of [-1, 1]) {
    sphere([s * 0.73, 1.39, -0.04], [0.3, 0.71, 0.39], "coat", s * 0.21);
    for (let i = 0; i < 3; i++)
      sphere(
        [s * (0.58 + i * 0.12), 0.81 + i * 0.05, 0.12],
        [0.18, 0.22, 0.27],
        "lapel",
        s * 0.5,
      );
  }
  plate(
    [
      [-0.64, 2.05],
      [-0.26, 2.43],
      [-0.04, 1.91],
      [-0.26, 0.63],
      [-0.34, 1.81],
    ],
    0.59,
    0.07,
    "red",
  );
  plate(
    [
      [0.64, 2.05],
      [0.26, 2.43],
      [0.04, 1.91],
      [0.26, 0.63],
      [0.34, 1.81],
    ],
    0.59,
    0.07,
    "red",
  );
  plate(
    [
      [-0.68, 2.17],
      [-0.3, 2.48],
      [-0.08, 1.93],
      [-0.4, 2.1],
      [-0.29, 1.77],
    ],
    0.62,
    0.08,
    "lapel",
  );
  plate(
    [
      [0.68, 2.17],
      [0.3, 2.48],
      [0.08, 1.93],
      [0.4, 2.1],
      [0.29, 1.77],
    ],
    0.62,
    0.08,
    "lapel",
  );
  plate(
    [
      [-0.3, 2.42],
      [0.3, 2.42],
      [0, 1.98],
    ],
    0.65,
    0.04,
    "white",
  );
  plate(
    [
      [-0.07, 2.34],
      [0.07, 2.34],
      [0.09, 2.22],
      [0, 2.12],
      [-0.09, 2.22],
    ],
    0.69,
    0.04,
    "black",
  );
  // Gold neck chain and long ceremonial tag.
  for (let i = 0; i < 13; i++) {
    const y = 2.14 - i * 0.067;
    sphere(
      [-0.05 - 0.05 * Math.sin(i * 0.18), y, 0.675],
      [0.044, 0.045, 0.024],
      "gold",
    );
  }
  plate(
    [
      [-0.22, 1.57],
      [0.1, 1.57],
      [0.13, 0.74],
      [-0.02, 0.63],
      [-0.23, 0.74],
    ],
    0.73,
    0.075,
    "gold",
  );
  plate(
    [
      [-0.16, 1.45],
      [0.04, 1.45],
      [0.04, 0.82],
      [-0.05, 0.74],
      [-0.16, 0.82],
    ],
    0.742,
    0.01,
    "brass",
  );
  plate(
    [
      [-0.14, 1.4],
      [0.025, 1.4],
      [0.025, 1.31],
      [-0.14, 1.31],
    ],
    0.75,
    0.01,
    "black",
  );
  for (let i = 0; i < 4; i++)
    plate(
      [
        [-0.12, 1.23 - i * 0.085],
        [0.01, 1.23 - i * 0.085],
        [0.01, 1.21 - i * 0.085],
        [-0.12, 1.21 - i * 0.085],
      ],
      0.752,
      0.01,
      "gold",
    );
  // Shield badge with a raised wing motif and two service ribbons.
  plate(
    [
      [0.32, 1.53],
      [0.49, 1.62],
      [0.66, 1.53],
      [0.69, 1.18],
      [0.49, 1.03],
      [0.29, 1.18],
    ],
    0.59,
    0.07,
    "gold",
  );
  plate(
    [
      [0.35, 1.49],
      [0.49, 1.55],
      [0.62, 1.49],
      [0.63, 1.21],
      [0.49, 1.1],
      [0.34, 1.21],
    ],
    0.603,
    0.01,
    "brass",
  );
  plate(
    [
      [0.34, 1.4],
      [0.49, 1.34],
      [0.62, 1.45],
      [0.54, 1.25],
      [0.49, 1.18],
      [0.43, 1.28],
    ],
    0.62,
    0.025,
    "gold",
  );
  for (let i = 0; i < 2; i++) {
    plate(
      [
        [0.28, 1.93 - i * 0.13],
        [0.69, 1.93 - i * 0.13],
        [0.69, 1.84 - i * 0.13],
        [0.28, 1.84 - i * 0.13],
      ],
      0.55,
      0.04,
      "gold",
    );
    for (const x of [0.33, 0.5, 0.59])
      plate(
        [
          [x, 1.93 - i * 0.13],
          [x + 0.025, 1.93 - i * 0.13],
          [x + 0.025, 1.84 - i * 0.13],
          [x, 1.84 - i * 0.13],
        ],
        0.558,
        0.01,
        "black",
      );
  }
  sphere([0, 2.61, 0.025], [0.48, 0.49, 0.42], "throat");
  sphere([-0.02, 3.11, 0.08], [0.61, 0.72, 0.55], "pewter");
  // Hooked charcoal beak, pale cere, porcelain eye rings.
  sphere([-0.04, 3.16, 0.597], [0.15, 0.095, 0.072], "white");
  sphere([-0.04, 3.03, 0.64], [0.13, 0.155, 0.17], "black", -0.12);
  plate(
    [
      [-0.15, 3.04],
      [0.04, 3.04],
      [-0.08, 2.87],
    ],
    0.78,
    0.13,
    "black",
  );
  for (const s of [-1, 1]) {
    sphere([s * 0.32, 3.27, 0.526], [0.18, 0.201, 0.077], "white");
    sphere([s * 0.32, 3.274, 0.591], [0.126, 0.149, 0.043], "black");
    sphere([s * 0.32 - 0.033, 3.324, 0.632], [0.033, 0.036, 0.011], "white");
  }
  for (const s of [-1, 1]) {
    const path = [
      { center: [s * 0.29, 3.64, 0.01] as Vec3, radius: 0.18 },
      { center: [s * 0.5, 3.84, -0.02] as Vec3, radius: 0.16 },
      { center: [s * 0.58, 4.05, 0.01] as Vec3, radius: 0.1 },
      { center: [s * 0.53, 4.25, 0.04] as Vec3, radius: 0.018 },
    ];
    tube(path, "coat");
    tube(
      path.map((p) => ({
        center: [
          p.center[0],
          p.center[1],
          p.center[2] + p.radius * 0.73,
        ] as Vec3,
        radius: p.radius * 0.42,
      })),
      "red",
      12,
    );
  }
  return faces;
}
