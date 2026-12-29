/** Every place of a card an effect can be written in. */
import { MOMENTS, PHASE_TIMES, type ModuleDef } from "./compile.ts";
import { replaceable } from "./originals.ts";
import { EXPERT_EVENTS, PIECE_EVENTS, ROLE_EVENTS } from "./pack.ts";

/** One place an effect can be written in. */
export type Slot = {
  path: string;
  label: string;
  group: string;
  hint?: string;
  /** Only there once the author asks for it. */
  optional?: boolean;
  /** Names the game fills in for this effect. */
  given?: string[];
  /** May be left exactly like the replaced official card. */
  original?: boolean;
};
/** Names the game gives an effect, by what happened. */
export const HAPPENED: Record<string, string[]> = {
  built: ["actor", "facility", "cell"],
  "other-built": ["actor", "facility", "cell"],
  upgraded: ["actor", "company", "level"],
  triggered: ["actor", "company"],
  declared: ["actor", "pattern"],
  removed: ["actor", "count"],
  placed: ["actor", "count"],
  "role-used": ["actor", "role", "mode"],
  dilemma: ["round", "side"],
  harvested: ["reward"],
  cityMoved: ["from", "to"],
  lost: ["slot", "actor", "marker", "how"],
  covered: ["role"],
  gained: ["actor", "reward"],
  paid: ["actor", "reward"],
  explored: ["actor", "place"],
  ownUpgraded: ["actor", "company", "count"],
  ownTriggered: ["actor", "company", "level"],
  ownDeclared: ["actor", "pattern"],
  rivalGained: ["actor", "reward"],
  rivalPaid: ["actor", "reward"],
  rivalBuilt: ["actor", "facility", "cell", "stacked"],
  rivalPlaced: ["actor", "slot"],
  rivalRemoved: ["actor", "owner"],
  rivalExplored: ["actor", "place"],
  rivalHarvested: ["actor", "reward"],
  rivalCityMoved: ["actor", "from", "to"],
  rivalUpgraded: ["actor", "company", "count"],
  rivalTriggered: ["actor", "company", "level"],
  rivalDeclared: ["actor", "pattern"],
  rivalSkill: ["actor", "mode", "role"],
  ownMoved: ["actor", "from", "to", "owner"],
  ownActed: ["actor", "action"],
  ownTurn: ["actor"],
  rivalMoved: ["actor", "from", "to", "owner"],
  rivalCovered: ["actor"],
  rivalActed: ["actor", "action"],
  rivalTurn: ["actor"],
  anyGained: ["actor", "reward"],
  anyPaid: ["actor", "reward"],
  anyBuilt: ["actor", "facility", "cell", "stacked"],
  anyPlaced: ["actor", "slot"],
  anyMoved: ["actor", "from", "to", "owner"],
  anyRemoved: ["actor", "owner"],
  anyExplored: ["actor", "place"],
  anyHarvested: ["actor", "reward"],
  anyCityMoved: ["actor", "from", "to"],
  anyCovered: ["actor"],
  anySkill: ["actor", "mode", "role"],
  anyActed: ["actor", "action"],
  anyTurn: ["actor"],
};
/** Where the entrepreneur's own moments tell something else than a role's. */
const EXPERTS: Record<string, string[]> = {
  built: ["facility", "cell", "stacked"],
  placed: ["actor", "slot"],
  removed: ["owner"],
  skill: ["mode", "role"],
  flip: ["role"],
  copy: ["role", "mode"],
  disable: ["role"],
};
export const expertGiven = (key: string): string[] =>
  EXPERTS[key] ?? HAPPENED[key] ?? [];
