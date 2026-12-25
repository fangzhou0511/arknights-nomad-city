import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";

async function openCreator(page: Page) {
  page.setDefaultTimeout(9000);
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
}
async function add(page: Page, kind: string) {
  const adding = page.getByRole("dialog");
  await adding
    .locator(".mk-kinds button")
    .filter({ hasText: kind })
    .first()
    .click();
  await adding.getByRole("button", { name: `新建${kind}` }).click();
  await expect(page.locator(".mk-desk")).toBeVisible();
}
const studio = (page: Page) => page.locator(".mk-studio");
const drawn = (page: Page) =>
  expect(page.locator(".mk-stage canvas[data-ready]").last()).toBeVisible();
/** What the card looks like, small enough to compare. */
const look = (page: Page) =>
  page
    .locator(".mk-stage canvas")
    .last()
    .evaluate((el: HTMLCanvasElement) => {
      const c = document.createElement("canvas");
      [c.width, c.height] = [24, 34];
      c.getContext("2d")!.drawImage(el, 0, 0, 24, 34);
      return c.toDataURL();
    });
const watch = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
};
/** A round figure on nothing, like an illustration without a background. */
const cutout = (page: Page) =>
  page.evaluate(() => {
    const c = document.createElement("canvas");
    [c.width, c.height] = [960, 800];
    const g = c.getContext("2d")!;
    g.fillStyle = "#2fa36b";
    g.beginPath();
    g.arc(480, 420, 300, 0, 7);
    g.fill();
    return c.toDataURL("image/png").split(",")[1];
  });

test("牌面：改名字、颜色、插画、图标写法，导出再打开还能接着改", async ({
  page,
}, info) => {
  const errors = watch(page);
  await openCreator(page);
  await page.getByRole("button", { name: /新建卡包/ }).click();
  await add(page, "角色");
  await page.locator(".mk-preview button").first().click();
  await expect(studio(page)).toBeVisible();
  await drawn(page);
  const first = await look(page);

  await studio(page).getByLabel("牌面上的名字").fill("测绘员");
  await studio(page).getByLabel("名字旁的小字").fill("荒野上的\n独行向导");
  await studio(page).getByLabel("策略的名字").fill("踏勘");
  await studio(page).getByLabel("计谋的名字").fill("定界");
  await studio(page)
    .getByLabel("策略文字", { exact: true })
    .fill("放置 2 个影响力。\n获得 3 源岩和 2 分。");
  await studio(page).getByLabel("背后的大字").fill("SURVEYOR");
  await studio(page).getByRole("button", { name: "蓝（罗德岛）" }).click();
  await expect.poll(() => look(page)).not.toBe(first);

  // 上传的立绘保留透明
  await studio(page)
    .getByLabel("上传插画")
    .setInputFiles({
      name: "立绘.png",
      mimeType: "image/png",
      buffer: Buffer.from(await cutout(page), "base64"),
    });
  await page.getByRole("button", { name: "用这个区域" }).click();
  const before = await look(page);
  await expect.poll(() => look(page)).not.toBe(first);

  // 自己改牌面上的写法，点图标插进去
  await studio(page).getByRole("button", { name: "排版策略文字" }).click();
  const printed = studio(page).getByLabel("策略文字印在牌面上的写法");
  const signs = () =>
    printed
      .locator("img[data-sign]")
      .evaluateAll((all) => all.map((v) => v.getAttribute("data-sign")));
  await expect.poll(signs).toEqual(["放置", "放置", "源岩", "2分"]);
  await printed.press("ControlOrMeta+End");
  await studio(page).getByRole("button", { name: "插入城市移动" }).click();
  await expect.poll(async () => (await signs()).at(-1)).toBe("城市移动");
  await expect.poll(() => look(page)).not.toBe(before);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("studio.png") });

  // 官方牌对照和存成图片
  await studio(page).getByRole("button", { name: "和官方牌对照" }).click();
  await expect(studio(page).getByAltText("官方牌")).toBeVisible();
  const [image] = await Promise.all([
    page.waitForEvent("download"),
    studio(page).getByRole("button", { name: "存成图片" }).click(),
  ]);
  expect(image.suggestedFilename()).toBe("测绘员.png");
  await page.keyboard.press("Escape");
  await expect(studio(page)).toHaveCount(0);

  // 导出卡包：画好的牌面和设定都在里面
  await page.getByRole("button", { name: "导出 ▾" }).click();
  const [out] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: /^卡包/ }).click(),
  ]);
  const text = readFileSync((await out.path())!, "utf8");
  const pack = JSON.parse(text);
  const [role] = pack.cards[0].roles;
  expect(role.image).toMatch(/^auto-/);
  expect(pack.images[role.image]).toMatch(/^data:image\/webp/);
  expect(role.face).toMatchObject({
    tint: "#0a5c90",
    mark: "SURVEYOR",
    sub: "荒野上的\n独行向导",
  });
  expect(pack.images[role.face.art]).toMatch(/^data:image\//);

  // 再打开：文字、颜色、图都能接着改，画出来跟着变
  await page.getByRole("button", { name: /← 草稿/ }).click();
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "再打开.json",
      mimeType: "application/json",
      buffer: Buffer.from(text),
    });
  const desk = page.locator(".mk-desk");
  if (!(await desk.isVisible().catch(() => false)))
    await page.locator(".mk-shelf article > button").first().click();
  await expect(desk).toBeVisible();
  await page.getByRole("button", { name: "编辑牌面", exact: true }).click();
  await drawn(page);
  await expect(studio(page).getByLabel("牌面上的名字")).toHaveValue("测绘员");
  await expect(studio(page).getByLabel("背后的大字")).toHaveValue("SURVEYOR");
  const again = await look(page);
  await studio(page).getByRole("button", { name: "红", exact: true }).click();
  await expect.poll(() => look(page)).not.toBe(again);
  await studio(page).getByRole("button", { name: "选插画" }).click();
  await page.locator(".mk-arts").getByRole("button", { name: "剪影" }).click();
  await page.getByRole("button", { name: "重甲盾牌" }).click();
  await expect(page.locator(".mk-arts")).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("again.png") });
  expect(errors).toEqual([]);
});

