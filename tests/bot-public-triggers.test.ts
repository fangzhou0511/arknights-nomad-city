import { describe, expect, it } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import { rankBotActions } from "../packages/rules/src/bot.ts";
import { seats } from "./fixtures/table-rules.ts";

function menu() {
  const state = createGame(seats(2), { seed: 11 });
  Object.assign(state, {
    phase: "actions",
    round: 4,
    lap: 1,
    first: 0,
    active: 0,
    mainDone: false,
    mainRemaining: 1,
    parallel: null,
    queue: [],
    decision: null,
  });
  state.players[0].city = "A-01";
  state.players[1].city = "B-01";
  const v = projectView(state, "a");
  const score = (difficulty: "normal" | "hard" | "easy" = "normal") =>
    Object.fromEntries(
      rankBotActions(v, { difficulty, persona: "balanced", insight: true }).map(
        (r) => [r.action.id, r.score],
      ),
    );
  return { v, score };
}

describe("公开触发收益", () => {
  it("只降低会兑现对手已公开预言的行动，简单难度维持原选择", () => {
    const { v, score } = menu();
    const base = score(),
      hard = score("hard"),
      easy = score("easy");
    expect(base.deploy).toBeTypeOf("number");
    v.players[1].prediction = { action: "deploy", label: "部署", public: true };
    expect(score().deploy).toBeLessThan(base.deploy);
    expect(score("hard").deploy).toBeLessThan(hard.deploy);
    expect(score("easy")).toEqual(easy);
    v.players[1].availableMarkers = 0;
    expect(score()).toEqual(base);
  });

  it("不读取未揭示的预言，也不把自己的预言算作给对手的收益", () => {
    const { v, score } = menu();
    const base = score();
    v.players[0].prediction = { action: "deploy", label: "部署", public: true };
    v.players[1].prediction = {
      get action(): string {
        throw new Error("private");
      },
      label: "",
      public: false,
    };
    expect(score()).toEqual(base);
  });
});
