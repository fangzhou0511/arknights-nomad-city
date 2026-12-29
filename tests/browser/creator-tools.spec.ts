import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";
import { agree } from "./fixtures/ask.ts";

async function openCreator(page: Page) {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
}
/** A new pack with one new card of a kind. */
async function newPack(page: Page, kind = "角色") {
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const adding = page.getByRole("dialog");
  await adding
    .locator(".mk-kinds button")
    .filter({ hasText: kind })
    .first()
    .click();
  await adding.getByRole("button", { name: `新建${kind}` }).click();
  await expect(page.locator(".mk-desk")).toBeVisible();
}
const status = (page: Page) =>
  page.locator(".mk-desk > header").getByRole("status");
const saved = (page: Page) =>
  expect(page.locator(".mk-name")).toContainText("已保存");
const blocks = (page: Page) => page.locator(".mk-stack > .mk-blocks > li");
const says = (page: Page) =>
  blocks(page).locator(":scope > .mk-say > b").allTextContents();
async function addBlock(page: Page, id: string) {
  await page.getByRole("button", { name: "在最后加一块积木" }).last().click();
  await page.locator(`.mk-palette [data-block="${id}"]`).click();
}
/** Once windows have finished coming in. */
async function picture(page: Page, path: string) {
  await page.waitForTimeout(500);
  await page.screenshot({ path });
}
const watch = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
};
const file = (name: string, value: unknown) => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(
    typeof value === "string" ? value : JSON.stringify(value),
  ),
});

