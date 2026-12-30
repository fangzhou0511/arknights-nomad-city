// Run after pnpm build:ipad. IP04 and IP05 can be run independently.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { launch, origin } from "./browser.mjs";
import {
  connect,
  game,
  openTest,
  ready,
  send,
  server,
  snapshot,
} from "./save-tools.mjs";

async function roundTrip(browser, offline) {
  const { page, finish } = await openTest(
    browser,
    offline ? "IP04/offline" : "IP04/online",
    offline,
  );
  const id = await game(page);
  const state = await snapshot(page, id);
  assert.ok(state.round >= 2 && state.checkpoint && state.botMoved);
  await connect(page, id);
  const save = { type: "save-game", requestId: "ipad-double-save" };
  const [first, second] = await send(page, { ...save, count: 2 });
  assert.deepEqual(first, second);
  const saved = await snapshot(page, id);
  assert.equal(saved.slots, 1);
  await server(page).evaluate(() => {
    setTimeout(() => {
      throw Error("IP04 injected service fault");
    }, 1);
  });
  await page.locator("#ipad-failure button").tap();
  await ready(page);
  await connect(page, id);
  assert.deepEqual(await send(page, save), [first]);
  assert.deepEqual(await snapshot(page, id), saved);
  const [move, duplicate] = await send(page, { type: "command", count: 2 });
  assert.deepEqual(move, duplicate);
  assert.equal((await snapshot(page, id)).hostMoves, saved.hostMoves + 1);
  await finish();
  console.log(
    "IP04 PASS",
    offline ? "offline" : "online",
    "bot command, checkpoint, duplicate move/save, worker crash, receipt after reload",
  );
}

async function resume(page, id) {
  const state = await snapshot(page, id);
  await page.reload();
  await ready(page);
  await connect(page, id);
  assert.deepEqual(await snapshot(page, id), state);
  return state;
}

async function abortSave(page, id, fault) {
  const before = await snapshot(page, id);
  await server(page).evaluate((fault) => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === "saves") {
        if (fault === "quota")
          throw new DOMException("Storage full", "QuotaExceededError");
        request.onsuccess = () => this.transaction.abort();
      }
      return request;
    };
  }, fault);
  const replies = await send(page, { type: "save-game", fault: true });
  assert.ok(replies.every((r) => r.type !== "ack"));
  await page
    .getByRole("alertdialog")
    .filter({ hasText: "写入失败" })
    .getByRole("button")
    .tap();
  await ready(page);
  await connect(page, id);
  assert.deepEqual(await snapshot(page, id), before);
  console.log("IP05 PASS", fault, "no ACK, old record retained");
}

async function exportCopy(browser, page, id) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.evaluate((id) => window.nomadRecord.save(id, "", "save", false), id),
  ]);
  assert.match(download.suggestedFilename(), /\.json\.gz$/);
  const bytes = await readFile(await download.path());
  const data = JSON.parse(gunzipSync(bytes));
  assert.equal(data.format, "nomad-record");
  assert.equal(data.version, 1);
  assert.ok(data.room.seats.every((seat) => !("tokenHash" in seat)));
  const copy = await openTest(browser, "IP05/import");
  const loaded = await copy.page.evaluate(async (base64) => {
    const file = new Blob([
      Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
    ]);
    const preview = await window.nomadRecord.inspect67(file);
    if (preview.had) throw Error("导入目标不是空白容器");
    return window.nomadRecord.load(file);
  }, bytes.toString("base64"));
  assert.equal(loaded.id, id);
  assert.deepEqual(await resume(copy.page, id), await snapshot(page, id));
  await copy.page.goto(origin + "/room/" + id);
  await copy.page.locator(".game-layout").waitFor();
  await copy.finish();
  console.log(
    "IP05 PASS nomad-record v1 gzip download, isolated import and rendered table",
  );
}

async function saves(browser) {
  const { page, finish } = await openTest(browser, "IP05/save");
  const id = await game(page);
  const original = await resume(page, id);
  assert.equal(original.phase, "actions");
  await send(page, { type: "save-game" });
  assert.equal((await resume(page, id)).slots, 1);
  await send(page, { type: "command" });
  assert.equal((await snapshot(page, id)).hostMoves, original.hostMoves + 1);
  await send(page, { type: "load-save" });
  const loaded = await snapshot(page, id);
  assert.equal(loaded.round, original.round);
  assert.equal(loaded.phase, original.phase);
  console.log("IP05 PASS mid-turn restart, manual save and load");
  for (const fault of ["quota", "abort"]) await abortSave(page, id, fault);
  await exportCopy(browser, page, id);
  await page.reload();
  await ready(page);
  const pending = await game(
    page,
    "g=>g.decision && !g.parallel && g.actions.length",
  );
  assert.equal((await resume(page, pending)).pending, true);
  console.log("IP05 PASS pending decision retained");
  const final = await game(page, "g=>g.phase==='finished'");
  assert.equal((await resume(page, final)).scores, 2);
  console.log("IP05 PASS final scores retained");
  await finish();
}

const step = process.argv[2];
assert.ok(!step || step === "IP04" || step === "IP05");
const browser = await launch();
try {
  if (step !== "IP05")
    for (const offline of [false, true]) await roundTrip(browser, offline);
  if (step !== "IP04") await saves(browser);
} finally {
  await browser.close();
}
