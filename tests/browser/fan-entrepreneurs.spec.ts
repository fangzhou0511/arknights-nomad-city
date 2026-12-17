import { existsSync } from "node:fs";
import { catalogue } from "../../apps/web/src/diy.ts";
import { fanExpert } from "../../packages/rules/src/fan/index.ts";
import { test, expect } from "./fixtures/test.ts";
import { fixture } from "./fixtures/table.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { createGame, applyCommand } from "../../packages/rules/src/engine.ts";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    (pack) => localStorage.setItem("nomad:diy:1", JSON.stringify([pack])),
    catalogue,
  );
});

test("光明把样式和企业家特殊行动直接列入快速行动", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.fanCards = ["entrepreneur-emma", "entrepreneur-ivan"];
    room.expansion = room.oripathy = room.expert = true;
    let g = createGame(room.seats, {
      oripathy: true,
      expert: true,
      fanCards: room.fanCards,
      seed: 42,
    });
    const order = ["fan-emma", "fan-ivan"];
    while (g.decision)
      g = applyCommand(g, g.decision.playerId, {
        type: "choose",
        optionId: order.shift() ?? g.decision.options[0].id,
      });
    g.round = 7;
    g.active = 0;
    g.first = 1;
    const p = g.players[0];
    p.oripathy!.dilemmas.push(
      { round: 3, side: "B", marker: true, used: false },
      { round: 5, side: "A", marker: true, used: false },
      { round: 7, side: "B", marker: true, used: false },
    );
    p.claims = ["military", "mobilize"].map((patternId) => ({
      patternId,
      uses: -1,
      cooldown: 0,
    }));
    p.revelation!.count = 9;
    p.revelation!.supply = 4;
    room.game = applyCommand(g, p.id, {
      type: "ability",
      action: "dilemma:7:quick",
    });
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");
  await page.getByRole("button", { name: "进行行动", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "行动安排", exact: true });
  const quick = modal
    .locator('.action-button[data-action-kind="quick"]')
    .filter({ hasText: "光明" });
  await expect(quick).toHaveCount(3);
  await expect(modal.getByText(/快速执行特殊行动/)).toHaveCount(0);
  const skill = quick.filter({ hasText: "归还启示发动箴言" });
  await skill.scrollIntoViewIfNeeded();
  await modal.screenshot({
    path: info.outputPath("light.png"),
    animations: "disabled",
  });
  await skill.click();
  await modal.getByRole("button", { name: "执行行动 →" }).click();
  await expect(modal).toContainText("选择费用");
  await expect(modal).not.toContainText("选择作为快速行动执行");
});

