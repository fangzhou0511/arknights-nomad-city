import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";
import { AI_EXAMPLES } from "../../packages/shared/ai-example.ts";

const CARDS = "/api/ai/cards";
const pack = (name = "测绘员艾达") => ({
  cards: [{ ...AI_EXAMPLES.role, name }],
});
async function clear(request: APIRequestContext) {
  const { cards } = await (await request.get(CARDS)).json();
  for (const { id } of cards) await request.delete(`${CARDS}/${id}`);
}
test.beforeEach(({ request }) => clear(request));
test.afterEach(({ request }) => clear(request));
async function shelf(page: Page) {
  await page
    .context()
    .grantPermissions(["clipboard-read", "clipboard-write"])
    .catch(() => {});
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
}
const copied = (page: Page) =>
  page.evaluate(() => navigator.clipboard.readText());

test("自己的 AI 送卡进来，两边接着改", async ({ page, request }, info) => {
  test.setTimeout(120000);
  await shelf(page);
  await page.getByRole("button", { name: "让 AI 做卡" }).click();
  const ai = page.getByRole("dialog", { name: "让 AI 做卡" });
  await expect(
    ai.getByRole("button", { name: /电脑上的 AI 助手/ }),
  ).toBeVisible();
  await ai.getByLabel("想要什么样的卡").fill("一张会画地图的角色");
  await ai.getByRole("button", { name: "复制要求" }).click();
  await expect(ai.getByRole("status")).toContainText("已复制");
  const words = await copied(page);
  expect(words).toContain("一张会画地图的角色");
  const address = /http:\/\/127\.0\.0\.1:\d+\/api\/ai(?= )/.exec(words)![0];
  // What the AI is told to read is there.
  expect(await (await request.get(address)).text()).toContain("做卡说明");
  await page.screenshot({ path: info.outputPath("ask.png") });

  // The AI sends it.
  const sent = await request.post(CARDS, { data: pack() });
  expect(sent.status()).toBe(201);
  const { id } = await sent.json();
  await ai.getByRole("button", { name: "打开「测绘员艾达」" }).click();
  const desk = page.locator(".mk-desk");
  const strip = page.locator(".mk-strip");
  await expect(strip).toContainText("AI 送来的");
  await page.screenshot({ path: info.outputPath("arrived.png") });
  await strip.getByRole("button", { name: "知道了" }).click();
  await expect(strip).toHaveCount(0);

  // The player's change reaches the AI.
  const read = async () => (await request.get(`${CARDS}/${id}`)).json();
  const name = page.getByLabel("名字", { exact: true }).first();
  await name.fill("测绘员小林");
  await expect
    .poll(async () => (await read()).pack.cards[0].name)
    .toBe("测绘员小林");
  const now = await read();
  expect(now).toMatchObject({ by: "player", rev: 2 });

  // The AI's old copy must not wipe it out; a fresh one still requires review.
  const old = await request.put(`${CARDS}/${id}`, {
    data: { rev: 1, pack: pack() },
  });
  expect(old.status()).toBe(409);
  now.pack.cards[0].roles[0].strategyText = "获得 6 金券。";
  const change = await request.put(`${CARDS}/${id}`, {
    data: { rev: now.rev, note: "策略改成 6 金券", pack: now.pack },
  });
  expect(change.status()).toBe(200);
  await expect(strip).toContainText("策略改成 6 金券", { timeout: 12000 });
  await expect(page.locator('[data-text*="获得 6 金券。"]')).toHaveCount(0);
  await strip.getByRole("button", { name: "对比并选择" }).click();
  await page.getByRole("button", { name: "应用选中的改动" }).click();
  await expect(
    page.locator('[data-text*="获得 6 金券。"]').first(),
  ).toBeVisible();
  await expect(name).toHaveValue("测绘员小林");
  await page.screenshot({ path: info.outputPath("changed.png") });

  // Taking it back is a change like any other.
  await page.getByRole("button", { name: "撤销", exact: true }).first().click();
  await expect
    .poll(async () => (await read()).pack.cards[0].roles[0].strategyText)
    .not.toBe("获得 6 金券。");

  // Both at once: nothing is lost, the player says which.
  await page.route("**/api/ai/cards/*", (route) =>
    route.request().method() === "PUT" ? route.abort() : route.fallback(),
  );
  await name.fill("我改的名字");
  const both = await read();
  both.pack.cards[0].name = "它改的名字";
  await request.put(`${CARDS}/${id}`, {
    data: { rev: both.rev, note: "改了名字", pack: both.pack },
  });
  await expect(strip).toContainText("确认后才会应用", { timeout: 15000 });
  await page.screenshot({ path: info.outputPath("both.png") });
  await page.unroute("**/api/ai/cards/*");
  await strip.getByRole("button", { name: "留我的" }).click();
  await expect(strip).toHaveCount(0);
  await expect
    .poll(async () => (await read()).pack.cards[0].name)
    .toBe("我改的名字");
  await page.getByRole("button", { name: "版本", exact: true }).click();
  await expect(page.getByText("AI 改的，没有用").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);

  // From the table straight to the AI, with what happened there.
  await desk.getByRole("button", { name: "▶ 试玩", exact: true }).click();
  const bench = page.locator(".mk-bench");
  await bench.getByRole("button", { name: "走完效果" }).click();
  await expect(bench.locator(".mk-steps li").first()).toBeVisible();
  await page.screenshot({ path: info.outputPath("bench.png") });
  await bench.getByRole("button", { name: "让 AI 改这张卡" }).click();
  const again = page.getByRole("dialog", { name: /让 AI 改/ });
  await again.getByLabel("要改什么").fill("计谋太弱");
  await page.screenshot({ path: info.outputPath("tell.png") });
  await again.getByRole("button", { name: "复制要求" }).click();
  await expect(again.getByRole("status")).toContainText("已复制");
  const more = await copied(page);
  expect(more).toContain(`编号 ${id}`);
  expect(more).toContain("计谋太弱");
  expect(more).toMatch(/最近一次试玩「我改的名字」的记录：\r?\n- 你：/);
  await page.keyboard.press("Escape");

  // A card thrown away does not come back.
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await desk.getByRole("button", { name: /草稿/ }).first().click();
  await page.getByRole("button", { name: /的更多操作/ }).click();
  await page.getByRole("menuitem", { name: "删除" }).click();
  await expect(page.getByText("还没有草稿")).toBeVisible();
  await expect
    .poll(async () => (await (await request.get(CARDS)).json()).cards)
    .toHaveLength(0);
});

