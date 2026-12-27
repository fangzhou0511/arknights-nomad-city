import { test, expect } from "./fixtures/test.ts";

test("指南分包下载失败时可关闭窗口并继续使用首页", async ({ page }) => {
  await page.route("**/assets/HelpCenter-*.js", (route) => route.abort());
  await page.goto("/");
  const hero = page.locator(".home-hero");
  await hero.getByRole("button", { name: "拓荒指南", exact: true }).click();
  const error = page
    .getByRole("alert")
    .filter({ hasText: "拓荒指南暂时无法显示" });
  await expect(error.getByRole("button", { name: "刷新页面" })).toBeVisible();
  await error.getByRole("button", { name: "关闭窗口" }).click();
  await expect(page.getByRole("dialog", { name: "拓荒指南" })).toHaveCount(0);
  await expect(
    hero.getByRole("button", { name: "实操演习", exact: true }),
  ).toBeEnabled();
});

test("首页按需加载棋桌和指南，快速跳过时等演习脚本就绪再聚焦", async ({
  page,
}) => {
  const modules: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/\/(GameRoom|PracticeTable|HelpCenter)-[^/]+\.js$/.test(path))
      modules.push(path);
  });
  await page.goto("/");
  const start = page.getByRole("button", { name: "实操演习", exact: true });
  await expect(start).toBeVisible();
  expect(modules).toEqual([]);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/assets/PracticeTable-*.js", async (route) => {
    await pending;
    await route.continue();
  });
  try {
    await start.click();
    await expect(page.getByRole("dialog", { name: "实操推演" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "实操推演" })).toHaveCount(0);
    await expect(page.locator(".practice-guide-heading")).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.locator(".practice-guide-heading")).toBeFocused();
  expect(modules.some((path) => path.includes("/PracticeTable-"))).toBe(true);
});

test("主视觉票签可触达，进入与退出实操播放独立过场并保留练习", async ({
  page,
  baseURL,
}, info) => {
  const errors: string[] = [];
  const posts: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).origin === new URL(baseURL!).origin
    )
      posts.push(request.url());
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await expect(page.locator(".departure-stage")).not.toHaveClass(/is-arriving/);
  const hero = page.locator(".home-hero");
  await expect(hero.getByRole("button", { name: /加入好友/ })).toHaveCount(0);
  await expect(hero).not.toContainText("在荒野落下第一枚棋子");
  await expect(hero).not.toContainText("与朋友建设城市");
  for (const name of ["实操演习", "拓荒指南"]) {
    const button = hero.getByRole("button", { name, exact: true });
    await expect(button).toBeVisible();
    const bounds = (await button.boundingBox())!;
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(
      page.viewportSize()!.width,
    );
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(
      page.viewportSize()!.height,
    );
  }
  await page.screenshot({
    path: info.outputPath("home-tickets.png"),
    animations: "disabled",
  });
  await hero
    .getByRole("button", { name: "拓荒指南", exact: true })
    .press("Enter");
  await expect(page.getByRole("dialog", { name: "拓荒指南" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    hero.getByRole("button", { name: "拓荒指南", exact: true }),
  ).toBeFocused();

  // Keep a short-lived modal deterministic across native 3× WebKit screenshots.
  // The second test exercises the same cuts with real timers.
  const clockStart = new Date("2026-10-16T00:00:00Z");
  await page.clock.install({ time: clockStart });
  await page.clock.pauseAt(new Date(clockStart.getTime() + 100));
  const historyBefore = await page.evaluate(() => history.length);
  // Repeated input in one event turn must produce just one local practice visit.
  await hero
    .getByRole("button", { name: "实操演习", exact: true })
    .evaluate((el: HTMLButtonElement) => {
      el.click();
      el.click();
    });
  const entering = page.getByRole("dialog", { name: "实操推演", exact: true });
  await expect(entering).toBeVisible();
  await expect(entering).toContainText("完整实战 · 八回合拓荒");
  await expect(entering.locator(".practice-cut-sheet")).toHaveCSS(
    "animation-name",
    "practice-sheet-in",
  );
  expect(await page.evaluate(() => history.length)).toBe(historyBefore + 1);
  await page.locator(".brand").evaluate((el: HTMLButtonElement) => el.focus());
  await expect(entering.getByText("跳过动画")).toHaveCount(0);
  await expect(entering).toBeFocused();
  await page.keyboard.press("Escape");
  await page.clock.runFor(20);
  await expect(entering).toHaveCount(0);
  await expect(page.locator(".practice-guide-heading")).toBeFocused();
  const saved = await page.evaluate(() =>
    localStorage.getItem("nomad:practice:1"),
  );
  expect(saved).toBeTruthy();
  await page.getByRole("button", { name: "退出练习", exact: true }).click();
  const leaving = page.getByRole("dialog", { name: "演习收卷", exact: true });
  await expect(leaving).toBeVisible();
  await expect(leaving).toContainText("返回启程首页");
  await expect(leaving.locator(".practice-cut-sheet")).toHaveCSS(
    "animation-name",
    "practice-sheet-out",
  );
  await page.clock.runFor(1200);
  await expect(leaving).toHaveCount(0);
  await expect(
    hero.getByRole("button", { name: "实操演习", exact: true }),
  ).toBeFocused();
  expect(
    await page.evaluate(() => localStorage.getItem("nomad:practice:1")),
  ).toBe(saved);
  expect(posts).toEqual([]);
  expect(errors).toEqual([]);
});

