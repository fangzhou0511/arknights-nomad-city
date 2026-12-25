import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";
import { takeTemplate } from "./fixtures/template.ts";

/** 从马丁的模板开一张企业家，停在第 1 回合 A 面。 */
async function openMartin(page: Page) {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await page.getByRole("button", { name: /新建卡包/ }).click();
  await page
    .getByRole("dialog")
    .locator(".mk-kinds button")
    .filter({ hasText: "企业家" })
    .first()
    .click();
  await page.getByRole("button", { name: "新建企业家" }).click();
  await takeTemplate(page, "马丁");
  await page
    .locator(".mk-hand button")
    .filter({ hasText: "第 1 回合抉择" })
    .click();
}
const words = (page: Page, side: string) =>
  page.getByLabel(`${side}文字`, { exact: true });
const skills = (page: Page) => page.locator(".mk-pane .mk-skill");
const kinds = (page: Page) => skills(page).locator("i").allTextContents();
const menu = async (page: Page, i: number, item: string) => {
  await skills(page).nth(i).locator(".mk-dots").click();
  await page.getByRole("menuitem", { name: item }).click();
};
const open = (page: Page, round: number) =>
  page
    .locator(".mk-hand button")
    .filter({ hasText: `第 ${round} 回合抉择` })
    .click();

test("马丁第 5 回合：每个技能都有按钮，一个技能一段，之间有分割线", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page);
  await open(page, 5);
  expect(await kinds(page)).toEqual(["立刻", "永续", "快速"]);
  await expect(skills(page).nth(1)).toContainText("技能二");
  await skills(page).nth(1).getByRole("tab").click();
  await expect(page.getByLabel("付出 金券", { exact: true })).toHaveValue("1");
  await expect(
    page.getByLabel("换来 任意基础资源", { exact: true }),
  ).toHaveValue("1");
  const chips = words(page, "第 5 回合 A 面").locator("[data-words]");
  await expect(chips.first()).toHaveAttribute("data-words", "立即：");
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath("five.png") });
  expect(errors).toEqual([]);
});

test("改技能，牌面那一段跟着变；复制、剪切、粘贴、删除、拖动换位", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page);
  await open(page, 5);
  const text = words(page, "第 5 回合 A 面");
  const old = (await text.getAttribute("data-text"))!;

  // 把永续技能拖到最上面，牌面上的段落也换位
  await skills(page).nth(1).dragTo(skills(page).nth(0));
  await expect.poll(() => kinds(page)).toEqual(["永续", "立刻", "快速"]);
  await expect(text).toHaveAttribute("data-text", /^剩余游戏：/);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text).toHaveAttribute("data-text", old);

  // 剪切到别的回合
  await menu(page, 1, "剪切");
  expect(await kinds(page)).toEqual(["立刻", "快速"]);
  await expect(text).not.toHaveAttribute("data-text", /剩余游戏/);
  await page.getByRole("tab", { name: "B 面" }).click();
  expect(await kinds(page)).toContain("永续");
  await open(page, 1);
  const before = (await kinds(page)).length;
  await page.getByRole("button", { name: /^粘贴技能/ }).click();
  await expect(skills(page)).toHaveCount(before + 1);
  await expect(words(page, "第 1 回合 B 面")).toHaveAttribute(
    "data-text",
    /剩余游戏：对手建设时/,
  );

  // 复制按钮技能，删掉再撤销
  await open(page, 7);
  const last = (await kinds(page)).lastIndexOf("快速");
  await menu(page, last, "复制");
  await open(page, 3);
  await page.getByRole("button", { name: /^粘贴技能/ }).click();
  await expect(page.getByLabel("技能类型")).toHaveValue("quick");
  const count = await skills(page).count();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("pasted.png") });
  await menu(page, count - 1, "删除");
  await expect(skills(page)).toHaveCount(count - 1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(skills(page)).toHaveCount(count);
  await page.waitForTimeout(400);
  await expect(page.getByRole("button", { name: /^检查/ })).toHaveText(
    "检查 ✓",
  );
  expect(errors).toEqual([]);
});

