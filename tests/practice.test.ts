import { EVENTS } from "../packages/rules/src/data.ts";
import { eventMotive, eventSummary } from "../apps/web/src/event-stories.ts";
import { describe, expect, it } from "vitest";
import { applyCommand, projectView } from "../packages/rules/src/engine.ts";
import { voyageGuide, voyageResult } from "../apps/web/src/voyage-guide.ts";
import {
  chooseBotAction,
  chooseBotCommand,
} from "../packages/rules/src/bot.ts";
import {
  applyPractice,
  COACH,
  createPractice,
  createVoyage,
  LEARNER,
  lessonComplete,
  PRACTICE_LESSONS,
  practiceView,
  restorePractice,
} from "../apps/web/src/practice.ts";

describe("实操教程使用正式规则与独立场景", () => {
  it.each(
    PRACTICE_LESSONS.map((item, lesson) => ({ title: item.title, lesson })),
  )("$title：完成实际操作，逐步结算与正式规则一致", ({ lesson }) => {
    let snapshot = createPractice(lesson);
    const opening = snapshot.game.players[0].wallet;
    for (let step = 0; !lessonComplete(snapshot); step++) {
      expect(step, snapshot.game.decision?.title).toBeLessThan(80);
      const human = practiceView(snapshot);
      const actor = human.actions.length ? LEARNER : COACH;
      const view =
        actor === LEARNER ? human : projectView(snapshot.game, COACH);
      const action = chooseBotAction(view)!;
      expect(action).toBeDefined();
      const expected = applyCommand(snapshot.game, actor, action.command);
      snapshot = applyPractice(snapshot, actor, action.command);
      expect(snapshot.game).toEqual(expected);
      snapshot = restorePractice(JSON.stringify(snapshot))!;
      expect(snapshot).not.toBeNull();
    }
    expect(snapshot.completed).toContain(lesson);
    expect(practiceView(snapshot).actions).toEqual([]);
    expect(practiceView(snapshot).decision).toBeNull();
    if (lesson === 2)
      expect(snapshot.game.players[0].wallet.ore).toBe(opening.ore - 3);
    if (lesson === 4)
      expect(
        Object.keys(snapshot.game.players[0].built).length,
      ).toBeGreaterThan(1);
    if (lesson === 6)
      expect(snapshot.game.players[0].wallet.rock).toBeGreaterThan(
        opening.rock,
      );
  });
  it("课程目标以外的指令被拒绝，序列化恢复不混入真实席位", () => {
    const snapshot = createPractice(1);
    expect(() =>
      applyPractice(snapshot, LEARNER, { type: "role", mode: "strategy" }),
    ).toThrow("本课提示");
    expect(snapshot.game.mainDone).toBe(false);
    expect(restorePractice("not json")).toBeNull();
    const invalid = structuredClone(snapshot);
    invalid.game.players[0].id = "real-player";
    expect(restorePractice(JSON.stringify(invalid))).toBeNull();
  });
});
describe("从第一次落城到终局的实战带练", () => {
  it("真实规则连续进行八回合，中途读档与末局分解和正式结算一致", () => {
    let s = createVoyage();
    const rounds = new Set<number>(),
      steps = new Set<string>();
    for (let i = 0; !lessonComplete(s); i++) {
      expect(i).toBeLessThan(650);
      const player = practiceView(s);
      const view = player.actions.length ? player : projectView(s.game, COACH);
      if (player.actions.length) {
        rounds.add(player.round);
        const kind = player.decision?.kind ?? "actions";
        const tip = voyageGuide(player);
        expect(tip.why.length).toBeGreaterThan(8);
        expect(tip.next).toBeTruthy();
        if (!steps.has(kind)) {
          const restored = restorePractice(JSON.stringify(s))!;
          expect(restored.voyage).toBe(true);
          expect(practiceView(restored).actions).toEqual(player.actions);
          s = restored;
          steps.add(kind);
        }
      }
      const cmd = chooseBotCommand(view)!;
      expect(cmd, view.decision?.title).toBeTruthy();
      s = applyPractice(s, view.me, cmd);
    }
    expect([...rounds]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...steps]).toEqual(
      expect.arrayContaining([
        "initial-node",
        "event",
        "select-role",
        "actions",
        "harvest",
      ]),
    );
    expect(s.completed).toEqual([]);
    const done = restorePractice(JSON.stringify(s))!;
    const game = practiceView(done);
    expect(game.phase).toBe("finished");
    expect(voyageGuide(game).title).toContain("复盘");
    const { parts, scores, rival } = voyageResult(game);
    expect(parts.reduce((n, row) => n + row.value, 0)).toBe(scores.total);
    expect(parts.reduce((n, row) => n + row.other, 0)).toBe(rival.total);
  }, 30000);
  it("保留原有专项课的存档与约束，拒绝损坏的模式标记", () => {
    const old = createPractice(3, [0, 1, 2]);
    expect(restorePractice(JSON.stringify(old))?.lesson).toBe(3);
    expect(
      restorePractice(JSON.stringify({ ...old, voyage: true })),
    ).toBeNull();
    expect(
      restorePractice(JSON.stringify({ ...createVoyage(), voyage: "false" })),
    ).toBeNull();
  });
});
it("每种原版事件都有情境说明，遭遇选项按效果匹配", () => {
  for (const event of EVENTS) {
    expect(eventSummary(event), event.name).toBeTruthy();
    for (const option of event.options)
      expect(eventMotive(event, option.label), event.name).toBeTruthy();
    expect(eventMotive(event, "未登记的选项")).toBeUndefined();
  }
});
