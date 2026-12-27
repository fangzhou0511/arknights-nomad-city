import type { FanContext, FacilityEffect } from "./types.ts";

/** Declare simple facilities once. The same steps run in the engine and
 * describe the public effect to the bot, independent of the printed text. */
export function facilityEntry(...effects: FacilityEffect[]) {
  return Object.assign(
    ({ id, api }: FanContext) =>
      effects.map((effect) => {
        if (effect.kind === "gain") return api.gain(id, effect.reward);
        if (effect.kind === "upgrade" && effect.count === 1)
          return api.task("upgrade", id);
        const { kind, ...data } = effect;
        return api.task(kind, id, data);
      }),
    { effects },
  );
}
