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

// 铸基者勘误（2023-12-15）：城市移动后在出发点放置影响力。
const onRoads = (game: GameState, me: string) =>
  game.board.roads.reduce(
    (n, r) => n + game.sites[r.id].slots.filter((v) => v === me).length,
    0,
  );

test("普通城市移动后影响力直接放在出发点，不再选择", async ({ page }) => {
  const { id } = await fixture(page);
  const start = save(id, (game) => startMove(game, {}));
  const me = start.game!.players[0].id;
  const from = start.game!.players[0].city!;
  const destination = projectView(start.game!, me).actions[0];
  const moved = save(id, (game) =>
    arrive(game, me, destination.command.optionId!),
  );
  expect(moved.game!.decision!.kind).toBe("place");
  expect(
    moved.game!.decision!.options.every((o) => o.id.startsWith(`${from}:`)),
  ).toBe(true);
  const before = moved.game!.sites[from].slots.filter((v) => v === me).length;
  await page.reload();
  await expect
    .poll(() => read(id).game!.sites[from].slots.filter((v) => v === me).length)
    .toBe(before + 1);
  await expect(page.locator(".placement-panel")).toHaveCount(0);
  expect(read(id).game!.decision?.kind).not.toBe("place");
});

test("卡牌让城市移动并在航道放影响力：出发点与航道各自动落一个", async ({
  page,
}) => {
  const { id } = await fixture(page);
  const room = save(id, (game) => startMove(game, { placeRoad: true }));
  const me = room.game!.players[0].id;
  const from = room.game!.players[0].city!;
  const destination = projectView(room.game!, me).actions[0];
  // The destination stays the player's call; both placements are automatic.
  const moved = save(id, (game) =>
    arrive(game, me, destination.command.optionId!),
  );
  const roads = onRoads(moved.game!, me);
  const atStart = moved.game!.sites[from].slots.filter((v) => v === me).length;
  await page.reload();
  await expect
    .poll(() => {
      const game = read(id).game!;
      return [
        game.sites[from].slots.filter((v) => v === me).length,
        onRoads(game, me),
      ];
    })
    .toEqual([atStart + 1, roads + 1]);
  await expect(page.locator(".placement-panel")).toHaveCount(0);
  expect(read(id).game!.decision?.kind).not.toBe("place");
});