export function slotsOf(def: ModuleDef): Slot[] {
  const replaces = !!def.replaces;
  const fixed = def.replaces
    ? (replaceable(def.kind, def.replaces)?.fixed ?? [])
    : [];
  const can = (part: string) => replaces && !fixed.includes(part);
  const out: Slot[] = [];
  def.roles?.forEach((r, i) => {
    const group = def.roles!.length > 1 || def.kind !== "role" ? r.name : "";
    const p = `roles.${i}`;
    out.push(
      {
        path: `${p}.strategy`,
        label: "策略",
        group,
        original: can("strategy"),
      },
      {
        path: `${p}.tactic`,
        label: "计谋",
        group,
        original: can("tactic"),
        hint: "要持续留场，就放一块「这张角色牌留场」。",
      },
      {
        path: `${p}.lasting.cleanup`,
        label: "留场时 · 每次收尾",
        group,
        optional: true,
      },
      ...Object.entries(ROLE_EVENTS).map(([key, label]) => ({
        path: `${p}.lasting.on.${key}`,
        label: `留场时 · ${label}`,
        group,
        optional: true,
        given: HAPPENED[key] ?? ["actor"],
      })),
    );
  });
  // One facility often comes in several colours under the same name.
  const alike = new Set(def.facilities?.map((f) => f.name)).size === 1;
  def.facilities?.forEach((f, i) => {
    const group =
      def.facilities!.length > 1 && alike
        ? { red: "红", yellow: "黄", blue: "蓝", wild: "彩色" }[f.color]
        : def.facilities!.length > 1 || def.kind !== "facility"
          ? f.name
          : "";
    out.push(
      {
        path: `facilities.${i}.entry`,
        label: "入场效果",
        group,
        optional: true,
        given: ["cell"],
        original: can("entry"),
      },
      {
        path: `facilities.${i}.used`,
        label: "用来宣告样式之后",
        group,
        optional: true,
        given: ["cell"],
      },
    );
  });
  def.patterns?.forEach((p, i) => {
    const group =
      def.patterns!.length > 1 || def.kind !== "pattern" ? p.name : "";
    out.push(
      {
        path: `patterns.${i}.special`,
        label: "特殊行动",
        group,
        optional: true,
        given: ["markers"],
        original: can("special"),
        hint: "宣告以后，可以用一次主要行动发动。",
      },
      {
        path: `patterns.${i}.declared`,
        label: "宣告的时候",
        group,
        optional: true,
      },
      {
        path: `patterns.${i}.afterCityMove`,
        label: "移动城市之后",
        group,
        optional: true,
        given: ["markers"],
      },
    );
  });
  if (def.company)
    for (const level of ["1", "2", "3", "4", "5"])
      out.push(
        {
          path: `company.effects.${level}`,
          label: `${level} 级特效`,
          group: "触发这家企业时",
          optional: true,
          original: can(level),
        },
        {
          path: `company.rewards.${level}`,
          label: `升到 ${level} 级的奖励`,
          group: "提升等级时",
          optional: true,
          original: can(level),
        },
      );
  if (def.expert) {
    const e = def.expert;
    for (const [key, label] of Object.entries(EXPERT_EVENTS))
      out.push({
        path: `expert.on.${key}`,
        label,
        group: "时机",
        optional: true,
        given: expertGiven(key),
      });
    e.actions?.forEach((a, i) =>
      out.push({
        path: `expert.actions.${i}.do`,
        label: a.label || a.id,
        group: "专属行动",
        ...(a.who ? { given: ["actor"] } : {}),
      }),
    );
    e.swaps?.forEach((v, i) =>
      out.push(
        ...["", ...(v.also ?? []).map((_, n) => `also.${n}.`)].map((part) => ({
          path: `expert.swaps.${i}.${part}do`,
          label: `${v.name || "付款代替"} · 有人用了以后`,
          group: "改别的规则",
          optional: true,
          given: ["actor", "count", "facility"],
        })),
        {
          path: `expert.swaps.${i}.after`,
          label: `${v.name || "付款代替"} · 建好以后`,
          group: "改别的规则",
          optional: true,
          given: ["actor", "facility", "cell", "stacked"],
        },
      ),
    );
    for (const [key, label] of [
      ["guest", "给对手开放的行动"],
      ["convert", "把特殊行动换成别的"],
      ["onMain", "有人做主要行动时"],
      ["scoreChange", "得分失分换成别的"],
    ] as const)
      if (e[key])
        out.push({ path: `expert.${key}.do`, label, group: "改别的规则" });
  }
  for (const [name, v] of Object.entries(def.pieces ?? {}))
    for (const [key, label] of Object.entries(PIECE_EVENTS))
      out.push({
        path: `pieces.${name}.on.${key}`,
        label,
        group: v.label,
        optional: true,
        given: ["slot", "place", "actor", ...(key === "moved" ? ["from"] : [])],
        hint: "「我」是棋子的主人（不属于任何人的，是放它的玩家）。",
      });
  const { moments, phases, actions, events, awards } = def.scenario ?? {};
  phases?.forEach((v, i) =>
    out.push({
      path: `scenario.phases.${i}.do`,
      label: v.name || "没有名字",
      group: `新阶段 · ${v.note || (PHASE_TIMES[v.at] ?? "")}`,
      given: ["lap"],
      hint:
        v.how === "once"
          ? "只做一次，「我」是起始玩家。大家一起选用「同时选择」积木。"
          : "轮到谁，「我」就是谁。lap 是这个阶段的第几轮。",
    }),
  );
  moments?.forEach((m, i) =>
    out.push({
      path: `scenario.moments.${i}.do`,
      label: m.name || "没有名字",
      group: MOMENTS[m.at] ?? "时机",
      hint: m.once
        ? "只做一次，「我」是起始玩家。"
        : m.at === "turn"
          ? "「我」是刚行动完的玩家。"
          : "从起始玩家开始，每人各做一次。",
    }),
  );
  actions?.forEach((a, i) =>
    out.push({
      path: `scenario.actions.${i}.do`,
      label: a.label || a.id,
      group: "人人可用的行动",
    }),
  );
  events?.cards.forEach((e, i) =>
    e.options.forEach((o, n) =>
      out.push({
        path: `scenario.events.cards.${i}.options.${n}.do`,
        label: o.label || `选项 ${n + 1}`,
        group: `事件 · ${e.name}`,
        optional: true,
        given: ["place"],
        hint: "先支付、再获得，然后执行这里。place 是探索的资源点。",
      }),
    ),
  );
  awards?.cards.forEach((a, i) => {
    const p = `scenario.awards.cards.${i}`;
    out.push(
      {
        path: `${p}.take`,
        label: "拿到的时候",
        group: `授勋 · ${a.name}`,
        optional: true,
      },
      {
        path: `${p}.cleanup`,
        label: "留着时 · 每次收尾",
        group: `授勋 · ${a.name}`,
        optional: true,
      },
      ...(a.use
        ? [
            {
              path: `${p}.use.do`,
              label: `弃掉它 · ${a.use.label}`,
              group: `授勋 · ${a.name}`,
            },
          ]
        : []),
    );
  });
  for (const name of Object.keys(def.parts ?? {})) {
    const given = new Set<string>();
    if (def.components?.[name]) given.add("args");
    if (def.triggers?.some((t) => t.part === name) || def.listen?.includes(name))
      for (const key of ["eventData", "eventSource", "eventName", "eventActor", "eventEffect", "param"])
        given.add(key);
    for (const cmd of def.commands ?? []) {
      if (cmd.part !== name) continue;
      given.add("commandTarget").add("commandHost").add("commandId");
      if (cmd.selector)
        for (const key of [
          "commandTargets",
          "commandOwner",
          "commandOwners",
          "commandSite",
          "commandSites",
          "commandKind",
          "commandCard",
          "commandCards",
          "commandHosts",
          "commandTargetHost",
        ])
          given.add(key);
      if (cmd.entity) given.add("entity");
    }
    if (
      def.entities?.some((d) =>
        [d.onCreate, d.onHit, d.onDestroy, d.onMove, d.onRound].includes(name),
      )
    )
      given
        .add("entity")
        .add("entityOwner")
        .add("entitySite")
        .add("entityAmount");
    out.push({
      path: `parts.${name}`,
      label: name,
      group: "写好的段落",
      ...(given.size ? { given: [...given] } : {}),
    });
  }
  return out;
}
