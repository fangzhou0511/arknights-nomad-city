import { fanModule } from "../fan/index.ts";
import type { FanContext } from "../fan/types.ts";
import type { GameState, Step } from "../types.ts";
import type { ModuleDef } from "./compile.ts";
import type { Field } from "./blocks.ts";
import { PackError, type Scope } from "./formula.ts";
import { safeKey } from "./variable-data.ts";
import { bindInputs, checkInputs, type Input, type Say } from "./inputs.ts";
import { describeChange, tracing } from "./trace.ts";

export type SignalDef = { name: string; args?: Input[]; private?: boolean };
export type TriggerDef = {
  event: string;
  part: string;
  phase: "before" | "after";
  when?: Field;
  priority?: number;
  limit?: number;
  effect?: "run" | "cancel" | "replace";
  reason?: string;
};
export function declarations(cards: ModuleDef[], say: Say) {
  const table = new Map<string, { card: ModuleDef; signal: SignalDef }>();
  for (const [i, card] of cards.entries()) {
    const rows = card?.signals;
    if (rows === undefined) continue;
    const base = "cards." + i + ".signals";
    if (!Array.isArray(rows) || rows.length > 16) {
      say(base, "最多定义 16 个事件");
      continue;
    }
    for (const [j, d] of rows.entries()) {
      const at = base + "." + j;
      if (
        !d ||
        !safeKey(d.name) ||
        table.has(d.name) ||
        Object.keys(d).some((k) => !["name", "private", "args"].includes(k)) ||
        (d.private !== undefined && typeof d.private !== "boolean")
      ) {
        say(at, "事件名需全包唯一，请核对名称和可见性");
        continue;
      }
      checkInputs(d.args, at + ".args", say);
      table.set(d.name, { card, signal: d });
    }
  }
  return table;
}
export function checkTriggers(
  def: ModuleDef,
  base: string,
  table: ReturnType<typeof declarations>,
  field: (v: unknown, at: string) => void,
  say: Say,
) {
  const rows = def.triggers;
  const accessible = (name: string) => {
    const d = table.get(name);
    return !!d && (!d.signal.private || d.card === def);
  };
  if (
    Array.isArray(def.listen) &&
    def.listen.some((n) => table.has(n) && !accessible(n))
  )
    say(base + ".listen", "不能跨卡订阅私有事件");
  if (rows === undefined) return;
  if (!Array.isArray(rows) || rows.length > 24)
    return say(base + ".triggers", "最多 24 个事件响应");
  for (const [i, t] of rows.entries()) {
    const at = base + ".triggers." + i;
    if (
      !t ||
      typeof t !== "object" ||
      !accessible(t.event) ||
      Object.keys(t).some(
        (k) =>
          ![
            "event",
            "part",
            "phase",
            "when",
            "priority",
            "limit",
            "effect",
            "reason",
          ].includes(k),
      )
    ) {
      say(at, "请选择本包已定义且可访问的事件");
      continue;
    }
    if (typeof t.part !== "string" || !Object.hasOwn(def.parts ?? {}, t.part))
      say(at + ".part", "请选择本卡的处理段落");
    if (
      !["before", "after"].includes(t.phase) ||
      !["run", "cancel", "replace"].includes(t.effect ?? "run") ||
      (t.phase === "after" && (t.effect ?? "run") !== "run")
    )
      say(at + ".effect", "只有事件发生前可以取消或替代");
    if (
      t.priority !== undefined &&
      (!Number.isSafeInteger(t.priority) || Math.abs(t.priority) > 99)
    )
      say(at + ".priority", "优先级限 -99～99");
    if (
      t.limit !== undefined &&
      (!Number.isSafeInteger(t.limit) || t.limit < 1 || t.limit > 99)
    )
      say(at + ".limit", "每人每回合限 1～99 次");
    if (
      t.reason !== undefined &&
      (typeof t.reason !== "string" || t.reason.length > 80)
    )
      say(at + ".reason", "原因最多 80 字");
    if (t.when !== undefined) field(t.when, at + ".when");
  }
}

type Target = {
  module: string;
  index: number;
  stage: number;
  priority: number;
};
type Dispatch = { plan: Target[]; vars: Scope; private: boolean };
function forward(d: Dispatch, actor: string): Step[] {
  if (!d.plan.length) return [];
  return [
    { kind: "fan:" + d.plan[0].module + ":signal-next", actor, data: { ...d } },
  ];
}
const sentinel = (step: Step) =>
  step.kind.startsWith("fan:") && step.kind.endsWith(":signal-over");
