import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";
import { addBlock, sayThat } from "./fixtures/sentence.ts";
import { takeTemplate } from "./fixtures/template.ts";

/** 从马丁的模板开一张企业家，停在第 5 回合 A 面。 */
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
    .filter({ hasText: "第 5 回合抉择" })
    .click();
}
const text = (page: Page) =>
  page.getByLabel("第 5 回合 A 面文字", { exact: true });
const checked = async (page: Page) => {
  await page.waitForTimeout(500);
  await expect(page.getByRole("button", { name: /^检查/ })).toHaveText(
    "检查 ✓",
  );
};

test("对手得到分数后换成至纯源石：选时机就有现成积木，牌面跟着写", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page);
  await page.getByLabel("加一个技能").selectOption("lasting");
  await sayThat(page, { who: "对手" });
  await expect(page.getByLabel("做了什么")).toHaveValue("gain");
  await expect(page.getByLabel("对什么")).toHaveValue("reward.score >= 1");
  const trade = page
    .locator('.mk-block[data-do="exchange"], .mk-block')
    .filter({
      hasText: "换成 1 至纯源石",
    });
  await expect(trade.first()).toBeVisible();
  await expect(text(page)).toHaveAttribute(
    "data-text",
    /对手每次得到分数后：该玩家可以支付 1 分，获得 1 至纯源石（得到多少就能换多少）。/,
  );
  await trade.last().click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("exchange.png") });
  await checked(page);
  expect(errors).toEqual([]);
});

test("补贴能改：付什么、代替什么、几次、归谁，下面还能接积木", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page);
  await page.locator(".mk-pane .mk-skill").nth(1).getByRole("tab").click();
  await expect(page.getByLabel("技能类型")).toHaveValue("lasting");
  // 它就是一块积木，和「资源转换」一个样子，设置也在右边
  const block = page.locator(".mk-stack .mk-block");
  await expect(block.first()).toContainText(
    "对手可以把 1 金券 换成造价里的 1 任意基础资源",
  );
  await expect(page.locator(".mk-side > header")).toContainText("资源转换");
  await page.screenshot({ path: info.outputPath("subsidy-old.png") });
  // 改一处，旧补贴就成了能改的付法，还在原来的位置
  await page.getByLabel("付出 金券加一").click();
  await expect(block.first()).toContainText("2 金券");
  await expect(page.locator(".mk-pane .mk-skill")).toHaveCount(3);
  await page.getByLabel("换来：加一种").selectOption("prime");
  await page.getByLabel("去掉至纯源石").click();
  await page.getByLabel("最多换几次加一").click();
  await expect(text(page)).toHaveAttribute(
    "data-text",
    /对手建设时：可以支付 2 金券，代替 1 个基础资源，每次建设最多 2 次。/,
  );
  await page.getByLabel("付给谁").selectOption("me");
  await expect(text(page)).toHaveAttribute("data-text", /付出的归你。/);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("swap.png") });
  await checked(page);
  // 撤销一直退回去，还是官方那条
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+z");
    await expect(text(page)).not.toHaveAttribute("data-text", /支付 2 金券/, {
      timeout: 300,
    });
  }).toPass({ timeout: 10000 });
  await expect(page.locator(".mk-pane .mk-skill")).toHaveCount(3);
  await expect(text(page)).toHaveAttribute(
    "data-text",
    /可以支付 1 金券，代替 1 个基础资源。/,
  );
  expect(errors).toEqual([]);
});

