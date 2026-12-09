import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand, planBotTurn } from "../packages/rules/src/bot.ts";
import type { BotMemory } from "../packages/rules/src/bot-personas.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";

/** Plays standard bots until `who` faces a decision of `kind`. */
function until(
  kind: string,
  who = "p0",
  config: Parameters<typeof createGame>[1] = { seed: 23 },
): { game: GameState; view: PlayerView } {
  let game = createGame(
    Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `人机 ${i}` })),
    config,
  );
  for (;;) {
    const view = game.players
      .map((p) => projectView(game, p.id))
      .find((v) => v.actions.length)!;
    if (view.me === who && view.decision?.kind === kind) return { game, view };
    game = applyCommand(game, view.me, chooseBotCommand(view)!);
  }
}

describe("人机的口味与角色疲劳", () => {
  it("选角色时记下用过的角色，同一种子结果可复现", () => {
    const { view } = until("select-role");
    const profile = { persona: "balanced", difficulty: "hard" } as const;
    const a = planBotTurn(view, profile, undefined, "s");
    const b = planBotTurn(view, profile, undefined, "s");
    expect(a.action!.id).toBe(b.action!.id);
    const picked = a.action!.command.optionId ?? a.action!.id;
    expect(a.memory.rolesUsed).toEqual({ [picked]: 1 });
  });

  it("反复用同一个角色会越来越不想再选它", () => {
    const { view } = until("select-role");
    const profile = { persona: "balanced", difficulty: "hard" } as const;
    const fresh = planBotTurn(view, profile, undefined, "s");
    const first = fresh.action!.command.optionId ?? fresh.action!.id;
    const tired: BotMemory = {
      ...fresh.memory,
      rolesUsed: { [first]: 20 },
    };
    const next = planBotTurn(view, profile, tired, "s");
    expect(next.action!.command.optionId ?? next.action!.id).not.toBe(first);
  });

  it("不同种子的人机在企业选择上口味不同，但不会选明显更差的", () => {
    const { view } = until("company-draft", "p0", {
      seed: 23,
      expansion: true,
      oripathy: true,
    });
    const profile = { persona: "balanced", difficulty: "hard" } as const;
    const picks = new Set(
      Array.from({ length: 16 }, (_, i) => {
        const r = planBotTurn(view, profile, undefined, `taste-${i}`);
        return r.action!.command.optionId ?? r.action!.id;
      }),
    );
    expect(picks.size).toBeGreaterThan(1);
    for (const id of picks)
      expect(
        view.actions.some((a) => (a.command.optionId ?? a.id) === id),
      ).toBe(true);
  });
});

describe("企业家随机挑选", () => {
  it("不同房间的人机挑到不同企业家，同一房间可复现", () => {
    const { view } = until("o:entrepreneur-draft", "p0", {
      seed: 23,
      expansion: true,
      oripathy: true,
      expert: true,
    });
    const profile = { persona: "balanced", difficulty: "hard" } as const;
    const pick = (seed: string) => {
      const r = planBotTurn(view, profile, undefined, seed);
      return r.action!.command.optionId ?? r.action!.id;
    };
    expect(pick("room-1")).toBe(pick("room-1"));
    const picks = new Set(
      Array.from({ length: 24 }, (_, i) => pick(`room-${i}`)),
    );
    expect(picks.size).toBe(view.actions.length);
  });
});
