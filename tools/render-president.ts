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
/** Orthographic mesh rendering happens at build time, with no WebGL or frame loop. */
export function renderPresident() {
  const width = 360,
    height = 520,
    aa = 2,
    w = width * aa,
    h = height * aa;
  const rgba = new Uint8Array(w * h * 4),
    depths = new Float32Array(w * h).fill(-Infinity);
  const yaw = -0.28,
    pitch = 0.13;
  const rotate = (p: Vec3): Vec3 => {
    const x = p[0] * Math.cos(yaw) + p[2] * Math.sin(yaw),
      z = -p[0] * Math.sin(yaw) + p[2] * Math.cos(yaw);
    return [
      x,
      p[1] * Math.cos(pitch) - z * Math.sin(pitch),
      p[1] * Math.sin(pitch) + z * Math.cos(pitch),
    ];
  };
  const light = unit([-0.65, 1.1, 1.5]),
    fill = unit([1, 0.1, 0.5]),
    half = unit([light[0], light[1], light[2] + 1]);
  const scale = 110 * aa;
  for (const face of presidentSculpture()) {
    const points = face.vertices.map((v) => {
      const p = rotate(v.position);
      return [w / 2 + p[0] * scale, h - 34 * aa - p[1] * scale, p[2]] as Vec3;
    });
    const normals = face.vertices.map((v) => rotate(v.normal));
    const [a, b, c] = points;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 0.0001) continue;
    const material = PRESIDENT_MATERIALS[face.material];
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
          index = y * w + x;
        if (z < depths[index]) continue;
        depths[index] = z;
        let n = unit(
          normals[0].map(
            (n, i) => n * u + normals[1][i] * v + normals[2][i] * t,
          ) as Vec3,
        );
        if (n[2] < 0) n = n.map((n) => -n) as Vec3;
        const lighting =
          0.44 +
          0.48 * Math.max(0, dot(n, light)) +
          0.1 * Math.max(0, dot(n, fill));
        const spec =
          material.shine * Math.pow(Math.max(0, dot(n, half)), 35) * 130;
        for (let i = 0; i < 3; i++)
          rgba[index * 4 + i] = Math.min(
            255,
            material.color[i] * lighting + spec,
          );
        rgba[index * 4 + 3] = 255;
      }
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
