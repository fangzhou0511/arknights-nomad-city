/** Shared hooks for modules in registry.ts. Only selected modules join a game. */
import { deckView, deckLabels } from "../mods/decks.ts";
import { statusLabels } from "../mods/status.ts";
import { variableText } from "../mods/variable-data.ts";
import { readVariable } from "../mods/variables.ts";
import type {
  ExpertDef,
  FacilityDef,
  ModuleDef,
  RoleDef,
} from "../mods/compile.ts";
import { FAN_MODULES } from "./registry.ts";
import type {
  Facility,
  GameState,
  Player,
  PlayerView,
  Reward,
  Role,
  Step,
} from "../types.ts";
import type {
  FanApi,
  FanCompany,
  FanContext,
  FanEvent,
  FanFacility,
  FanModule,
  FanPattern,
  FanRole,
} from "./types.ts";

export { FAN_MODULES };

// Card packs add modules while the game is running, so every table below is
// filled in place by `refresh` and never replaced.
const modules = new Map<string, FanModule>();
const patterns = new Map<string, { module: FanModule; pattern: FanPattern }>();
const facilities = new Map<
  string,
  { module: FanModule; facility: FanFacility }
>();
const roles = new Map<string, { module: FanModule; role: FanRole }>();
const patternOf = (id: string) => patterns.get(id);
const facilityOf = (id: string) => facilities.get(id);

export const FAN_COMPANIES: FanCompany[] = [];
export const fanCompany = (c: string) =>
  c.startsWith("fan-") ? FAN_COMPANIES.find((v) => v.id === c) : undefined;
export const companyLimit = (c: string, round: number) =>
  fanCompany(c)?.limit(round) ?? 5;
export const companyRole = (role: string) =>
  FAN_COMPANIES.find((c) =>
    Object.values(c.decks).some((d) => d.roles.some((v) => v.card.id === role)),
  );
export function companyEffect(
  state: GameState,
  id: string,
  c: string,
  l: number,
  api: FanApi,
) {
  const m = FAN_MODULES.find((v) => v.company?.id === c);
  return m?.company?.effects[l]?.(context(m, state, id, api)) ?? [];
}
/** What a company of a card pack gives a player who reaches `level`. */
export function companyReward(
  state: GameState,
  id: string,
  c: string,
  level: number,
  api: FanApi,
): Step[] {
  const m = FAN_MODULES.find((v) => v.company?.id === c);
  return m?.company?.rewards?.[level]?.(context(m, state, id, api)) ?? [];
}
const roleOf = (id: string) => roles.get(id);

export const FAN_EXPERTS: NonNullable<FanModule["expert"]>[] = [];
export type { PatternNote } from "./types.ts";
export const fanExpert = (id?: string | null) =>
  id?.startsWith("fan-") ? FAN_EXPERTS.find((e) => e.id === id) : undefined;

// Worker registration compiles cards without loading their pack. Keep their
// definitions off the printed cards, player views, saves and replays.
const roleRules = new WeakMap<FanRole, RoleDef>();
const facilityRules = new WeakMap<FanFacility, FacilityDef>();
const expertRules = new WeakMap<NonNullable<FanModule["expert"]>, ExpertDef>();
export function indexWorkshopSkills(
  m: FanModule,
  roles: FanRole[],
  def: ModuleDef,
) {
  // Named pack formulas can shadow even the built-in functions.
  if (Object.keys(def.formulas ?? {}).length) return;
  def.roles?.forEach((r, i) => roleRules.set(roles[i], r));
  def.facilities?.forEach((f, i) => facilityRules.set(m.facilities![i], f));
  if (m.expert && def.expert) expertRules.set(m.expert, def.expert);
}
export const workshopRole = (id: string) => {
  const r = roleOf(id);
  return r && roleRules.get(r.role);
};
export const workshopFacility = (id: string) => {
  const f = facilityOf(id);
  return f && facilityRules.get(f.facility);
};
export const workshopExpert = (id: string) => {
  const e = fanExpert(id);
  return e && expertRules.get(e);
};
export function fanPatternNotes(
  players: PlayerView["players"],
  patternId: string,
) {
  return players.flatMap((p) => {
    const note = fanExpert(
      p.oripathy?.entrepreneur,
    )?.presentation?.patternNote?.(p, patternId);
    return note ? [{ playerId: p.id, note }] : [];
  });
}
export function blocksCity(s: GameState, node: string) {
  return s.players.some((p) =>
    fanExpert(p.oripathy?.entrepreneur)?.blocksCity?.(s, p, node),
  );
}
export const attachedExpert = (role: string) =>
  role.startsWith("fan-")
    ? FAN_EXPERTS.find((e) => e.attached?.some((r) => r.card.id === role))
    : undefined;
