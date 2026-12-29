// Exercise the actual phone backup functions with independent WebView stores.
import { withPhoneTree } from "../source-tree.mjs";
import { chromium } from "@playwright/test";
import { build } from "vite";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
await withPhoneTree(async (work) => {
  const entry = join(work, "apps/web/src/transfer-test.ts");
  writeFileSync(
    entry,
    `
 import {collect,restore} from './phone/Backup68.tsx';
 import {profiles} from './campaign-local.ts';
 import {loadRevision} from './workshop-history.ts';
 import {packHash} from '../../../packages/rules/src/mods/pack.ts';
 import {EXAMPLES} from '../../../packages/rules/src/mods/examples.ts';
 window.bridge={collect,restore,profiles,loadRevision,packHash,card:EXAMPLES['role-221']};
 `,
  );
  const [built] = await build({
    configFile: join(work, "apps/web/vite.config.ts"),
    logLevel: "error",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      minify: false,
      lib: { entry, formats: ["iife"], name: "MigrationTest" },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
  const js = built.output.find((x) => x.type === "chunk" && x.isEntry).code;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    channel: process.env.BROWSER_CHANNEL || undefined,
  });
  try {
    async function open() {
      const p = await browser.newPage();
      await p.route("**/*", (r) =>
        r.fulfill({ contentType: "text/html", body: "<div></div>" }),
      );
      await p.goto("http://127.0.0.1:3000/");
      p.on("pageerror", (err) =>
        console.error(err.message, err.stack?.slice(0, 230)),
      );
      await p.addScriptTag({ content: js });
      return p;
    }
    const a = await open(),
      b = await open();
    const list = await a.evaluate(async () => {
      const { restore, collect, card, packHash } = window.bridge;
      const pack = {
        format: "nomad-diy/2",
        name: "test",
        cards: [card],
        images: {},
      };
      const hash = packHash(pack);
      await restore({ group: 2, kind: "packs", name: hash, body: pack });
      const previous = { ...pack, cards: [{ ...card, name: card.name + "1" }] };
      const before = packHash(previous);
      await restore({
        group: 2,
        kind: "revision",
        name: before,
        body: previous,
      });
      const data = {
        packs: [
          {
            name: pack.name,
            format: "nomad-diy/1",
            cards: ["mod-" + hash + "-" + card.id],
          },
        ],
        enabled: [],
        presets: [],
        stars: [],
        activity: [
          { name: pack.name, updated: 12, past: [{ hash: before, at: 10 }] },
        ],
      };
      localStorage.setItem("nomad:diy:1", JSON.stringify(data));
      await restore({
        group: 2,
        kind: "campaign",
        name: "a",
        body: {
          id: "a",
          hash,
          campaign: "expedition",
          name: "test",
          log: [],
          rev: 2,
          chapters: [{ id: "first", scenario: "one", carry: {} }],
        },
      });
      return (await collect([])).filter((x) => x.group === 2);
    });
    assert.ok(list.some((x) => x.kind === "campaign"));
    assert.ok(list.some((x) => x.kind === "revision"));
    const counts = await b.evaluate(async (list) => {
      const { restore, profiles, loadRevision, collect } = window.bridge;
      for (const row of list) await restore(row);
      const campaign = list.find((x) => x.kind === "campaign");
      const duplicate = await restore(campaign);
      await restore({
        ...campaign,
        body: { ...campaign.body, log: ["second"] },
      });
      const rev = list.find((x) => x.kind === "revision");
      let invalid = false;
      try {
        await restore({ ...rev, name: "invalid" });
      } catch {
        invalid = true;
      }
      return [
        (await profiles()).length,
        duplicate,
        (await loadRevision("test", rev.name)).name,
        invalid,
        (await collect([])).filter((x) => x.kind === "revision").length,
      ];
    }, list);
    assert.deepEqual(counts, [2, "kept", "test", true, 1]);
    console.log("Android migration round-trip passed");
  } finally {
    await browser.close();
  }
});
