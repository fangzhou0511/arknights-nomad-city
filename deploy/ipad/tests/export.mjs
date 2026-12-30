import assert from "node:assert/strict";
import { launch, isolated, origin } from "./browser.mjs";
const browser = await launch();
const lab = await isolated(browser, "IP08");
try {
  const { page } = lab;
  await page.goto(origin);
  await lab.ready();
  const results = await page.evaluate(async () => {
    const calls = [];
    const data = [{ name: "合成测试", group: 0, kind: "game" }];
    let response = "cancelled";
    window.webkit = {
      messageHandlers: {
        nomadExport: {
          async postMessage({ id, action, name, base64 }) {
            if (!name.endsWith(".json.gz") || !base64.startsWith("H4sI"))
              throw Error("invalid payload");
            calls.push({ id, action });
            if (response === "busy")
              await new Promise((r) => setTimeout(r, 120));
            return {
              id: response === "wrong" ? "wrong" : id,
              status: response === "busy" ? "saved" : response,
            };
          },
        },
      },
    };
    const save = () => window.nomadRecord.bundle68(data, false);
    const messages = [await save()];
    response = "shared";
    messages.push(await window.nomadRecord.bundle68(data, true));
    response = "wrong";
    messages.push(await save().catch((e) => e.message));
    response = "busy";
    const pair = await Promise.allSettled([save(), save()]);
    return {
      messages,
      actions: calls.map((c) => c.action),
      unique: new Set(calls.map((c) => c.id)).size,
      results: pair.map((p) => p.status).sort(),
    };
  });
  assert.deepEqual(results.actions, ["save", "share", "save", "save"]);
  assert.equal(results.unique, 4);
  assert.deepEqual(results.results, ["fulfilled", "rejected"]);
  assert.deepEqual(results.messages, [
    "已取消",
    "已分享",
    "导出响应编号不匹配",
  ]);
  console.log(
    "PASS export bridge mock: cancellation, sharing, wrong reply, concurrent export",
  );
  const clips = await page.evaluate(async () => {
    const { voices } = await (await fetch("/audio/voices.json")).json();
    const urls = [
      "/audio/sfx/click.mp3",
      ...["zh", "ja"].map(
        (lang) => voices.find((v) => v.language === lang).src,
      ),
    ];
    const context = new OfflineAudioContext(1, 48000, 48000);
    return Promise.all(
      urls.map(
        async (url) =>
          (
            await context.decodeAudioData(
              await (await fetch(url)).arrayBuffer(),
            )
          ).duration,
      ),
    );
  });
  assert.ok(clips.every((d) => d > 0));
  console.log("PASS offline decoding of click and two voice samples");
} finally {
  await lab.close();
  await browser.close();
}
