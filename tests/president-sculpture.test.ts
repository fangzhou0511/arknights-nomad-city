import { expect, test } from "vitest";
import { presidentSculpture } from "../apps/web/src/art/president-sculpture.ts";

test("大总统雕像顶点、收尖处与底座端面的法线可用于光照", () => {
  const mesh = presidentSculpture();
  const vertices = new Set(mesh.flatMap((face) => face.vertices));
  expect(vertices.size).toBeGreaterThan(0);
  for (const { position, normal } of vertices) {
    const length = Math.hypot(...normal);
    if (!position.every(Number.isFinite) || !(Math.abs(length - 1) < 1e-6)) {
      throw Error(`Invalid vertex at ${position}, normal ${normal}`);
    }
  }
});