test("积木：多选、复制、停用、套进如果、收起、存成组合、撤销", async ({
  page,
}, info) => {
  const errors = watch(page);
  await openCreator(page);
  await newPack(page);
  await page.getByRole("tab", { name: "策略" }).click();
  await addBlock(page, "place");
  await addBlock(page, "stay");
  await expect(blocks(page)).toHaveCount(3);
  await page.keyboard.press("Escape");

  // 按住 Ctrl 选两块，一起上移
  await blocks(page).nth(1).locator(":scope > .mk-say").click();
  await blocks(page)
    .nth(2)
    .locator(":scope > .mk-say")
    .click({ modifiers: ["ControlOrMeta"] });
  await expect(page.locator(".mk-bulk")).toContainText("选了 2 块积木");
  await picture(page, info.outputPath("many.png"));
  const before = await says(page);
  await page.keyboard.press("Alt+ArrowUp");
  expect(await says(page)).toEqual([before[1], before[2], before[0]]);

  // 键盘复制，在另一处效果里粘贴
  await page.keyboard.press("ControlOrMeta+c");
  await expect(status(page)).toContainText("已复制 2 块积木");
  await page.getByRole("tab", { name: "计谋" }).click();
  await expect(blocks(page)).toHaveCount(1);
  await page.locator(".mk-starts button", { hasText: "粘贴" }).click();
  await expect(blocks(page)).toHaveCount(3);
  await page.keyboard.press("Delete");
  await expect(blocks(page)).toHaveCount(1);

  // 右键菜单：套进如果、收起、停用
  await blocks(page).first().click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
  await picture(page, info.outputPath("menu.png"));
  await page.getByRole("menuitem", { name: "套进「如果」" }).click();
  await expect(blocks(page).first()).toHaveClass(/holds/);
  await page.getByRole("button", { name: "收起里面的积木" }).click();
  await expect(blocks(page).first()).toContainText("收起了 1 块积木");
  await page.getByRole("button", { name: "全部展开" }).click();
  await page.keyboard.press("Escape");
  await blocks(page).first().locator(":scope > .mk-say").click();
  await page.keyboard.press("ControlOrMeta+/");
  await expect(blocks(page).first()).toHaveClass(/\boff\b/);
  await page.getByLabel("备注", { exact: true }).fill("以后再用");
  await expect(blocks(page).first()).toContainText("✎ 以后再用");
  await picture(page, info.outputPath("off.png"));
  await page.getByRole("button", { name: "更多 ▾" }).click();
  await page.getByRole("menuitem", { name: "存成组合…" }).click();
  await page.getByLabel("给它起个名字").fill("我的开关");
  await page.getByRole("button", { name: "存起来", exact: true }).click();
  await expect(status(page)).toContainText("已存成组合「我的开关」");

  // 撤销一路退回去
  await page.keyboard.press("Escape");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ControlOrMeta+z");
  await expect(blocks(page).first()).not.toHaveClass(/holds/);

  // 存下的组合在别的草稿里也能用
  await saved(page);
  await page.getByRole("button", { name: /← 草稿/ }).click();
  await newPack(page, "设施");
  await page.getByRole("tab", { name: "入场效果" }).click();
  await page.getByRole("button", { name: "在最后加一块积木" }).last().click();
  await picture(page, info.outputPath("palette.png"));
  await page.getByRole("button", { name: /^更多组合/ }).click();
  await page.locator(".mk-away").getByText("我的开关").click();
  await expect(blocks(page)).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("草稿：导出没改完的、备份、多个文件一起读入、回收站、改名、搜索", async ({
  page,
}, info) => {
  const errors = watch(page);
  await agree(page);
  await openCreator(page);
  await newPack(page);
  await page.getByLabel("名字", { exact: true }).fill("没写完");
  await page.getByRole("tab", { name: "策略" }).click();
  // 还没选是哪家企业
  await addBlock(page, "downgrade");
  await expect(page.getByRole("button", { name: /^检查 \d/ })).toBeVisible();
  await page.getByRole("button", { name: "导出 ▾" }).click();
  await picture(page, info.outputPath("export.png"));
  const [made] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: /^草稿/ }).click(),
  ]);
  expect(made.suggestedFilename()).toBe("我的卡包-草稿.json");
  const text = readFileSync(await made.path(), "utf8");
  const pack = JSON.parse(text).drafts[0].pack;
  expect(pack.cards[0].roles[0].name).toBe("没写完");
  await saved(page);
  await page.getByRole("button", { name: /← 草稿/ }).click();

  // 几个文件一起选，坏的说明原因，好的都放进来
  const named = (name: string) => ({ ...pack, name });
  await page.locator('.mk-start input[type="file"]').setInputFiles([
    file("a.json", {
      format: "nomad-draft/1",
      drafts: [{ pack: named("甲") }, { pack: named("乙") }],
    }),
    file("b.json", text),
    file("坏的.json", "不是"),
  ]);
  const said = page.locator(".mk-start").getByRole("status");
  await expect(said).toContainText("放进来 3 份草稿");
  await expect(said).toContainText("坏的.json：这不是卡包或草稿文件");
  const drafts = page.locator(".mk-drafts article:not(.mk-binned)");
  await expect(drafts).toHaveCount(4);
  await picture(page, info.outputPath("shelf.png"));

  await page.getByRole("button", { name: "草稿甲的更多操作" }).click();
  await page.getByRole("menuitem", { name: "改名…" }).click();
  await page.getByLabel("卡包名字").fill("丙");
  await page.getByRole("button", { name: "改名", exact: true }).click();
  await page.getByLabel("搜索草稿").fill("丙");
  await expect(drafts).toHaveCount(1);
  await page.getByLabel("搜索草稿").fill("");

  const [backup] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "备份全部草稿" }).click(),
  ]);
  expect(
    JSON.parse(readFileSync(await backup.path(), "utf8")).drafts,
  ).toHaveLength(4);

  await page.getByRole("button", { name: "草稿丙的更多操作" }).click();
  await page.getByRole("menuitem", { name: "删除" }).click();
  await expect(drafts).toHaveCount(3);
  await page.getByRole("button", { name: /回收站（1）/ }).click();
  await picture(page, info.outputPath("bin.png"));
  await page.getByRole("button", { name: "拿回来" }).click();
  await expect(drafts).toHaveCount(4);
  await expect(page.locator(".mk-binned")).toHaveCount(0);

  // 拖一个文件进来，只有一份就直接打开
  const drop = await page.evaluateHandle((text) => {
    const data = new DataTransfer();
    data.items.add(new File([text], "c.json", { type: "application/json" }));
    return data;
  }, text);
  await page.locator(".mk-home").dispatchEvent("dragover", {
    dataTransfer: drop,
  });
  await expect(page.locator(".mk-over")).toBeVisible();
  await page.locator(".mk-home").dispatchEvent("drop", { dataTransfer: drop });
  await expect(page.locator(".mk-desk")).toContainText("没写完");
  expect(errors).toEqual([]);
});

