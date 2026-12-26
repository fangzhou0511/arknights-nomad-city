import { start, install, until } from "./fixtures/scenario-pack.ts";
import { it, expect } from "vitest";
import {
  expert,
  table,
  packOf,
  player,
  wallet,
  go,
} from "./fixtures/pack-table.ts";
import { inspect } from "../packages/rules/src/mods/pack.ts";
import { moduleId } from "../packages/rules/src/mods/register.ts";
import {
  clearPhaseVariables,
  fanNotes,
  fanStateView,
} from "../packages/rules/src/fan/index.ts";
import { projectView } from "../packages/rules/src/engine.ts";
import {
  zoneValue,
  type ZoneDef,
  type Env,
} from "../packages/rules/src/mods/library.ts";
import { observing, type Entry } from "../packages/rules/src/mods/trace.ts";
import { clipBlocks, placeBlocks } from "../apps/web/src/creator/clip.ts";
import { references } from "../apps/web/src/creator/variable-clip.ts";
import { sayBlock } from "../packages/rules/src/mods/words.ts";
import { valueError } from "../packages/rules/src/mods/variables.ts";
const zones: Record<string, ZoneDef> = {
  count: {
    start: 0,
    label: "建造",
    variable: { type: "int", min: 0, max: 6, scope: "player", life: "round" },
  },
  used: {
    start: false,
    label: "已用",
    see: "self",
    variable: { type: "bool", scope: "player", life: "phase" },
  },
  pollution: {
    start: 1,
    label: "污染",
    variable: { type: "int", min: 0, max: 8, scope: "table", life: "game" },
  },
};
const write = (name: string, op: string, to?: unknown) => ({
  do: "variable",
  name,
  op,
  ...(to === undefined ? {} : { to }),
});
const built = () => ({
  ...expert({}, [
    { ...write("count", "add", 1), who: "players" },
    write("count", "add", 1),
    write("used", "set", true),
    write("pollution", "add", 4),
    write("pollution", "sub", 1),
    {
      do: "gain",
      when: "note('count') == 2 && note('used')",
      res: { score: "note('pollution')" },
    },
  ]),
  zones,
});
it("records typed variables on the right module, player and timeline", () => {
  const def = built();
  const { g, me, hash } = table(def);
  const other = g.players.find((p) => p.id !== me)!.id;
  const id = moduleId(hash, def.id);
  const trace: Entry[] = [];
  const next = observing(trace, () => go(g, me).g);
  expect(next).toEqual(go(JSON.parse(JSON.stringify(g)), me).g);
  expect(wallet(next, me).score - wallet(g, me).score).toBe(4);
  const p = player(next, me),
    q = player(next, other);
  const env = { s: next, zones, module: id, id: me } as Env;
  expect(zoneValue(env, p, "count")).toBe(2);
  expect(zoneValue(env, q, "count")).toBe(1);
  expect(zoneValue(env, q, "pollution")).toBe(4);
  expect(zoneValue({ ...env, module: "another" }, p, "count")).toBe(0);
  expect(zoneValue({ ...env, s: g }, player(g, me), "count")).toBe(0);
  expect(zoneValue(env, p, "used")).toBe(true);
  expect(() => zoneValue({ ...env, id: other }, p, "used")).toThrow(/私密/);
  expect(
    projectView(next, other).players.find((v) => v.id === me)?.fanState?.[id]
      ?.used,
  ).toBeUndefined();
  expect(
    projectView(next, me).players.find((v) => v.id === me)?.fanState?.[id]
      ?.used,
  ).toBe(true);
  expect(trace.some((v) => v.note.includes("1 → 2"))).toBe(true);
  expect(trace.find((v) => v.block === "gain")?.comparisons).toBeUndefined();
  expect(trace.some((v) => v.note.includes("私密变量"))).toBe(true);
  next.phase = "harvest";
  expect(zoneValue(env, p, "used")).toBe(false);
  expect(zoneValue(env, p, "count")).toBe(2);
  next.phase = "actions";
  clearPhaseVariables(next);
  next.stage = { name: "测试", lap: 1, passed: [] };
  expect(zoneValue(env, p, "used")).toBe(false);
  delete next.stage;
  expect(zoneValue(env, p, "used")).toBe(false);
  next.round++;
  expect(zoneValue(env, p, "count")).toBe(0);
  expect(zoneValue(env, p, "pollution")).toBe(4);
  expect(
    fanNotes(fanStateView(p, me, next)).some(
      (v) => v.label === "建造" && v.value === "0",
    ),
  ).toBe(true);
});
it("resets phase variables across consecutive extra stages and resumes a suspended game", () => {
  const cards = install(
    {
      phases: ["先", "后"].map((name) => ({
        name,
        at: "covered",
        how: "turns",
        pass: true,
        laps: 2,
        text: "首次得分",
        do: [
          { do: "gain", res: { score: 1 }, when: "!note('used')" },
          write("used", "set", true),
        ],
      })),
    },
    { zones },
  );
  const entered = until(
    start(3, cards),
    (g) => g.stage?.lap === 2 && g.stage.name === "先",
  );
  for (const p of entered.players)
    expect(fanStateView(p, p.id, entered).fanState?.[cards[0]]?.used).toBe(
      true,
    );
  const again = until(
    JSON.parse(JSON.stringify(entered)),
    (g) => g.stage?.name === "后",
  );
  for (const p of again.players)
    expect(
      fanStateView(p, p.id, again).fanState?.[cards[0]]?.used,
    ).toBeUndefined();
  const after = until(again, (g) => g.phase === "actions" && !g.stage);
  expect(after).toEqual(
    until(entered, (g) => g.phase === "actions" && !g.stage),
  );
  for (const p of after.players) {
    expect(
      fanStateView(p, p.id, after).fanState?.[cards[0]]?.used,
    ).toBeUndefined();
    expect(p.wallet.score - player(entered, p.id).wallet.score).toBe(1);
  }
});
it("supports resets and reports missing definitions, bad scope and out-of-bounds values", () => {
  const card = {
    ...expert({}, [
      write("count", "add", 3),
      write("count", "reset"),
      write("used", "set", "true"),
      write("used", "reset"),
    ]),
    zones,
  };
  const { g, me, hash } = table(card);
  const next = go(g, me).g;
  const env = {
    s: next,
    zones,
    module: moduleId(hash, card.id),
    id: me,
  } as Env;
  expect(zoneValue(env, player(next, me), "count")).toBe(0);
  expect(zoneValue(env, player(next, me), "used")).toBe(false);
  for (const block of [
    write("none", "set", 1),
    write("used", "add", 1),
    write("used", "set", 1),
    write("count", "set", 7),
    write("count", "sub", 0.5),
    { do: "note", name: "used", to: 1 },
  ]) {
    expect(
      inspect(packOf({ ...expert({}, [block]), zones })).length,
    ).toBeGreaterThan(0);
  }
  expect(valueError(zones.count.variable!, 7)).toMatch(/范围/);
  expect(
    inspect(
      packOf({
        ...card,
        zones: { ...zones, pollution: { ...zones.pollution, see: "self" } },
      }),
    ).some((v) => v.text.includes("公开")),
  ).toBe(true);
  expect(sayBlock(write("count", "reset"))).toContain("恢复初值");
});
it("carries definitions and renames conflicting reads and writes on paste", () => {
  const card = built(),
    pack = packOf(card);
  const clip = clipBlocks(pack, card, [
    write("count", "add", 1),
    { do: "gain", res: { cash: "note('count')" } },
  ]);
  const pasted = placeBlocks(
    pack,
    { ...card, zones: { count: { start: 10 } } },
    clip,
  );
  expect(pasted.def.zones?.["count-2"]).toEqual(zones.count);
  expect(pasted.blocks[0].name).toBe("count-2");
  expect(pasted.blocks[1].res.cash).toBe("note('count-2')");
  expect(clip.blocks[0].name).toBe("count");
  expect(references(card, "count")).toHaveLength(3);
});
