import type { FanModule } from "../types.ts";
import { logos } from "./babel/logos.ts";
import { amiya } from "./babel/amiya.ts";
import { theresa } from "./babel/theresa.ts";
import { wisadel } from "./babel/wisadel.ts";
import { ines } from "./babel/ines.ts";
import { ascalon } from "./babel/ascalon.ts";
import { ghost } from "./babel/ghost.ts";
import { hoederer } from "./babel/hoederer.ts";
import { future } from "./babel/future.ts";
export const babel: FanModule = {
  id: "company-babel",
  company: {
    id: "fan-babel",
    name: "巴别塔",
    image: "/assets/fan/103.webp",
    text: "1 级：每回合解锁一级合作上限，最高 5 级。\n2 级：选择一家企业（包括自身）提升一级。\n3 级：支付 1 至纯源石，获得 30 金券。\n4 级升级奖励：永续技干员特派，抽二选一。\n5 级升级奖励：限定技干员特派，抽二选一。",
    limit: (round) => Math.max(1, Math.min(round, 5)),
    decks: {
      4: {
        label: "永续技干员特派",
        roles: [ines.role, ascalon.role, ghost.role, hoederer.role],
      },
      5: {
        label: "限定技干员特派",
        roles: [logos.role, amiya.role, theresa.role, wisadel.role],
      },
    },
    effects: {
      2: ({ api, id }) => [api.task("upgrade", id, { source: "巴别塔" })],
      3: ({ api, id }) => [
        api.task("conditional", id, {
          cost: { prime: 1 },
          steps: [api.gain(id, { cash: 30 })],
        }),
      ],
    },
  },
  facilities: future,
  steps: {
    ...logos.steps,
    ...amiya.steps,
    ...theresa.steps,
    ...wisadel.steps,
    ...ines.steps,
    ...ascalon.steps,
    ...ghost.steps,
    ...hoederer.steps,
  },
};
