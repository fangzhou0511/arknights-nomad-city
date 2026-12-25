/** Changed rules this browser keeps, and the ones offered to start from. */
import {
  readScenario,
  SCENARIO_FORMAT,
  type Scenario,
} from "../../../packages/rules/src/scenario.ts";
import type { TableRules } from "../../../packages/rules/src/types.ts";

const KEY = "nomad:scenarios:1";
export const MOST_SCENARIOS = 40;
export const PRESETS: Scenario[] = [
  {
    format: SCENARIO_FORMAT,
    name: "6 回合快局",
    note: "少打两回合，红区也早一点开放。",
    rules: { rounds: 6, redZone: { 2: 4, 3: 4, 4: 3 } },
  },
  {
    format: SCENARIO_FORMAT,
    name: "富裕开局",
    note: "人人多 10 金券，供应区多两张设施。",
    rules: {
      funds: { 2: [20, 28], 3: [20, 22, 28], 4: [20, 22, 24, 28] },
      supply: 8,
    },
  },
];

export function myScenarios(): Scenario[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(kept)) return [];
    return kept.flatMap((v) => {
      try {
        return [readScenario(v)];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}
function write(list: Scenario[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    throw new Error("浏览器存不下了，请先删掉几个剧本");
  }
  return list;
}
/** Keeps one under its name, in place of an older one called the same. */
export function keepScenario(value: unknown): Scenario[] {
  const scenario = readScenario(value);
  const others = myScenarios().filter((v) => v.name !== scenario.name);
  if (others.length >= MOST_SCENARIOS)
    throw new Error(`最多存 ${MOST_SCENARIOS} 个剧本，请先删掉几个`);
  return write([scenario, ...others]);
}
export const forgetScenario = (name: string) =>
  write(myScenarios().filter((v) => v.name !== name));
export const newScenario = (
  rules: TableRules,
  name = "自定规则",
): Scenario => ({ format: SCENARIO_FORMAT, name, rules });