for (const kind of ["设施", "城市样式", "合作企业", "企业家"])
  test(`牌面：${kind}有自己的模板`, async ({ page }, info) => {
    const errors = watch(page);
    await openCreator(page);
    await page.getByRole("button", { name: /新建卡包/ }).click();
    await add(page, kind);
    await page.locator(".mk-preview button").first().click();
    await drawn(page);
    const before = await look(page);
    await studio(page).locator(".mk-tints button").nth(1).click();
    await studio(page).getByLabel("小故事").fill("“荒野上没有白走的路。”");
    await expect.poll(() => look(page)).not.toBe(before);
    await page.waitForTimeout(500);
    await page.screenshot({ path: info.outputPath("studio.png") });
    if (kind === "企业家") {
      await studio(page).getByLabel("看哪张牌面").selectOption("1");
      await studio(page).getByLabel("抉择的名字").fill("降本增效");
      await studio(page)
        .getByLabel("抉择文字", { exact: true })
        .fill("立即：获得 1 源岩。\n剩余游戏：每收尾阶段获得 1 分。");
      await drawn(page);
      await page.waitForTimeout(700);
      await page.screenshot({ path: info.outputPath("dilemma.png") });
    }
    expect(errors).toEqual([]);
  });

test("牌面：颜色、剪影、上传的标志随便搭；文字能居中", async ({
  page,
}, info) => {
  const errors = watch(page);
  await openCreator(page);
  await page.getByRole("button", { name: /新建卡包/ }).click();
  await add(page, "角色");
  await page.locator(".mk-preview button").first().click();
  await studio(page).getByLabel("牌面上的名字").fill("淘金客");
  await studio(page).getByRole("button", { name: "蓝（罗德岛）" }).click();
  await studio(page).getByRole("button", { name: "选现成的…" }).click();
  await page
    .locator(".mk-arts")
    .getByRole("button", { name: "工人扳手" })
    .click();
  await drawn(page);
  await page.waitForTimeout(600);
  const printed = await look(page);
  await studio(page).getByRole("button", { name: "居中" }).click();
  await expect.poll(() => look(page)).not.toBe(printed);
  await studio(page).getByRole("button", { name: "照官方" }).click();
  await expect.poll(() => look(page)).toBe(printed);

  // 剪影：换颜色、放大、翻转，在牌上拖着走
  await studio(page).getByRole("button", { name: "剪影铜" }).click();
  await expect.poll(() => look(page)).not.toBe(printed);
  await studio(page).getByLabel("插画大小").fill("1.3");
  await studio(page).getByRole("button", { name: "左右翻转" }).click();
  await page.waitForTimeout(600);
  const placed = await look(page);
  const box = (await page.locator(".mk-stage canvas").boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.35];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y + 20, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => look(page)).not.toBe(placed);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("worker.png") });
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => look(page)).toBe(placed);
  await studio(page).getByRole("button", { name: "放回原位" }).click();
  await expect.poll(() => look(page)).not.toBe(placed);

  // 字太多会提醒，也能看游戏里的大小
  await expect(studio(page).getByRole("status")).toHaveCount(0);
  await studio(page)
    .getByLabel("策略文字", { exact: true })
    .fill("选择一个区域，把那里的影响力全部移走。".repeat(15));
  await expect(studio(page).getByRole("status")).toContainText("选择一");
  await studio(page).getByRole("button", { name: "游戏里的大小" }).click();
  await expect
    .poll(
      async () => (await page.locator(".mk-stage canvas").boundingBox())!.width,
    )
    .toBe(200);
  await page.screenshot({ path: info.outputPath("small.png") });
  await page.keyboard.press("Escape");

  await page
    .getByRole("heading", { name: "合作企业" })
    .getByRole("button")
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "新建合作企业" })
    .click();
  await page.locator(".mk-preview button").first().click();
  await drawn(page);
  await page.waitForTimeout(600);
  const seal = await look(page);
  await studio(page).getByRole("button", { name: "选现成的…" }).click();
  await page.locator(".mk-arts").getByRole("button", { name: "剪影" }).click();
  await page
    .locator(".mk-arts")
    .getByRole("button", { name: "鹿角老者" })
    .click();
  await expect.poll(() => look(page)).not.toBe(seal);
  await page.waitForTimeout(400);
  const figure = await look(page);
  await studio(page)
    .getByLabel("上传标志")
    .setInputFiles({
      name: "logo.png",
      mimeType: "image/png",
      buffer: Buffer.from(await cutout(page), "base64"),
    });
  await page.getByRole("button", { name: "用这个区域" }).click();
  await expect.poll(() => look(page)).not.toBe(figure);
  await studio(page).getByRole("button", { name: "紫", exact: true }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath("logo.png") });
  expect(errors).toEqual([]);
});