test("同人企业家 · 合作标记、启示库存和第五家企业", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 3);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.fanCards = ["entrepreneur-emma", "entrepreneur-ivan"];
    room.expansion = room.oripathy = room.expert = true;
    let g = createGame(room.seats, {
      oripathy: true,
      expert: true,
      fanCards: room.fanCards,
      seed: 42,
    });
    const order = ["fan-ivan", "fan-emma"];
    while (g.decision)
      g = applyCommand(g, g.decision.playerId, {
        type: "choose",
        optionId: order.shift() ?? g.decision.options[0].id,
      });
    g.players[0].partnership = true;
    g.players[0].revelation!.count = 4;
    g.players[2].revelation!.supply = 9;
    g.active = g.first = 0;
    room.game = g;
    room.revision++;
    store.save(room);
    await page.reload();
    const row = page.locator(".player-row").first();
    await expect(row).toContainText("启示 4");
    const token = row.locator('img[src*="321.webp"]');
    await expect(token).toBeVisible();
    await token.hover();
    await expect(
      page.getByText(/持有艾玛的企业合作标记/).first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "合作企业", exact: true }).click();
    const tabs = page.locator(".enterprise-brand-tab");
    await expect(tabs).toHaveCount(5);
    await expect(tabs.last()).toContainText("专属");
    await tabs.last().click();
    await expect(page.locator(".enterprise-current-level")).toHaveText(
      "未开放",
    );
    await expect(
      page.locator(
        ".enterprise-panel .enterprise-step:is(.is-current, .is-next, .is-reached)",
      ),
    ).toHaveCount(0);
    await page
      .locator(".enterprise-panel")
      .screenshot({ path: info.outputPath("exclusive.png") });
  } finally {
    store.close();
  }
});
test("代理人一次兑换四项资源，增减只预览，确认后统一扣除", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 3);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.fanCards = ["entrepreneur-caster-agent"];
    room.expansion = room.oripathy = room.expert = true;
    let g = createGame(room.seats, {
      oripathy: true,
      expert: true,
      fanCards: room.fanCards,
      seed: 42,
    });
    while (g.decision)
      g = applyCommand(g, g.decision.playerId, {
        type: "choose",
        optionId: g.decision.options[0].id,
      });
    const p = g.players[0];
    p.oripathy!.entrepreneur = "fan-caster-agent";
    p.oripathy!.markers = 6;
    g.active = g.first = 0;
    room.game = applyCommand(g, p.id, { type: "ability", action: "exchange" });
    room.revision++;
    store.save(room);
    await page.reload();
    const panel = page.locator(".batch-choices");
    const button = (name: string) =>
      panel.getByRole("button", { name, exact: true });
    await expect(panel).toBeVisible();
    for (const name of ["金券", "金券", "源岩", "源石", "异铁", "异铁"])
      await button("增加 1 " + name).click();
    await expect(button("增加 1 源石")).toBeDisabled();
    await button("减少 1 异铁").click();
    await expect(panel).toContainText("获得 6 金券");
    await expect(panel).toContainText("剩余 1");
    expect(store.get(id)!.game!.players[0].oripathy!.markers).toBe(6);
    await page.screenshot({
      path: info.outputPath("exchange.png"),
      animations: "disabled",
    });
    await button("确认兑换情报 →").click();
    await expect
      .poll(() => store.get(id)!.game!.players[0].oripathy!.markers)
      .toBe(1);
    await expect(panel).toHaveCount(0);

    const next = store.get(id)!;
    const s = next.game!;
    s.decision = {
      playerId: p.id,
      kind: "test",
      title: "收尾",
      options: [
        {
          id: "run",
          label: "执行",
          steps: [{ kind: "o:entrepreneur-cleanup", actor: p.id }],
        },
      ],
    };
    next.game = applyCommand(s, p.id, { type: "choose", optionId: "run" });
    next.revision++;
    store.save(next);
    await page.reload();
    await button("增加 1 金券").click();
    await expect(button("增加 1 异铁")).toBeDisabled();
    await button("清空选择").click();
    await button("结束兑换").click();
    await button("确认选择 →").click();
    await expect(panel).toHaveCount(0);
    expect(store.get(id)!.game!.players[0].oripathy!.markers).toBe(1);
  } finally {
    store.close();
  }
});
test("灰礼帽手牌使用企业家绿底，合作干员保留蓝底", async ({ page }, info) => {
  const { id } = await fixture(page, "actions", 3);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.fanCards = ["entrepreneur-caster-agent"];
    room.game!.players[0].hand = [
      "silverash",
      "fan-hat-1",
      "fan-hat-2",
      "fan-hat-3",
    ];
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await page.locator(".fan-toggle").focus();
  await page.keyboard.press("Enter");
  const hats = page.locator('.hand-card[aria-label*="灰礼帽"] > span');
  await expect(hats.locator("small")).toHaveText(Array(3).fill("开斯特公爵"));
  for (const label of await hats.all())
    await expect(label).toHaveCSS("background-color", "rgb(32, 91, 70)");
  const partner = page.locator('.hand-card[aria-label*="银灰"] > span');
  await expect(partner.locator("small")).toHaveText("罗德岛合作");
  await expect(partner).toHaveCSS("background-color", "rgb(40, 57, 82)");
  await hats.nth(1).locator("..").focus();
  await page.screenshot({
    path: info.outputPath("hat-label.png"),
    animations: "disabled",
  });
});

