import { describe, it, expect, vi } from "vitest";
import {
  advance,
  createTable,
  nextBot,
  summary,
  view,
} from "../apps/web/src/android/table.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";

const basic = {
  name: "拓荒家",
  expansion: false,
  oripathy: false,
  expert: false,
  fanCards: [],
  scenario: null,
  targetPlayers: null,
};
describe("安卓单机桌", () => {
  it("未开始时可增减人机，开局后保护席位和存档", () => {
    let table = createTable(basic);
    expect(table.seats).toHaveLength(2);
    expect(() => advance(table, "start")).toThrow();
    table = advance(table, "add-bot", {
      persona: "builder",
      difficulty: "normal",
    });
    expect(table.seats[2].botStyle?.persona).toBe("builder");
    table = advance(table, "remove-bot", { playerId: "owner" });
    expect(table.seats).toHaveLength(3);
    table = advance(table, "remove-bot", { playerId: table.seats[2].id });
    table = advance(advance(table, "ready", { ready: true }), "start");
    expect(() => advance(table, "add-bot")).toThrow();
    table = advance(table, "save-game");
    const saved = structuredClone(table.game);
    const saveId = table.saves[0].info.id;
    table = advance(table, "end-game");
    expect(nextBot(table)).toBeUndefined();
    expect(() => advance(table, "command")).toThrow();
    table = advance(structuredClone(table), "load-save", { saveId });
    expect(table.game).toEqual(saved);
    expect(table.ended).toBeNull();
    expect(view(table).saves?.[0]).not.toHaveProperty("game");
    expect(advance(table, "delete-save", { saveId }).saves).toHaveLength(0);
  });
  it.each([2, 3, 4] as const)(
    "本机 %i 人局在中途重开后可以结算",
    (n) => {
      const rng = vi.spyOn(crypto, "getRandomValues");
      rng.mockImplementation((value) => {
        (value as Uint32Array)[0] = 752 + n;
        return value;
      });
      let table = createTable({
        ...basic,
        targetPlayers: n,
        expansion: n > 2,
        oripathy: n === 4,
        expert: n === 4,
      });
      table = advance(advance(table, "ready", { ready: true }), "start");
      rng.mockRestore();
      let resumed = false;
      for (let i = 0; i < 2000 && table.game?.phase !== "finished"; i++) {
        if (i === 17) {
          table = advance(table, "save-game");
          const snapshot = structuredClone(table);
          table = advance(snapshot, "load-save", {
            saveId: table.saves[0].info.id,
          });
          expect(table.memory).toEqual(snapshot.memory);
          resumed = true;
        }
        if (nextBot(table)) table = advance(table, "bot");
        else {
          const command = chooseBotCommand(view(table).game!);
          if (!command) throw Error("没有可执行的行动");
          table = advance(table, "command", { command });
        }
      }
      expect(resumed).toBe(true);
      expect(summary(table).phase).toBe("finished");
      expect(summary(table).scores).toHaveLength(n);
    },
    90000,
  );
});
