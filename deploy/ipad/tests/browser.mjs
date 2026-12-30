import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { resolve, sep } from "node:path";
import { mkdirSync, statSync, writeFileSync } from "node:fs";

export const origin = "http://127.0.0.1:3011";
export const www = fileURLToPath(
  new URL(
    process.env.NOMAD_TEST_CLIENT === "mac"
      ? "../../../.data/mac/www/"
      : "../../../.data/ipad/www/",
    import.meta.url,
  ),
);
export const launch = () =>
  chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" });

export async function isolated(
  browser,
  suite,
  mobile = false,
  site = www,
  hasTouch = true,
) {
  const dir = resolve(site, "../reports", suite);
  mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({
    hasTouch,
    isMobile: mobile,
    viewport: { width: 1194, height: 834 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  const requested = [],
    blocked = [],
    faults = new Set(),
    errors = [];
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    // Never log a query, room code, seat credential or response body.
    const label = path.replace(/^\/room\/[A-Z0-9]{6}/, "/room/:id");
    const file = resolve(
      site,
      path === "/" || label === "/room/:id"
        ? "index.html"
        : decodeURIComponent(path.slice(1)),
    );
    if (
      url.origin !== origin ||
      !file.startsWith(site + (site.endsWith(sep) ? "" : sep)) ||
      !statSync(file, { throwIfNoEntry: false })?.isFile()
    ) {
      blocked.push(url.origin === origin ? label : "external");
      return route.abort();
    }
    requested.push(label);
    if (faults.has(path)) return route.abort();
    return route.fulfill({
      path: file,
      headers: { "Cache-Control": "no-store" },
    });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
  return {
    context,
    page,
    dir,
    faults,
    blocked,
    requested,
    errors,
    ready: () =>
      page.locator("html[data-ipad=ready]").waitFor({ state: "attached" }),
    async close() {
      writeFileSync(
        resolve(dir, "network.json"),
        JSON.stringify({ requested, blocked, errors }, null, 2),
      );
      await context.close();
    },
  };
}
