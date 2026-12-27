// 使用成品自带的 node/node.exe，传入完整包解压后的「游戏文件」目录。
// 真正的服务端线程控制对手。测试端通过 WebSocket 为房主提交合法指令。
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const root = resolve(process.argv[2]);
process.chdir(root);
const load = path => import(pathToFileURL(join(root, path)).href);
const { createGameServer } = await load("apps/server/src/server.ts");
const { chooseBotCommand } = await load("packages/rules/src/bot.ts");
const temp = mkdtempSync(join(tmpdir(), "nomad-bot-"));
const database = join(temp, "test.sqlite");
const server = createGameServer({ database, backupDirectory: join(temp, "backups"), botWorkers: 1 });
const db = new DatabaseSync(database, { readOnly: true });
const stderr = console.error;
const errors = [];
console.error = (...args) => { errors.push(args.join(" ")); stderr(...args); };

async function run(difficulty) {
  const host = "127.0.0.1:" + server.http.address().port;
  const res = await fetch("http://" + host + "/api/rooms", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "人机验收", targetPlayers: 2 }),
  });
  assert.equal(res.status, 201);
  const { room, token } = await res.json();
  const socket = new WebSocket("ws://" + host + "/ws");
  const send = message => socket.send(JSON.stringify(message));
  const setup = [{ type: "add-bot", difficulty, persona: "balanced" }, { type: "ready", ready: true }, { type: "start" }];
  let progress;
  try {
    await new Promise((done, fail) => {
      socket.onerror = e => fail(e.error || Error("连接异常"));
      socket.onclose = () => fail(Error("连接提前断开"));
      socket.onopen = () => send({ type: "hello", roomId: room.id, token });
      socket.onmessage = ({ data }) => {
        try {
          const message = JSON.parse(data);
          if (message.type === "error") throw Error(message.message);
          if (message.type !== "state") return;
          const { game, revision } = message.room;
          clearTimeout(progress);
          progress = setTimeout(() => fail(Error("房间无进展，修订号 " + revision)), 30000);
          if (game?.phase === "finished") return done();
          if (revision > 2000) throw Error("超过测试局指令上限");
          if (game && !game.actions.length) return;
          const request = game ? { type: "command", command: chooseBotCommand(game) } : setup[revision];
          assert.ok(request);
          send({ ...request, revision, requestId: crypto.randomUUID() });
        } catch (error) { fail(error); }
      };
    });
    const saved = JSON.parse(db.prepare("SELECT body FROM rooms WHERE id=?").get(room.id).body);
    const bot = saved.seats.find(s => s.bot);
    assert.equal(saved.game.phase, "finished");
    assert.equal(bot.botProfile.difficulty, difficulty);
    assert.equal(bot.botMemory.difficulty, difficulty);
    const lookup = db.prepare("SELECT count(*) AS n FROM commands WHERE room_id=? AND player_id=? AND command_id LIKE 'bot-room-%'");
    const actions = lookup.get(room.id, bot.id).n;
    assert.ok(actions > 0);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ difficulty, phase: saved.game.phase, rounds: saved.game.round,
      revision: saved.revision, botCommands: actions, errors: errors.length }));
  } finally {
    clearTimeout(progress);
    socket.close();
  }
}

try {
  server.http.listen(0, "127.0.0.1");
  await once(server.http, "listening");
  for (const difficulty of ["normal", "hard"]) await run(difficulty);
} finally {
  db.close();
  await server.close();
  console.error = stderr;
  rmSync(temp, { recursive: true, maxRetries: 3 });
}