export const recallable = (p: FanContext["player"]) =>
  p.discard.filter((r) => {
    const expert = attachedExpert(r);
    return !expert || expert.id === p.oripathy?.entrepreneur;
  });
/** A role that is covered beside the ordinary one, like the 流形. */
export const isExtraRole = (role: string) =>
  role.startsWith("o-flow-") || !!roleOf(role)?.role.extra;
export const canRetire = (role: string) => !attachedExpert(role);
export function expertStep(
  p: FanContext["player"],
  name: string,
  data?: Record<string, unknown>,
): Step[] {
  const expert = fanExpert(p.oripathy?.entrepreneur);
  if (!expert) return [];
  const module = FAN_MODULES.find((m) => m.expert === expert)!;
  return module.steps?.[name]
    ? [{ kind: "fan:" + module.id + ":" + name, actor: p.id, data }]
    : [];
}

/** What a player did, and what the player's own card calls it. */
const WATCHED = {
  gained: "gained",
  paid: "paid",
  placed: "placed",
  explored: "explored",
  upgraded: "ownUpgraded",
  triggered: "ownTriggered",
  declared: "ownDeclared",
  // The player's own card has a step for these already.
  removed: "",
  built: "",
  cityMoved: "",
  harvested: "",
  skill: "",
  covered: "",
  moved: "ownMoved",
  acted: "ownActed",
  turn: "ownTurn",
};
/** Tells the entrepreneurs that wait for it what `actor` did. */
export function watchSteps(
  players: readonly FanContext["player"][],
  actor: string,
  event: keyof typeof WATCHED,
  data: Record<string, unknown> = {},
): Step[] {
  const tail = event[0].toUpperCase() + event.slice(1);
  return players.flatMap((v) =>
    [v.id === actor ? WATCHED[event] : `rival${tail}`, `any${tail}`].flatMap(
      (name) =>
        name ? expertStep(v, `watch-${name}`, { ...data, actor }) : [],
    ),
  );
}
/** Resources that came and went, for those who wait for either. */
export function flowSteps(
  players: readonly FanContext["player"][],
  actor: string,
  reward: Reward,
): Step[] {
  const some = (sign: 1 | -1) =>
    Object.fromEntries(
      Object.entries(reward).flatMap(([k, n]) =>
        (n ?? 0) * sign > 0 ? [[k, n! * sign]] : [],
      ),
    );
  const [got, gone] = [some(1), some(-1)];
  return [
    ...(Object.keys(got).length
      ? watchSteps(players, actor, "gained", { reward: got })
      : []),
    ...(Object.keys(gone).length
      ? watchSteps(players, actor, "paid", { reward: gone })
      : []),
  ];
}

