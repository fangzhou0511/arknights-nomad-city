import { defineConfig } from "vitest/config";
import { primePieceAsset } from "./tools/render-prime-piece.ts";
import { presidentPieceAsset } from "./tools/render-president.ts";
export default defineConfig({
  // Parts of the page some tests read import the pieces, as the web build does.
  plugins: [primePieceAsset(), presidentPieceAsset()],
  test: {
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
    testTimeout: 20000,
  },
});
