// 打包时把 host/source.ts 接进规则引擎（见那边的说明）。原文件不改；引擎写法变了会报错，不会悄悄漏掉。
import { join } from "node:path";

const rename = (name) => [
  new RegExp(`^function ${name}\\(`, "m"),
  `function ${name}Raw(`,
];
const EDITS = [
  [
    /^function prepend\(s: GameState, steps: Step\[\]\) \{\n  s\.queue\.unshift\(\.\.\.steps\);/m,
    "function prepend(s: GameState, steps: Step[]) {\n  s.queue.unshift(...source$.stamp(steps));",
  ],
  [
    "s.decision = { playerId: p, title, options, kind, private: privateInfo };",
    "s.decision = { playerId: p, title, options, kind, private: privateInfo, ...(source$.now() ? { from: source$.now() } : {}) } as any;",
  ],
  // 收尾会在副本上试算，算完要回到原来的来源。
  [
    /^function advance\(s: GameState\) \{/m,
    "function advance(s: GameState) {\n  const outer = source$.now();\n  try {\n    advanceRaw(s);\n  } finally {\n    source$.set(outer);\n  }\n}\nfunction advanceRaw(s: GameState) {",
  ],
  [
    "    execute(s, current);\n",
    "    source$.enter(s, current);\n    execute(s, current);\n",
  ],
  [
    "s.scheduled.push({ at: data.at, step: data.step });",
    "s.scheduled.push({ at: data.at, step: source$.stamp([data.step])[0] });",
  ],
  [
    "const effects: Step[] = data.effects;",
    "const effects: Step[] = source$.cleanup(data.effects, (effect) => cleanupLabel(s, effect));",
  ],
  // V69 将状态复制移到调用方，真实指令和推演共用 resolveAction。保留旧版相同的来源起点。
  [
    "  const p = player(s, id);\n  const quickReactions =\n",
    "  const p = player(s, id);\n  source$.begin(s, command.type);\n  const quickReactions =\n",
  ],
  [
    "          private: decision.private,\n",
    "          private: decision.private,\n          ...source$.shown(s, decision, id),\n",
  ],
  rename("entrySteps"),
  rename("roleSteps"),
  rename("enterpriseEffectSteps"),
  rename("upgradeReward"),
  rename("fanReactions"),
];
const WRAPPERS = `
import * as source$ from "@source";
function entrySteps(s: any, id: string, cardId: string, cell: string) { return source$.entry(entryStepsRaw(s, id, cardId, cell), id, cardId); }
function roleSteps(s: any, id: string, roleId: string, mode: string) { return source$.role(roleStepsRaw(s, id, roleId, mode), id, roleId, mode)!; }
function enterpriseEffectSteps(s: any, id: string, company: string, level: number) { return source$.company(enterpriseEffectStepsRaw(s, id, company, level), id, company, level); }
function upgradeReward(s: any, id: string, company: string, level: number) { return source$.upgrade(upgradeRewardRaw(s, id, company, level), id, company, level); }
function fanReactions(s: any, id: string, event: any) { return source$.reaction(s, fanReactionsRaw(s, id, event), id); }
`;

export function withSource(code) {
  let out = code.replace(/\r\n/g, "\n");
  for (const [find, put] of EDITS) {
    const count =
      typeof find === "string"
        ? out.split(find).length - 1
        : (out.match(new RegExp(find.source, "gm")) ?? []).length;
    if (count !== 1)
      throw new Error(
        `规则引擎的写法变了，「来源」接不上（找到 ${count} 处）：${find}`,
      );
    out = out.replace(find, () => put);
  }
  return out + WRAPPERS;
}
export const sourcePlugin = (here) => ({
  name: "nomad-source",
  enforce: "pre",
  resolveId: (id) => (id === "@source" ? join(here, "host/source.ts") : null),
  transform: (code, id) =>
    /packages\/rules\/src\/engine\.ts$/.test(id.replaceAll("\\", "/"))
      ? { code: withSource(code), map: null }
      : null,
});