test("版本：自动记、自己记、看差别、只拿回一项、整个回去", async ({
  page,
}, info) => {
  const errors = watch(page);
  await openCreator(page);
  await newPack(page, "设施");
  await page.getByLabel("名字", { exact: true }).fill("旧矿场");
  await page.getByLabel("分数", { exact: true }).fill("2");
  await page.getByRole("heading", { name: "角色" }).getByRole("button").click();
  await page.getByRole("button", { name: "新建角色" }).click();
  await page.locator("body").press("ControlOrMeta+s");
  await expect(status(page)).toContainText("记下了这个版本");
  await page.locator("body").press("ControlOrMeta+s");
  await expect(status(page)).toContainText("和上一个版本一样");

  await page.locator(".mk-tree").getByText("旧矿场").click();
  await page.getByLabel("名字", { exact: true }).fill("新矿场");
  await page.getByLabel("分数", { exact: true }).fill("5");
  // 删卡不再追问，状态栏里能撤销，也记了版本
  await page.locator(".mk-tree").getByText("新角色").click();
  await page.getByRole("button", { name: "删除这一项" }).click();
  await expect(status(page)).toContainText("删了「新角色」");
  await status(page).getByRole("button", { name: "撤销" }).click();
  await expect(page.locator(".mk-tree")).toContainText("新角色");

  await page.getByRole("button", { name: "版本", exact: true }).click();
  const list = page.locator(".mk-version-list");
  await list.getByRole("button", { name: /自己记的/ }).click();
  const changes = page.locator(".mk-changes");
  await expect(changes).toContainText("旧矿场");
  await expect(changes).toContainText("新矿场");
  await expect(changes).toContainText("分数");
  await picture(page, info.outputPath("versions.png"));
  await page.getByRole("button", { name: "只拿回这一项" }).click();
  await expect(status(page)).toContainText("回到了旧的样子");
  await expect(page.getByLabel("名字", { exact: true })).toHaveValue("旧矿场");
  await expect(page.getByLabel("分数", { exact: true })).toHaveValue("2");

  await page.getByLabel("名字", { exact: true }).fill("第三个名字");
  await page.getByRole("button", { name: "版本", exact: true }).click();
  await list.getByRole("button", { name: /自己记的/ }).click();
  await page.getByRole("button", { name: "回到这个版本" }).click();
  await expect(page.getByLabel("名字", { exact: true })).toHaveValue("旧矿场");

  // 关掉再开：停在原来的地方，还能撤销
  await saved(page);
  await page.getByRole("button", { name: /← 草稿/ }).click();
  await page.locator(".mk-drafts article > button").first().click();
  await expect(page.getByLabel("名字", { exact: true })).toHaveValue("旧矿场");
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(page.getByLabel("名字", { exact: true })).toHaveValue(
    "第三个名字",
  );
  expect(errors).toEqual([]);
});

test("查找替换、表格、CSV、卡片排序、快捷键一览", async ({ page }, info) => {
  const errors = watch(page);
  await openCreator(page);
  await newPack(page, "设施");
  await page.locator("body").press("ControlOrMeta+f");
  await page.getByLabel("找什么").fill("金券");
  await expect(page.locator(".mk-find li")).not.toHaveCount(0);
  await picture(page, info.outputPath("find.png"));
  await page
    .locator(".mk-find li button")
    .filter({ hasText: "第 1 块" })
    .first()
    .click();
  await expect(page.locator(".mk-block.chosen")).toHaveCount(1);
  await page.locator("body").press("ControlOrMeta+f");
  await page.getByLabel("换成什么").fill("钱");
  await page.getByRole("button", { name: /全部替换（1 处）/ }).click();
  await expect(page.locator(".mk-find")).toContainText("金券");
  await page.keyboard.press("Escape");
  await expect(page.locator(".mk-find")).toHaveCount(0);

  await page.getByRole("button", { name: "表格", exact: true }).click();
  const table = page.locator(".mk-table");
  await expect(table.locator("tbody tr")).toHaveCount(1);
  // 从 Excel 复制来的一片格子
  await table.getByLabel("第 1 行牌名").evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/plain", "矿场\t蓝\t1\t2\t0\n工厂\t黄\t3\t0\t1\n");
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await expect(table.getByLabel("第 2 行牌名")).toHaveValue("工厂");
  await table.getByLabel("第 2 行分数").fill("7");
  await page.keyboard.press("ArrowUp");
  await expect(table.getByLabel("第 1 行分数")).toBeFocused();
  await picture(page, info.outputPath("table.png"));
  const [csv] = await Promise.all([
    page.waitForEvent("download"),
    table.getByRole("button", { name: "导出 CSV" }).click(),
  ]);
  const text = readFileSync(await csv.path(), "utf8");
  expect(text).toContain("工厂,黄,3,0,1");
  await table.locator('input[type="file"]').setInputFiles({
    name: "改.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      text.replace("工厂,黄", "大工厂,红") + "\r\n,第三座,蓝",
    ),
  });
  await expect(table.getByRole("status")).toContainText("新增 1 项");
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await expect(table.getByLabel("第 2 行牌名")).toHaveValue("大工厂");
  await table.getByLabel("选中第 3 行").check();
  await table.getByRole("button", { name: /删除选中的 1 项/ }).click();
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await table.getByRole("button", { name: /撤销/ }).click();
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await table.getByRole("button", { name: "打开" }).nth(1).click();
  await expect(page.getByLabel("名字", { exact: true })).toHaveValue("大工厂");

  // 列表里换顺序
  await page.getByRole("button", { name: "大工厂的更多操作" }).click();
  await page.getByRole("menuitem", { name: "上移" }).click();
  await expect(
    page.locator(".mk-tree span[draggable] > button:first-child"),
  ).toHaveText([/大工厂/, /矿场/, /第三座/]);
  await page
    .locator(".mk-tree span[draggable]")
    .nth(2)
    .dragTo(page.locator(".mk-tree span[draggable]").nth(0));
  await expect(
    page.locator(".mk-tree span[draggable] > button:first-child"),
  ).toHaveText([/第三座/, /大工厂/, /矿场/]);
  await page.locator("body").press("?");
  await expect(page.locator(".mk-keys")).toContainText("Ctrl+D");
  await picture(page, info.outputPath("keys.png"));
  expect(errors).toEqual([]);
});

