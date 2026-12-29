import { describe, it, expect } from "vitest";
import { createGame, projectView } from "../packages/rules/src/engine.ts";
import {
  assessRequest,
  rememberRequest,
  remainingRequests,
} from "../packages/rules/src/bot-requests.ts";
import { planBotTurn } from "../packages/rules/src/bot.ts";
import { startMemory } from "../packages/rules/src/bot-personas.ts";
import type { LegalAction } from "../packages/rules/src/types.ts";
import { seats } from "./fixtures/table-rules.ts";

function request(ours: number, theirs: number) {
  const s = createGame(seats(2), {
    seed: 18,
    expansion: true,
    oripathy: true,
    expert: true,
    fanCards: ["entrepreneur-ivan"],
  });
  Object.assign(s, {
    phase: "actions",
    round: 5,
    lap: 1,
    active: 1,
    first: 0,
    queue: [],
    parallel: null,
  });
  s.players[0].oripathy!.entrepreneur = "fan-ivan";
  s.players[1].oripathy!.entrepreneur = "pioneer";
  s.decision = {
    playerId: "a",
    kind: "fan-permission",
    title: "请求",
    options: [
      {
        id: "yes",
        label: "允许",
        steps: [
          { kind: "gain", actor: "a", data: { reward: { score: ours } } },
          { kind: "gain", actor: "b", data: { reward: { score: theirs } } },
        ],
      },
      { id: "no", label: "拒绝", steps: [] },
    ],
  };
  return s;
}

describe("对手请求额外行动", () => {
  it.each(["normal", "hard"] as const)(
    "%s 比较实际分差而非固定同意或拒绝",
    (difficulty) => {
      for (const [ours, theirs, answer] of [
        [1, 3, "no"],
        [3, 1, "yes"],
      ] as const) {
        const s = request(ours, theirs),
          original = structuredClone(s);
        expect(
          planBotTurn(
            projectView(s, "a"),
            { difficulty, persona: "balanced" },
            undefined,
            "q",
            s,
          ).action?.id,
        ).toBe(answer);
        expect(s).toEqual(original);
      }
    },
  );
  it("涉及私密决定或有待结算事件时不强制改选", () => {
    const s = request(1, 3);
    s.decision!.private = true;
    expect(assessRequest(s, projectView(s, "a"), () => null)).toBeUndefined();
    s.decision!.private = false;
    s.queue.push({ kind: "gain", actor: "a", data: { reward: { score: 2 } } });
    expect(assessRequest(s, projectView(s, "a"), () => null)).toBeUndefined();
  });
  it("同一圈不重复向同一人申请，下一圈恢复", () => {
    const s = request(1, 3);
    s.decision = null;
    const v = projectView(s, "b");
    const m = startMemory(
      v,
      { difficulty: "hard", persona: "balanced" },
      "guest",
    );
    const guest: LegalAction = {
      id: "expert:guest:0",
      group: "quick",
      label: "申请",
      command: { type: "ability", action: "guest:0" },
    };
    v.actions = [
      guest,
      { id: "end", group: "main", label: "结束", command: { type: "end" } },
    ];
    rememberRequest(v, m, guest);
    expect(remainingRequests(v, m).actions.map((x) => x.id)).toEqual(["end"]);
    expect(remainingRequests({ ...v, lap: 2 }, m).actions).toHaveLength(2);
    expect(v.actions).toHaveLength(2);
  });
});
