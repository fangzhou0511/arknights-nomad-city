import { test, expect, type Page } from "@playwright/test";
import { openHomeLobby, roomRequest } from "./fixtures/rooms.ts";

async function finishIntro(page: Page) {
  await page.getByRole("button", { name: "窗口进入", exact: true }).click();
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
}
async function fits(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  for (const label of ["开始拓荒", "实操演习", "拓荒指南"])
    if (
      await page
        .getByRole("button", { name: label, exact: label === "开始拓荒" })
        .isVisible()
    ) {
      const box = (await page
        .getByRole("button", { name: label, exact: label === "开始拓荒" })
        .boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      expect(box.y + box.height).toBeLessThanOrEqual(
        page.viewportSize()!.height,
      );
    }
}

test("实际资源解码推进加载，选择窗口后播放音乐，双场景保留输入并正确转移焦点", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const phases: { phase: string; at: number }[] = [];
    (window as any).__entryPhases = phases;
    new MutationObserver(() => {
      const phase = document
        .querySelector(".entry-bootstrap")
        ?.getAttribute("data-boot-phase");
      if (phase && phases.at(-1)?.phase !== phase)
        phases.push({ phase, at: performance.now() });
    }).observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-boot-phase"],
    });
    const play = HTMLMediaElement.prototype.play;
    (window as any).__musicStarts = 0;
    HTMLMediaElement.prototype.play = function () {
      if (this.getAttribute("src")?.includes("/audio/music/"))
        (window as any).__musicStarts++;
      return play.call(this);
    };
  });
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/assets/entrepreneur-3.webp", async (route) => {
    await delayed;
    await route.continue();
  });
  // The resource is deliberately held open; Firefox includes it in `load`.
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const progress = page.getByRole("progressbar", { name: "首屏资源加载" });
  await expect
    .poll(async () => Number(await progress.getAttribute("aria-valuenow")))
    .toBeGreaterThan(0);
  expect(Number(await progress.getAttribute("aria-valuenow"))).toBeLessThan(
    100,
  );
  await expect(page.locator(".fullscreen-welcome")).toHaveCount(0);
  const loadingBox = (await page.locator(".entry-bootstrap").boundingBox())!;
  expect(loadingBox.x).toBe(0);
  expect(loadingBox.y).toBe(0);
  expect(loadingBox.width).toBe(page.viewportSize()!.width);
  const trackBox = (await progress.boundingBox())!;
  expect(
    Math.abs(trackBox.x + trackBox.width / 2 - loadingBox.width / 2),
  ).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => (window as any).__musicStarts)).toBe(0);
  await page.screenshot({ path: info.outputPath("entry-loading.png") });
  release();
  await expect(progress).toHaveAttribute("aria-valuenow", "100");
  await expect(
    page.getByRole("button", { name: "窗口进入", exact: true }),
  ).toBeFocused();
  expect(
    await page
      .locator(".entry-bootstrap")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  const phases = await page.evaluate(
    () => (window as any).__entryPhases as { phase: string; at: number }[],
  );
  expect(phases.map((value) => value.phase)).toEqual([
    "intro",
    "pack",
    "loading",
    "settling",
    "choice",
  ]);
  expect(phases[1].at - phases[0].at).toBeGreaterThanOrEqual(1750);
  expect(phases[4].at - phases[3].at).toBeGreaterThanOrEqual(150);
  const track = page.locator(".boot-track");
  const bar = (await track.locator("i").boundingBox())!;
  expect(
    Math.abs(bar.width - (await track.boundingBox())!.width),
  ).toBeLessThanOrEqual(1);
  await page
    .locator(".boot-welcome")
    .screenshot({ path: info.outputPath("entry-choice.png") });
  await finishIntro(page);
  await expect
    .poll(() => page.evaluate(() => (window as any).__musicStarts))
    .toBeGreaterThan(0);
  await expect(
    page.getByRole("heading", { name: "明日方舟 游城拓荒" }),
  ).toBeVisible();
  const painting = page.locator(".cover-camera .box-art");
  await expect
    .poll(() => painting.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBe(3659);
  await expect(page.locator(".sun-dust i").first()).toHaveCSS(
    "animation-play-state",
    "running",
  );
  await expect(page.getByRole("button", { name: "创建新房间" })).toHaveCount(0);
  await fits(page);
  await page.screenshot({
    path: info.outputPath("entry-poster.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "企业家档案", exact: true }).click();
  const founder = page.getByRole("button", {
    name: "查看企业家 保罗·蒂尔曼",
    exact: true,
  });
  if (!info.project.use.hasTouch) {
    await founder.hover();
    await expect(founder).toHaveClass(/is-lifted/);
    await expect(page.locator(".founder-caption")).toContainText("保罗·蒂尔曼");
    await page.mouse.move(12, 12);
    await expect(founder).not.toHaveClass(/is-lifted/);
  }
  await founder.focus();
  await founder.press("Enter");
  await expect(founder).toHaveAttribute("aria-pressed", "true");
  await founder.press("Enter");
  await expect(founder).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "关闭弹窗" }).click();
  await expect(page.locator(".founders-window")).toHaveCount(0);
  await openHomeLobby(page);
  await expect(page.getByLabel("企业家昵称")).toBeFocused();
  await page.getByLabel("企业家昵称").fill("一起拓荒");
  await page.getByLabel("房间码").fill("ABC123");
  await page.getByRole("checkbox", { name: "创建房间时启用企业扩展" }).check();
  await page.getByRole("button", { name: "返回主视觉", exact: false }).click();
  await expect(
    page.getByRole("button", { name: "开始拓荒", exact: true }),
  ).toBeFocused();
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "开始拓荒", exact: true }).click();
  await expect(page.getByLabel("企业家昵称")).toBeFocused();
  await expect(page.getByLabel("企业家昵称")).toHaveValue("一起拓荒");
  await expect(page.getByLabel("房间码")).toHaveValue("ABC123");
  await expect(
    page.getByRole("checkbox", { name: "创建房间时启用企业扩展" }),
  ).toBeChecked();
  await page.screenshot({
    path: info.outputPath("entry-permit.png"),
    animations: "disabled",
  });
  await fits(page);
  expect(errors).toEqual([]);
});