test("主谓宾自己拼：谁、做了什么、对什么都能换，结果是下面的积木", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page);
  await page.getByLabel("加一个技能").selectOption("lasting");
  await page.screenshot({ path: info.outputPath("say-1-new.png") });
  // 对手 · 建设 · 红色设施 · 少付
  await sayThat(page, { who: "对手", did: "建设设施", what: "红色设施" });
  await page.getByRole("button", { name: "在最后加一块积木" }).last().click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("say-2-palette.png") });
  await page
    .locator(".mk-palette button")
    .filter({ hasText: "造价减少" })
    .first()
    .click();
  await expect(text(page)).toHaveAttribute(
    "data-text",
    /剩余游戏：对手建设红色设施时：少付 1 个基础资源。/,
  );
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("say-2-cut.png") });
  // 换成替换：钱 替换 任选资源，付给我
  await page.getByLabel("付出：加一种").selectOption("cash");
  await page.getByLabel("付给谁").selectOption("me");
  await expect(text(page)).toHaveAttribute(
    "data-text",
    /对手建设红色设施时：可以支付 1 金券，代替 1 个基础资源，付出的归你。/,
  );
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("say-3-swap.png") });
  // 换个动作，对象跟着换一张表；还要满足的条件留着
  await sayThat(page, { did: "移动城市" });
  await expect(page.getByLabel("对什么")).toHaveValue("");
  await expect(page.locator(".mk-desk > header").first()).toContainText(
    "已经拿掉",
  );
  await sayThat(page, { what: "到产异铁的资源点" });
  await addBlock(page, "对手的城市不能停在某处");
  await expect(page.locator(".mk-stack .mk-block")).toContainText(
    "对手的移动城市不能停在产异铁的资源点",
  );
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("say-4-rule.png") });
  await sayThat(page, { did: "执行主要行动", what: "探索" });
  await page
    .getByLabel("还要满足什么：加一个条件")
    .selectOption({ label: "我的金券" });
  await expect(page.getByLabel("对什么")).toHaveValue("action == 'explore'");
  await page.getByRole("button", { name: "在最后加一块积木" }).last().click();
  await page
    .locator(".mk-palette button")
    .filter({ hasText: "放置影响力" })
    .first()
    .click();
  await page.keyboard.press("Escape");
  await expect(text(page)).toHaveAttribute(
    "data-text",
    /对手每次执行探索后：如果我的金券 至少 1：放置 1 个影响力。/,
  );
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("say-5-acted.png") });
  await checked(page);
  expect(errors).toEqual([]);
});

test("给别人盖牌、让别人用技能：一句话加一块积木就拼得出来", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page);
  const add = async (name: string) => {
    await page.getByRole("button", { name: "在最后加一块积木" }).last().click();
    await page
      .locator(".mk-palette button")
      .filter({ hasText: name })
      .first()
      .click();
    await page.keyboard.press("Escape");
  };
  // 开斯特那样：每次盖牌时，把自己的牌盖给一名对手
  await page.getByLabel("加一个技能").selectOption("lasting");
  await sayThat(page, { did: "盖放角色牌" });
  await add("盖放一张角色牌");
  await page.locator(".mk-block").last().click();
  await page.getByLabel("盖哪里的牌").selectOption({ label: "自己的手牌" });
  await expect(text(page)).toHaveAttribute(
    "data-text",
    /每次盖放角色牌时：.*盖放 1 张自己的手牌/,
  );
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("cover.png") });
  // Every lasting skill wears the same label, whatever the sentence ends in.
  const labels = await page
    .locator(".mk-skills i")
    .filter({ hasText: "永续" })
    .evaluateAll((all) =>
      all.map((el) => getComputedStyle(el).backgroundColor),
    );
  expect(labels.length).toBeGreaterThan(1);
  expect(new Set(labels).size).toBe(1);
  // The sentence folds on a narrow screen instead of running out of it.
  const size = page.viewportSize()!;
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: info.outputPath(`cover-${width}.png`) });
    expect(
      await page
        .locator(".mk-sentence")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize(size);
  // 十一世那样：对手自己按的按钮，用一次盖着的那张牌
  await page.getByLabel("加一个技能").selectOption("free");
  await page.getByLabel("谁能按这个按钮").selectOption({ label: "对手" });
  await add("使用一张角色牌的技能");
  await page.locator(".mk-block").last().click();
  await page.getByLabel("谁来用：挑一个").selectOption({ label: "该玩家" });
  await expect(text(page)).toHaveAttribute(
    "data-text",
    /不占行动：对手可以使用：该玩家使用本回合盖放的那张牌的策略或计谋/,
  );
  await page.getByLabel("谁能按这个按钮").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("let.png") });
  await checked(page);
  expect(errors).toEqual([]);
});

