import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.each([
  ["1", "/", true],
  ["1", "/local/", true],
  ["1", "/online/0123456789abcdef/", false],
  ["", "/", false],
] as const)("bundled cards %s at %s", async (flag, pathname, expected) => {
  vi.stubEnv("VITE_BUNDLED_FANS", flag);
  vi.stubGlobal("location", { pathname });
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { getItem: () => null, setItem });
  const { roomInventory } = await import("../apps/web/src/platform-check.ts");
  const { installed } = await import("../apps/web/src/diy.ts");
  const cards = roomInventory("ABC123");
  expect(cards.includes("entrepreneur-caster-agent")).toBe(expected);
  expect(cards.some((id) => id.startsWith("mod-"))).toBe(false);
  expect(installed()).toEqual([]);
  expect(setItem).not.toHaveBeenCalled();
});