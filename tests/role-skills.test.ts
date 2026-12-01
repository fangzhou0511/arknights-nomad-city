import { describe, expect, it } from "vitest";
import {
  roleActivationsForTransition,
  ROLE_SKILL_NAMES,
} from "../apps/web/src/role-skills.ts";
import { ROLES } from "../packages/rules/src/data.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { createPractice, practiceView } from "../apps/web/src/practice.ts";

describe("公开技能横幅", () => {
  it("本体、企业、感染者与流形的技能名均有牌面对照", () => {
    expect(Object.keys(ROLE_SKILL_NAMES).sort()).toEqual(
      ROLES.map((role) => role.id).sort(),
    );
    expect(ROLE_SKILL_NAMES.liskarm).toEqual(["安保协议", "控制阵地"]);
    expect(ROLE_SKILL_NAMES["o-amiya"]).toEqual(["调用凭证", "合作协议"]);
  });
  it("正式盖牌只提供私有信息，双方均不产生公开展示", () => {
    let game = createGame(
      [
        { id: "a", name: "甲" },
        { id: "b", name: "乙" },
      ],
      { seed: 37 },
    );
    while (game.phase !== "select")
      game = applyCommand(game, game.decision!.playerId, {
        type: "choose",
        optionId: game.decision!.options[0].id,
      });
    const before = game.players.map((p) => projectView(game, p.id));
    const actor = game.decision!.playerId;
    game = applyCommand(game, actor, {
      type: "choose",
      optionId: game.decision!.options[0].id,
    });
    for (let i = 0; i < game.players.length; i++)
      expect(
        roleActivationsForTransition(
          before[i],
          projectView(game, game.players[i].id),
        ),
      ).toEqual([]);
  });
  it("雷蛇正式发动后，两位玩家展示相同技能，状态重发不重复", () => {
    let game = createGame(
      [
        { id: "a", name: "甲" },
        { id: "b", name: "乙" },
      ],
      { seed: 37 },
    );
    while (game.phase !== "actions")
      game = applyCommand(game, game.decision!.playerId, {
        type: "choose",
        optionId: game.decision!.options[0].id,
      });
    const actor = game.players[game.active];
    actor.selected = "liskarm";
    const before = game.players.map((p) => projectView(game, p.id));
    game = applyCommand(game, actor.id, {
      type: "role",
      mode: "strategy-tactic",
    });
    const next = game.players.map((p) => projectView(game, p.id));
    const first = roleActivationsForTransition(before[0], next[0]);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      actor: actor.id,
      roleId: "liskarm",
      kinds: ["strategy", "tactic"],
    });
    expect(roleActivationsForTransition(before[1], next[1])).toEqual(first);
    expect(
      roleActivationsForTransition(next[0], structuredClone(next[0])),
    ).toEqual([]);
  });
  it("赫拉格重新盖牌、刻俄柏转移、流形使用不依赖当前盖牌身份", () => {
    const before = practiceView(createPractice(0));
    const next = structuredClone(before);
    next.revision++;
    next.players[0].selected = null;
    for (const [role, mode] of [
      ["赫拉格", "计谋"],
      ["刻俄柏", "计谋后策略"],
      ["流形乙", "策略"],
    ])
      next.log.push({
        seq: (next.log.at(-1)?.seq ?? 0) + 1,
        actor: next.players[0].id,
        round: next.round,
        text: `使用 ${role} · ${mode}`,
      });
    expect(
      roleActivationsForTransition(before, next).map((e) => [
        e.roleId,
        e.kinds,
      ]),
    ).toEqual([
      ["o-hellagur", ["tactic"]],
      ["o-ceobe", ["tactic", "strategy"]],
      ["o-flow-b", ["strategy"]],
    ]);
    expect(
      roleActivationsForTransition({ ...before, me: "another-seat" }, next),
    ).toEqual([]);
    expect(roleActivationsForTransition(next, before)).toEqual([]);
  });
});