/** Actor and action are fixed when a legal main action is committed. */
export function mainActionSteps(
  state: GameState,
  actor: string,
  action: string,
  steps: Step[],
  api: FanApi,
): Step[] {
  const before = state.players.flatMap((p) => {
    const expert = fanExpert(p.oripathy?.entrepreneur);
    if (!expert?.onMainAction) return [];
    const module = FAN_MODULES.find((m) => m.expert === expert)!;
    return expert.onMainAction(context(module, state, p.id, api), {
      actor,
      action,
      steps,
    });
  });
  return [
    ...before,
    ...steps,
    ...watchSteps(state.players, actor, "acted", { action }),
  ];
}
/** What the entrepreneurs of others let `actor` do in this turn. */
export const guestActions = (state: GameState, actor: FanContext["player"]) =>
  state.players.flatMap((owner) =>
    owner.id === actor.id
      ? []
      : (
          fanExpert(owner.oripathy?.entrepreneur)?.guestActions?.(
            state,
            owner,
            actor,
          ) ?? []
        ).map((v) => ({ ...v, owner })),
  );

/** Card data, for the same tables the official cards are in. */
export const FAN_PATTERNS: FanPattern["card"][] = [];
export const FAN_ROLES: Role[] = [];
export const FAN_DICE_ROLES: Record<string, NonNullable<FanRole["dice"]>> = {};
export const FAN_ROLE_SKILLS: Record<string, [string, string]> = {};
export const fanRoleDetails = (role: string) => roleOf(role)?.role.details;
export function fanCanPlay(
  s: GameState,
  id: string,
  r: string,
  mode: string,
  api: FanApi,
) {
  const f = roleOf(r);
  if (!f) return true;
  const ctx = context(f.module, s, id, api);
  return !(
    (mode.startsWith("strategy") && f.role.canStrategy?.(ctx) === false) ||
    (mode.startsWith("tactic") && f.role.canTactic?.(ctx) === false)
  );
}
export const fanRoleLasting = (id: string) => roleOf(id)?.role.lasting;
export const FAN_FACILITIES: Facility[] = [];
/** Entry effects in words, by `effect` like the official ones. */
export const FAN_FACILITY_TEXT: Record<string, string> = {};
export const fanFacilityNote = (id: string) => facilityOf(id)?.facility.note;
export const facilityEffects = (id: string) =>
  facilityOf(id)?.facility.entry?.effects;

const packed = (id: string) => id.startsWith("mod-");
export const isFanId = (id: string) => id.startsWith("fan-");
export const fanReady = (id: string) => modules.has(id);
export const fanModule = (id: string) => modules.get(id);

/** Everything the chosen cards bring; ids without rules are ignored. */
export function fanContent(chosen: readonly string[] = []) {
  // Packs go by name, not by when this server happened to load them, so the
  // same seed always deals the same game.
  const all = FAN_MODULES.filter((m) => chosen.includes(m.id)).sort((a, b) =>
    packed(a.id) && packed(b.id)
      ? a.id < b.id
        ? -1
        : 1
      : Number(packed(a.id)) - Number(packed(b.id)),
  );
  // The first card to claim an official one gets its place.
  const replaced = new Map<string, FanModule>();
  for (const m of all)
    for (const id of m.replaces ?? [])
      if (!replaced.has(id)) replaced.set(id, m);
  const swapped = new Set(replaced.values());
  const content = all.filter((m) => !swapped.has(m));
  return {
    modRules: all.flatMap(m => (m.overrides ?? []).map((rule,index) => ({...rule,module:m.id,index}))),
    commandSources: all.filter(m => m.commands?.length).map(m => m.id),
    entitySources: all.flatMap(m => m.entities?.length ? [{id:m.id,entities:m.entities}] : []),
    statusSources: all.flatMap(m => m.statuses?.length ? [{id:m.id,statuses:m.statuses}] : []),
    economies: all.flatMap(m => m.economy ? [{id:m.id,economy:m.economy}] : []),
    modReactions: all.flatMap(m => (m.reactions ?? []).map(rule=>({module:m.id,rule})))
      .sort((a,b)=>b.rule.priority-a.rule.priority),
    modLinks: all.flatMap((m) => {
      const listen = m.listen ?? [];
      const shared = Object.keys(m.zones ?? {}).filter(k => m.zones?.[k]?.variable?.shared);
      return listen.length || shared.length || m.panel || m.signals?.length || m.triggers?.length
        ? [{ id: m.id, listen, shared }]
        : [];
    }),
    /** Official cards that stay in the box. */
    replaced: [...replaced.keys()],
    /** Puts the card that replaces an official one in its exact place. */
    swap: (
      id: string,
      kind: "roles" | "facilities" | "patterns" | "company" | "expert",
    ): string[] => {
      const m = replaced.get(id);
      if (!m) return [id];
      if (kind === "company") return m.company ? [m.company.id] : [id];
      if (kind === "expert") return m.expert ? [m.expert.id] : [id];
      const cards = (m[kind] ?? []).map((v) => v.card.id);
      return cards.length ? cards : [id];
    },
    /** Every company in the game that is not an official one. */
    allCompanies: all.flatMap((m) => (m.company ? [m.company.id] : [])),
    allRoles: all.flatMap((m) => (m.roles ?? []).map((v) => v.card.id)),
    companies: content.flatMap((m) => (m.company ? [m.company.id] : [])),
    /** Kinds of special influence, whichever way the card joined. */
    pieces: all.flatMap((m) =>
      Object.keys(m.pieces ?? {}).map((name) => `${m.id}/${name}`),
    ),
    roles: content.flatMap((m) => (m.roles ?? []).map((v) => v.card.id)),
    facilities: content.flatMap((m) =>
      (m.facilities ?? []).flatMap(({ card }) =>
        Array.from({ length: card.copies }, (_, i) => `${card.id}@${i}`),
      ),
    ),
    patterns: content.flatMap((m) => (m.patterns ?? []).map((v) => v.card.id)),
    entrepreneurs: content.flatMap((m) =>
      m.expert ? [m.expert.id] : (m.entrepreneurs ?? []),
    ),
  };
}

