import { test, expect } from "./fixtures/test.ts";
import { fixture } from "./fixtures/table.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { createGame, applyCommand } from "../../packages/rules/src/engine.ts";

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