test("实操刷新不重播，浏览器返回和标识退出经过收卷，减少动态不摇晃", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "实操演习", exact: true }).click();
  await expect(page.locator(".practice-curtain")).toHaveCount(0);
  await expect(page).toHaveURL(/#practice$/);
  await page.reload();
  await expect(
    page.getByRole("complementary", { name: "实操教程任务" }),
  ).toBeVisible();
  await expect(page.locator(".practice-curtain")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goBack();
  await expect(
    page.getByRole("dialog", { name: "演习收卷", exact: true }),
  ).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".practice-curtain")).toHaveCount(0);
  await page.getByRole("button", { name: "实操演习", exact: true }).click();
  await expect(page.locator(".practice-curtain")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.getByRole("button", { name: "返回游戏入口", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "演习收卷", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("跳过动画")).toHaveCount(0);
  await expect(page.locator(".practice-curtain")).toHaveCount(0);
  await expect(page).not.toHaveURL(/#practice$/);
  await expect(page.locator(".departure-stage")).not.toHaveClass(/is-arriving/);
});
test("整局带练从落城开始，切去专项课再刷新不丢当前选择", async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#practice");
  const guide = page.locator(".practice-guide");
  await expect(guide).toContainText("把城市停在哪里");
  await expect(guide).toContainText("为什么");
  await expect(page.getByText("你的回合", { exact: true })).not.toBeVisible();
  await page.screenshot({
    path: `test-results/${info.project.name}-voyage-start.png`,
    animations: "disabled",
  });
  await guide.getByRole("button", { name: "专项练习" }).click();
  await expect(guide).toContainText("选牌与秘密盖放");
  await page.reload();
  await expect(guide).toContainText("选牌与秘密盖放");
  await guide.getByRole("button", { name: "完整实战" }).click();
  await expect(guide).toContainText("把城市停在哪里");
  const node = page.locator('.board-hit[data-site-id="A-01"]');
  if (info.project.use.hasTouch) {
    // Both taps share a measured point. Re-locating can wait for the first tap's transition.
    await node.scrollIntoViewIfNeeded();
    const bounds = (await node.boundingBox())!;
    const x = bounds.x + bounds.width / 2,
      y = bounds.y + bounds.height / 2;
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
  } else await node.dblclick();
  const event = page.locator(".event-card-window");
  await expect(event).toBeVisible();
  await expect(event.locator(".coach-message")).toContainText("产出");
  await page.reload();
  await expect(event).toBeVisible();
  await expect(event.locator(".event-card-title")).toContainText("清理虫巢");
  await event.getByRole("button", { name: "获得 3 源石" }).click();
  await event.getByRole("button", { name: "确认选择" }).click();
  await expect(guide).toContainText("先留住想建的设施", { timeout: 15000 });
  await expect(guide.locator(".voyage-balance")).toContainText("源石 +3");
});
