import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** The old score picture, a crop of the board, is only a yellow ring when small. */
it("界面不再用旧的分数图，分数一律画成带星的六边形", () => {
  const users = readdirSync("apps/web/src", { recursive: true })
    .map((f) => `apps/web/src/${String(f).replaceAll("\\", "/")}`)
    .filter((f) => /\.(tsx?|css)$/.test(f))
    .filter((f) => {
      const code = readFileSync(f, "utf8");
      return (
        code.includes("resource-score.webp") ||
        // A name put together from the kind would find it as well.
        (code.includes("/assets/resource-${") &&
          !f.endsWith("components/TablePieces.tsx") &&
          !f.endsWith("components/HelpCenter.tsx"))
      );
    });
  expect(users).toEqual([]);
});