test("代理人 · 逆序选人、抉择与可选情报", async ({ page }, info) => {
  const { id, seatTokens } = await fixture(page, "actions", 3);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.fanCards = ["entrepreneur-caster-agent"];
    room.expansion = room.oripathy = room.expert = true;
    room.game = createGame(room.seats, {
      oripathy: true,
      expert: true,
      fanCards: room.fanCards,
      seed: 42,
    });
    room.revision++;
    store.save(room);
    const actor = room.game.decision!.playerId;
    await page.addInitScript(
      ({ id, token }) => localStorage.setItem("nomad:seat:" + id, token),
      { id, token: seatTokens[room.seats.findIndex((s) => s.id === actor)] },
    );
    await page.reload();
    const modal = page.getByRole("dialog", { name: "行动安排", exact: true });
    await expect(modal.locator(".entrepreneur-choices article")).toHaveCount(6);
    const agent = modal.locator(
      '[data-identity="fan-caster-agent"] .oripathy-choice-art',
    );
    await agent.click();
    await expect(agent).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({
      path: info.outputPath("draft.png"),
      animations: "disabled",
    });
    const confirm = modal.getByRole("button", {
      name: "确认选择 →",
      exact: true,
    });
    await confirm.click();
    await expect(agent).toHaveCount(0);
    const current = store.get(id)!;
    let g = current.game!;
    expect(g.players.find((p) => p.id === actor)?.oripathy?.entrepreneur).toBe(
      "fan-caster-agent",
    );
    while (
      g.decision &&
      !(g.decision.kind === "o:dilemma" && g.decision.playerId === actor)
    ) {
      const d = g.decision;
      g = applyCommand(g, d.playerId, {
        type: "choose",
        optionId: d.options[0].id,
      });
    }
    current.game = g;
    current.revision++;
    store.save(current);
    await page.reload();
    const faces = modal.locator(".dilemma-choices img");
    await expect(faces).toHaveCount(2);
    await expect(faces.last()).toHaveAttribute("src", /524.webp/);
    await modal.getByRole("button", { name: /裁缝/ }).click();
    await page.screenshot({
      path: info.outputPath("choice.png"),
      animations: "disabled",
    });
    await confirm.click();
    await expect(modal).toContainText("不获得情报");
    const next = store.get(id)!;
    let game = next.game!;
    while (game.decision && game.decision.kind !== "fan-predict") {
      const d = game.decision;
      game = applyCommand(game, d.playerId, {
        type: "choose",
        optionId: d.options[0].id,
      });
    }
    expect(game.decision?.kind).toBe("fan-predict");
    next.game = game;
    next.revision++;
    store.save(next);
    await page.reload();
    await modal.getByRole("button", { name: /使用城市样式/ }).click();
    await modal.getByRole("button", { name: /企业家主要行动/ }).click();
    await page.screenshot({
      path: info.outputPath("predictions.png"),
      animations: "disabled",
    });
    await confirm.click();
    await expect
      .poll(
        () =>
          store.get(id)!.game!.players.find((p) => p.id === actor)?.prediction
            ?.action,
      )
      .toBe("expert");
  } finally {
    store.close();
  }
});
test("对手单独使用额外灰礼帽，自己的盖牌和另一张灰礼帽保留", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 3);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.fanCards = ["entrepreneur-caster-agent"];
    room.expansion = room.oripathy = room.expert = true;
    let g = createGame(room.seats, {
      oripathy: true,
      expert: true,
      fanCards: room.fanCards,
      seed: 42,
    });
    const [me, , agent] = g.players;
    while (g.decision) {
      const d = g.decision;
      const optionId =
        d.options.find((o) => o.id === "fan-caster-agent")?.id ??
        (d.kind === "select-role"
          ? d.options.find((o) => !o.id.startsWith("fan-"))!.id
          : d.kind === "fan-send"
            ? "skip"
            : d.options[0].id);
      g = applyCommand(g, d.playerId, { type: "choose", optionId });
    }
    g.active = g.first = 0;
    const hats = ["fan-hat-1", "fan-hat-2"];
    g.players[2].hand = g.players[2].hand.filter((r) => !hats.includes(r));
    g.players[0].coveredFlows = hats;
    room.game = g;
    room.revision++;
    store.save(room);
    await page.reload();
    await expect(page.locator(".connection")).toContainText("已连接");
    const buttons = page.locator(".selected-role-summary .selected-role");
    await expect(buttons).toHaveCount(3);
    expect(
      await buttons.evaluateAll((els) =>
        els.every((el) => el.getBoundingClientRect().right <= innerWidth),
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath("covered.png"),
      animations: "disabled",
    });
    await page.getByRole("button", { name: "进行行动" }).click();
    const modal = page.getByRole("dialog", { name: "行动安排", exact: true });
    const use = modal.getByRole("button", { name: /灰礼帽之一.*策略/ });
    await expect(use).toHaveCount(1);
    await use.click();
    await page.screenshot({
      path: info.outputPath("use.png"),
      animations: "disabled",
    });
    await modal.getByRole("button", { name: "执行行动 →" }).click();
    await expect
      .poll(() => store.get(id)!.game!.decision?.playerId)
      .toBe(agent.id);
    const after = store.get(id)!.game!;
    expect(after.players[0].id).toBe(me.id);
    expect(after.players[0].selected).toBe(g.players[0].selected);
    expect(after.players[0].coveredFlows).toEqual(["fan-hat-2"]);
  } finally {
    store.close();
  }
});

