/**
 * Fan cards as plug-ins (local branch only): one file per card in fan/cards,
 * listed here. A card enters the game once it is listed; until then the lobby
 * marks it 未实装 and choosing it changes nothing.
 */
import { artificialBeach } from "./cards/artificial-beach.ts";
import { archetto } from "./cards/archetto.ts";
import { amiyaCaster } from "./cards/amiya-caster.ts";
import { amiyaMedic } from "./cards/amiya-medic.ts";
import { blackMarket } from "./cards/black-market.ts";
import { casterAgent } from "./cards/caster-agent.ts";
import { cityCannon } from "./cards/city-cannon.ts";
import { cityExpansion } from "./cards/city-expansion.ts";
import { commandAnnex } from "./cards/command-annex.ts";
import { executorAlter } from "./cards/executor-alter.ts";
import { fiammetta } from "./cards/fiammetta.ts";
import { heidi } from "./cards/heidi.ts";
import { hoolheyak } from "./cards/hoolheyak.ts";
import { largePlatform } from "./cards/large-platform.ts";
import { mizuki } from "./cards/mizuki.ts";
import { officeTower } from "./cards/office-tower.ts";
import { proviso } from "./cards/proviso.ts";
import { smallPlatform } from "./cards/small-platform.ts";
import { theresa } from "./cards/theresa.ts";
import { vigil } from "./cards/vigil.ts";
import { warmie } from "./cards/warmie.ts";
import type { Facility, GameState, Reward, Role, Step } from "../types.ts";
import type { FanApi, FanContext, FanEvent, FanModule } from "./types.ts";

export const FAN_MODULES: FanModule[] = [
  largePlatform,
  smallPlatform,
  cityExpansion,
  officeTower,
  blackMarket,
  cityCannon,
  commandAnnex,
  artificialBeach,
  heidi,
  hoolheyak,
  fiammetta,
  amiyaCaster,
  vigil,
  archetto,
  executorAlter,
  proviso,
  warmie,
  amiyaMedic,
  theresa,
  casterAgent,
  mizuki,
];

const patterns = FAN_MODULES.flatMap((m) =>
  (m.patterns ?? []).map((pattern) => ({ module: m, pattern })),
);
const patternOf = (id: string) =>
  patterns.find((v) => v.pattern.card.id === id);

const facilities = FAN_MODULES.flatMap((m) =>
  (m.facilities ?? []).map((facility) => ({ module: m, facility })),
);
const facilityOf = (id: string) =>
  facilities.find((v) => v.facility.card.id === id);

const rolesOf = () =>
  FAN_MODULES.flatMap((m) =>
    [...(m.roles ?? []), ...(m.expert?.attached ?? [])].map((role) => ({
      module: m,
      role,
    })),
  );
const roleOf = (id: string) => rolesOf().find((v) => v.role.card.id === id);

export const FAN_EXPERTS = FAN_MODULES.flatMap((m) =>
  m.expert ? [m.expert] : [],
);
export const fanExpert = (id?: string | null) =>
  id?.startsWith("fan-") ? FAN_EXPERTS.find((e) => e.id === id) : undefined;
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

/** Card data, for the same tables the official cards are in. */
export const FAN_PATTERNS = patterns.map((v) => v.pattern.card);
export const FAN_ROLES: Role[] = rolesOf().map(({ role }) => ({
  ...role.card,
  operative: true,
}));
export const FAN_ROLE_SKILLS: Record<string, [string, string]> =
  Object.fromEntries(rolesOf().map(({ role }) => [role.card.id, role.skills]));
export const fanRoleLasting = (id: string) => roleOf(id)?.role.lasting;
export const FAN_FACILITIES: Facility[] = facilities.map(({ facility }) => ({
  ...facility.card,
  effect: facility.entry ? facility.card.id : "none",
  // Only official cards have a place on a printed sheet.
  index: -1,
}));
/** Entry effects in words, by `effect` like the official ones. */
export const FAN_FACILITY_TEXT: Record<string, string> = Object.fromEntries(
  facilities.flatMap(({ facility: { card, entry, text } }) =>
    entry && text ? [[card.id, text]] : [],
  ),
);
export const fanFacilityNote = (id: string) => facilityOf(id)?.facility.note;

export const isFanId = (id: string) => id.startsWith("fan-");
export const fanReady = (id: string) => FAN_MODULES.some((m) => m.id === id);

/** Everything the chosen cards bring; ids without rules are ignored. */
export function fanContent(chosen: readonly string[] = []) {
  const content = FAN_MODULES.filter((m) => chosen.includes(m.id));
  return {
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

function context(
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
/** A fan pattern's special action, or null for any other pattern. */
export function fanSpecial(
  state: GameState,
  id: string,
  patternId: string,
  markers: number,
  api: FanApi,
): Step[] | null {
  const found = patternOf(patternId);
  return found
    ? found.pattern.special({
        ...context(found.module, state, id, api),
        markers,
      })
    : null;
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
/** What building the facility costs in this city; official prices pass through. */
export const fanCost = (cardId: string, cost: Reward, city: Facility[]) =>
  facilityOf(cardId)?.facility.cost?.(cost, city) ?? cost;
/** Runs a card's own step, queued as "fan:<card id>:<step name>". */
export function executeFan(state: GameState, step: Step, api: FanApi) {
  const [, moduleId, name] = step.kind.split(":");
  const module = FAN_MODULES.find((m) => m.id === moduleId);
  const run = module?.steps?.[name];
  if (!module || !run) throw new Error(`未知的同人卡效果：${step.kind}`);
  run(context(module, state, step.actor, api, step.data));
}
export const fanSpecialText = (patternId: string, markers: number) =>
  patternOf(patternId)?.pattern.specialText(markers);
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

export function fanMainCityMove(player: ReturnType<FanApi["player"]>) {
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
    { oreCost: 3, placeRoad: false },
  );
}
