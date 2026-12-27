import { describe, expect, it } from "vitest";
import { effectRollout } from "../packages/rules/src/bot-effect-rollout.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function table() {
  const s = createGame(seats(2), { seed: 2 });
  Object.assign(s, {
    phase: "actions",
    round: 5,
    lap: 1,
    first: 0,
    active: 0,
    mainRemaining: 1,
    mainDone: false,
    queue: [],
    parallel: null,
    decision: null,
  });
  const p = s.players[0];
  p.hand = [];
  p.selected = "tinman";
  p.discard = ["texas", "elysium", "liskarm", "cannott"];
  p.wallet.cash = 7;
  s.sites["F-1"].slots[0] = "a";
  return s;
}

// Take cash on the first recall. Each subsequent move asks for its
// origin and destination. Only the second ordering below can pay 12.
function choose(v: PlayerView) {
  if (v.decision?.kind === "recall") {
    const choice = v.players[0].wallet.cash === 7 ? "cash" : "shift";
    return v.actions.find((a) => a.id === choice)!;
  }
  return v.actions.find((a) => a.id !== "skip")!;
}

function preview(
  s: GameState,
  mode: string,
  extended: boolean,
  stopAt?: number,
) {
  const v = projectView(s, "a");
  const role = v.actions.find((a) => a.command.mode === mode)!;
  const menus: string[] = [];
  let result: GameState | undefined;
  const gain = effectRollout(
    s,
    v,
    role,
    (current) => {
      menus.push(current.decision!.kind);
      return menus.length === stopAt ? null : choose(current);
    },
    (_, after, net) => {
      result = after;
      return net;
    },
    false,
    extended,
  );
  return { menus, result: result as GameState | undefined, gain };
}

describe("双面连续发动的试走深度", () => {
  it.each([
    ["strategy-tactic", 12, 0],
    ["tactic-strategy", 0, 1],
  ] as const)("锡人 %s 的 13 条命令与完整真实结算相同", (mode, cash, prime) => {
    const s = table();
    const original = structuredClone(s);
    let actual = applyCommand(s, "a", { type: "role", mode });
    const menus: string[] = [];
    while (actual.decision && menus.length < 20) {
      expect(actual.decision.private).toBeFalsy();
      expect(actual.decision.playerId).toBe("a");
      menus.push(actual.decision.kind);
      actual = applyCommand(
        actual,
        "a",
        choose(projectView(actual, "a")).command,
      );
    }
    expect(actual.decision).toBeNull();
    expect(menus).toHaveLength(12);
    expect(actual.players[0].wallet).toMatchObject({ score: 1, cash, prime });
    const short = preview(s, mode, false);
    expect(short.menus).toHaveLength(6);
    expect(short.gain).toBeUndefined();
    expect(short.result).toBeUndefined();
    const long = preview(s, mode, true);
    expect(long.menus).toEqual(menus);
    expect(long.gain).toBeTypeOf("number");
    expect(long.result?.players[0].wallet).toEqual(actual.players[0].wallet);
    expect(long.result?.players[0].hand).toEqual(actual.players[0].hand);
    expect(long.result?.sites).toEqual(actual.sites);
    expect(s).toEqual(original);
  });
  it("即使请求更大预算，单面计谋仍只允许 7 条命令", () => {
    const s = table();
    const single = preview(s, "tactic", true);
    expect(single).toEqual(preview(s, "tactic", false));
    expect(single.menus).toHaveLength(6);
    expect(single.result).toBeUndefined();
    expect(single.gain).toBeUndefined();
  });
  it("深层选择无法完成时不保留前半段收益", () => {
    const missing = preview(table(), "tactic-strategy", true, 9);
    expect(missing.menus).toHaveLength(9);
    expect(missing.gain).toBeUndefined();
    expect(missing.result).toBeUndefined();
  });
});
