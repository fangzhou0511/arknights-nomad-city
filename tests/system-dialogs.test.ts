import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("系统弹窗", () => {
  it("网页里不用浏览器自带的弹窗，要问玩家就用 components/Ask.tsx", () => {
    const root = new URL("../apps/web/src/", import.meta.url);
    const found = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) =>
        /(?<![\w.])(?:window\.|globalThis\.)?(?:alert|confirm|prompt)\(/.test(
          readFileSync(new URL(file.replaceAll("\\", "/"), root), "utf8"),
        ),
      );
    expect(found).toEqual([]);
  });
});
