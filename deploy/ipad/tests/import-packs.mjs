// Run after building the selected Apple client. Keep the clock local to its test worker.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isolated, launch, origin } from "./browser.mjs";
import { play } from "../../android/full/tests/page-tools.mjs";
import { EXAMPLES } from "../../../packages/rules/src/mods/examples.ts";
import {
  PACK_FORMAT,
  packHash,
} from "../../../packages/rules/src/mods/pack.ts";

const client = process.env.NOMAD_TEST_CLIENT || "ipad";
assert.ok(["ipad", "iphone", "mac"].includes(client));
const root = resolve(".data", client, "www");
const card = structuredClone(EXAMPLES["role-221"]);
card.roles[0].image = "face";
const pack = {
  format: PACK_FORMAT,
  name: "导入回归",
  cards: [card],
  images: {
    face: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  },
};
const hash = packHash(pack);
const mod = "mod-" + hash + "-" + card.id;
const browser = await launch();
try {
  const lab = await isolated(browser, "import-packs", false, root);
  const { page } = lab;
  await lab.context.route(origin + "/local/server.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body:
        readFileSync(resolve(root, "local/server.js"), "utf8") +
        `
;{const now=Date.now;let offset=0;Date.now=()=>now()+offset;
self.addEventListener("message",event=>{if(event.data.t==="delete-save")offset+=172800000;},true);}
`,
    }),
  );
  await page.goto(origin);
  await lab.ready();
  await page.locator(".dusk-workshop").waitFor();
  const uploaded = await page.evaluate(
    async (pack) =>
      (
        await fetch("/api/packs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(pack),
        })
      ).json(),
    pack,
  );
  assert.equal(uploaded.hash, hash);
  const game = await page.evaluate(play, {
    rules: { fanCards: [mod] },
    bots: 1,
    until: "g=>true",
  });
  assert.equal(game.why, "hit", JSON.stringify(game));
  const result = await page.evaluate(
    async ({ id, hash }) => {
      const record = await window.nomadRecord.portable68(id);
      const other = await (
        await fetch("/api/rooms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "另一局" }),
        })
      ).json();
      await window.nomadDeleteSave(id);
      localStorage.removeItem("nomad:seat:" + id);
      const fresh = await window.nomadRecord.load(
        new Blob([JSON.stringify(record)]),
      );
      if (fresh.had) throw Error("未能导入");
      await window.nomadDeleteSave(other.room.id);
      const restored = await (await fetch("/api/packs/" + hash)).json();
      const img = new Image();
      img.src = restored.images.face;
      await img.decode();
      const room = await (await fetch("/api/rooms/" + fresh.id)).json();
      await window.nomadDeleteSave(fresh.id);
      return {
        width: img.naturalWidth,
        card: restored.cards[0],
        ids: room.fanCards,
        removed: (await fetch("/api/packs/" + hash)).status,
      };
    },
    { id: game.id, hash },
  );
  assert.equal(result.width, 1);
  assert.deepEqual(result.card, JSON.parse(JSON.stringify(card)));
  assert.ok(result.ids.includes(mod));
  assert.equal(result.removed, 404);
  await lab.close();
  console.log(
    "PASS",
    client,
    "unopened import, artwork, card effects and final pack cleanup",
  );
} finally {
  await browser.close();
}
