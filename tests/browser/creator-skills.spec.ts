import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";
import { sayThat } from "./fixtures/sentence.ts";
import { takeTemplate } from "./fixtures/template.ts";
import { agree } from "./fixtures/ask.ts";

async function newExpert(page: Page) {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const adding = page.getByRole("dialog");
  await adding
    .locator(".mk-kinds button")
    .filter({ hasText: "企业家" })
    .first()
    .click();
  await adding.getByRole("button", { name: "新建企业家" }).click();
  await page
    .locator(".mk-hand button")
    .filter({ hasText: "第 1 回合抉择" })
    .click();
}
const block = (page: Page, i: number) =>
  page.locator(".mk-stack > .mk-blocks > li").nth(i);
const says = (page: Page) =>
  page.locator(".mk-stack .mk-block > .mk-say > b").allTextContents();
/** Carries one block over a place, without letting go. */
async function carry(page: Page, from: Locator, to: Locator) {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + 60, a.y + 15);
  await page.mouse.down();
  await page.mouse.move(a.x + 80, a.y + 22, { steps: 4 });
  await page.mouse.move(b.x + 200, b.y + b.height / 2, { steps: 8 });
}

test("牌面文字跟着技能走；手动改文字不动技能", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await newExpert(page);
  const text = page.getByLabel("第 1 回合 A 面文字");
  await text.fill("立刻放置两个影响力，获得 8 金券");
  expect(await says(page)).toEqual(["获得 5 金券"]);
  // 只有立刻做的效果时，可以让它按文字拼一份
  await page.getByRole("button", { name: "按这段文字生成技能" }).click();
  expect(await says(page)).toEqual(["放置 2 个影响力", "获得 8 金券"]);

  // 技能一改，对应那一段跟着改；手动改的字不会动技能
  await block(page, 1).locator(":scope > .mk-say").click();
  await page.keyboard.press("Delete");
  await expect(text).toHaveAttribute("data-text", "立即：放置 2 个影响力。");
  await text.fill("立即：拿下两个地方。");
  expect(await says(page)).toEqual(["放置 2 个影响力"]);
  await expect(page.locator("div.mk-heard")).toContainText("刷新牌面");
  await page.getByRole("button", { name: "刷新牌面" }).click();
  await expect(text).toHaveAttribute("data-text", "立即：放置 2 个影响力。");
  await page
    .locator(".mk-desk > header")
    .getByRole("button", { name: "撤销", exact: true })
    .first()
    .click();
  await expect(text).toHaveAttribute("data-text", "立即：拿下两个地方。");
  await page.screenshot({ path: info.outputPath("text.png") });
  expect(errors).toEqual([]);
});

