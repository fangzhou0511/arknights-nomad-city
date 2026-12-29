import { facilityEntry } from "../entry.ts";
import type { FanModule } from "../types.ts";

export const cityCannon: FanModule = {
  id: "facility-city-cannon",
  facilities: [
    {
      card: {
        id: "fan-city-cannon",
        name: "城防炮",
        color: "yellow",
        cost: { rock: 2, ore: 2, iron: 2 },
        cashCost: 18,
        points: 0,
        copies: 2,
        image: "/assets/fan/107-6.webp",
      },
      entry: facilityEntry({ kind: "remove", count: 2, source: "城防炮" }),
      text: "入场：移除两个影响力。",
    },
  ],
};