test("首页入场与双向回弹切换完整播放，运动期间锁定表单并在落位后交还焦点", async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await page.getByRole("button", { name: "窗口进入", exact: true }).click();
  const content = page.locator(".entry-content");
  await expect(content).toHaveAttribute("inert", "");
  await expect(page.locator(".home-hero")).toHaveAttribute(
    "data-motion",
    "arriving",
  );
  await expect(content).not.toHaveAttribute("inert", "");
  const stage = page.locator(".departure-stage");
  await page.getByRole("button", { name: "开始拓荒", exact: true }).click();
  const hero = page.locator(".home-hero"),
    lobby = page.locator(".home-lobby");
  await expect(hero).toHaveAttribute("data-motion", "leaving");
  await expect(lobby).toHaveAttribute("data-motion", "entering");
  await expect(hero).toHaveAttribute("inert", "");
  await expect(lobby).toHaveAttribute("inert", "");
  const before = await lobby.evaluate((el) => getComputedStyle(el).transform);
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() => !!document.activeElement?.closest(".home-scene")),
  ).toBe(false);
  await expect
    .poll(() => lobby.evaluate((el) => getComputedStyle(el).transform))
    .not.toBe(before);
  await page.screenshot({ path: info.outputPath("home-switch-motion.png") });
  await expect(stage).not.toHaveClass(/is-changing/);
  await expect(page.getByLabel("企业家昵称")).toBeFocused();
  await page.getByLabel("企业家昵称").fill("回弹之后继续拓荒");
  await page.getByRole("button", { name: "返回主视觉", exact: false }).click();
  await expect(hero).toHaveAttribute("data-motion", "entering");
  expect(
    await hero.evaluate(
      (el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41,
    ),
  ).toBeLessThan(0);
  await expect(stage).not.toHaveClass(/is-changing/);
  await expect(
    page.getByRole("button", { name: "开始拓荒", exact: true }),
  ).toBeFocused();
  await openHomeLobby(page);
  await expect(page.getByLabel("企业家昵称")).toHaveValue("回弹之后继续拓荒");
});

