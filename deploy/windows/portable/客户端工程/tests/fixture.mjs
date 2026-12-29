import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
if (!existsSync("../isolated-test")) throw Error("Isolated fixture required");
const { createGameServer } = await import(pathToFileURL(resolve("apps/server/src/server.ts")));
const app = createGameServer({
  database: resolve(".data/state/nomad-city.sqlite"),
  backupDirectory: resolve("backups"),
  botWorkers: 1,
});
try {
  app.http.listen(0, "127.0.0.1");
  await once(app.http, "listening");
  const response = await fetch("http://127.0.0.1:" + app.http.address().port + "/api/rooms", {
    method: "POST",
    headers: { "Content-Type":"application/json" },
    body: JSON.stringify({ name:"桌面测试", targetPlayers:2 }),
  });
  const result = await response.json();
  assert.match(result.room.id,/^[A-Z0-9]{6}$/);
} finally {
  await app.close();
}
