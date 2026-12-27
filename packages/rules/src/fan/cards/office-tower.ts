import { facilityEntry } from "../entry.ts";
import type { FanFacility, FanModule } from "../types.ts";

const tower = (
  color: "blue" | "yellow" | "red",
  sheet: string,
): FanFacility => ({
  card: {
    id: `fan-office-tower-${color}`,
    name: "高档写字楼",
    color,
    cost: { rock: 2, ore: 1, iron: 2 },
    cashCost: 18,
    points: 1,
    copies: 1,
    expansion: true,
    image: `/assets/fan/${sheet}.webp`,
  },
  entry: facilityEntry({ kind: "upgrade", count: 1 }),
  text: "入场：选择一家合作企业，提升 1 级合作等级。",
});

export const officeTower: FanModule = {
  id: "facility-office-tower",
  facilities: [
    tower("blue", "107-1"),
    tower("yellow", "107-2"),
    tower("red", "107-3"),
  ],
};
