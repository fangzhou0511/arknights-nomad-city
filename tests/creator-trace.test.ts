import { expect, it } from "vitest";
import { applyCommand, getLegalActions } from "../packages/rules/src/engine.ts";
import {
  observing,
  choiceTrace,
  type Entry,
} from "../packages/rules/src/mods/trace.ts";
import { expert, table, wallet } from "./fixtures/pack-table.ts";
import { sourcePath, advice } from "../apps/web/src/creator/inspector.ts";
it("remembers an idle choice only during a local trial", () => {
  const def = expert({}, [
    {
      do: "choose",
      title: "奖励",
      options: [
        { label: "获得", then: [{ do: "gain", res: { score: 1 } }] },
        { label: "保留", idle: true, then: [] },
      ],
    },
  ]);
  const { g, me } = table(def);
  const act = getLegalActions(g, me).find((a) => a.label.includes("试一下"))!;
  const asked = observing([], () => applyCommand(g, me, act.command));
  const plain = applyCommand(g, me, act.command);
  expect(asked).toEqual(plain);
  expect(choiceTrace(asked.decision?.options[1])[0]?.note).toBe("主动放弃");
  expect(choiceTrace(plain.decision?.options[1])).toEqual([]);
});
it("observes three placements without changing the game", () => {
  const card = expert({}, [], {
    on: {
      placed: [
        {
          do: "if",
          if: "true",
          every: 2,
          then: [{ do: "gain", res: { score: 1 } }],
        },
      ],
    },
    actions: [
      {
        id: "drop",
        label: "放影响力",
        timing: "quick",
        again: true,
        do: [{ do: "place" }],
      },
    ],
  });
  let { g, me } = table(card);
  const start = wallet(g, me).score;
  const list: Entry[] = [];
  function run(i: number) {
    const action = getLegalActions(g, me)[i].command;
    const plain = applyCommand(g, me, action);
    g = observing(list, () => applyCommand(g, me, action));
    expect(g).toEqual(plain);
  }
  for (let i = 0; i < 3; i++) {
    run(getLegalActions(g, me).findIndex((v) => v.label.includes("放影响力")));
    while (g.decision?.playerId === me) run(0);
  }
  expect(list.filter((v) => v.threshold).map((v) => v.progress)).toEqual([
    1, 0, 1,
  ]);
  expect(list.filter((v) => v.hit)).toHaveLength(1);
  expect(list.find((v) => v.block === "gain")?.direct?.score).toBe(1);
  expect(wallet(g, me).score - start).toBe(1);
  const draft = {
    ...card,
    parts: { foo: [{ do: "if", off: true }, { do: "if" }] },
  };
  expect(sourcePath(draft, "parts.foo.0")).toBe("parts.foo.1");
  expect(advice([draft]).map((v) => v.at)).toEqual(["cards.0.parts.foo.1"]);
});