export function signalSteps(
  s: GameState,
  module: string,
  actor: string,
  name: string,
  payload: unknown,
  argument = 0,
): Step[] {
  const prefix = /^mod-[a-f0-9]{16}-/.exec(module)?.[0];
  const links = (s.modLinks ?? []).filter(
    (l) => prefix && l.id.startsWith(prefix),
  );
  const owner = links.find((l) =>
    fanModule(l.id)?.signals?.some((v) => v.name === name),
  );
  const spec =
    owner && fanModule(owner.id)?.signals?.find((v) => v.name === name);
  const chain = s.queue.filter(sentinel);
  if (!spec) {
    if (payload !== undefined) throw new PackError("没有启用此事件的参数定义");
    if (chain.length) throw new PackError("嵌套派发请先定义事件");
    const old = links.filter((l) => l.listen.includes(name));
    if (tracing())
      describeChange("事件「" + name + "」 · " + old.length + " 个接收段落");
    return old.length
      ? [
          ...old.map((l) => ({
            kind: "fan:" + l.id + ":run",
            actor,
            data: {
              f: [{ p: "parts." + name, i: 0 }],
              v: { param: argument },
              responding: true,
            },
          })),
          { kind: "fan:" + module + ":signal-over", actor },
        ]
      : [];
  }
  if (spec.private && owner?.id !== module)
    throw new PackError("私有事件只能由定义卡派发");
  const eventData = bindInputs(spec.args, payload, s);
  const plan: Target[] = [];
  for (const link of links) {
    if (spec.private && link.id !== module) continue;
    if (link.listen.includes(name))
      plan.push({ module: link.id, index: -1, stage: 1, priority: 0 });
    fanModule(link.id)?.triggers?.forEach((v, index) => {
      if (v.event === name)
        plan.push({
          module: link.id,
          index,
          stage: v.phase === "before" ? 0 : 2,
          priority: v.priority ?? 0,
        });
    });
  }
  plan.sort((a, b) => a.stage - b.stage || b.priority - a.priority);
  if (tracing())
    describeChange(
      "事件「" +
        name +
        "」 · " +
        module +
        " · " +
        (spec.private ? "仅本卡" : JSON.stringify(eventData).slice(0, 160)) +
        " · " +
        plan.length +
        " 项",
    );
  if (!plan.length) return [];
  const marker: Step = {
    kind: "fan:" + module + ":signal-over",
    actor,
    data: { left: 64 },
  };
  const root = chain.at(-1) ?? marker;
  const left = Number(root.data?.left ?? 64) - plan.length;
  if (chain.length >= 4 || left < 0)
    throw new PackError("事件响应超过 4 层或 64 项，已停止派发");
  root.data = { ...root.data, left };
  const vars = {
    param: argument,
    eventData,
    eventSource: module,
    eventName: name,
    eventActor: actor,
  };
  return [...forward({ plan, vars, private: !!spec.private }, actor), marker];
}
/** Conditions run in the receiver's scope after earlier effects have settled.
 * Unprocessed targets and the root budget survive engine decisions and saves. */
export function receiveSignal(
  ctx: FanContext,
  def: ModuleDef,
  yes: (f: Field, vars: Scope) => boolean,
) {
  const { plan, vars, private: hidden } = ctx.data as Dispatch;
  const [target, ...rest] = plan;
  const t = target.index < 0 ? undefined : def.triggers?.[target.index];
  const next = (left = rest) =>
    forward({ plan: left, vars, private: hidden }, ctx.id);
  const { api, state, id, player } = ctx;
  let accept = true;
  try {
    if (t?.when !== undefined && t.when !== "") accept = yes(t.when, vars);
  } catch (e) {
    accept = false;
    api.log(state, id, "事件条件计算失败，跳过「" + vars.eventName + "」", [
      id,
    ]);
  }
  if (!accept || (target.index >= 0 && !t)) return api.prepend(state, next());
  if (t?.limit) {
    const uses: NonNullable<typeof player.scriptUses> = (player.scriptUses ??=
      {});
    const counts: Record<string, number> = (uses.round ??= {});
    const key = "trigger:" + target.module + ":" + target.index;
    if ((counts[key] ?? 0) >= t.limit) return api.prepend(state, next());
    counts[key] = (counts[key] ?? 0) + 1;
  }
  const op = t?.effect ?? "run";
  const log =
    "事件「" +
    vars.eventName +
    "」 · " +
    vars.eventSource +
    " → " +
    def.name +
    " · " +
    (t?.part ?? vars.eventName);
  api.log(
    state,
    id,
    log +
      (op === "run"
        ? ""
        : (op === "cancel" ? " · 取消" : " · 替代") +
          (t?.reason ? " · " + t.reason : "")),
    hidden ? [id] : undefined,
  );
  const more =
    op === "cancel"
      ? []
      : op === "replace"
        ? rest.filter((v) => v.stage === 2)
        : rest;
  api.prepend(state, [
    ctx.step("run", {
      f: [{ p: "parts." + (t?.part ?? vars.eventName), i: 0 }],
      v: { ...vars, eventEffect: op },
      responding: true,
    }),
    ...next(more),
  ]);
}
