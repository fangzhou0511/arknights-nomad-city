import { crc32, deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import {
  PRESIDENT_MATERIALS,
  presidentSculpture,
  type Vec3,
} from "../apps/web/src/art/president-sculpture.ts";

const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return v.map((n) => n / l) as Vec3;
};
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function chunk(name: string, body: Buffer) {
  const bytes = Buffer.alloc(body.length + 12);
  bytes.writeUInt32BE(body.length);
  bytes.write(name, 4);
  body.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}
const light = unit([-0.77, 1.06, 1.12]);
const upper = unit([light[0], light[1], light[2] + 1]);
const edge = unit([1, 0.49, -0.54]);
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const spec = (n: Vec3, h: Vec3, power: number) =>
  Math.max(0, dot(n, h)) ** power;
type Material = keyof typeof PRESIDENT_MATERIALS;

// Two orthographic passes share the same rasterizer. Bake the depth seen
// from the key light first, then resolve the camera's visible surfaces.
function raster(
  mesh: ReturnType<typeof presidentSculpture>,
  w: number,
  h: number,
  project: (p: Vec3) => Vec3,
  rotate?: (n: Vec3) => Vec3,
) {
  const depth = new Float32Array(w * h).fill(-Infinity);
  const normals = new Float32Array(rotate ? w * h * 3 : 0);
  const paints: Material[] = [];
  for (const face of mesh) {
    const [a, b, c] = face.vertices.map((v) => project(v.position));
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-6) continue;
    const vectors = rotate && face.vertices.map((v) => rotate(v.normal));
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))),
      maxX = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))),
      maxY = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = minY; y <= maxY; y++)
      for (let x = minX; x <= maxX; x++) {
        const u =
          ((b[0] - x - 0.5) * (c[1] - y - 0.5) -
            (b[1] - y - 0.5) * (c[0] - x - 0.5)) /
          area;
        const v =
          ((c[0] - x - 0.5) * (a[1] - y - 0.5) -
            (c[1] - y - 0.5) * (a[0] - x - 0.5)) /
          area;
        const t = 1 - u - v;
        if (u < 0 || v < 0 || t < 0) continue;
        const z = u * a[2] + v * b[2] + t * c[2],
          i = y * w + x;
        if (z < depth[i]) continue;
        depth[i] = z;
        if (!vectors) continue;
        paints[i] = face.material;
        for (let j = 0; j < 3; j++)
          normals[i * 3 + j] =
            u * vectors[0][j] + v * vectors[1][j] + t * vectors[2][j];
      }
  }
  return { depth, normals, paints };
}

function shade(
  paint: Material,
  n: Vec3,
  p: Vec3,
  lit: number,
  ao: number,
): Vec3 {
  const { color, finish } = PRESIDENT_MATERIALS[paint];
  const [x, y, z] = n;
  const key = Math.max(0, dot(n, light)) * lit;
  const rim = Math.max(0, dot(n, edge)) ** 2;
  const fresnel = (1 - z) ** 3;
  const ambient = 0.47 + 0.125 * y + 0.05 * x;
  let value = ambient + 0.56 * key,
    shine = 0;
  // The raised trim reflects dark floor, amber horizon and the two studio
  // softboxes. Slight curvature across the stamped faces breaks flat areas.
  if (finish === "metal") {
    const rx = 2 * x * z + p[0] * 0.52,
      ry = 2 * y * z + p[1] * 0.47;
    const stripe = clamp(1 - Math.abs(rx * 1.48 + 0.742 + ry * 0.53) * 2.75);
    const sky = clamp((ry + 0.12) * 3);
    value =
      0.7 + 0.24 * sky + 0.27 * key + 0.18 * Math.cos(rx * 8 + ry * 8) * lit;
    shine =
      lit *
      (108 * stripe ** 2 +
        176 * spec(n, upper, 18) +
        87 * clamp(1 - Math.abs(ry - 0.34) * 6));
    shine +=
      90 * fresnel + 127 * rim + 59 * clamp(1 - Math.abs(rx - ry - 0.44) * 5);
  } else if (finish === "glass") {
    shine =
      lit * (22 * spec(n, upper, 9) + 145 * spec(n, upper, 108)) +
      47 * fresnel +
      rim * 69;
    if (paint === "glass")
      shine += 37 * clamp((y - 0.24) * 3) * clamp(1 - Math.abs(x + 0.14));
  } else if (finish === "satin") {
    shine =
      lit * (21 * spec(n, upper, 14) + 18 * spec(n, upper, 62)) +
      rim * 50 +
      fresnel * 15;
  } else {
    shine = lit * 22 * spec(n, upper, 11) + rim * 68 + fresnel * 16;
  }
  const bloom = paint === "gloss" ? 90 : 0;
  const warm = finish === "metal";
  const pearl = paint === "porcelain" || paint === "opal" || paint === "throat";
  const tint = pearl ? clamp((0.91 - p[1]) * 2.1) : 0;
  const iridescence = pearl
    ? Math.max(0, 1 - Math.abs(p[1] - 0.512 + p[0] * 0.066) * 5) ** 2
    : 0;
  const brdf = ao * value;
  return [
    brdf * (color[0] + 27 * iridescence - 14 * tint + 33 * tint * rim) +
      ao * (shine + 79 * rim + 13 * fresnel) +
      bloom,
    brdf * (color[1] + 15 * tint - 6 * key) +
      ao * (shine * (warm ? 0.91 : 1) + 12 * rim) +
      bloom,
    brdf * (color[2] + 36 * iridescence + 14 * tint - 10 * key) +
      ao * (shine * (warm ? 0.68 : 1.06) + 7 * ambient) +
      bloom,
  ];
}