test("同一份草稿再次发布，内容不变直接沿用，有改动时也能取消", async ({
  page,
}) => {
  await openCreator(page);
  await newPack(page);
  const publish = page.getByRole("button", { name: "放进工坊" });
  const library = () =>
    page.evaluate(() => localStorage.getItem("nomad:diy:1"));
  await publish.click();
  await expect(status(page)).toContainText("已放进工坊并启用");
  await saved(page);
  const before = await library();
  await publish.click();
  await expect(status(page)).toContainText("内容和工坊里的一样");
  await page.getByLabel("名字", { exact: true }).fill("改过的角色");
  await publish.click();
  await expect(page.getByRole("dialog")).toContainText(
    "工坊里已经有同名的卡包",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await library()).toEqual(before);
  await publish.click();
  await page.getByRole("button", { name: "换掉它" }).click();
  await expect(status(page)).toContainText("换掉了旧的");
  expect(await library()).not.toEqual(before);
});

test("别的卡包里的卡：从草稿拿、复制粘贴、拖文件；工坊同名先问；卡图；接着试玩", async ({
  page,
}, info) => {
  test.setTimeout(100000);
  const errors = watch(page);
  await openCreator(page);
  await newPack(page);
  await page.getByLabel("名字", { exact: true }).fill("甲卡");
  await page.getByRole("button", { name: "甲卡的更多操作" }).click();
  await page.getByRole("menuitem", { name: /^复制 *可以贴/ }).click();
  await expect(status(page)).toContainText("已复制「甲卡」");
  await page.getByRole("button", { name: "放进工坊" }).click();
  await expect(status(page)).toContainText("已放进工坊");
  await saved(page);

  await page.getByRole("button", { name: /← 草稿/ }).click();
  await expect(page.locator(".mk-badge")).toContainText("工坊里是最新的");
  await newPack(page, "设施");
  await page.locator(".mk-tree").getByText("新设施").click();
  await page.keyboard.press("ControlOrMeta+v");
  await expect(status(page)).toContainText("加进来「甲卡」");
  await page.getByRole("heading", { name: "角色" }).getByRole("button").click();
  await page.getByRole("button", { name: "从别的卡包拿" }).click();
  const from = page.getByLabel("从哪个卡包拿");
  await from.selectOption({ label: "草稿 · 我的卡包（1 项）" });
  await page.locator(".mk-others button").first().click();
  await picture(page, info.outputPath("others.png"));
  await page.getByRole("button", { name: "加进来（1）" }).click();
  await expect(page.locator(".mk-tree span[draggable]")).toHaveCount(3);

  // 工坊里那份不是这份草稿的，先让人看差别
  await page.getByRole("button", { name: "放进工坊" }).click();
  await expect(page.getByRole("dialog")).toContainText("新增 2 项");
  await picture(page, info.outputPath("publish.png"));
  await page.getByRole("button", { name: "换掉它" }).click();
  await expect(status(page)).toContainText("换掉了旧的");

  await page.getByRole("button", { name: "导出 ▾" }).click();
  const [zip] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: /^卡图/ }).click(),
  ]);
  expect(zip.suggestedFilename()).toBe("我的卡包-卡图.zip");
  const bytes = readFileSync(await zip.path());
  expect(bytes.subarray(0, 2).toString()).toBe("PK");
  expect(bytes.toString("latin1").split("PNG\r\n").length - 1).toBe(3);

  // 试玩走几步，改了卡再来，可以重走
  await page.keyboard.press("ControlOrMeta+Enter");
  const bench = page.locator(".mk-bench");
  await expect(bench).toBeVisible();
  await bench.getByRole("button", { name: "走一步" }).click();
  await expect(bench.locator(".mk-steps li")).not.toHaveCount(0);
  await bench.getByRole("button", { name: "← 回创作台" }).click();
  await page.getByLabel("名字", { exact: true }).fill("甲卡二");
  await page.getByRole("button", { name: /试玩/ }).last().click();
  await bench.getByRole("button", { name: /重走上次的 \d+ 步/ }).click();
  await expect(bench.locator(".mk-steps li")).not.toHaveCount(0);
  await picture(page, info.outputPath("again.png"));
  expect(errors).toEqual([]);
});

