import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { rankBotActions } from "../packages/rules/src/bot.ts";
import { adjustHold } from "../packages/rules/src/bot-hold-region.ts";
import { exposedControl } from "../packages/rules/src/bot-region-durability.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function opening(fan = false) {
  const s = createGame(seats(2), {
    seed: 22,
    ...(fan
      ? { oripathy: true, expert: true, fanCards: ["entrepreneur-ivan"] }
      : {}),
  });
  Object.assign(s, {
    phase: "actions",
    round: 1,
    lap: 1,
    first: 0,
    active: 0,
    mainRemaining: 1,
    mainDone: false,
    queue: [],
    parallel: null,
    decision: null,
  });
  const [a, b] = s.players;
  if (fan) {
    a.oripathy!.entrepreneur = "fan-ivan";
    b.oripathy!.entrepreneur = "martin";
  }
  a.city = null;
  b.city = null;
  for (const d of Object.values(s.sites)) d.slots = [];
  s.sites["F-1"].slots = ["a"];
  s.sites["F-2"].slots = [null];
  s.sites["E-1"].slots = [null];
  s.sites["E-2"].slots = [null];
  return s;
}
const deploy = (s: GameState) =>
  projectView(applyCommand(s, "a", { type: "main", action: "deploy" }), "a");
function deltas(v: PlayerView, priced = false) {
  const before = structuredClone(v);
  const values = v.actions.map(() => 0);
  adjustHold(v, values, 7, priced);
  expect(v).toEqual(before);
  return Object.fromEntries(v.actions.map((a, i) => [a.id, values[i]]));
}
function exposed(s: GameState) {
  const before = structuredClone(s);
  const result = exposedControl(s, "a");
  expect(exposedControl(projectView(s, "a"), "a")).toBe(result);
  expect(s).toEqual(before);
  return result;
}
describe("跨回合保住区块", () => {
  it.each([false, true])(
    "同区补强与封死新开的区块按空位切换，同人 %s",
    (fan) => {
      for (const difficulty of ["normal", "hard"] as const) {
        const s = opening(fan);
        const pick = () =>
          rankBotActions(deploy(s), {
            difficulty,
            persona: "balanced",
            insight: true,
          })[0].action.id;
        expect(exposed(s)).toBe(4);
        expect(pick()).toBe("F-2:0");
        s.sites["E-2"].slots = [];
        expect(pick()).toBe("E-1:0");
      }
    },
  );
  it("城市、安保与空库存会使对方无法用一次普通部署追平", () => {
    const s = opening(true);
    s.sites["F-2"].slots = [];
    s.sites["F-01"].slots = [null];
    s.sites["F-01"].resource = "rock";
    s.players[0].city = "F-01";
    s.sites["F-1"].slots = ["a", "b", "b"];
    expect(exposed(s)).toBe(0);
    s.sites["F-2"].slots = [null];
    expect(exposed(s)).toBe(4);
    s.oripathy!.security.push("F-2:0");
    expect(exposed(s)).toBe(0);
    s.oripathy!.security = [];
    s.players[1].tokenLimit -= projectView(s, "b").players[1].availableMarkers;
    expect(exposed(s)).toBe(0);
    expect(Object.values(deltas(deploy(s))).every((n) => n === 0)).toBe(true);
  });
  it("最后一个行动后按下轮先手顺序估价，临时封锁不视为永久封区", () => {
    const s = opening(true);
    s.lap = 2;
    s.first = 1;
    const price = () => deltas(deploy(s))["F-2:0"];
    const ours = price();
    expect(ours).toBeGreaterThan(0);
    s.firstOverride = 1;
    expect(price()).toBeGreaterThan(ours);
    s.oripathy!.lock = { region: "F", owner: "a", turn: 1 };
    expect(exposed(s)).toBe(4);
  });
  it("自身收尾强制归还，保留同分但已无空位的区", () => {
    const s = opening();
    s.sites["E-1"].slots = ["a"];
    s.sites["E-2"].slots = [];
    s.phase = "cleanup";
    s.active = 1;
    s.decision = {
      kind: "optional",
      title: "",
      playerId: "a",
      options: [
        {
          id: "go",
          label: "",
          steps: [
            { kind: "remove", actor: "a", data: { who: "self", count: 1 } },
          ],
        },
      ],
    };
    const t = applyCommand(s, "a", { type: "choose", optionId: "go" });
    const v = projectView(t, "a");
    const delta = deltas(v);
    expect(delta["F-1:0"]).toBeGreaterThan(delta["E-1:0"]);
    const after = applyCommand(t, "a", { type: "choose", optionId: "F-1:0" });
    expect(exposed(after)).toBe(0);
  });
  it("已有区控预测和终局不再加入跨轮估价", () => {
    const s = opening();
    expect(Object.values(deltas(deploy(s), true))).toEqual([0, 0, 0]);
    s.round = 8;
    expect(exposed(s)).toBe(0);
    expect(Object.values(deltas(deploy(s)))).toEqual([0, 0, 0]);
  });
});