test("开场到全屏提示使用同一张标志图，慢加载不闪文字或改变外框", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  let requests = 0;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/assets/official-arknights-logo.webp", async (route) => {
    requests++;
    await held;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const emblem = page.locator(".boot-emblem");
  const logo = emblem.locator("img");
  const frame = await emblem.boundingBox();
  expect(frame!.width).toBe(frame!.height * 2);
  await expect(emblem.locator("span")).toHaveCount(0);
  await expect(logo).toBeHidden();
  await expect.poll(() => requests).toBe(1);
  await expect(page.locator(".boot-intro")).toHaveCount(1);
  release();
  await expect(logo).toBeVisible();
  const original = await logo.elementHandle();
  await expect(page.getByRole("button", { name: "窗口进入" })).toBeFocused();
  expect(await logo.evaluate((el, first) => el === first, original)).toBe(true);
  expect(await emblem.boundingBox()).toEqual(frame);
  expect(await logo.boundingBox()).toEqual(frame);
  expect(requests).toBe(1);
});

test("标志加载失败才使用文字，重试成功恢复图片并保持原位置", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const url = "**/assets/official-arknights-logo.webp";
  await page.route(url, (r) => r.abort());
  await page.goto("/");
  const emblem = page.locator(".boot-emblem");
  await expect(emblem.locator("span")).toHaveText("明日方舟");
  await expect(emblem.locator("img")).toBeHidden();
  const frame = await emblem.boundingBox();
  await page.unroute(url);
  await page.getByRole("button", { name: /重试 1 项图片/ }).click();
  await expect(page.getByRole("button", { name: "窗口进入" })).toBeFocused();
  await expect(emblem.locator("span")).toHaveCount(0);
  await expect(emblem.locator("img")).toBeVisible();
  expect(await emblem.boundingBox()).toEqual(frame);
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "100",
  );
});

test("图片失败可重试或直接进入，高清封面可回退旧宣传画，刷新不会重复全屏提示", async ({
  page,
}) => {
  const failedArtwork =
    /\/assets\/(nomad-founders-cover\.jpg|official-nomad-logo\.webp)$/;
  await page.route(failedArtwork, (route) => route.abort());
  await page.goto("/");
  await expect(page.locator(".boot-resource-error")).toContainText("2 项图片");
  expect(
    Number(await page.getByRole("progressbar").getAttribute("aria-valuenow")),
  ).toBeLessThan(100);
  await page.unroute(failedArtwork);
  await page.getByRole("button", { name: /重试 2 项图片/ }).click();
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "100",
  );
  await finishIntro(page);
  await page.route(failedArtwork, (route) => route.abort());
  await page.reload();
  await expect(page.locator(".fullscreen-welcome")).toHaveCount(0);
  await page.getByRole("button", { name: "继续进入", exact: false }).click();
  await expect(page.locator(".cover-camera .box-art")).toHaveAttribute(
    "src",
    /nomad-table-backdrop\.webp$/,
  );
  await openHomeLobby(page);
  await expect(page.locator(".official-wordmark > span")).toBeVisible();
  await expect(page.locator(".official-wordmark img")).toBeHidden();
  await openHomeLobby(page);
  await expect(page.getByLabel("企业家昵称")).toBeEditable();
});

test("邀请直达大厅，减少动态保留错落构图，横竖屏切换保持填写内容", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("nomad:fullscreen-prompt:1", "1"),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { room } = await roomRequest(page, "/api/rooms", "场景切换邀请人");
  await page.goto(`/room/${room.id}`);
  await expect(page.locator(".departure-stage")).toHaveAttribute(
    "data-scene",
    "lobby",
  );
  await expect(page.locator(".permit-invitation")).toContainText(room.id);
  await openHomeLobby(page);
  await page.getByLabel("企业家昵称").fill("受邀的同行者");
  const original = page.viewportSize()!;
  await page.setViewportSize({
    width: original.height,
    height: original.width,
  });
  await expect(page.getByLabel("企业家昵称")).toHaveValue("受邀的同行者");
  await page.setViewportSize(original);
  await page.getByRole("button", { name: "返回主视觉", exact: false }).click();
  await expect(page.locator(".departure-stage")).toHaveAttribute(
    "data-scene",
    "hero",
  );
  expect(
    await page
      .locator(".cover-camera")
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  expect(
    await page
      .locator(".sun-dust i")
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  await expect(page.locator(".dusk-menu")).toBeInViewport({ ratio: 0.99 });
  await fits(page);
  await page.getByRole("button", { name: "开始拓荒", exact: true }).dblclick();
  await expect(page.getByLabel("企业家昵称")).toBeFocused();
  await expect(page.locator(".departure-stage")).not.toHaveClass(/is-changing/);
});