/** Bake once per build. Only the RGBA sprite ships to the browser. */
export function renderPresident(yaw = -0.5, pitch = 0.135) {
  const width = 360,
    height = 520,
    aa = 2,
    w = width * aa,
    h = height * aa,
    scale = 96 * aa;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const mesh = presidentSculpture();
  function rotate([x, y, z]: Vec3): Vec3 {
    const d = -x * Math.sin(yaw) + z * Math.cos(yaw);
    return [
      x * Math.cos(yaw) + z * Math.sin(yaw),
      y * Math.cos(pitch) - d * Math.sin(pitch),
      y * Math.sin(pitch) + d * Math.cos(pitch),
    ];
  }
  function camera([x, y, z]: Vec3): Vec3 {
    return rotate([x, y - 2.49, z]);
  }
  const right = unit([light[2], 0, -light[0]]);
  const up: Vec3 = [
    right[2] * light[1],
    light[2] * right[0] - light[0] * right[2],
    -light[1] * right[0],
  ];
  const lightView = (p: Vec3): Vec3 => [
    h * 0.5 + scale * dot(right, p),
    h * 0.5 - scale * dot(up, p),
    dot(light, p),
  ];
  const shadow = raster(mesh, h, h, (v) => lightView(camera(v))).depth;
  const { depth, normals, paints } = raster(
    mesh,
    w,
    h,
    (v) => {
      const [x, y, z] = camera(v);
      return [w / 2 + x * scale, h / 2 - y * scale, z];
    },
    rotate,
  );
  // A fixed spiral keeps the soft shadow and local occlusion deterministic.
  const offsets: Vec3[] = Array.from({ length: 32 }, (_, i) => {
    const t = (i + 0.5) / 32,
      a = i * 2.399963;
    return [Math.cos(a), Math.sin(a), (0.014 + 0.28 * t * t) * scale];
  });
  for (let i = 0; i < depth.length; i++) {
    if (depth[i] === -Infinity) continue;
    const x = i % w,
      y = Math.floor(i / w);
    const p: Vec3 = [
      (x + 0.5 - w / 2) / scale,
      (h / 2 - y - 0.5) / scale,
      depth[i],
    ];
    const n = unit([normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]]);
    if (n[2] < 0) {
      n[0] *= -1;
      n[1] *= -1;
      n[2] *= -1;
    }
    const [sx, sy, sz] = lightView(p);
    const slope = Math.max(0.12, dot(n, light)),
      du = dot(n, right) / slope,
      dv = dot(n, up) / slope;
    let blocked = 0,
      nearby = 0;
    for (const [u, v, r] of offsets) {
      const dx = Math.round(u * r),
        dy = Math.round(v * r);
      if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h) {
        const dz = (depth[i + dx + dy * w] - p[2]) * scale;
        const length = Math.hypot(dx, dy, dz);
        if (length < scale * 0.35) {
          const above = n[0] * dx - n[1] * dy + n[2] * dz;
          nearby +=
            Math.max(0, above / length - 0.08) * (1 - length / (scale * 0.35));
        }
      }
      // Use the receiver plane at each shadow tap to avoid self-shadow stripes.
      const size = 1.2 + 0.22 * r;
      const lx = Math.floor(sx + size * u),
        ly = Math.floor(sy + size * v);
      const plane = sz + ((sx - lx - 0.5) * du + (ly + 0.5 - sy) * dv) / scale;
      if (shadow[ly * h + lx] > plane + 0.009) blocked++;
    }
    const ao = 1 - Math.min(0.65, (nearby * 2.08) / offsets.length);
    const color = shade(
      paints[i],
      n,
      p,
      1 - (0.76 * blocked) / offsets.length,
      ao,
    );
    for (let j = 0; j < 3; j++) rgba[4 * i + j] = color[j];
    rgba[i * 4 + 3] = 255;
  }
  const bytes = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const values = [0, 0, 0, 0];
      for (let sy = 0; sy < aa; sy++)
        for (let sx = 0; sx < aa; sx++) {
          const source = ((y * aa + sy) * w + x * aa + sx) * 4;
          for (let i = 0; i < 4; i++) values[i] += rgba[source + i];
        }
      const dest = y * (width * 4 + 1) + 1 + x * 4;
      for (let i = 0; i < 3; i++)
        bytes[dest + i] = values[3]
          ? Math.round((values[i] * 255) / values[3])
          : 0;
      bytes[dest + 3] = Math.round(values[3] / (aa * aa));
    }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(bytes, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
export function presidentPieceAsset(): Plugin {
  let production = false;
  return {
    name: "nomad-president-piece",
    enforce: "pre",
    configResolved(config) {
      production = config.command === "build";
    },
    resolveId(id) {
      if (id === "virtual:president-piece") return "\0nomad-president-piece";
    },
    load(id) {
      if (id !== "\0nomad-president-piece") return;
      this.addWatchFile(
        fileURLToPath(
          new URL(
            "../apps/web/src/art/president-sculpture.ts",
            import.meta.url,
          ),
        ),
      );
      const png = renderPresident();
      if (!production)
        return `export default "data:image/png;base64,${png.toString("base64")}"`;
      const file = this.emitFile({
        type: "asset",
        name: "president-sculpture.png",
        source: png,
      });
      return `export default import.meta.ROLLUP_FILE_URL_${file}`;
    },
  };
}
