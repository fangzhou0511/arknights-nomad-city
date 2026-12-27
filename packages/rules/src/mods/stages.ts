/** Custom phases reuse the fan queue, including private, resumable simultaneous
 * decisions. No pending choices live in the compiler or public stage summary. */
import { clearPhaseVariables } from "../fan/index.ts";
import type { FanContext, FanModule } from "../fan/types.ts";
import type { GameState, Step } from "../types.ts";
import { blank, type Field } from "./blocks.ts";
import { stageCommandOptions, useStageCommand } from "./commands.ts";
import type { PhaseDef } from "./compile.ts";
import type { Scope } from "./formula.ts";

export const PHASE_LAPS = 9;
export const PHASE_CHOICES = 12;
export const hasStage = (p: PhaseDef) =>
  !!(
    p.do?.length ||
    p.enter ||
    p.exit ||
    (p.how !== "once" && (p.choices?.length || p.commands))
  );

const brief = (s: string) => (s.length > 60 ? s.slice(0, 59) + "…" : s);
const laps = (p: PhaseDef) => Math.min(PHASE_LAPS, Math.max(1, p.laps ?? 1));
type Answer = {
  id: string;
  label: string;
  value: string;
  workshopOrder?: import("../types.ts").WorkshopOrder;
};

export function stageSteps(
  phases: PhaseDef[],
  seats: (s: GameState) => string[],
  yes: (field: Field | undefined, ctx: FanContext, vars?: Scope) => boolean,
  start: (ctx: FanContext, path: string, self?: string, vars?: Scope) => Step[],
): NonNullable<FanModule["steps"]> {
  const run = (ctx: FanContext, name: string, path: string) => {
    const steps = start(ctx, path, undefined, {
      lap: ctx.state.stage?.lap ?? 1,
    });
    if (!steps.length) return [];
    ctx.state.cause = { actor: ctx.id, text: name };
    return [...steps, ctx.step("moment-over")];
  };
  function menu(ctx: FanContext, p: PhaseDef) {
    const { state, id } = ctx;
    const vars = { lap: state.stage!.lap };
    const answers: Answer[] = [];
    if (!yes(p.join, ctx, vars)) return answers;
    if (p.do?.some((b) => !b.off))
      answers.push({ id: "go", label: "行动 · " + brief(p.text), value: "go" });
    p.choices?.forEach((choice, j) => {
      if (yes(choice.when, ctx, vars))
        answers.push({
          id: "part-" + j,
          label: choice.label,
          value: "part-" + j,
        });
    });
    if (p.commands) {
      for (const a of stageCommandOptions(state, id)) {
        if (!a.command.action) continue;
        answers.push({
          id: "act-" + answers.length,
          label: a.label,
          value: "act:" + a.command.action,
          workshopOrder: a.workshopOrder,
        });
      }
    }
    if (p.pass && answers.length)
      answers.push({
        id: "pass",
        label: "停手 · 本阶段不再行动",
        value: "pass",
      });
    return answers;
  }
  const title = (p: PhaseDef, lap: number) =>
    p.name +
    (p.how === "together" ? " · 同时选择" : " · 轮到你") +
    (laps(p) > 1 ? "（第 " + lap + " / " + laps(p) + " 轮）" : "");
  const next = (ctx: FanContext, i: number, pick: string): Step =>
    pick === "pass"
      ? ctx.step("stage-pass")
      : ctx.step("stage-do", { i, pick });

  return {
    stage(ctx) {
      const { state, api } = ctx;
      const i = Number(ctx.data.i),
        p = phases[i];
      if (!p || !hasStage(p) || !yes(p.when, ctx)) return;
      clearPhaseVariables(state);
      const { name, note } = p;
      state.stage = { name, ...(note ? { note } : {}), lap: 1, passed: [] };
      api.log(state, null, "进入「" + name + "」" + (note ? "：" + note : ""));
      api.prepend(state, [
        ...(p.enter ? run(ctx, name, "parts." + p.enter) : []),
        ...(p.how === "once"
          ? [ctx.step("stage-turn", { i }), ctx.step("stage-over", { i })]
          : [ctx.step("stage-lap", { i, lap: 1 })]),
      ]);
    },
    "stage-lap"(ctx) {
      const { state, api } = ctx;
      const { i, lap } = ctx.data as { i: number; lap: number };
      const stage = state.stage,
        p = phases[i];
      if (!stage) return;
      const left = seats(state).filter((id) => !stage.passed.includes(id));
      // Evaluate on the lap just completed, after every nested decision resolved.
      if (
        !p ||
        lap > laps(p) ||
        !left.length ||
        (lap > 1 && !blank(p.until) && yes(p.until, ctx, { lap: stage.lap }))
      )
        return api.prepend(state, [ctx.step("stage-over", { i })]);
      stage.lap = lap;
      const more = ctx.step("stage-lap", { i, lap: lap + 1 });
      if (p.how !== "together")
        return api.prepend(state, [
          ...left.map((actor) => ({ ...ctx.step("stage-turn", { i }), actor })),
          more,
        ]);
      const header = title(p, lap);
      const asked = left
        .map((id) => ({
          id,
          title: header,
          answers: menu({ ...ctx, id, player: api.player(state, id) }, p),
        }))
        .filter((v) => v.answers.length);
      if (!asked.length) return api.prepend(state, [more]);
      // Snapshot seat order. Network arrival order cannot affect payment or priority.
      api.prepend(state, [
        api.task("together", ctx.id, {
          asked,
          title: header,
          as: "picks",
          then: ctx.step("stage-reveal", { i, order: asked.map((v) => v.id) }),
        }),
        more,
      ]);
    },
    "stage-reveal"(ctx) {
      const { i, order, v } = ctx.data as {
        i: number;
        order: string[];
        v: { picks: Record<string, string> };
      };
      if (!ctx.state.stage || !v?.picks) return;
      ctx.api.prepend(
        ctx.state,
        order.flatMap((actor) =>
          Object.hasOwn(v.picks, actor)
            ? [{ ...next(ctx, i, v.picks[actor]), actor }]
            : [],
        ),
      );
    },
    "stage-turn"(ctx) {
      const { state, api, id } = ctx;
      const i = Number(ctx.data.i),
        p = phases[i];
      if (!state.stage || !p) return;
      if (p.how === "once") return api.prepend(state, [next(ctx, i, "go")]);
      const answers = menu(ctx, p);
      if (!answers.length) return;
      if (answers.length === 1)
        return api.prepend(state, [next(ctx, i, answers[0].value)]);
      api.decide(
        state,
        id,
        title(p, state.stage.lap),
        answers.map((a) => ({
          ...api.option(a.id, a.label, [next(ctx, i, a.value)]),
          ...(a.workshopOrder ? { workshopOrder: a.workshopOrder } : {}),
        })),
        "stage",
      );
    },
    "stage-do"(ctx) {
      const { state, api, id } = ctx;
      // Older saves queued stage-do without an explicit choice.
      const { i, pick = "go" } = ctx.data as { i: number; pick?: string };
      const p = phases[i],
        stage = state.stage;
      if (!stage || !p || stage.passed.includes(id)) return;
      const vars = { lap: stage.lap };
      if (p.how === "together" && !yes(p.join, ctx, vars)) return;
      if (p.commands && pick.startsWith("act:")) {
        const steps = useStageCommand(state, id, pick.slice(4));
        if (steps) api.prepend(state, steps);
        else if (!state.decision)
          api.log(state, id, "阶段行动已失效，本次未扣费", [id]);
        return;
      }
      let path = "scenario.phases." + i + ".do";
      if (pick !== "go") {
        const choice = /^part-\d+$/.test(pick)
          ? p.choices?.[Number(pick.slice(5))]
          : undefined;
        if (!choice || !yes(choice.when, ctx, vars)) return;
        path = "parts." + choice.part;
      }
      api.prepend(state, run(ctx, p.name, path));
    },
    "stage-pass"({ state, id }) {
      if (state.stage && !state.stage.passed.includes(id))
        state.stage.passed.push(id);
    },
    "stage-over"(ctx) {
      const p = phases[Number(ctx.data.i)];
      if (ctx.state.stage && p?.exit)
        return ctx.api.prepend(ctx.state, [
          ...run(ctx, p.name, "parts." + p.exit),
          ctx.step("stage-cleanup"),
        ]);
      finish(ctx);
    },
    "stage-cleanup": finish,
  };
}
function finish({ state }: FanContext) {
  clearPhaseVariables(state);
  delete state.stage;
}