test("左栏顺序：按钮文字、故事框、牌面小图、技能、牌面文字", async ({
  page,
}, info) => {
  await openMartin(page);
  const pane = page.locator(".mk-pane");
  const order = [
    pane.getByLabel("按钮文字", { exact: true }),
    pane.getByLabel("第 1 回合 A 面故事框文字", { exact: true }),
    pane.getByRole("button", { name: "导入牌面" }),
    pane.getByRole("tablist", { name: "这一面的技能" }),
    pane.getByLabel("什么时候能用", { exact: true }),
    pane.getByLabel(/印上「未使用/),
    words(page, "第 1 回合 A 面"),
  ];
  const tops: number[] = [];
  for (const v of order) {
    await expect(v).toHaveCount(1);
    tops.push(await v.evaluate((e) => e.getBoundingClientRect().top));
  }
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("order-top.png") });
  await words(page, "第 1 回合 A 面").scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("order-end.png") });
  // 再加一个有按钮的技能：上面一个技能一行，改哪行就是哪个技能
  await page.getByLabel("加一个技能").selectOption("quick");
  await expect(
    pane.getByLabel("按钮文字 · 技能一", { exact: true }),
  ).toHaveValue("马丁 · 技术与拓荒");
  const second = pane.getByLabel("按钮文字 · 技能二", { exact: true });
  await second.fill("第二个按钮");
  await expect(pane.getByRole("tab", { name: "技能二" })).toHaveAttribute(
    "title",
    /第二个按钮/,
  );
  await second.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("order-two.png") });
});

test("牌面文字：粗体直接显示，星号看不见，删空了不留下", async ({ page }) => {
  await openMartin(page);
  await open(page, 5);
  const text = words(page, "第 5 回合 A 面");
  await expect(text.locator("b")).toHaveText("相同颜色");
  await expect(text).not.toContainText("*");
  await expect(text).toHaveAttribute("data-text", /\*\*相同颜色\*\*/);
  // 光标放到「色」后面，删四次，粗体和星号一起没了
  await text.locator("b").evaluate((b) => {
    (b.closest("[contenteditable=true]") as HTMLElement).focus();
    getSelection()!.collapse(b.firstChild, 4);
  });
  await page.keyboard.press("Backspace");
  await expect(text.locator("b")).toHaveText("相同颜");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Backspace");
  await expect(text).toHaveAttribute("data-text", /将图纸中 1 张的牌/);
  await page.keyboard.type("同色");
  await expect(text).toHaveAttribute("data-text", /将图纸中 1 张同色的牌/);
});

test("导入牌面：选官方任意一面，缺图纸会提醒，外观不变", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page);
  await page
    .locator(".mk-desk > header")
    .getByRole("button", { name: "撤销", exact: true })
    .click();
  await open(page, 3);
  await page.getByRole("button", { name: "导入牌面" }).click();
  const window = page.getByRole("dialog", { name: /导入牌面/ });
  await window.getByRole("button", { name: "第 5 回合 A 面" }).click();
  const need = window.getByRole("group", { name: "还需要这些" });
  await expect(need.getByRole("checkbox")).toBeChecked();
  await expect(need).toContainText("自己的图纸 9 张");
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath("import.png") });
  await window.getByRole("button", { name: "导入", exact: true }).click();
  await expect(window).toHaveCount(0);
  await expect.poll(() => kinds(page)).toEqual(["立刻", "永续", "快速"]);
  await expect(words(page, "第 3 回合 A 面")).toHaveAttribute(
    "data-text",
    /快速行动：选择供应区/,
  );
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath("imported.png") });
  await expect(page.getByRole("button", { name: /^检查/ })).toHaveText(
    "检查 ✓",
  );
  // 主牌面里不再有跟着某一面走的规则
  await page.locator(".mk-hand button").first().click();
  await expect(page.getByText("什么时候给对手建设补贴")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("牌面：拖头像和故事框、换背景、任选官方牌对照", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page);
  await open(page, 5);
  await page.getByRole("button", { name: "编辑牌面" }).click();
  const studio = page.locator(".mk-studio");
  const canvas = studio.locator(".mk-stage canvas");
  await expect(canvas).toHaveAttribute("data-ready", "true");
  await page.waitForTimeout(500);
  const box = (await canvas.boundingBox())!;
  const k = box.width / 1200;
  const at = (x: number, y: number) => [box.x + x * k, box.y + y * k] as const;
  await page.mouse.move(...at(230, 420));
  await page.mouse.down();
  await page.mouse.move(...at(330, 480), { steps: 6 });
  await page.mouse.up();
  await expect(studio.getByRole("button", { name: "放回原位" })).toBeVisible();
  await studio.getByRole("button", { name: "头像大小加大" }).click();
  await studio.getByRole("button", { name: "背景：棕色桌面" }).click();
  await studio.getByRole("button", { name: "和官方牌对照" }).click();
  await studio
    .getByLabel("和哪张官方牌对照")
    .selectOption({ label: "保罗 · 第 5 回合 B 面" });
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath("placed.png") });
  await studio.getByRole("button", { name: "放回原位" }).click();
  await expect(studio.getByRole("button", { name: "放回原位" })).toHaveCount(0);
  expect(errors).toEqual([]);
});