test("印记跟着技能走：不印就不占影响力，还能改成不限次数", async ({
  page,
}, info) => {
  await openMartin(page);
  await page.locator(".mk-pane .mk-skill").nth(2).getByRole("tab").click();
  const stamp = page.getByLabel("印上「未使用 / 已使用」", { exact: true });
  const often = page.getByLabel("一回合可以用很多次");
  await expect(stamp).toBeChecked();
  await expect(often).toHaveCount(0);
  await stamp.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("stamp.png") });
  await stamp.uncheck();
  await expect(page.locator(".mk-stamp")).toContainText("也是每回合一次");
  await often.check();
  await expect(page.locator(".mk-stamp")).toContainText("次数不限");
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("no-stamp.png") });
  await stamp.check();
  await expect(often).toHaveCount(0);
  // 再加一个快速行动：它有自己的标识，牌面多印一行；也可以改成合用一个
  await page.getByLabel("加一个技能").selectOption("quick");
  await expect(stamp).toBeChecked();
  const whose = page.getByLabel("标识和谁用");
  await expect(whose).toHaveValue("");
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath("two-stamps.png") });
  await whose.selectOption("shared");
  await expect(page.locator(".mk-stamp")).toContainText("合用一个标识");
  await whose.selectOption("");
  await expect(page.locator(".mk-stamp")).not.toContainText("合用一个标识");
  await checked(page);
});

test("用官方那块的做法自己做一遍：加积木里就有，什么时候换随时能改", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page);
  await page.getByLabel("加一个技能").selectOption("lasting");
  await sayThat(page, { who: "对手", did: "建设设施" });
  await addBlock(page, "资源转换（付造价时）");
  const block = page.locator(".mk-stack .mk-block").first();
  await expect(block).toContainText(
    "对手可以把 1 金券 换成造价里的 1 任意基础资源",
  );
  // 里面还能接别的积木
  await block.getByRole("button", { name: "在最后加一块积木" }).click();
  await page.locator('.mk-palette [data-block="gain"]').click();
  await expect(block.locator(".mk-block")).toHaveCount(1);
  await block.locator(":scope > .mk-say").click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("paying.png") });
  await page.getByLabel("什么时候换").selectOption("after");
  const flat = page.locator(".mk-stack .mk-block");
  await expect(flat).toHaveCount(2);
  await expect(flat.first()).toContainText("可以把 1 金券 换成 1 源岩");
  await flat.first().locator(".mk-say").click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("after.png") });
  // 旁边有别的积木：换成付造价时，还在同一个技能里，别的排到建好以后
  const skills = page.locator(".mk-pane .mk-skill");
  const had = await skills.count();
  await page.getByLabel("什么时候换").selectOption("paying");
  await expect(skills).toHaveCount(had);
  await expect(page.locator(".mk-pays > .mk-block")).toHaveCount(1);
  await expect(flat).toHaveCount(2);
  // 不在建设时也找得到，点了就把这句话改好
  await page.getByLabel("加一个技能").selectOption("lasting");
  await addBlock(page, "得分失分换成别的");
  await expect(page.getByLabel("做了什么")).toHaveValue("gain");
  await expect(page.locator(".mk-stack")).toContainText("分数不动，改成");
  await addBlock(page, "放置影响力");
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("instead.png") });
  // 删掉就回到普通的永续技能
  await page.keyboard.press("Escape");
  await page
    .locator(".mk-stack .mk-block")
    .first()
    .locator(".mk-block-tools button")
    .first()
    .click();
  await page.getByRole("menuitem", { name: "拆开" }).click();
  await expect(page.locator(".mk-stack .mk-block")).toHaveCount(1);
  // 只有角色牌能用的不列出来
  await page.getByRole("button", { name: "在最后加一块积木" }).last().click();
  await expect(page.locator('.mk-palette [data-block="gain"]')).toHaveCount(1);
  await expect(page.locator('.mk-palette [data-block="stay"]')).toHaveCount(0);
  await page
    .locator(".mk-palette")
    .getByRole("button", { name: "规则", exact: true })
    .click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("rules.png") });
  await page.keyboard.press("Escape");
  await checked(page);
  expect(errors).toEqual([]);
});

