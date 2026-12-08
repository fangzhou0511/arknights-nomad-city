import { test, expect } from "./fixtures/test.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { applyCommand, createGame } from "../../packages/rules/src/engine.ts";
import { FACILITY_BY_ID } from "../../packages/rules/src/data.ts";
import { fixture } from "./fixtures/table.ts";

test("马丁图纸：左边私人图纸拖到右边同色公共设施上，并提示盖在上方", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const { id } = await fixture(page);
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  const facility = (color: string) =>
    Object.keys(FACILITY_BY_ID).find(
      (v) => FACILITY_BY_ID[v].color === color && !v.startsWith("o-urban-"),
    )!;
  const red = `${facility("red")}@901`,
    blue = `${facility("blue")}@902`;
  let me = "";
  try {
    const room = store.get(id)!;
    let game = createGame(room.seats, {
      oripathy: true,
      expert: true,
      seed: 42,
    });
    while (game.phase !== "actions")
      game = applyCommand(game, game.decision!.playerId, {
        type: "choose",
        optionId: game.decision!.options[0].id,
      });
    me = room.seats[0].id;
    const e = game.players.find((p) => p.id === me)!.oripathy!;
    e.entrepreneur = "martin";
    e.blueprint = ["red", "blue", "yellow"].flatMap((color) =>
      [0, 1, 2].map((i) => `o-urban-${color}@${me}-${i}`),
    );
    game.market[0] = red;
    game.market[1] = blue;
    game.queue = [];
    game.decision = {
      playerId: me,
      kind: "fixture",
      title: "受控图纸准备",
      options: [
        {
          id: "go",
          label: "开始",
          steps: [
            { kind: "o:blueprint-stack", actor: me, data: { below: false } },
          ],
        },
      ],
    };
    room.game = applyCommand(game, me, { type: "choose", optionId: "go" });
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  const modal = page.getByRole("dialog", { name: "行动安排", exact: true });
  await expect(modal).toBeVisible();
  // The move is named before anything is dropped.
  await expect(modal.locator(".blueprint-mode")).toContainText("盖到上方");
  await expect(modal.locator(".blueprint-mode")).toContainText(
    "原设施被压到下面",
  );
  const library = modal.getByRole("region", { name: "我的私人图纸" });
  const supply = modal.getByRole("region", { name: "公共设施供应" });
  // Three copies of each blueprint show as one card per colour.
  await expect(library.locator(".blueprint-card")).toHaveCount(3);
  await expect(library.getByText("×3")).toHaveCount(3);
  const blueprint = library.getByRole("button", {
    name: "选择图纸 红色城市化区域",
  });
  const redName = `红色${FACILITY_BY_ID[red.split("@")[0]].name}`,
    blueName = `蓝色${FACILITY_BY_ID[blue.split("@")[0]].name}`;
  const target = supply.locator(`[data-instance="${red}"] > button`).first();
  const other = supply.locator(`[data-instance="${blue}"] > button`).first();
  await expect(target).toHaveAccessibleName(`图纸盖到上方：${redName}`);
  await expect(other).toHaveAccessibleName(`图纸盖到上方：${blueName}`);
  // Library and supply sit side by side.
  const left = (await library.boundingBox())!,
    right = (await supply.boundingBox())!;
  expect(right.x).toBeGreaterThan(left.x + left.width - 1);
  await blueprint.dragTo(target);
  await expect(blueprint).toHaveAttribute("aria-pressed", "true");
  await expect(target).toHaveAttribute("aria-pressed", "true");
  // A red blueprint cannot go on a blue facility.
  await expect(other).toBeDisabled();
  await expect(modal.locator(".blueprint-result")).toContainText(
    `红色城市化区域 盖在 ${redName} 上方`,
  );
  await modal.screenshot({
    path: `test-results/${info.project.name}-martin-blueprint.png`,
  });
  await modal.getByRole("button", { name: "确认选择 →", exact: true }).click();
  await expect(modal).toBeHidden();
  const check = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const game = check.get(id)!.game!;
    expect(game.market[0]).toMatch(/^o-urban-red@/);
    expect(game.oripathy!.marketUnder[game.market[0]]).toEqual([red]);
  } finally {
    check.close();
  }
});
