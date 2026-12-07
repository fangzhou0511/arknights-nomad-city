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
function save(id: string, change: (game: GameState) => GameState) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.game = change(room.game!);
    room.revision++;
    store.save(room);
    return room;
  } finally {
    store.close();
  }
}
/** Starts a card's free city move for the first seat, as an effect would. */
function startMove(game: GameState, data: Record<string, unknown>) {
  const me = game.players[0].id;
  game.decision = {
    kind: "effect",
    playerId: me,
    title: "测试效果",
    options: [
      {
        id: "go",
        label: "免费移动城市",
        steps: [{ kind: "city", actor: me, data: { free: true, ...data } }],
      },
    ],
  } as GameState["decision"];
  return applyCommand(game, me, { type: "choose", optionId: "go" });
}

/** Moves to the first destination and settles its discovery event. */
function arrive(game: GameState, me: string, optionId: string) {
  let next = applyCommand(game, me, { type: "choose", optionId });
  while (next.decision && next.decision.kind !== "place")
    next = applyCommand(next, next.decision.playerId, {
      type: "choose",
      optionId: next.decision.options[0].id,
    });
  return next;
}

test("只有一处可放时直接落子：卡牌让城市移动并在航道放影响力", async ({
  page,
}) => {
  const { id } = await fixture(page);
  const room = save(id, (game) => startMove(game, { placeRoad: true }));
  const me = room.game!.players[0].id;
  const destination = projectView(room.game!, me).actions[0];
  // The destination stays the player's call; only the road slot is automatic.
  const moved = save(id, (game) =>
    arrive(game, me, destination.command.optionId!),
  );
  const road = moved.game!.decision!.options[0].id.split(":")[0];
  expect(moved.game!.decision!.kind).toBe("place");
  expect(
    moved.game!.decision!.options.every((o) => o.id.startsWith(`${road}:`)),
  ).toBe(true);
  await page.reload();
  // No slot choice and no confirm: the first free slot on the road is taken.
  await expect
    .poll(() => read(id).game!.sites[road].slots.filter((s) => s === me).length)
    .toBe(1);
  await expect(page.locator(".placement-panel")).toHaveCount(0);
  expect(read(id).game!.decision?.kind).not.toBe("place");
});

test("出发点与到达点都可放时只选地点，不再选空位", async ({ page }) => {
  const { id } = await fixture(page);
  const start = save(id, (game) => startMove(game, {}));
  const me = start.game!.players[0].id;
  const destination = projectView(start.game!, me).actions[0];
  const moved = save(id, (game) =>
    arrive(game, me, destination.command.optionId!),
  );
  const sites = [
    ...new Set(moved.game!.decision!.options.map((o) => o.id.split(":")[0])),
  ];
  test.skip(sites.length < 2, "this seed leaves one site only");
  await page.reload();
  for (const site of sites)
    await expect(page.locator(`[data-placement-slot^="${site}:"]`)).toHaveCount(
      1,
    );
  await page.locator(`[data-placement-slot^="${sites[0]}:"]`).click();
  await expect(page.locator(".placement-panel")).toContainText(sites[0]);
  await expect(page.locator(".placement-panel button")).toHaveText([
    "取消放置",
    "确认放置 →",
  ]);
  const first = moved.game!.decision!.options.find((o) =>
    o.id.startsWith(`${sites[0]}:`),
  )!;
  await page.getByRole("button", { name: "确认放置" }).click();
  await expect
    .poll(() => read(id).game!.sites[sites[0]].slots.indexOf(me))
    .toBe(Number(first.id.split(":")[1]));
});
