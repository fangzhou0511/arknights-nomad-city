import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { fixture } from "./fixtures/table.ts";
import { applyCommand } from "../../packages/rules/src/engine.ts";

test("设施供应窗口顶部显示自己的资源，往下翻看设施时也一直在", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.game!.players[0].wallet = {
      rock: 7,
      ore: 3,
      iron: 11,
      prime: 1,
      cash: 42,
      score: 5,
    };
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.getByRole("button", { name: "设施供应与城市样式" }).click();
  const window = page.getByRole("dialog", { name: "设施供应与城市样式" });
  const wallet = window.getByRole("group", { name: "你的资源" });
  await expect(wallet).toBeVisible({ timeout: 20000 });
  for (const label of ["源岩 7", "源石 3", "异铁 11", "至纯源石 1", "金券 42"])
    await expect(wallet.getByLabel(label, { exact: true })).toBeVisible();
  await page.screenshot({
    path: `test-results/${info.project.name}-supply-wallet.png`,
    animations: "disabled",
  });

  // Scrolled to the patterns at the bottom, the resources are still in view.
  await window.locator(".supply-patterns").scrollIntoViewIfNeeded();
  const box = (await wallet.boundingBox())!;
  const frame = (await window.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(frame.y);
  expect(box.y + box.height).toBeLessThanOrEqual(frame.y + frame.height);
  await expect(wallet).toBeInViewport();
  await page.screenshot({
    path: `test-results/${info.project.name}-supply-wallet-scrolled.png`,
  });
});

test("出售资源的选择窗口显示自己现有的资源，卖出后跟着变", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    let g = room.game!;
    const me = g.players[0].id;
    g.players[0].wallet = {
      rock: 3,
      ore: 1,
      iron: 4,
      prime: 0,
      cash: 10,
      score: 0,
    };
    g.decision = {
      playerId: me,
      kind: "fixture",
      title: "规则场景",
      options: [
        {
          id: "run",
          label: "执行",
          steps: [
            {
              kind: "sell",
              actor: me,
              data: { prices: { rock: 3, ore: 3, iron: 4 } },
            },
          ],
        },
      ],
    };
    g = applyCommand(g, me, { type: "choose", optionId: "run" });
    room.game = g;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const composer = page.locator(".composer-body");
  await expect(composer.locator(".decision-title")).toHaveText(
    "选择出售的数量，可多次出售",
    { timeout: 20000 },
  );
  const wallet = composer.getByRole("group", { name: "你的资源" });
  for (const label of ["源岩 3", "源石 1", "异铁 4", "金券 10"])
    await expect(wallet.getByLabel(label, { exact: true })).toBeVisible();
  // Above the options, not under them.
  const options = composer.getByRole("button", { name: /出售 1 源岩/ });
  expect((await wallet.boundingBox())!.y).toBeLessThan(
    (await options.boundingBox())!.y,
  );
  await page.screenshot({
    path: `test-results/${info.project.name}-sell-wallet.png`,
    animations: "disabled",
  });
  await options.click();
  await page.getByRole("button", { name: /确认选择/ }).click();
  await expect(wallet.getByLabel("源岩 2", { exact: true })).toBeVisible();
  await expect(wallet.getByLabel("金券 13", { exact: true })).toBeVisible();
});