test("一个技能两段：付造价时放几块，建好以后接着加；谁来做可以选", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page);
  await page.getByLabel("加一个技能").selectOption("lasting");
  await sayThat(page, { who: "对手", did: "建设设施" });
  await addBlock(page, "造价减少");
  const pays = page.locator(".mk-pays > .mk-block");
  await expect(pays).toHaveCount(1);
  // 黄框下面照样能加
  await addBlock(page, "获得资源或分数");
  await expect(pays.locator(".mk-block")).toHaveCount(0);
  await expect(page.locator(".mk-stack > .mk-blocks > .mk-block")).toHaveCount(
    2,
  );
  await page.locator(".mk-pay-more button", { hasText: "资源转换" }).click();
  await expect(pays).toHaveCount(2);
  await expect(page.locator(".mk-side > header")).toContainText("资源转换");
  await page.getByLabel("付出 金券加一").click();
  await expect(pays.nth(1)).toContainText("2 金券");
  await expect(pays.nth(0)).toContainText("少付造价里的");
  // 「我」能换成那名对手，框里和框外各选各的
  await page.getByLabel("建好以后，由谁来做").selectOption("该玩家");
  await expect(text(page)).toHaveAttribute(
    "data-text",
    /少付 1 个基础资源；可以支付 2 金券，代替 1 个基础资源；建好以后，由该玩家来做：获得/,
  );
  await pays.nth(0).getByLabel("这样少付以后，由谁来做").selectOption("该玩家");
  await pays.nth(0).getByRole("button", { name: "在最后加一块积木" }).click();
  await page.locator('.mk-palette [data-block="place"]').click();
  await expect(text(page)).toHaveAttribute(
    "data-text",
    /有人这样少付了以后，由该玩家来做：放置 1 个影响力/,
  );
  // 里面的积木直接写「该玩家」，不再是「我」；要用我，写「我（本角色）」
  await expect(page.locator(".mk-stack")).not.toContainText("下面的「我」");
  const side = page.locator(".mk-side");
  const doer = side.getByLabel("谁：挑一个");
  await expect(doer.locator("option").first()).toHaveText("该玩家");
  await expect(doer.locator("option", { hasText: /^该玩家$/ })).toHaveCount(1);
  await expect(doer.locator("option", { hasText: "我（本角色）" })).toHaveCount(
    1,
  );
  // 其他玩家：由我指定一名，也可以用函数
  const swapDoer = pays.nth(1).getByLabel("这样换了以后，由谁来做");
  await expect(swapDoer.locator("option")).toHaveText([
    "我（本角色）",
    "该玩家",
    "其他玩家",
    "每个人",
  ]);
  await swapDoer.selectOption("其他玩家");
  const which = pays.nth(1).getByLabel("这样换了以后，哪一名");
  await expect(which.locator("option:checked")).toHaveText("我指定的 1 名");
  await pays.nth(1).getByRole("button", { name: "在最后加一块积木" }).click();
  await page.locator('.mk-palette [data-block="gain"]').click();
  await expect(pays.nth(1).locator(".mk-block")).toHaveCount(1);
  await expect(doer.locator("option").first()).toHaveText("指定的玩家");
  await expect(text(page)).toHaveAttribute(
    "data-text",
    /由我指定的 1 名对手来做：获得/,
  );
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("named.png") });
  await which.selectOption("函数指定的");
  await pays
    .nth(1)
    .getByLabel("这样换了以后，用函数指定：挑一个")
    .selectOption({ label: "正在行动的玩家" });
  await expect(pays.nth(1).locator(".mk-block")).toHaveCount(1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("formula.png") });
  await which.selectOption("我指定的 1 名");
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("two-parts.png") });
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.locator(".mk-pay-more").scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("two-parts-390.png") });
  expect(
    await page
      .locator(".mk-stack")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await page.setViewportSize(size);
  // 普通的永续技能一样能选；删掉上面两块，下面的还在
  for (const n of [2, 1]) {
    await expect(pays).toHaveCount(n);
    await pays.first().locator(".mk-block-tools button").first().click();
    await page.getByRole("menuitem", { name: "删除" }).click();
  }
  await expect(pays).toHaveCount(0);
  await expect(page.getByLabel("然后，由谁来做")).toHaveValue("actor");
  await expect(page.locator(".mk-stack .mk-block")).toHaveCount(1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("one-part.png") });
  await checked(page);
  expect(errors).toEqual([]);
});

