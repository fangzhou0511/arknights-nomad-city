import {
  createGame,
  applyCommand,
  projectView,
} from "../../../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../../../packages/rules/src/bot.ts";
import { snapshotRow, commandRows } from "../../../apps/server/src/history.ts";

// Use a complete four-seat expert history so final totals, deductions and
// journal commands all come from the same game.
const seats = ["河谷开拓者", "城市规划师", "维多利亚工程队", "测试四号"].map(
  (name, i) => ({ id: "seat" + i, name, ready: true }),
);
const mode = { oripathy: true, expert: true, expansion: false, fanCards: [] };
let game = createGame(seats, { ...mode, seed: 704 });
const history = [snapshotRow("start", game)];
while (game.phase !== "finished") {
  if (history.length > 1300) throw Error("unfinished");
  const actor = game.players
    .map((p) => projectView(game, p.id))
    .find((v) => v.actions.length);
  const cmd = chooseBotCommand(actor);
  const next = applyCommand(game, actor.me, cmd);
  history.push(...commandRows(game, next, actor.me, cmd));
  game = next;
}
const at = new Date().toISOString();
const room = {
  ...mode,
  id: "IPAD44",
  seats,
  hostId: "seat0",
  game,
  createdAt: at,
  updatedAt: at,
  revision: history.length,
};
const record = {
  format: "nomad-record",
  version: 1,
  room,
  saves: [],
  rows: history.map((r, i) => ({ ...r, seq: i + 1 })),
};

export { game, record, room, seats };
