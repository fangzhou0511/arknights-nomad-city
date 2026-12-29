// Run with Node 24. Pass an unpacked, trusted v0.40.0 checkout and the candidate tree.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
const [baseline, target = "."] = process.argv.slice(2);
assert(
  baseline &&
    JSON.parse(readFileSync(resolve(baseline, "package.json"))).version ===
      "0.40.0",
  "需要 v0.40.0 源码目录",
);
const load = (root, name) =>
  import(
    pathToFileURL(resolve(root, "packages/rules/src/" + name + ".ts")).href
  );
const engine = await load(baseline, "engine"),
  next = await load(target, "engine");
const { chooseBotAction } = await load(baseline, "bot");
const { EXAMPLES } = await load(baseline, "mods/examples");
const { SCENARIO_EXAMPLES } = await load(baseline, "mods/examples-scenario");
const clone = (x) => JSON.parse(JSON.stringify(x));
const bundles = [];
for (const card of [
  ...Object.values(EXAMPLES),
  ...Object.values(SCENARIO_EXAMPLES),
]) {
  const pack = clone({
    format: "nomad-diy/2",
    name: card.name,
    cards: [card],
    images: {},
  });
  const old = await load(baseline, "mods/pack");
  const legacy = old.readPack(pack);
  const candidate = (await load(target, "mods/pack")).readPack(clone(pack));
  const id = (await load(baseline, "mods/register")).registerPack(legacy);
  assert.equal(
    (await load(target, "mods/register")).registerPack(candidate),
    id,
    card.name,
  );
  bundles.push({ id: "mod-" + id + "-" + card.id, card });
}
console.log("旧卡包校验、注册与编号一致", bundles.length);
for (const count of [2, 3, 4])
  for (const mode of [0, 1, 2, 3, 4]) {
    const options = {
      seed: 52 + count * 9 + mode,
      expansion: mode > 0,
      oripathy: mode === 2 || mode === 3,
      expert: mode === 3,
    };
    if (mode === 4)
      options.fanCards = bundles
        .filter((b) => !b.card.expert && !b.card.company && !b.card.scenario)
        .map((b) => b.id);
    const seats = Array.from({ length: count }, (_, i) => ({
      id: "p" + i,
      name: "bot" + i,
    }));
    let a = engine.createGame(seats, options),
      b = clone(a),
      step = 0;
    while (a.phase !== "finished") {
      assert(++step < 2000, "对局未结束");
      const id = seats.find((x) => engine.getLegalActions(a, x.id).length)?.id;
      assert(id, "无可行动的席位");
      const act = chooseBotAction(engine.projectView(a, id));
      a = engine.applyCommand(a, id, act.command);
      b = next.applyCommand(b, id, clone(act.command));
      if (step % 40 === 1) b = clone(b);
      assert.deepStrictEqual(
        clone(b),
        clone(a),
        [count, mode, step, act.id].join("/"),
      );
    }
    console.log("OK", count, mode, step);
  }
