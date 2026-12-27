import { expect, it } from "vitest";
import { projectView } from "../packages/rules/src/engine.ts";
import { moduleId } from "../packages/rules/src/mods/register.ts";
import {
  statusRound,
  statusStacks,
} from "../packages/rules/src/mods/status.ts";
import { arrangeTrial, layoutFields } from "../packages/shared/bench-layout.ts";
import { expert, go, player, table } from "./fixtures/pack-table.ts";

function trial() {
  const card = expert({}, [
    { do: "addStatus", name: "补给", count: 2 },
    {
      do: "gain",
      when: "note('ready')",
      res: { score: "stacks('补给') + note('level')" },
    },
  ]);
  card.statuses = [
    { name: "补给", cap: 3, duration: 2, mode: "both" },
    { name: "港口", host: "region" },
  ];
  card.zones = {
    ready: {
      start: false,
      see: "self",
      variable: { type: "bool", scope: "player", life: "round" },
    },
    level: {
      start: 0,
      variable: { type: "int", min: 0, max: 5, scope: "table", life: "game" },
    },
    route: {
      start: ["A"],
      variable: {
        type: "list",
        item: "text",
        limit: 3,
        scope: "player",
        life: "game",
      },
    },
  };
  const { g, hash, me } = table(card);
  const id = moduleId(hash, card.id);
  const fields = layoutFields(g, [id], hash);
  const key = (seat: number, kind: string, name: string) =>
    JSON.stringify([seat, kind, "self/" + card.id, name]);
  const seat = g.players.findIndex((p) => p.id === me);
  const ready = key(seat, "var", "ready");
  const level = key(0, "var", "level");
  const supply = key(seat, "status", "补给");
  return { g, hash, me, id, fields, ready, level, supply, key };
}

it("摆局只展示可编辑的变量与玩家状态，私密开关只对本人可见", () => {
  const { g, hash, me, id, fields, ready, level, supply } = trial();
  const editable = fields.filter((f) => f.group === "变量与状态");
  expect(editable).toHaveLength(g.players.length * 2 + 1);
  expect(editable.filter((f) => f.private)).toHaveLength(g.players.length);
  expect(editable.find((f) => f.id === ready)).toMatchObject({
    private: true,
    value: "off",
  });
  expect(editable.find((f) => f.id === level)).toMatchObject({
    seat: 0,
    min: 0,
    max: 5,
  });
  expect(editable.find((f) => f.id === supply)).toMatchObject({
    value: 0,
    max: 3,
  });
  const before = structuredClone(g);
  arrangeTrial(g, [id], hash, [
    { id: ready, value: "on" },
    { id: level, value: 4 },
    { id: supply, value: 2 },
  ]);
  const other = g.players.find((p) => p.id !== me)!.id;
  const visible = (viewer: string) =>
    projectView(g, viewer).players.find((p) => p.id === me)!.fanState?.[id];
  expect(visible(me)?.ready).toBe(true);
  expect(visible(other)?.ready).toBeUndefined();
  expect(statusStacks(g, id, me, "补给")).toBe(2);
  expect(statusStacks(g, id, other, "补给")).toBe(0);
  expect(player(g, me).wallet).toEqual(player(before, me).wallet);
  const next = go(g, me).g;
  expect(next).toEqual(go(JSON.parse(JSON.stringify(g)), me).g);
  expect(player(next, me).wallet.score - player(g, me).wallet.score).toBe(7);
  expect(statusStacks(next, id, me, "补给")).toBe(3);
  next.round++;
  statusRound(next);
  statusRound(next);
  expect(statusStacks(next, id, me, "补给")).toBe(3);
  const fresh = layoutFields(next, [id], hash);
  expect(fresh.find((f) => f.id === ready)?.value).toBe("off");
  expect(fresh.find((f) => f.id === level)?.value).toBe(4);
  next.round++;
  statusRound(next);
  expect(statusStacks(next, id, me, "补给")).toBe(0);
});

it("摆局拒绝重复、过期或越界的编辑，不能把高级变量写成数字", () => {
  const { g, hash, id, ready, level, supply, key } = trial();
  const before = structuredClone(g);
  for (const [field, value] of [
    [ready, "yes"],
    [level, 6],
    [level, 1.5],
    [supply, -1],
    [supply, 4],
    [key(1, "var", "level"), 3],
    [key(0, "status", "港口"), 1],
    [key(0, "var", "route"), 2],
  ] as const) {
    expect(() => arrangeTrial(g, [id], hash, [{ id: field, value }])).toThrow(
      /超出范围|失效/,
    );
  }
  const edit = { id: level, value: 1 };
  expect(() => arrangeTrial(g, [id], hash, [edit, edit])).toThrow(/重复/);
  expect(() => arrangeTrial(g, [], hash, [edit])).toThrow(/失效/);
  expect(g).toEqual(before);
});