test("企业家：先选一张抉择牌，牌面、文字和效果在同一页设置", async ({
  page,
}, info) => {
  const errors = watch(page);
  await openCreator(page);
  await newPack(page, "企业家");
  const hand = page.getByRole("navigation", { name: "这一项里的牌" });
  await expect(hand.getByRole("button")).toHaveCount(6);
  await picture(page, info.outputPath("expert.png"));
  await page.getByRole("button", { name: "设置第 1 回合 A 面" }).click();
  const pane = page.getByRole("complementary", { name: "这张牌" });
  await expect(pane.getByLabel("第 1 回合 A 面文字")).toBeVisible();
  await expect(blocks(page)).toHaveCount(1);
  expect(await says(page)).toEqual([expect.stringContaining("5 金券")]);
  await picture(page, info.outputPath("side-a.png"));

  // A side without an effect is as empty as it looks, until a block is added.
  await hand.getByRole("button", { name: "第 3 回合抉择" }).click();
  await page.getByRole("tab", { name: "B 面" }).click();
  await expect(blocks(page)).toHaveCount(0);
  await pane.getByLabel("第 3 回合 B 面文字").fill("放置 1 个影响力");
  await expect(blocks(page)).toHaveCount(0);
  await pane.getByRole("button", { name: "按这段文字生成技能" }).click();
  await expect(blocks(page)).toHaveCount(1);
  await picture(page, info.outputPath("side-b.png"));
  await page.getByRole("tab", { name: "A 面" }).click();
  await expect(blocks(page)).toHaveCount(0);
  await page.getByRole("tab", { name: "B 面" }).click();
  await expect(blocks(page)).toHaveCount(1);

  // An action that comes with this side stays with this card.
  await pane.getByLabel("加一个技能").selectOption("quick");
  await expect(page.getByLabel("技能类型")).toHaveValue("quick");
  await expect(
    hand.getByRole("button", { name: "第 3 回合抉择" }),
  ).toHaveAttribute("aria-pressed", "true");
  await picture(page, info.outputPath("side-action.png"));
  await expect(page.getByLabel(/印上「未使用/)).toBeChecked();

  // Its own cards join the row and have tabs of their own.
  await hand.getByRole("button", { name: "企业家牌" }).click();
  await expect(
    page.getByRole("button", { name: "设置第 3 回合 B 面" }),
  ).toContainText("2 个技能：立刻、快速");
  await page.getByRole("button", { name: "＋ 附带一张专属角色牌" }).click();
  await expect(hand.getByRole("button")).toHaveCount(7);
  await page.getByRole("tab", { name: "计谋" }).click();
  await expect(pane.getByLabel("计谋文字")).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(3);
  await picture(page, info.outputPath("role.png"));
  await expect(page.getByRole("button", { name: /^检查/ })).toHaveText(
    "检查 ✓",
  );
  await saved(page);
  expect(errors).toEqual([]);

  await page.setViewportSize({ width: 800, height: 360 });
  await hand.getByRole("button", { name: "第 3 回合抉择" }).click();
  await picture(page, info.outputPath("small.png"));
  await page.locator("details.mk-pane > summary").click();
  await expect(page.getByLabel("第 3 回合 A 面文字")).toBeVisible();
  await picture(page, info.outputPath("small-open.png"));
});
