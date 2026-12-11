import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand, projectView } from "../../packages/rules/src/engine.ts";
import type { GameState } from "../../packages/rules/src/types.ts";
import { fixture } from "./fixtures/table.ts";

function read(id: string) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    return store.get(id)!;
  } finally {
    store.close();
  }
}

/** Plays the action phase with deployments until everyone plans a harvest. */
function toHarvest(game: GameState) {
  for (let i = 0; i < 400 && game.parallel?.kind !== "harvest"; i++) {
    const actor = game.decision?.playerId ?? game.players[game.active].id;
    const actions = projectView(game, actor).actions;
    const action = game.decision
      ? actions[0]
      : (actions.find((a) => a.id === "deploy") ??
        actions.find((a) => a.id === "end") ??
        actions[0]);
    game = applyCommand(game, actor, action.command);
  }
  return game;
}

test("采集路线按路费排序且位置固定，免路费的资源点自动选上、可手动撤回", async ({
  page,
}) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.game = toHarvest(room.game!);
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const route = page.getByRole("region", { name: "地图路线与支付" });
  const buttons = route.locator(".route-target-list button");
  await expect(buttons.first()).toBeVisible();
  const node = (text: string) => /[A-Z]-\d{2}/.exec(text)![0];
  const cost = (text: string) => Number(/再付 (\d+)/.exec(text)?.[1] ?? 0);
  const labels = await buttons.allTextContents();
  const costs = labels.map(cost);
  expect([...costs].sort((a, b) => a - b)).toEqual(costs);
  const free = costs.filter((c) => c === 0).length;
  expect(free).toBeGreaterThan(0);
  // Free sites are picked by themselves.
  await expect(route.locator(".route-target-list .picked")).toHaveCount(free);
  const order = (await buttons.allTextContents()).map(node);
  // Dropping one leaves it dropped, and nothing moves.
  await buttons.first().click();
  await expect(route.locator(".route-target-list .picked")).toHaveCount(
    free - 1,
  );
  await page.waitForTimeout(800);
  await expect(route.locator(".route-target-list .picked")).toHaveCount(
    free - 1,
  );
  expect((await buttons.allTextContents()).map(node)).toEqual(order);
  // Picking a paid site: the others show only what they would add now,
  // never more than before.
  if (await buttons.filter({ hasText: "再付" }).count()) {
    const before = new Map(
      (await buttons.allTextContents()).map((t) => [node(t), cost(t)]),
    );
    const paid = buttons.filter({ hasText: "再付" }).first();
    const picked = node((await paid.textContent())!);
    await paid.click();
    await expect(
      route.locator(".route-target-list .picked", { hasText: picked }),
    ).toHaveCount(1);
    for (const text of await buttons.allTextContents()) {
      if (node(text) === picked) expect(text).toContain("已选");
      else expect(cost(text)).toBeLessThanOrEqual(before.get(node(text))!);
    }
    expect((await buttons.allTextContents()).map(node)).toEqual(order);
  }
  expect(read(id).game!.parallel?.kind).toBe("harvest");
});

test("采集路线按当前方案动态计算：选了要付路费的点后，同路线的其他点只显示需再付的部分", async ({
  page,
}) => {
  const { id } = await fixture(page, "actions", 2);
  let near = "";
  let far = "";
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    let game = room.game!;
    const me = game.players[0];
    // City → near → far, along two roads nobody holds: near costs 2, far 4.
    for (const n of game.board.nodes) {
      game.sites[n.id].resource ??= "rock";
      game.sites[n.id].amount ||= 1;
    }
    const roadsOf = (node: string) =>
      game.board.roads.filter((r) => r.nodes.includes(node));
    for (const road of roadsOf(me.city!)) {
      const next = road.nodes.find(
        (n) => n !== me.city && game.sites[n].resource,
      );
      if (!next) continue;
      // The far site must not touch the city by any road of its own.
      const besideCity = (n: string) =>
        roadsOf(me.city!).some((r) => r.nodes.includes(n));
      const farFrom = (r: { nodes: string[] }) =>
        r.nodes.find(
          (n) =>
            n !== next &&
            n !== me.city &&
            game.sites[n].resource &&
            !besideCity(n),
        );
      const onward = roadsOf(next).find((r) => r.id !== road.id && farFrom(r));
      if (!onward) continue;
      near = next;
      far = farFrom(onward)!;
      for (const r of [road, onward])
        game.sites[r.id].slots = game.sites[r.id].slots.map(() => null);
      game.sites[road.id].publicRoad = false;
      game.sites[onward.id].publicRoad = false;
      break;
    }
    expect(near && far).toBeTruthy();
    for (const site of Object.values(game.sites))
      site.slots = site.slots.map((v) => (v === me.id ? null : v));
    game.sites[near].slots[0] = me.id;
    game.sites[far].slots[0] = me.id;
    // Everyone ends their turns: straight to the harvest.
    for (let i = 0; i < 50 && game.parallel?.kind !== "harvest"; i++) {
      const actor = game.decision?.playerId ?? game.players[game.active].id;
      const actions = projectView(game, actor).actions;
      game = applyCommand(
        game,
        actor,
        (actions.find((a) => a.id === "end") ?? actions[0]).command,
      );
    }
    room.game = game;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const route = page.getByRole("region", { name: "地图路线与支付" });
  const site = (node: string) =>
    route.locator(".route-target-list button", { hasText: node });
  await expect(site(near)).toContainText("再付 2");
  await expect(site(far)).toContainText("再付 4");
  await site(near).click();
  await expect(site(near)).toContainText("已选");
  // The road to the near site is paid: the far one adds only its own road.
  await expect(site(far)).toContainText("再付 2");
});

test("同一回合先用能力额外采集，回合采集时免路费的资源点仍会自动选上", async ({
  page,
}) => {
  const { id } = await fixture(page, "actions", 2);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    let game = room.game!;
    const me = game.players[0].id;
    // My last turn of the round: ending it starts the round's harvest.
    game.active = 0;
    game.first = 1;
    game.lap = 2;
    game.mainDone = true;
    game.mainRemaining = 0;
    game.decision = {
      playerId: me,
      kind: "fixture",
      title: "额外采集",
      options: [
        {
          id: "run",
          label: "额外采集",
          steps: [{ kind: "harvest", actor: me, data: {} }],
        },
      ],
    };
    game = applyCommand(game, me, { type: "choose", optionId: "run" });
    expect(game.decision?.kind).toBe("harvest");
    room.game = game;
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const route = page.getByRole("region", { name: "地图路线与支付" });
  const picked = route.locator(".route-target-list .picked");
  await expect(picked.first()).toBeVisible();
  const extra = await picked.count();
  const sites = await picked.allTextContents();
  await route.getByRole("button", { name: "核对路费与采集" }).click();
  await route
    .getByRole("button", { name: "确认支付并采集 →", exact: true })
    .click();
  await page.getByRole("button", { name: "进行行动", exact: true }).click();
  await page.getByRole("button", { name: "结束本轮行动", exact: true }).click();
  await page.getByRole("button", { name: "确认选择" }).click();
  // The same page, no reload: the round's harvest is a plan of its own.
  await expect.poll(() => read(id).game!.parallel?.kind).toBe("harvest");
  // The free sites tried in the extra harvest are picked again.
  const node = (text: string) => /[A-Z]-\d{2}/.exec(text)![0];
  for (const site of sites)
    await expect(
      route.locator(".route-target-list .picked", { hasText: node(site) }),
    ).toHaveCount(1);
  expect(extra).toBeGreaterThan(0);
});
