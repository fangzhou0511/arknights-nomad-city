// A server process that never saw the pack being uploaded.
import { RoomStore } from "../../apps/server/src/store.ts";
import {
  getLegalActions,
  applyCommand,
  projectView,
} from "../../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../../packages/rules/src/bot.ts";
const [, , database, id] = process.argv;
const store = new RoomStore(database);
const room = store.get(id);
let g = room.game;
for (let n = 0; g.phase !== "finished" && n < 5000; n++) {
  const actor = g.players.find((p) => getLegalActions(g, p.id).length);
  g = applyCommand(g, actor.id, chooseBotCommand(projectView(g, actor.id)));
}
console.log(JSON.stringify({ end: g.phase, cards: room.fanCards }));
store.db.close();
