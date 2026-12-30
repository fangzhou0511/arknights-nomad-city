// Fresh storage on every run. Keep browser measurements separate from device data.
import { launch, isolated, origin } from "./browser.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
const browser = await launch();
const runs = [];
try {
  for (let i = 0; i < 3; i++) {
    const lab = await isolated(browser, "IP16/startup" + i, true);
    try {
      await lab.context.setOffline(true);
      const { page } = lab;
      await page.addInitScript(() => {
        const probe = () => {
          if (document.documentElement.dataset.ipad === "ready")
            window.workersReady ??= performance.now();
          const start = document.querySelector(".dusk-menu button");
          if (start?.getClientRects().length && !start.disabled)
            window.interactive ??= performance.now();
          if (!window.workersReady || !window.interactive)
            requestAnimationFrame(probe);
        };
        requestAnimationFrame(probe);
      });
      await page.goto(origin);
      await page.waitForFunction(
        () => window.workersReady && window.interactive,
      );
      const marks = await page.evaluate(() => ({
        serviceAndAI: Math.round(window.workersReady),
        menu: Math.round(window.interactive),
        window: [innerWidth, innerHeight],
      }));
      runs.push(marks);
      assert.deepEqual(lab.blocked, []);
      assert.deepEqual(lab.errors, []);
      writeFileSync(
        join(lab.dir, "../startup.json"),
        JSON.stringify(
          { browser: browser.version(), milliseconds: runs },
          null,
          2,
        ),
      );
    } finally {
      await lab.close();
    }
  }
  console.log("PASS", runs);
} finally {
  await browser.close();
}