export function context(
  module: FanModule,
  state: GameState,
  id: string,
  api: FanApi,
  data: Record<string, any> = {},
): FanContext {
  return {
    state,
    id,
    player: api.player(state, id),
    data,
    api,
    step: (name, with_) => api.task(`fan:${module.id}:${name}`, id, with_),
  };
}
/** A fan pattern's special action, its cost first, or null when there is none. */
export function fanSpecial(
  state: GameState,
  id: string,
  patternId: string,
  markers: number,
  api: FanApi,
): Step[] | null {
  const found = patternOf(patternId);
  const special = found?.pattern.special;
  if (!found || !special) return null;
  const { cost } = found.pattern;
  return [
    ...(cost ? [api.pay(id, cost)] : []),
    ...special({ ...context(found.module, state, id, api), markers }),
  ];
}
/** Effects of fan patterns that have no special action. */
export const FAN_PASSIVE_PATTERNS: string[] = [];
/** What a fan pattern's special action costs before it starts. */
export const fanSpecialCost = (patternId: string) =>
  patternOf(patternId)?.pattern.cost;
/** What the mover's own declared fan patterns do after a city move. */
export function fanAfterCityMove(
  state: GameState,
  id: string,
  api: FanApi,
): Step[] {
  const markers = new Map<string, number>();
  for (const { patternId } of api.player(state, id).claims)
    markers.set(patternId, (markers.get(patternId) ?? 0) + 1);
  return [...markers].flatMap(([patternId, count]) => {
    const found = patternOf(patternId);
    return (
      found?.pattern.afterCityMove?.({
        ...context(found.module, state, id, api),
        markers: count,
      }) ?? []
    );
  });
}
/** A fan facility's entry effect, or null for any other facility. */
export function fanEntry(
  state: GameState,
  id: string,
  cardId: string,
  cell: string,
  api: FanApi,
): Step[] | null {
  const found = facilityOf(cardId);
  return found
    ? (found.facility.entry?.({
        ...context(found.module, state, id, api),
        cell,
      }) ?? [])
    : null;
}
/** What a fan facility does after it was used to declare a pattern. */
export function fanFacilityUsed(
  state: GameState,
  id: string,
  cardId: string,
  cell: string,
  api: FanApi,
): Step[] {
  const found = facilityOf(cardId);
  return (
    found?.facility.used?.({
      ...context(found.module, state, id, api),
      cell,
    }) ?? []
  );
}
/** What a fan pattern does when it is declared. */
export function fanDeclared(
  state: GameState,
  id: string,
  patternId: string,
  api: FanApi,
): Step[] {
  const found = patternOf(patternId);
  return found?.pattern.declared?.(context(found.module, state, id, api)) ?? [];
}
export const fanKeepsRoles = (patternId: string) =>
  !!patternOf(patternId)?.pattern.keepsRoles;