test("同人企业家在侧栏显示头像，行动区显示半身像，档案直接显示能力牌", async ({
  page,
}, info) => {
  const { id } = await fixture(page, "actions", 3);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.fanCards = [
      "entrepreneur-mizuki",
      "entrepreneur-caster-agent",
      "entrepreneur-emma",
      "entrepreneur-ivan",
    ];
    room.expansion = room.oripathy = room.expert = true;
    let g = createGame(room.seats, {
      seed: 42,
      oripathy: true,
      expert: true,
      fanCards: room.fanCards,
    });
    while (g.decision)
      g = applyCommand(g, g.decision.playerId, {
        type: "choose",
        optionId: g.decision.options[0].id,
      });
    room.game = g;
    const identities = [
      "fan-caster-agent",
      "fan-mizuki",
      "fan-emma",
      "fan-ivan",
    ];
    for (const who of identities) {
      g.players[0].oripathy!.entrepreneur = who;
      g.players[2].oripathy!.entrepreneur = identities.find((v) => v !== who)!;
      g.first = 1;
      g.active = 0;
      room.revision++;
      store.save(room);
      await page.reload();
      const bust = page.locator(".entrepreneur-bust");
      const face = page
        .locator(".player-row")
        .first()
        .locator(".entrepreneur-image");
      await expect(bust).toHaveAttribute("data-entrepreneur", who);
      await expect(face).toHaveAttribute("data-entrepreneur", who);
      const paths = fanExpert(who)!.portraits!;
      const check = async (
        image: typeof face,
        variant: keyof typeof paths,
        width: number,
        height: number,
      ) => {
        await expect(image).toHaveAttribute("data-entrepreneur", who);
        const path = paths[variant];
        const installed = path && existsSync("apps/web/public" + path);
        await expect
          .poll(() =>
            image.evaluate((img: HTMLImageElement) => [
              img.naturalWidth,
              img.naturalHeight,
            ]),
          )
          .toEqual(installed ? [width, height] : [821, 1163]);
        if (!installed)
          await expect(image).toHaveAttribute(
            "src",
            /^(blob:|\/assets\/fan\/\d+\.webp$)/,
          );
      };
      await check(face, "avatar", 365, 365);
      await check(bust, "bust", 735, 810);
      await bust.screenshot({
        path: info.outputPath(who + "-bust.png"),
        animations: "disabled",
      });
      await face.screenshot({
        path: info.outputPath(who + "-face.png"),
        animations: "disabled",
      });
      await page
        .getByRole("button", { name: "感染者档案", exact: true })
        .click();
      const card = page
        .locator(".dossier-identity")
        .getByRole("img", { name: "企业家能力", exact: true });
      await expect(card).toBeVisible();
      await expect
        .poll(() =>
          card.evaluate((img: HTMLImageElement) => [
            img.naturalWidth,
            img.naturalHeight,
          ]),
        )
        .toEqual([821, 1163]);
      await card.screenshot({
        path: info.outputPath(who + "-ability.png"),
        animations: "disabled",
      });
    }
  } finally {
    store.close();
  }
});
