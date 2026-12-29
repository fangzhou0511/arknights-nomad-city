// node tools/compare-bots.mjs <v0.40.0 source tree> [normal|hard] [pairs]
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import * as revised from "../packages/rules/src/bot.ts";
import * as engine from "../packages/rules/src/engine.ts";
const [base, difficulty = "normal", pairs = "4"] = process.argv.slice(2);
assert(
  base &&
    ["hard", "normal"].includes(difficulty) &&
    Number.isSafeInteger(+pairs) &&
    +pairs > 0,
);
const prior = await import(
  pathToFileURL(resolve(base, "packages/rules/src/bot.ts")).href
);
const totals = { new: 0, old: 0, draw: 0 };
for (let i = 0; i < +pairs; i++)
  for (const swap of [0, 1]) {
    const config = {
      expansion: i % 4 > 0,
      oripathy: i % 4 > 1,
      expert: i % 4 === 3,
      seed: 8501 + i,
    };
    const seats = ["pa", "pb"].map((id) => ({ id, name: id }));
    let game = engine.createGame(seats, config),
      memory = {},
      steps = 0;
    while (game.phase !== "finished" && ++steps < 1800) {
      let id = seats.find((x) => engine.getLegalActions(game, x.id).length)?.id;
      if (!id) throw Error("stuck");
      const bot = seats[swap].id === id ? revised : prior;
      const plan = bot.planBotTurn(
        engine.projectView(game, id),
        { difficulty, persona: "balanced" },
        memory[id],
        "paired" + i,
        game,
      );
      memory[id] = plan.memory;
      game = engine.applyCommand(game, id, plan.action.command);
    }
    if (game.phase !== "finished") throw Error("unfinished");
    const result = {
      difficulty,
      i,
      swap,
      steps,
      winner:
        game.winners.length > 1
          ? "draw"
          : game.winners[0] === seats[swap].id
            ? "new"
            : "old",
      scores: game.finalScores.map((v) => [v.playerId, v.total]),
    };

    totals[result.winner]++;
    console.log(JSON.stringify(result));
  }
console.log(totals);