/** What building the facility costs in this city; official prices pass through. */
export const fanCost = (cardId: string, cost: Reward, city: Facility[]) =>
  facilityOf(cardId)?.facility.cost?.(cost, city) ?? cost;
/** Runs a card's own step, queued as "fan:<card id>:<step name>". */
export function executeFan(state: GameState, step: Step, api: FanApi) {
  const [, moduleId, name] = step.kind.split(":");
  const module = modules.get(moduleId);
  const run = module?.steps?.[name];
  if (!module || !run) throw new Error(`未知的同人卡效果：${step.kind}`);
  run(context(module, state, step.actor, api, step.data));
}
export const fanSpecialText = (patternId: string, markers: number) =>
  patternOf(patternId)?.pattern.specialText?.(markers);
export const fanDeclaredText = (patternId: string, markers: number) =>
  patternOf(patternId)?.pattern.declaredText?.(markers);

/** A fan role's strategy or tactic steps, or null for any other role. */
export function fanRoleSteps(
  state: GameState,
  id: string,
  roleId: string,
  strategy: boolean,
  api: FanApi,
): Step[] | null {
  const found = roleOf(roleId);
  if (!found) return null;
  const ctx = context(found.module, state, id, api);
  return strategy ? found.role.strategy(ctx) : found.role.tactic(ctx);
}

/** Queues the cleanup choice so its targets are found after earlier effects. */
export function fanRoleCleanup(
  state: GameState,
  id: string,
  roleId: string,
  api: FanApi,
): Step | undefined {
  const found = roleOf(roleId);
  const lasting = found?.role.lasting;
  if (!found || !lasting?.cleanup) return;
  const effect = lasting.cleanup(context(found.module, state, id, api));
  return {
    ...effect,
    data: { ...effect.data, cleanupText: lasting.cleanupText },
  };
}

export function fanRoleReactions(
  state: GameState,
  id: string,
  event: FanEvent,
  api: FanApi,
): Step[] {
  return api.player(state, id).persistent.flatMap(({ roleId }) => {
    if (!isFanId(roleId)) return [];
    const found = roleOf(roleId);
    return (
      found?.role.lasting?.react?.(
        context(found.module, state, id, api),
        event,
      ) ?? []
    );
  });
}

export function fanHasReactions(player: ReturnType<FanApi["player"]>): boolean {
  return player.persistent.some(
    (effect) =>
      isFanId(effect.roleId) && !!fanRoleLasting(effect.roleId)?.react,
  );
}

/** `base` is what the table pays before any card makes it cheaper. */
export function fanMainCityMove(
  player: ReturnType<FanApi["player"]>,
  base = 3,
) {
  return player.persistent.reduce(
    (move, { roleId }) => {
      const effect = isFanId(roleId)
        ? fanRoleLasting(roleId)?.cityMove
        : undefined;
      if (!effect) return move;
      return {
        oreCost: Math.max(0, move.oreCost - effect.oreDiscount),
        placeRoad: move.placeRoad || effect.placeRoad,
      };
    },
    { oreCost: base, placeRoad: false },
  );
}

let runtime: ((s: GameState) => FanApi) | undefined;
/** The engine hands its functions over once, for rules asked outside a step. */
export const setFanApi = (make: (s: GameState) => FanApi) => {
  runtime = make;
};
export function fanApiFor(s: GameState): FanApi {
  if (!runtime) throw new Error("规则引擎还没有准备好");
  return runtime(s);
}

