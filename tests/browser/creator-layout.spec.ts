import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";
import { takeTemplate } from "./fixtures/template.ts";

/** A new entrepreneur after 马丁, with the window for its face open. */
async function openFace(page: Page) {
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
  await takeTemplate(page, "马丁");
  await page.getByRole("button", { name: "编辑牌面" }).first().click();
}
const box = (page: Page) =>
  page.getByRole("textbox", { name: "能力文字印在牌面上的写法" });
const lines = (page: Page) => box(page).locator(":scope > div");
/** Chooses the first place where these words stand. */
const choose = (page: Page, words: string) =>
  box(page).evaluate((el, words) => {
    (el as HTMLElement).focus();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = n.textContent!.indexOf(words);
      if (at < 0) continue;
      getSelection()!.setBaseAndExtent(n, at, n, at + words.length);
      return;
    }
    throw new Error(`没有「${words}」`);
  }, words);

test("牌面文字：像文字编辑器一样排版，牌上照着画，撤销和重开都在", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openFace(page);
  await page.getByRole("button", { name: "排版能力文字" }).click();
  const bar = page.getByRole("toolbar", { name: "能力文字的排版" });
  await bar.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("open.png") });

  // 全部重写：选中全部，直接打字
  await box(page).click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("你建设城市化区域时，必须选择 1 名对手：");
  await expect(lines(page)).toHaveCount(1);
  await page.keyboard.press("Enter");
  await page.keyboard.type("该玩家结算此城市化区域的入场效果。");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("  建设时可以移除 1 个影响力，得 [3分]。");
  await expect(lines(page)).toHaveCount(4);
  await expect(box(page).locator('img[data-sign="3分"]')).toHaveCount(1);

  // 前两行：框和斜体
  await box(page).evaluate((el) => {
    const [a, b] = el.children;
    getSelection()!.setBaseAndExtent(a, 0, b, b.childNodes.length);
  });
  await bar.getByRole("button", { name: "方括号" }).click();
  await bar.getByRole("button", { name: "斜体" }).click();
  await expect(lines(page).nth(0)).toHaveAttribute("data-box", "bracket");
  await expect(lines(page).nth(1)).toHaveAttribute("data-box", "bracket");
  await expect(bar.getByRole("button", { name: "斜体" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await choose(page, "城市化区域");
  await bar.getByRole("button", { name: "粗体" }).click();
  await bar.getByRole("button", { name: "字大一点" }).click();
  await bar.getByRole("button", { name: "字大一点" }).click();
  await expect(bar.getByLabel("字号")).toHaveValue("120");
  await bar.getByRole("button", { name: "字的颜色" }).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: info.outputPath("colors.png") });
  await bar.getByRole("button", { name: "红", exact: true }).click();
  await choose(page, "建设时");
  await page.keyboard.press("ControlOrMeta+B");
  await page.keyboard.press("ControlOrMeta+U");
  await choose(page, "移除");
  await bar.getByRole("button", { name: "底色", exact: true }).click();
  await bar.getByRole("button", { name: "黄", exact: true }).click();
  await bar.getByLabel("字体").selectOption("kai");
  await bar.getByLabel("行距").selectOption("120");

  // 点分数改数字
  await box(page).locator('img[data-sign="3分"]').click();
  await bar.getByRole("button", { name: "分数加 1" }).click();
  await expect(box(page).locator('img[data-sign="4分"]')).toHaveCount(1);
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath("laid-out.png") });

  // 撤销一步、再重做
  await box(page).press("ControlOrMeta+Z");
  await expect(box(page).locator('img[data-sign="3分"]')).toHaveCount(1);
  await box(page).press("ControlOrMeta+Shift+Z");
  await expect(box(page).locator('img[data-sign="4分"]')).toHaveCount(1);

  const before = await box(page).innerHTML();
  await expect(page.locator(".mk-name")).toContainText("已保存");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page
    .getByRole("button", { name: /我的卡包/ })
    .first()
    .click();
  await page.getByRole("button", { name: "编辑牌面" }).first().click();
  await expect(box(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect(await box(page).innerHTML()).toBe(before);
  expect(errors).toEqual([]);
});

test("牌面文字：中文输入法、先点样式再打字、复制粘贴、去掉样式", async ({
  page,
}, info) => {
  await openFace(page);
  await page.getByRole("button", { name: "排版能力文字" }).click();
  const bar = page.getByRole("toolbar", { name: "能力文字的排版" });
  await box(page).click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("Delete");
  await expect(box(page)).toHaveText("");

  // 没选中时点粗体，接下来用输入法打的字才是粗的
  await page.keyboard.type("甲");
  await bar.getByRole("button", { name: "粗体" }).click();
  const ime = await page.context().newCDPSession(page);
  await ime.send("Input.imeSetComposition", {
    text: "yingxiangli",
    selectionStart: 11,
    selectionEnd: 11,
  });
  await ime.send("Input.insertText", { text: "影响力" });
  await expect(box(page)).toHaveText("甲影响力");
  const runs = () =>
    box(page)
      .locator("span[data-look]")
      .evaluateAll((all) =>
        all.map((v) => [v.textContent, (v as HTMLElement).dataset.look]),
      );
  expect(await runs()).toEqual([
    ["甲", "{}"],
    ["影响力", '{"bold":true}'],
  ]);
  await page.keyboard.type("乙");
  expect((await runs())[1]).toEqual(["影响力乙", '{"bold":true}']);

  // 剪下来再贴两次，图标和样式都跟着
  await page.getByRole("button", { name: "插入源岩" }).click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("ControlOrMeta+X");
  await expect(box(page).locator("img")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+V");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+V");
  await expect(box(page).locator('img[data-sign="源岩"]')).toHaveCount(2);
  await expect(lines(page)).toHaveCount(2);
  // 退格把两行接起来
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await expect(lines(page)).toHaveCount(1);
  await expect(box(page)).toHaveText("甲影响力乙甲影响力乙");

  await bar.getByRole("button", { name: "居中" }).click();
  await expect(lines(page).first()).toHaveAttribute("data-align", "center");
  await bar.getByRole("button", { name: "去掉样式" }).click();
  await expect(lines(page).first()).not.toHaveAttribute("data-align");
  expect((await runs()).every(([, look]) => look === "{}")).toBe(true);
  await page.screenshot({ path: info.outputPath("plain.png") });

  // 恢复自动写法
  await page.getByRole("button", { name: "恢复自动写法" }).click();
  await expect(
    page.getByRole("button", { name: "排版能力文字" }),
  ).toBeVisible();
});
