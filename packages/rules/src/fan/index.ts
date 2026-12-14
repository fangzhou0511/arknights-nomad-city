/**
 * Fan cards as plug-ins (local branch only): one file per card in fan/cards,
 * listed here. A card enters the game once it is listed; until then the lobby
 * marks it 未实装 and choosing it changes nothing.
 */
import { cityExpansion } from "./cards/city-expansion.ts";
import { largePlatform } from "./cards/large-platform.ts";
import { smallPlatform } from "./cards/small-platform.ts";
import type { GameState, Step } from "../types.ts";
import type { FanApi, FanContext, FanModule } from "./types.ts";

export const FAN_MODULES: FanModule[] = [
  largePlatform,
  smallPlatform,
  cityExpansion,
];

const patterns = FAN_MODULES.flatMap((m) =>
  (m.patterns ?? []).map((pattern) => ({ module: m, pattern })),
);
const patternOf = (id: string) =>
  patterns.find((v) => v.pattern.card.id === id);

/** Card data, for the same tables the official cards are in. */
export const FAN_PATTERNS = patterns.map((v) => v.pattern.card);

export const isFanId = (id: string) => id.startsWith("fan-");
export const fanReady = (id: string) => FAN_MODULES.some((m) => m.id === id);

/** Everything the chosen cards bring; ids without rules are ignored. */
export function fanContent(chosen: readonly string[] = []) {
  const content = FAN_MODULES.filter((m) => chosen.includes(m.id));
  return {
    roles: content.flatMap((m) => m.roles ?? []),
    facilities: content.flatMap((m) =>
      Object.entries(m.facilities ?? {}).flatMap(([id, copies]) =>
        Array.from({ length: copies }, (_, i) => `${id}@${i}`),
      ),
    ),
    patterns: content.flatMap((m) => (m.patterns ?? []).map((v) => v.card.id)),
    entrepreneurs: content.flatMap((m) => m.entrepreneurs ?? []),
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