test("一面有几个技能：分页、换类型、永续", async ({ page }, info) => {
  await newExpert(page);
  await page
    .getByLabel("第 1 回合 A 面文字")
    .fill(
      "获得 5 金券。快速行动：支付 2 金券，放置 1 个影响力。每次收尾获得 1 分",
    );
  await page.getByRole("button", { name: "按这段文字生成技能" }).click();
  const pages = page.getByRole("tablist", { name: "这一面的技能" });
  await expect(pages.getByRole("tab")).toHaveCount(3);
  await pages.getByRole("tab", { name: /快速/ }).click();
  expect(await says(page)).toEqual(["支付 2 金券", "放置 1 个影响力"]);
  const type = page.getByLabel("技能类型");
  await expect(type).toHaveValue("quick");
  await pages.getByRole("tab", { name: /永续/ }).click();
  await expect(type).toHaveValue("lasting");
  await expect(page.getByLabel("谁", { exact: true })).toHaveValue("time");
  await expect(page.getByLabel("做了什么")).toHaveValue("cleanup");
  await expect(pages.getByRole("tab")).toHaveCount(3);

  // 来回翻页，面和文字都还在
  await pages.getByRole("tab", { name: /快速/ }).click();
  await type.selectOption("varies");
  await expect(page.getByLabel("平时算")).toHaveValue("quick");
  await expect(page.getByLabel("第 1 种变化改算")).toHaveValue("main");
  await page.screenshot({ path: info.outputPath("varies.png") });
  await expect(page.getByRole("tab", { name: "A 面" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // 已经由这一面决定的条件不再出现
  const add = page.getByLabel("什么时候能用：加一个条件");
  await expect(add.locator("option")).not.toHaveCount(0);
  const options = (await add.locator("option").allTextContents()).join();
  expect(options).not.toContain("第 1 回合选了");
  expect(options).toContain("第 3 回合选了");
  await type.selectOption("lasting");
  await sayThat(page, { did: "建设设施" });
  await expect(pages.getByRole("tab", { name: /永续/ })).toHaveCount(2);
  expect(await says(page)).toEqual(["支付 2 金券", "放置 1 个影响力"]);
  await agree(page);
  await page.getByRole("button", { name: "删除这个技能" }).click();
  await expect(pages.getByRole("tab")).toHaveCount(2);
  await expect(type).toHaveValue("now");
  // B 面没有这些
  await page.getByRole("tab", { name: "B 面" }).click();
  await expect(pages.getByRole("tab")).toHaveCount(1);
  await page.getByLabel("加一个技能").selectOption("score");
  await expect(page.getByLabel("计分项名字")).toBeVisible();
  await expect(page.getByText("检查 ✓")).toBeVisible();
});

test("条件里没有多余的选项，名字看得懂", async ({ page }) => {
  await newExpert(page);
  await page.getByRole("button", { name: "在最后加一块积木" }).last().click();
  await page.getByRole("button", { name: /^更多组合/ }).click();
  await page
    .locator(".mk-away button")
    .filter({ hasText: "小点和大点" })
    .click();
  await page.keyboard.press("Escape");
  await block(page, 2).locator(":scope > .mk-say").first().click();
  const add = page.getByLabel("什么条件下才做：加一个条件");
  const groups = await add
    .locator("optgroup")
    .evaluateAll((all) => all.map((g) => (g as HTMLOptGroupElement).label));
  const options = await add.locator("option").allTextContents();
  expect(groups.join()).not.toMatch(/抉择|这里记下的/);
  expect(groups).toContain("前面积木得出的结果 · 比大小");
  expect(options).toContain("骰子掷出的点数");
  expect(options.join()).not.toMatch(/round|side|die/);
});

test("积木拖到另一块上：能装就放进去，不能就说为什么", async ({
  page,
}, info) => {
  await newExpert(page);
  await page
    .getByLabel("第 1 回合 A 面文字")
    .fill("放置一个影响力，获得 5 金券");
  await page.getByRole("button", { name: "按这段文字生成技能" }).click();
  await page.getByRole("button", { name: "在最后加一块积木" }).last().click();
  await page
    .locator(".mk-palette button")
    .filter({ hasText: "满足条件做一件事" })
    .click();
  await page.keyboard.press("Escape");
  const tip = page.locator(".mk-tip");
  await carry(page, block(page, 0), block(page, 1).locator(":scope > .mk-say"));
  await expect(tip).toContainText("里面不能再放积木");
  await page.screenshot({ path: info.outputPath("refused.png") });
  await page.mouse.up();
  await expect(tip).toBeVisible();
  expect((await says(page)).slice(0, 2)).toEqual([
    "放置 1 个影响力",
    "获得 5 金券",
  ]);
  await expect(tip).toHaveCount(0, { timeout: 4000 });
  await carry(page, block(page, 1), block(page, 2).locator(":scope > .mk-say"));
  await expect(tip).toContainText("放进「满足时");
  await page.mouse.up();
  await expect(tip).toHaveCount(0);
  expect(await says(page)).toEqual([
    "放置 1 个影响力",
    "如果我的金券 至少 3",
    "获得 1 分数",
    "获得 5 金券",
    "获得 3 金券",
  ]);
});

test("「如果」和「支付」把会发生什么说清楚", async ({ page }, info) => {
  await newExpert(page);
  await page
    .getByLabel("第 1 回合 A 面文字")
    .fill("如果有至少 3 金券，支付 3 金券，获得 2 异铁。获得 1 源岩");
  await page.getByRole("button", { name: "按这段文字生成技能" }).click();
  const first = block(page, 0);
  await expect(first).toContainText("满足条件就直接付，不问玩家");
  await expect(first).toContainText(
    "不满足时：只跳过这一块，接着做「获得 1 源岩」",
  );
  await page.screenshot({ path: info.outputPath("pay.png") });
  await first.getByRole("button", { name: "改成让玩家选付不付" }).click();
  await expect(first.locator(":scope > .mk-say")).toContainText(
    "是否支付 3 金券？",
  );
  await page.screenshot({ path: info.outputPath("asked.png") });
  await page.keyboard.press("ControlOrMeta+z");
  await first.getByRole("button", { name: "不满足就结束整个效果" }).click();
  await expect(first).toContainText("效果到此为止");
});

test("企业家牌上的效果也能换类型，也能给某一面", async ({ page }, info) => {
  await newExpert(page);
  await page.locator(".mk-hand button").filter({ hasText: "企业家牌" }).click();
  const row = page.getByRole("tablist").first();
  await row.getByLabel("加一个技能").selectOption("on.companies");
  const type = page.getByLabel("技能类型");
  await expect(type).toHaveValue("on.companies");
  await page.getByRole("button", { name: "在最后加一块积木" }).last().click();
  await page
    .locator(".mk-palette button")
    .filter({ hasText: "放置影响力" })
    .first()
    .click();
  await page.keyboard.press("Escape");
  await page.screenshot({ path: info.outputPath("board.png") });
  await type.selectOption("lasting");
  await sayThat(page, { who: "到了某个时候" });
  await expect(row.getByRole("tab", { name: /永续/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await type.selectOption("quick");
  expect(await says(page)).toEqual(["放置 1 个影响力"]);
  await expect(page.getByLabel("按钮文字", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("board-quick.png") });
  await page
    .getByLabel("什么时候有这个技能")
    .selectOption({ label: "选了第 3 回合 B 面以后" });
  await expect(page.getByRole("tab", { name: "B 面" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(type).toHaveValue("quick");
  expect(await says(page)).toEqual(["放置 1 个影响力"]);
  await page.locator(".mk-hand button").first().click();
  await page.getByRole("tab", { name: "牌面" }).click();
  await page.screenshot({ path: info.outputPath("face.png") });
});

const back = (page: Page, name: string) =>
  page.locator(".mk-hand button").filter({ hasText: name }).click();

test("默认模板：四位官方企业家都能搬过来，没有写错的地方", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const asked = page.getByRole("alertdialog");
  await newExpert(page);
  const check = page.getByRole("button", { name: /^检查/ });
  for (const [name, first] of [
    ["蒂亚戈", "获得 1 源岩"],
    ["艾格尼丝", "获得指令"],
    ["保罗", ""],
    ["马丁", ""],
  ]) {
    await back(page, "企业家牌");
    const models = page.getByRole("button", { name: "选择模板" });
    if (!(await models.isVisible()))
      await page.getByRole("tab", { name: "牌面" }).first().click();
    await takeTemplate(page, name);
    // Nothing of the author's own is in the way.
    await expect(asked).toHaveCount(0);
    await expect(check).toHaveText("检查 ✓");
    await page.waitForTimeout(700);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    await back(page, "第 1 回合抉择");
    if (first)
      await expect(page.locator(".mk-stack").first()).toContainText(first);
    await page.waitForTimeout(400);
    await page.screenshot({ path: info.outputPath(`${name}-1.png`) });
  }
  await page.getByLabel("第 1 回合 A 面文字").fill("获得 9 金券");
  await back(page, "企业家牌");
  await takeTemplate(page, "蒂亚戈");
  await asked.getByRole("button", { name: "换成模板" }).click();
  await expect(asked).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("设施文字：点常用行动，文字和入场效果一起加", async ({ page }, info) => {
  await newExpert(page);
  await page.getByRole("button", { name: "新增设施" }).click();
  await page.getByRole("button", { name: "新建设施" }).click();
  const text = page.getByLabel("牌面文字", { exact: true });
  await text.fill("轨道轰炸，");
  const common = page.getByRole("group", { name: "常用行动" });
  await common.getByRole("button", { name: "加入：移除 1 个影响力" }).click();
  await expect(text).toHaveAttribute("data-text", "轨道轰炸，移除 1 个影响力");
  // 印成图标，旁边的加减改数量，几个就是几个图标
  await page.getByRole("button", { name: "数量加 1" }).click();
  await expect(text).toHaveAttribute("data-text", "轨道轰炸，移除 2 个影响力");
  await expect(text.locator(".mk-chip img")).toHaveCount(2);
  await common.getByRole("button", { name: "更多行动…" }).click();
  await text.press("ControlOrMeta+End");
  await common.getByRole("button", { name: "加入：替换 1 个影响力" }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("phrases.png") });
  await page.getByRole("tab", { name: "入场效果" }).click();
  expect(await says(page)).toEqual(["移除 2 个影响力", "替换 1 个影响力"]);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("entry.png") });
});

test("设施文字：清空资源点和相邻航道，词语写进句子，牌上是粗体", async ({
  page,
}, info) => {
  await newExpert(page);
  await page.getByRole("button", { name: "新增设施" }).click();
  await page.getByRole("button", { name: "新建设施" }).click();
  const text = page.getByLabel("牌面文字", { exact: true });
  await text.fill("轨道轰炸：");
  const common = page.getByRole("group", { name: "常用行动" });
  await common.getByRole("button", { name: "更多行动…" }).click();
  await common
    .getByRole("button", { name: /^加入：.*该资源点和相邻航道的所有影响力$/ })
    .click();
  await expect(text).toHaveAttribute(
    "data-text",
    "轨道轰炸：选择一个资源点，移除该资源点和相邻航道的所有影响力",
  );
  await expect(page.getByLabel("读出来的效果")).toContainText(
    "✓ 已按文字拼好 1 块积木",
  );
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("map-words.png") });
  await page.getByRole("tab", { name: "入场效果" }).click();
  await expect(page.locator(".mk-block").first()).toContainText(
    "选择一个资源点",
  );
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("map-entry.png") });
  await expect(page.locator(".mk-block").first()).toContainText(
    "所有资源点里它和相邻的航道上有影响力的",
  );
  // 词语写在光标处，不另起一句
  await page.getByRole("tab", { name: "牌面" }).click();
  await text.fill("在放置 1 个影响力");
  await text.press("Home");
  await page.keyboard.press("ArrowRight");
  await common.getByRole("button", { name: "写入：航道", exact: true }).click();
  await expect(text).toHaveAttribute("data-text", "在航道放置 1 个影响力");
  await expect(page.getByLabel("读出来的效果")).toContainText("✓");
});

test("加减按钮：按住 Shift 每次 5，到头停住", async ({ page }) => {
  await newExpert(page);
  await page.getByRole("button", { name: "新增设施" }).click();
  await page.getByRole("button", { name: "新建设施" }).click();
  const price = page.getByLabel("金券造价", { exact: true });
  const [less, more] = ["减一", "加一"].map((v) =>
    page.getByRole("button", { name: `金券造价${v}`, exact: true }),
  );
  await expect(price).toHaveValue("10");
  await more.click({ modifiers: ["Shift"] });
  await expect(price).toHaveValue("15");
  await more.click();
  await expect(price).toHaveValue("16");
  for (const left of ["11", "6", "1", "0"]) {
    await less.click({ modifiers: ["Shift"] });
    await expect(price).toHaveValue(left);
  }
});

/** A picture with something to aim at in each corner. */
const drawnPicture = (page: Page, w: number, h: number) =>
  page.evaluate(
    ([w, h]) => {
      const el = document.createElement("canvas");
      [el.width, el.height] = [w, h];
      const g = el.getContext("2d")!;
      const wash = g.createLinearGradient(0, 0, w, h);
      ["#2b6cb0", "#f6ad55", "#c53030"].forEach((c, i) =>
        wash.addColorStop(i / 2, c),
      );
      g.fillStyle = wash;
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#fff";
      g.font = `bold ${h / 5}px sans-serif`;
      for (let i = 0; i < 8; i++) g.fillText(String(i), (i * w) / 8, h / 2);
      return el.toDataURL("image/png").split(",")[1];
    },
    [w, h],
  );

test("上传的插画能选区域：拖动、滚轮、到边停住，牌上跟着变", async ({
  page,
}, info) => {
  await newExpert(page);
  await page.getByRole("button", { name: "新增设施" }).click();
  await page.getByRole("button", { name: "新建设施" }).click();
  await page.getByRole("button", { name: "编辑牌面", exact: true }).click();
  await page.getByLabel("上传插画").setInputFiles({
    name: "战舰.png",
    mimeType: "image/png",
    buffer: Buffer.from(await drawnPicture(page, 1600, 700), "base64"),
  });
  const region = page.locator(".mk-region");
  const stage = region.getByRole("group", { name: "拖动图片选区域" });
  await expect(stage).toBeVisible();
  const spots = () =>
    stage.evaluate((el) => {
      const [a, b] = [el.querySelector("canvas")!, el.querySelector("i")!].map(
        (v) => v.getBoundingClientRect(),
      );
      return {
        left: Math.round(a.left - b.left),
        right: Math.round(a.right - b.right),
        top: Math.round(a.top - b.top),
        bottom: Math.round(a.bottom - b.bottom),
        wide: Math.round(a.width),
      };
    });
  const drag = async (dx: number, dy: number) => {
    const b = (await stage.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
  };
  const first = await spots();
  await drag(-40, 0);
  const moved = await spots();
  // Both ends are rounded, so one pixel may go either way.
  expect(Math.abs(moved.left - first.left + 40)).toBeLessThanOrEqual(1);
  // The frame stays full however far it is pulled.
  await drag(2000, 2000);
  const end = await spots();
  expect(Math.abs(end.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(end.top)).toBeLessThanOrEqual(1);
  // Larger under the mouse, then there is room up and down as well.
  const b = (await stage.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.wheel(0, -400);
  await expect.poll(async () => (await spots()).wide).toBeGreaterThan(end.wide);
  await drag(-60, -30);
  const last = await spots();
  expect(last.left).toBeLessThan(0);
  expect(last.top).toBeLessThan(0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("region.png") });
  await region.getByRole("button", { name: "用这个区域" }).click();
  await expect(region).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("region-card.png") });
  // Opened again it is where it was left.
  await page.getByRole("button", { name: "选区域…" }).click();
  await expect(stage).toBeVisible();
  const again = await spots();
  for (const k of ["left", "top", "wide"] as const)
    expect(Math.abs(again[k] - last[k])).toBeLessThanOrEqual(2);
});

test("头像裁过还能重新选，从整张图开始", async ({ page }, info) => {
  await newExpert(page);
  await back(page, "企业家牌");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /^头像：/ }).click();
  await (
    await chooser
  ).setFiles({
    name: "头像.png",
    mimeType: "image/png",
    buffer: Buffer.from(await drawnPicture(page, 900, 600), "base64"),
  });
  const cutter = page.locator(".mk-cutter");
  await expect(cutter).toBeVisible();
  await cutter.getByLabel("图片大小").fill("60");
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("cutter.png") });
  await cutter.getByRole("button", { name: "用这个区域" }).click();
  await page.getByRole("button", { name: "重新选区域" }).click();
  const shape = await cutter
    .locator(".mk-framing canvas")
    .evaluate((el: HTMLCanvasElement) => el.width / el.height);
  expect(shape).toBeCloseTo(1.5, 1);
});
