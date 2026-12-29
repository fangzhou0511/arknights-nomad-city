// 用电脑上的 Edge 模拟 20:9 横屏手机（915×412，左边留 48 像素刘海）。先开 serve.mjs。
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { play, rooms, swapDecision } from "./page-tools.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
export const { chromium } = createRequire(resolve(repo, "package.json"))(
  "@playwright/test",
);

export async function open({
  port = 3030,
  width = 915,
  height = 412,
  notch = 48,
  side = process.env.NOTCH ?? "left",
} = {}) {
  const home = `http://localhost:${port}`;
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || undefined,
    args: (process.env.BROWSER_ARGS ?? "").split(" ").filter(Boolean),
  });
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1.5,
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const cdp = await context.newCDPSession(page);
  // 环境变量 NOTCH=right 换成右边刘海，NOTCH=none 没有刘海。
  if (notch && side !== "none")
    await cdp.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { [side]: notch, [side + "Max"]: notch },
    });
  // 环境变量 MOTION=calm 或 off：用「显示与省电」的那一档来测。
  if (process.env.MOTION)
    await page.addInitScript(
      (m) => localStorage.setItem("nomad:motion", m),
      process.env.MOTION,
    );
  await page.goto(home);
  const visit = async (id) => {
    await page.goto(`${home}/room/${id}`);
    await page.waitForTimeout(3000);
  };
  return {
    page,
    cdp,
    errors,
    visit,
    close: () => browser.close(),
    shot: (path) => page.screenshot({ path }),
    play: (o) =>
      page.evaluate(play, {
        ...o,
        until: String(o.until),
        prefer: String(o.prefer ?? null),
      }),
    rooms: (o) => page.evaluate(rooms, o),
    show: async (o) => {
      await page.goto(home + "/favicon.svg");
      const result = await page.evaluate(swapDecision, o);
      await visit(o.id);
      return result;
    },
  };
}
