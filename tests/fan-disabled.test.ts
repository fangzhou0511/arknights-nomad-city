import { expect, it, vi } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import {
  fanExpert,
  fanPatternNotes,
  FAN_DICE_ROLES,
  fanReady,
} from "../packages/rules/src/fan/index.ts";
import { FAN_CARDS } from "../packages/shared/fan-cards.ts";
import { entrepreneurCounter } from "../apps/web/src/entrepreneur-markers.ts";

vi.mock("../packages/rules/src/fan/registry.ts", () => ({ FAN_MODULES: [] }));

it("空注册表保留选卡目录，不向本体注入牌、骰子、计数或样式提示", () => {
  const seats = ["a", "b", "c"].map((id) => ({ id, name: id }));
  const ids = FAN_CARDS.map((c) => c.id);
  expect(ids.some(fanReady)).toBe(false);
  expect(FAN_DICE_ROLES).toEqual({});
  expect(fanExpert("fan-mizuki")).toBeUndefined();
  expect(entrepreneurCounter("fan-caster-agent")).toBeUndefined();
  for (const mode of [
    {},
    { expansion: true },
    { oripathy: true, expert: true },
  ]) {
    const base = createGame(seats, { seed: 42, ...mode });
    const game = createGame(seats, { seed: 42, ...mode, fanCards: ids });
    expect(game).toEqual(base);
    expect(
      fanPatternNotes(projectView(game, "a").players, game.patterns[0]),
    ).toEqual([]);
  }
});