/** An extra stage can interrupt and then return to the same printed phase. */
export function clearPhaseVariables(s: GameState) {
  for (const p of s.players)
    for (const [id, notes] of Object.entries(p.fanState ?? {})) {
      const zones = modules.get(id)?.zones;
      for (const name of Object.keys(notes))
        if (zones?.[name]?.variable?.life === "phase") delete notes[name];
    }
}
/** What `viewer` may see of the notes card packs keep on a player. */
export function fanStateView(
  p: Pick<Player, "id" | "fanState">,
  viewer: string,
  state?: GameState,
): Pick<Player, "fanState"> {
  if (!p.fanState) return {};
  return {
    fanState: Object.fromEntries(
      Object.entries(p.fanState).map(([id, notes]) => [
        id,
        Object.fromEntries(
          Object.entries(notes).flatMap(([name, value]) => {
            const module = modules.get(id);
            const zone = module?.zones?.[name];
            // Without the zone definition there is no way to verify visibility.
            if (!module && id.startsWith("mod-") && p.id !== viewer) return [];
            // An unavailable pack must not turn a private objective into a public note.
            if (name.startsWith(".quest.") && !zone && p.id !== viewer) return [];
            if (name.startsWith(".custom-deck.")) {
              const result = deckView(module, name, value, p.id === viewer);
              if (result === undefined) return [];
              value = result;
            }
            if (zone?.see === "self" && p.id !== viewer)
              return zone.variable || name.startsWith(".quest.")
                ? []
                : [[name, { hidden: Array.isArray(value) ? value.length : 1 }]];
            return [
              [name, zone?.variable ? readVariable(state, zone, value, id) : value],
            ];
          }),
        ),
      ]),
    ),
  };
}
/** The notes on a player that their cards want shown, in words. */
export function fanNotes(p: { fanState?: Player["fanState"] }) {
  return Object.entries(p.fanState ?? {}).flatMap(([id, notes]) => {
    const module = modules.get(id);
    const stamps = (module?.stamps ?? []).flatMap((v) =>
      notes[v.key]
        ? [
            {
              label: v.label,
              value: notes[v.used] === undefined ? "未使用" : "已使用",
              note: `「${v.label}」自己的标识，占用 1 个玩家标记。`,
              items: [] as unknown[],
            },
          ]
        : [],
    );
    const zones = Object.entries(module?.zones ?? {});
    const kept = zones.flatMap(([name, zone]) => {
      const raw = notes[name];
      const value =
        zone.variable && zone.variable.type !== "dict" && zone.variable.type !== "object" &&
        raw && typeof raw === "object" && "value" in raw
          ? raw.value
          : raw;
      if (!zone.label || value === undefined || value === null) return [];
      const hidden =
        !zone.variable && typeof value === "object" && !Array.isArray(value) && "hidden" in value;
      const meter = zone.variable;
      const text = meter?.meter && meter.type === "int" && typeof value === "number"
        ? `${value} / ${meter.max}`
        : (meter?.countdown || meter?.type === "timer") && typeof value === "number"
          ? (value ? "剩 "+value+" 回合" : "已结束")
          : meter ? variableText(value) : hidden
        ? `${(value as { hidden: number }).hidden} 张`
        : Array.isArray(value)
          ? `${value.length}`
          : value === true
            ? "是"
            : value === false
              ? "否"
              : String(value);
      const nothing =
        (!zone.variable && value === false) ||
        (!zone.variable && Array.isArray(value) && !value.length);
      return nothing
        ? []
        : [
            {
              label:
                zone.variable?.scope === "table"
                  ? "全桌 · " + zone.label
                  : zone.label,
              value: meter && text.length > 28 ? text.slice(0, 27) + "…" : text,
              ...(meter?.meter && meter.type === "int" && typeof value === "number"
                ? { meter: { low: meter.min, high: meter.max, current:value } }
                : {}),
              note: meter && text.length > 28 ? [zone.note, text].filter(Boolean).join("\n") : zone.note ?? "",
              items: !zone.variable && Array.isArray(value) ? (value as unknown[]) : [],
            },
          ];
    });
    const counts = (module?.counts ?? []).flatMap((v) =>
      notes[v.key] === undefined
        ? []
        : [
            {
              label: v.label,
              value: `${notes[v.key]}/${v.every}`,
              note: `每累计 ${v.every} 次执行一次，现在数到 ${notes[v.key]}。`,
              items: [] as unknown[],
            },
          ],
    );
    return [...kept, ...stamps, ...counts,
      ...(module?.statuses?.length ? statusLabels(module, notes) : []),
      ...(module?.decks?.length ? deckLabels(module, notes) : [])];
  });
}

