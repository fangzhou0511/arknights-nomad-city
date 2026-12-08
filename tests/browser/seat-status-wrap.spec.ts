import { test, expect } from "./fixtures/test.ts";
import { fixture } from "./fixtures/table.ts";

for (const width of [1366, 1024]) {
  test(`企业家列表窄到要换行时，「手牌 4」等标签与数字整体换行，不被拆开（${width} 宽）`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 768 });
    await fixture(page, "actions", 4);
    const seats = page.locator(".entrepreneur-info");
    await expect(seats).toHaveCount(4, { timeout: 20000 });
    // Narrow the seats until the status no longer fits on one line.
    await page.addStyleTag({
      content: ".entrepreneur-info { max-width: 128px !important; }",
    });
    const status = seats.first().locator("> small").nth(0);
    await expect(status).toContainText("可用标记");
    await expect(status).toContainText("手牌");
    const lines = await status.evaluate((e) => {
      const rect = e.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(e).lineHeight) || 16;
      return Math.round(rect.height / line);
    });
    expect(lines).toBeGreaterThan(1);
    // Every label stays on one line with its number.
    const facts = page.locator(
      ".entrepreneur-info .seat-fact, .entrepreneur-info .entrepreneur-special > span",
    );
    expect(await facts.count()).toBeGreaterThanOrEqual(8);
    const split = await facts.evaluateAll((all) =>
      all
        .filter((e) => {
          const range = document.createRange();
          range.selectNodeContents(e);
          const tops = new Set(
            [...range.getClientRects()]
              .filter((r) => r.width > 0)
              .map((r) => Math.round(r.top)),
          );
          return tops.size > 1;
        })
        .map((e) => e.textContent),
    );
    expect(split).toEqual([]);
    await seats.first().screenshot({
      path: `test-results/${info.project.name}-seat-status-wrap-${width}.png`,
    });
  });
}
