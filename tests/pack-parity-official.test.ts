import { setImmediate } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
} from "../packages/rules/src/engine.ts";
import { FAN_MODULES } from "../packages/rules/src/fan/index.ts";
import { packTrouble } from "../packages/rules/src/mods/compile.ts";
import { OFFICIAL_EXAMPLES } from "../packages/rules/src/mods/examples-official.ts";
import { inspect, PACK_FORMAT } from "../packages/rules/src/mods/pack.ts";
import { registerPack } from "../packages/rules/src/mods/register.ts";
import type { GameState } from "../packages/rules/src/types.ts";

/**
 * An official entrepreneur and the same one from blocks, in its place in the
 * box: the same choices have to lead to the same table, step by step.
 */
const trouble: string[] = [];
const note = (where: string, text: string) =>
  void trouble.push(`${where}：${text}`);
beforeAll(() => void packTrouble.add(note));
afterAll(() => void packTrouble.delete(note));

const pack = {
  format: PACK_FORMAT as typeof PACK_FORMAT,
  name: "官方企业家",
  images: {},
  cards: Object.values(OFFICIAL_EXAMPLES).map((c) => ({
    ...c,
    replaces: c.id,
  })),
};
const hash = registerPack(pack);
const moduleOf = (who: string) =>
  FAN_MODULES.find((m) => m.id.includes(hash) && m.id.endsWith(who))!.id;

/** The words of a choice that differ although they do the same. */
const sides = new Map(
  Object.values(OFFICIAL_EXAMPLES)
    .flatMap((c) => c.expert!.dilemmas)
    .flatMap((d) => [
      [d.a, "A 方案"],
      [d.b, "B 方案"],
    ]),
);
const plain = (label: string) =>
  (sides.get(label) ?? label.replace(/^([AB] 方案) · .*$/, "$1"))
    .replace(/ · 剩 \d+$/, "")
    .replace("的帮派影响力 · ", "的帮派 · ")
    .replace(/^.+ 的影响力 · (?=[A-Z]-)/, "")
    .replace(/^.+ 的帮派 · (?=[A-Z]-)/, "")
    .replace(/^(完成整理|完成选择)$/, "完成")
    .replace("（帮派免路费）", "（免路费）");
// Where to build what, and how to pay: the subsidy words the price otherwise.
const key = (a: {
  label: string;
  command: { type: string; optionId?: string };
}) =>
  `${a.command.type}|${/:(cash|resources)$/.test(a.command.optionId ?? "") ? a.command.optionId : plain(a.label)}`;
const choicesOf = (g: GameState, id: string) =>
  getLegalActions(g, id)
    .map((action) => ({ action, key: key(action) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
const special = (g: GameState) =>
  [
    ...g.players.flatMap((p) => p.oripathy!.gangSlots),
    ...Object.keys(g.pieces ?? {}),
  ].sort();
const table = (g: GameState) => ({
  // The main action counts as taken a moment earlier in the official version.
  at: [
    g.phase,
    g.round,
    g.lap,
    g.active,
    !!g.decision || g.mainDone,
    g.randomState,
  ],
  players: g.players.map((p) => ({
    wallet: p.wallet,
    city: p.city,
    cards: [p.hand, p.discard, p.selected, p.removed, p.persistent],
    built: p.built,
    claims: p.claims,
    enterprise: p.enterprise,
    dilemmas: p.oripathy!.dilemmas,
    plans: p.oripathy!.blueprint,
    tokens: p.tokenLimit,
  })),
  sites: g.sites,
  special: special(g),
  supply: [g.market, g.oripathy!.marketUnder, g.facilityDeck, g.extensions],
  total: g.finalScores.map((v) => v.total),
  winners: g.winners,
});

async function play(who: string, seed: number, ids: string[]) {
  const name = OFFICIAL_EXAMPLES[who].name;
  let g = createGame(
    ["a", "b", "c", "d"]
      .slice(0, 2 + (seed % 3))
      .map((id) => ({ id, name: id })),
    { seed, oripathy: true, expansion: true, expert: true, fanCards: ids },
  );
  let r = seed * 7919 + 1;
  const random = () => (r = (r * 48271) % 2147483647) / 2147483647;
  const trail: { table: string; choices: string[]; did: string }[] = [];
  let dealt = 0;
  let did = "";
  for (let n = 0; g.phase !== "finished" && n < 6000; n++) {
    if (g.phase === "actions" && dealt < g.round && !g.decision) {
      dealt = g.round;
      g = structuredClone(g);
      for (const p of g.players) {
        for (const k of ["rock", "ore", "iron"] as const) p.wallet[k] += 3;
        p.wallet.cash += 14;
        p.wallet.prime += 1;
      }
    }
    const id = g.players.map((p) => p.id).find((v) => choicesOf(g, v).length);
    if (!id) throw new Error(`第 ${seed} 局走到 ${n} 步时没人能动：${did}`);
    const all = choicesOf(g, id);
    // A question with one answer: one of the two versions may not ask it.
    if (g.decision && all.length === 1) {
      g = applyCommand(g, id, all[0].action.command);
      continue;
    }
    trail.push({
      table: JSON.stringify(table(g)),
      choices: all.map((v) => v.key),
      did,
    });
    const mine = all.filter((v) => v.key.includes(name));
    const wish = all.filter((v) =>
      /帮派|马丁|图纸|叠建|部署|放置|建设|战术|投资|声望|指令|企业家/.test(
        v.key,
      ),
    );
    const from =
      mine.length && g.phase === "setup"
        ? mine
        : wish.length && random() < 0.6
          ? wish
          : all;
    let pick = from[Math.floor(random() * from.length)];
    if (pick.action.command.type === "end" && all.length > 1)
      pick = all[Math.floor(random() * all.length)];
    did = pick.key;
    g = applyCommand(g, id, pick.action.command);
    if (trail.length % 60 === 0) await setImmediate();
  }
  trail.push({ table: JSON.stringify(table(g)), choices: [], did });
  return { end: g.phase, trail };
}

describe("用积木重做的官方企业家和官方版逐步一致", () => {
  it("五张卡都没有写错的地方", () => {
    expect(inspect(pack)).toEqual([]);
  });
  it.each(
    Object.keys(OFFICIAL_EXAMPLES).flatMap((who) =>
      [1, 2, 3, 4, 5, 6].map((seed) => [who, seed] as const),
    ),
  )(
    "%s，第 %i 局",
    async (who, seed) => {
      const official = await play(who, seed, []);
      const blocks = await play(who, seed, [moduleOf(who)]);
      const at = official.trail.findIndex(
        (v, i) =>
          v.table !== blocks.trail[i]?.table ||
          v.choices.join() !== blocks.trail[i].choices.join(),
      );
      if (at >= 0)
        expect({ at, ...official.trail[at] }).toEqual({
          at,
          ...blocks.trail[at],
        });
      expect(official.end).toBe("finished");
      expect(blocks.trail.length).toBe(official.trail.length);
      expect(trouble).toEqual([]);
    },
    60000,
  );
});
