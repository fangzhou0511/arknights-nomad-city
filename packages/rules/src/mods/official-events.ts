/** The printed event cards, written the way a scenario writes its own. */
import { EVENTS } from "../data.ts";
import type { Block } from "./blocks.ts";
import type { EventDef } from "./compile.ts";

const EFFECTS: Record<string, Block[]> = {
  place: [{ do: "place" }],
  "local-place": [{ do: "place", count: 1, at: "[place] + place.roadsOf" }],
  "adjacent-road-place": [{ do: "place", count: 1, at: "place.roadsOf" }],
};
/** Options the 企业 expansion prints on two of the cards. */
const EXTRA: Record<
  string,
  { first: boolean; option: EventDef["options"][0] }
> = {
  "yellow-1": {
    first: false,
    option: {
      label: "支付 1 异铁，提升一家企业",
      when: "expansion",
      cost: { iron: 1 },
      do: [{ do: "upgrade" }],
    },
  },
  "red-2": {
    first: true,
    option: {
      label: "失去 1 分，选择一家企业提升一级并触发其企业特效",
      when: "expansion",
      cost: { score: 1 },
      do: [{ do: "upgradeTrigger" }],
    },
  },
};
export const officialEvents = (): EventDef[] =>
  EVENTS.map((e) => {
    const options = e.options.map((o): EventDef["options"][0] => {
      const steps: Block[] = [
        ...(o.others
          ? [{ do: "gain", res: { ...o.others }, who: "others" }]
          : []),
        ...(o.effect ? structuredClone(EFFECTS[o.effect]) : []),
      ];
      return {
        label: o.label,
        ...(o.cost ? { cost: { ...o.cost } } : {}),
        ...(o.gain ? { gain: { ...o.gain } } : {}),
        ...(steps.length ? { do: steps } : {}),
      };
    });
    const extra = EXTRA[e.id];
    if (extra)
      options.splice(extra.first ? 0 : options.length, 0, extra.option);
    return {
      id: e.id,
      name: e.name,
      tier: e.tier as EventDef["tier"],
      resource: e.resource as EventDef["resource"],
      amount: e.amount,
      ...(e.fourOnly ? { fourOnly: true } : {}),
      image: e.image,
      options: structuredClone(options),
    };
  });
