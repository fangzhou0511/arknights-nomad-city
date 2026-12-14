import type { FanModule } from "../types.ts";

export const commandAnnex: FanModule = {
  id: "facility-command-annex",
  facilities: [
    {
      card: {
        id: "fan-command-annex",
        name: "附属指挥塔",
        color: "wild",
        cost: { rock: 2, ore: 1, iron: 1 },
        cashCost: 13,
        points: 1,
        copies: 1,
        unique: true,
        image: "/assets/fan/107-8.webp",
      },
    },
  ],
};