test("终局得分是一块积木；角色牌留场时的付款代替也是", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page);
  await page.getByLabel("加一个技能").selectOption("score");
  await expect(page.locator(".mk-stack .mk-block")).toContainText("终局得分");
  await expect(page.getByLabel("计分项名字")).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("score.png") });
  await page.goto("/");
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const adding = page.getByRole("dialog");
  await adding
    .locator(".mk-kinds button")
    .filter({ hasText: "角色" })
    .first()
    .click();
  await page.getByRole("button", { name: "新建角色" }).click();
  await takeTemplate(page, "异客");
  await page.getByRole("tab", { name: "计谋" }).click();
  await expect(page.locator(".mk-also-on .mk-block")).toContainText(
    "每次付款最多 2 次",
  );
  await page.locator(".mk-also-on .mk-say").click();
  await page.getByLabel("最多换几次加一").click();
  await expect(page.locator(".mk-also-on .mk-block")).toContainText(
    "每次付款最多 3 次",
  );
  await addBlock(page, "移动城市更省");
  await expect(page.locator(".mk-also-on .mk-block")).toHaveCount(2);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("role.png") });
  await checked(page);
  expect(errors).toEqual([]);
});

test("永续换成一次性：积木还在；放不下的先问；提示那一项不在列表里", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMartin(page);
  const add = page.getByLabel("加一个技能");
  await expect(add).toHaveValue("");
  await expect(add.locator("option").first()).toBeHidden();
  await expect(add.locator("option").first()).toBeDisabled();
  await add.selectOption("lasting");
  const type = page.getByLabel("技能类型");
  const blocks = page.locator(".mk-stack .mk-block");
  await expect(blocks).toHaveCount(1);
  await type.selectOption("once");
  await expect(page.locator(".mk-pane .mk-skill")).toHaveCount(4);
  await expect(type).toHaveValue("once");
  await expect(blocks).toHaveCount(1);
  await expect(blocks).toContainText("可以把 1 分数 换成 1 至纯源石");
  await checked(page);
  await page.screenshot({ path: info.outputPath("once.png") });

  // 付造价的规则放不进按钮：先问，取消就什么都不变
  await page.locator(".mk-pane .mk-skill").nth(1).getByRole("tab").click();
  await type.selectOption("once");
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("对手可以把 1 金券");
  await page.screenshot({ path: info.outputPath("ask.png") });
  await question.getByRole("button", { name: "取消" }).click();
  await expect(type).toHaveValue("lasting");
  await expect(blocks.first()).toContainText("1 任意基础资源");
  await type.selectOption("once");
  await question.getByRole("button", { name: "换", exact: true }).click();
  await expect(type).toHaveValue("once");
  await expect(blocks).toHaveCount(0);
  expect(errors).toEqual([]);
});
