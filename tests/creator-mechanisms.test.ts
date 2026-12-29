import {
  comboFields,
  changeField,
  comboProblem,
} from "../apps/web/src/creator/combo-fields.ts";
import { expect, it } from "vitest";
import {
  defaults,
  makeMechanism,
  reason,
  recommendations,
  validPreset,
  type Mechanism,
} from "../apps/web/src/creator/mechanisms.ts";
import { placeBlocks, clipText } from "../apps/web/src/creator/clip.ts";
import { draftFile, readBrought } from "../apps/web/src/creator/draft-file.ts";
import { inspect } from "../packages/rules/src/mods/pack.ts";
import { expert, go, packOf, table, wallet } from "./fixtures/pack-table.ts";
import { sayBlock } from "../apps/web/src/creator/words.ts";
import { addPin } from "../apps/web/src/creator/pins.ts";
import { skillsOf } from "../apps/web/src/creator/skills.ts";
it("offers literal numbers on legacy combos but leaves missing references out", () => {
  const clip = {
    kind: "blocks" as const,
    sounds: {},
    blocks: [
      { do: "gain", res: { rock: 3, iron: "me.cash" } },
      { do: "call", name: "abc" },
    ],
  };
  expect(comboFields(clip)).toHaveLength(1);
  const changed = changeField(clip, comboFields(clip)[0], 2);
  expect(changed.blocks[0].res).toEqual({ rock: 2, iron: "me.cash" });
  expect(clip.blocks[0].res?.rock).toBe(3);
  const def = expert({}, []);
  expect(comboProblem(packOf(def), def, path, changed)).toContain("abc");
  expect(
    comboProblem(packOf(def), def, path, {
      ...changed,
      parts: { abc: [{ do: "place" }] },
    }),
  ).toBeUndefined();
});
const path = "expert.actions.0.do";
function prepared(id: Mechanism, times = 1, limit = 0) {
  const card = expert({}, []);
  const p = defaults(id);
  const recipe = makeMechanism(card, path, limit ? { ...p, limit } : p);
  const { def, blocks } = placeBlocks(packOf(card), card, recipe.clip);
  const before = def.expert!.actions![0];
  def.expert = {
    ...def.expert!,
    actions: [
      {
        ...before,
        do: times === 1 ? blocks : [{ do: "repeat", times, body: blocks }],
      },
    ],
  };
  expect(inspect(packOf(def))).toEqual([]);
  return { def, recipe };
}
it.each([
  ["trade", 99, 97, 10],
  ["trade", 1, 1, 9],
  ["trade", 2, 0, 10],
] as const)("trade at %s with %i cash", (id, start, end, rock) => {
  const { g, me } = table(prepared(id).def);
  wallet(g, me).cash = start;
  const next = go(g, me).g;
  expect(wallet(next, me).cash).toBe(end);
  expect(wallet(next, me).rock).toBe(rock);
});
it("counts only successful trades and caps them per player", () => {
  const { g, me } = table(prepared("trade", 3, 2).def);
  const next = go(g, me).g;
  expect(wallet(next, me)).toMatchObject({ cash: 95, rock: 11 });
});
it.each([
  ["first", 3, 1],
  ["every", 3, 1],
  ["growth", 3, 6],
  ["tiers", 1, 49],
  ["unlock", 1, 1],
  ["rank", 1, 1],
  ["limit", 1, 0],
] as const)("%s settles in a real game", (id, times, n) => {
  const { g, me } = table(prepared(id, times).def);
  const score = wallet(g, me).score;
  const next = go(g, me).g;
  expect(wallet(next, me).score - score).toBe(n);
});
it("offers two options, rolls and places", () => {
  const a = table(prepared("choice").def);
  expect(wallet(go(a.g, a.me, "源岩").g, a.me).rock).toBe(10);
  const b = table(prepared("risk").def);
  expect(go(b.g, b.me).g.log.some((v) => v.text.includes("掷出"))).toBe(true);
  const c = table(prepared("place").def);
  expect(go(c.g, c.me).asked.length).toBeGreaterThan(0);
});
it("uses the target slot and explains unavailable recipes", () => {
  const card = expert({}, []);
  expect(recommendations(card, "expert.on.built").ids).toEqual([
    "built",
    "refund",
    "place",
  ]);
  for (const id of ["refund", "built"] as const) {
    expect(() => makeMechanism(card, path, defaults(id))).toThrow(
      "取得本次设施",
    );
    const { clip } = makeMechanism(card, "expert.on.built", defaults(id));
    card.expert!.on = { built: clip.blocks };
    const { g, me } = table(
      expert({}, [
        { do: "set", name: "facility", to: "'administration'" },
        ...clip.blocks,
      ]),
    );
    const next = go(g, me).g;
    expect(wallet(next, me).cash - wallet(g, me).cash).toBe(
      id === "refund" ? 30 : 0,
    );
    expect(wallet(next, me).score - wallet(g, me).score).toBe(
      id === "built" ? 1 : 0,
    );
    expect(inspect(packOf(card))).toEqual([]);
  }
  expect(reason("cut", false, false)).toContain("企业家");
  const made = addPin(
    card,
    undefined,
    skillsOf(card, undefined).find((s) => s.type === "on.built")!,
    "cut",
  );
  expect(made.def.expert!.swaps?.length).toBeTruthy();
});
it("restores editable options and preserves old clips", () => {
  const { recipe } = prepared("trade", 1, 2);
  const saved = readBrought(
    draftFile([], [{ id: "trade", name: "交易", clip: recipe.clip }]),
  );
  expect(saved.favourites[0].clip).toEqual(recipe.clip);
  expect(readBrought(clipText(recipe.clip)).clip).toEqual(recipe.clip);
  const next = expert({}, []);
  next.zones = { 兑换次数: { start: 7 } };
  const rebuilt = makeMechanism(next, path, {
    ...recipe.clip.mechanism!,
    amount: 5,
  });
  expect(rebuilt.clip.zones).toHaveProperty("兑换次数2");
  expect(rebuilt.words).toContain("5 金券");
  expect(sayBlock(rebuilt.clip.blocks[0])).toContain("金券");
  const { mechanism: _, ...old } = recipe.clip;
  expect(readBrought(clipText(old)).clip).toEqual(old);
});
it("rejects invalid counts, types, and malformed imported values", () => {
  for (const v of [
    null,
    {},
    { ...defaults("trade"), amount: "2" },
    { ...defaults("trade"), cost: "__proto__" },
    { ...defaults("trade"), amount: 1.4 },
    { ...defaults("risk"), amount: 7 },
    { ...defaults("limit"), limit: 0 },
  ])
    expect(validPreset(v)).toBe(false);
});