test("牌面：外观一次用到整包，检查会提建议，整包拼成 A4", async ({
  page,
}, info) => {
  const errors = watch(page);
  await openCreator(page);
  await page.getByRole("button", { name: /新建卡包/ }).click();
  await add(page, "角色");
  for (const kind of ["设施", "城市样式"]) {
    await page.getByRole("heading", { name: kind }).getByRole("button").click();
    await add(page, kind);
  }
  // 四格宽又四格高，城市里拼不出来
  for (const [row, col] of [
    [1, 4],
    [4, 1],
  ])
    await page
      .getByRole("button", { name: `第 ${row} 行第 ${col} 列` })
      .click();
  await expect(page.getByText("没人能宣告它")).toBeVisible();

  await page.getByRole("button", { name: "编辑牌面", exact: true }).click();
  await studio(page).getByRole("button", { name: "红", exact: true }).click();
  await studio(page)
    .getByRole("button", { name: "把这套外观用到其他牌…" })
    .click();
  const share = page.getByRole("dialog", { name: "用到其他牌" });
  await expect(
    share.getByRole("button", { name: "没有别的牌" }),
  ).toBeDisabled();
  await share.getByRole("button", { name: /整个卡包/ }).click();
  await page.screenshot({ path: info.outputPath("share.png") });
  await share.getByRole("button", { name: "用到这 2 张" }).click();
  await expect(share).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /^检查/ }).click();
  const check = page.getByRole("dialog", { name: "检查卡包" });
  await expect(check.getByText("这个图形放不进城市")).toBeVisible();
  await page.screenshot({ path: info.outputPath("check.png") });
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "导出 ▾" }).click();
  const [sheet] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: /^A4 拼版/ }).click(),
  ]);
  expect(sheet.suggestedFilename()).toBe("我的卡包-A4拼版.pdf");
  await sheet.saveAs(info.outputPath("sheet.pdf"));
  expect(readFileSync(info.outputPath("sheet.pdf"), "latin1")).toMatch(
    /^%PDF-1\.4[^]*%%EOF\n$/,
  );

  await page.getByRole("button", { name: "导出 ▾" }).click();
  const [out] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: /^卡包/ }).click(),
  ]);
  const pack = JSON.parse(readFileSync((await out.path())!, "utf8"));
  const tints = pack.cards.map(
    (c: any) => (c.roles ?? c.facilities ?? c.patterns)[0].face.tint,
  );
  expect(new Set(tints)).toEqual(new Set(["#a13f3a"]));
  expect(errors).toEqual([]);
});

test("牌面：官方的整张牌面能换成模板；探索和授勋牌也有", async ({
  page,
}, info) => {
  const errors = watch(page);
  await openCreator(page);
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const adding = page.getByRole("dialog");
  await adding
    .locator(".mk-kinds button")
    .filter({ hasText: "角色" })
    .first()
    .click();
  await adding.getByRole("button", { name: "替换官方卡" }).click();
  await adding.locator(".mk-cards button:enabled").first().click();
  await page.getByRole("button", { name: "编辑牌面", exact: true }).click();
  await studio(page).getByRole("button", { name: "改用模板画" }).click();
  await drawn(page);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("official.png") });
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { name: "剧本" }).getByRole("button").click();
  await add(page, "剧本");
  for (const [title, button] of [
    ["探索事件", "＋ 加一个事件"],
    ["授勋", "＋ 加一张授勋"],
  ]) {
    const more = page.getByRole("button", { name: button });
    if (!(await more.isVisible()))
      await page
        .locator(".mk-section > summary")
        .filter({ hasText: title })
        .first()
        .click();
    await more.click();
  }
  for (const n of [0, 1]) {
    await page.locator(".mk-preview button").nth(n).click();
    await drawn(page);
    await page.waitForTimeout(500);
    await page.screenshot({ path: info.outputPath(`script-${n}.png`) });
    await page.keyboard.press("Escape");
    await expect(studio(page)).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