const refill = <T>(list: T[], items: T[]) => {
  list.length = 0;
  list.push(...items);
};
function refresh() {
  modules.clear();
  patterns.clear();
  facilities.clear();
  roles.clear();
  for (const m of FAN_MODULES) {
    modules.set(m.id, m);
    for (const pattern of m.patterns ?? [])
      patterns.set(pattern.card.id, { module: m, pattern });
    for (const facility of m.facilities ?? [])
      facilities.set(facility.card.id, { module: m, facility });
    for (const role of [
      ...(m.roles ?? []),
      ...(m.extras ?? []),
      ...Object.values(m.company?.decks ?? {}).flatMap((d) => d.roles),
      ...(m.expert?.attached ?? []),
    ])
      roles.set(role.card.id, { module: m, role });
  }
  refill(
    FAN_COMPANIES,
    FAN_MODULES.flatMap((m) => (m.company ? [m.company] : [])),
  );
  refill(
    FAN_EXPERTS,
    FAN_MODULES.flatMap((m) => (m.expert ? [m.expert] : [])),
  );
  refill(
    FAN_PATTERNS,
    [...patterns.values()].map((v) => v.pattern.card),
  );
  refill(
    FAN_PASSIVE_PATTERNS,
    // A pattern that keeps an official effect is judged by that effect.
    [...patterns.values()].flatMap(({ pattern: { card, special } }) =>
      special || !isFanId(card.effect) ? [] : [card.effect],
    ),
  );
  refill(
    FAN_ROLES,
    [...roles.values()].map(({ role }) => ({ ...role.card, operative: true })),
  );
  refill(
    FAN_FACILITIES,
    [...facilities.values()].map(({ facility }) => ({
      ...facility.card,
      effect: facility.entry ? facility.card.id : "none",
      // Only official cards have a place on a printed sheet.
      index: -1,
    })),
  );
  for (const [id, { role }] of roles) {
    FAN_ROLE_SKILLS[id] = role.skills;
    if (role.dice) FAN_DICE_ROLES[id] = role.dice;
  }
  for (const [id, { facility }] of facilities)
    if (facility.entry && facility.text) FAN_FACILITY_TEXT[id] = facility.text;
}
refresh();
const watchers: (() => void)[] = [];
/** Runs now and again whenever a card pack has brought new cards. */
export function onFanChange(run: () => void) {
  watchers.push(run);
  run();
}
export const fanChanged = () => watchers.forEach((run) => run());
/** Adds a card pack's modules behind the ones already here. */
export function addFanModules(added: FanModule[]) {
  FAN_MODULES.push(...added.filter((m) => !modules.has(m.id)));
  refresh();
}

/** Drop compiled skills as well as their module entries before rebuilding indexes. */
export function removeFanModules(
  moduleMatches: (id: string) => boolean,
  cardMatches: (id: string) => boolean,
) {
  refill(
    FAN_MODULES,
    FAN_MODULES.filter((m) => !moduleMatches(m.id)),
  );
  for (const table of [FAN_ROLE_SKILLS, FAN_DICE_ROLES, FAN_FACILITY_TEXT])
    for (const id of Object.keys(table))
      if (cardMatches(id)) Reflect.deleteProperty(table, id);
  refresh();
}
