import { describe, expect, it } from "vitest";
import {
  applyCommand,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import type { EventDef } from "../packages/rules/src/mods/compile.ts";
import { officialEvents } from "../packages/rules/src/mods/official-events.ts";
import { tableShortages } from "../packages/rules/src/scenario.ts";
import type { GameState } from "../packages/rules/src/types.ts";
import {
  install,
  move,
  random,
  start,
  trouble,
  until,
} from "./fixtures/scenario-pack.ts";
import { breathe, MODES } from "./fixtures/table-rules.ts";

describe("探索事件", () => {
  // Gains as blocks too, so nothing is left to the ready-made fields.
  const rebuilt = (players: number): EventDef[] =>
    officialEvents()
      .filter((e) => players === 4 || !e.fourOnly)
      .map(({ fourOnly: _, ...e }) => ({
        ...e,
        options: e.options.map(({ gain, ...o }) => ({
          ...o,
          do: [...(gain ? [{ do: "gain", res: gain }] : []), ...(o.do ?? [])],
        })),
      }));
  const seen = (g: GameState) =>
    JSON.stringify(
      g.players.map((p) => projectView(g, p.id)),
      (key, v) => (["script", "image"].includes(key) ? undefined : v),
    );
  it.each([
    ["基础", 2],
    ["基础", 4],
    ["企业", 3],
    ["企业", 4],
    ["感染者", 4],
  ] as const)(
    "22 张官方事件用积木重做，%s %i 人局逐步一致",
    async (mode, players) => {
      const cards = install({
        events: { only: true, cards: rebuilt(players) },
      });
      const options = new Set<string>();
      for (const seed of [1, 2, 3]) {
        let a = start(players, undefined, MODES[mode], seed);
        let b = start(players, cards, MODES[mode], seed);
        const roll = random(seed);
        for (let n = 0; a.phase !== "finished" && n < 6000; n++) {
          if (seen(a) !== seen(b)) expect(`${seed} 局第 ${n} 步`).toBe("一样");
          const [id, command] = move(a, roll);
          if (a.decision?.kind === "event")
            options.add(`${a.decision.title}${command.optionId}`);
          a = applyCommand(a, id, command);
          b = applyCommand(b, id, command);
        }
        expect(a.phase).toBe("finished");
        expect(seen(a)).toBe(seen(b));
        await breathe();
      }
      expect(options.size).toBeGreaterThan(15);
      expect(trouble).toEqual([]);
    },
    180000,
  );
  it("每个选项的结果都一样", () => {
    const wrong: string[] = [];
    let tried = 0;
    for (const mode of [MODES.基础, MODES.企业]) {
      const cards = install({ events: { only: true, cards: rebuilt(4) } });
      const [a0, b0] = [undefined, cards].map((c) => {
        const g = structuredClone(
          until(start(4, c, mode), (s) => s.phase === "actions" && !s.decision),
        );
        for (const p of g.players)
          p.wallet = { rock: 9, ore: 9, iron: 9, prime: 2, cash: 30, score: 5 };
        return g;
      });
      for (const e of officialEvents()) {
        const own = b0.eventDecks[e.tier][0]?.replace(/[^-]+-\d$/, "") ?? "";
        const id = a0.players[a0.active].id;
        const ask = (g: GameState, deck: string) => {
          const s = structuredClone(g);
          const node = s.board.nodes.find((n) => !s.sites[n.id].resource)!;
          node.tier = e.tier;
          s.eventDecks[e.tier] = [deck];
          s.queue = [
            { kind: "discover", actor: id, data: { node: node.id } },
            ...s.queue,
          ];
          s.decision = null;
          const other = getLegalActions(g, id).find(
            (v) => v.command.type === "end",
          );
          return { s, other };
        };
        // Any harmless command makes the engine work through the queue.
        const begin = (g: GameState, deck: string) => {
          const { s } = ask(g, deck);
          s.decision = {
            playerId: id,
            title: "开始",
            kind: "event",
            private: false,
            options: [{ id: "go", label: "开始", steps: [] }],
          };
          return applyCommand(s, id, { type: "choose", optionId: "go" });
        };
        const a = begin(a0, e.id);
        const b = begin(b0, `${own}${e.id}`);
        expect(a.decision!.options.map((o) => o.label)).toEqual(
          b.decision!.options.map((o) => o.label),
        );
        for (const o of a.decision!.options) {
          tried++;
          const command = { type: "choose", optionId: o.id } as const;
          if (
            seen(applyCommand(a, id, command)) !==
            seen(applyCommand(b, id, command))
          )
            wrong.push(`${e.name}：${o.label}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(tried).toBeGreaterThan(90);
  });
  it("加进官方事件里一起洗；只用自己的又不够时开不了局", () => {
    const [extra] = officialEvents();
    const some = install({
      events: { cards: [{ ...extra, id: "more", name: "多出来的事件" }] },
    });
    expect(start(3, some).eventDecks.green).toHaveLength(
      start(3, undefined).eventDecks.green.length + 1,
    );
    const few = install({ events: { only: true, cards: [extra] } });
    expect(tableShortages(undefined, { fanCards: few }).join()).toContain(
      "黄色探索事件只有 0 张",
    );
    expect(() => start(3, few)).toThrow("探索事件只有");
  });
});