test("聊天 AI 的回答贴进来，有问题就发回去", async ({ page }, info) => {
  await shelf(page);
  await page.getByRole("button", { name: "让 AI 做卡" }).click();
  const ai = page.getByRole("dialog", { name: "让 AI 做卡" });
  await ai.getByRole("button", { name: /聊天 AI/ }).click();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    ai.getByRole("button", { name: "存说明文件" }).click(),
  ]);
  expect(file.suggestedFilename()).toBe("拓荒做卡说明.md");
  const answer = ai.getByLabel("AI 的回答");
  const bad = structuredClone(pack());
  (bad.cards[0].roles![0].strategy as unknown[]) = [
    { do: "gain", res: { cash: "me.cahs" } },
    { do: "fly" },
  ];
  await answer.fill(`好的：\n\`\`\`json\n${JSON.stringify(bad)}\n\`\`\``);
  await expect(ai.getByRole("alert")).toContainText("有 2 处要改");
  await page.screenshot({ path: info.outputPath("wrong.png") });
  await ai.getByRole("button", { name: "复制问题，发回给 AI" }).click();
  await expect(ai.getByRole("status")).toContainText("已复制问题");
  expect(await copied(page)).toContain("cards.0.roles.0.strategy.1");
  await answer.fill(JSON.stringify(pack()).slice(0, 300));
  await expect(ai.getByRole("alert")).toContainText("没有写完");
  await answer.fill(
    `改好了：\n\`\`\`json\n${JSON.stringify(pack(), null, 2)}\n\`\`\`\n策略是……`,
  );
  await expect(page.locator(".mk-desk header")).toContainText("测绘员艾达");

  // The same way back for a change.
  await page.getByRole("button", { name: "让 AI 改", exact: true }).click();
  const more = page.getByRole("dialog", { name: /让 AI 改/ });
  await more.getByLabel("要改什么").fill("名字改成小林");
  await more.getByRole("button", { name: "复制要求" }).click();
  await expect(more.getByRole("status")).toContainText("已复制");
  expect(await copied(page)).toContain('"cards"');
  await more.getByLabel("AI 的回答").fill(JSON.stringify(pack("测绘员小林")));
  await expect(more).toHaveCount(0);
  await page.getByRole("button", { name: "应用选中的改动" }).click();
  await expect(page.getByLabel("名字", { exact: true }).first()).toHaveValue(
    "测绘员小林",
  );

  // A file the AI made opens like any other.
  await page.locator(".mk-desk header button").first().click();
  await page.locator(".mk-start input[type=file]").setInputFiles({
    name: "card.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(pack("文件里的卡").cards[0])),
  });
  await expect(page.locator(".mk-desk header")).toContainText("文件里的卡");
});

test("AI 看得到牌面画出来的样子", async ({ page, request }, info) => {
  const entrepreneur = { cards: [AI_EXAMPLES.entrepreneur] };
  const made = await (await request.post(CARDS, { data: entrepreneur })).json();
  await shelf(page);
  await expect(page.getByText("信使长伊恩").first()).toBeVisible();
  const list = await request.get(`${CARDS}/${made.id}/faces`);
  expect(list.status()).toBe(200);
  const { rev, faces } = await list.json();
  expect(rev).toBe(made.rev);
  expect(faces).toHaveLength(9);
  expect(faces.flatMap((v: { notes: string[] }) => v.notes)).toEqual([]);
  const picture = await request.get(faces[1].picture);
  expect(picture.headers()["content-type"]).toBe("image/jpeg");
  const { writeFileSync } = await import("node:fs");
  writeFileSync(info.outputPath("face.jpg"), await picture.body());

  // 排得放不下：说得出是哪一句
  const now = await (await request.get(`${CARDS}/${made.id}`)).json();
  now.pack.cards[0].expert.dilemmas[0].face.print.a = Array(12)
    .fill("<size 250>字太大</size>")
    .join("\n");
  const put = await request.put(`${CARDS}/${made.id}`, {
    data: { rev: now.rev, note: "放大", pack: now.pack },
  });
  expect(put.status()).toBe(200);
  const again = await (await request.get(`${CARDS}/${made.id}/faces`)).json();
  expect(again.rev).toBe(now.rev + 1);
  expect(again.faces[1].notes.join()).toMatch(/放不下|缩得很小/);
});
