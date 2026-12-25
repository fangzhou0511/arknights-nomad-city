import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import { BASE_ROLES } from "../packages/rules/src/data.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import { compile, type ModuleDef } from "../packages/rules/src/mods/compile.ts";
import {
  originals,
  type CardKind,
} from "../packages/rules/src/mods/originals.ts";
import {
  inspect,
  PACK_FORMAT,
  type CardPack,
} from "../packages/rules/src/mods/pack.ts";
import {
  installModules,
  moduleId,
  registerPack,
} from "../packages/rules/src/mods/register.ts";
import { fromOfficial, emptyPack } from "../apps/web/src/creator/model.ts";
import type { GameState } from "../packages/rules/src/types.ts";

const SEATS = ["a", "b", "c"].map((id) => ({ id, name: id }));
const official = originals();
/** Every official card that can be replaced, each kept exactly as it is. */
const standIns = (Object.keys(official) as CardKind[])
  .filter((kind) => kind !== "entrepreneur")
  .flatMap((kind) =>
    official[kind].map((o) => {
      const card = fromOfficial(emptyPack(), kind, o.id);
      return { ...card, id: `same-${card.id}` };
    }),
  );
const pack = (...cards: ModuleDef[]): CardPack => ({
  format: PACK_FORMAT,
  name: "测试",
  images: {},
  cards,
});
const liskarm: ModuleDef = {
  ...fromOfficial(emptyPack(), "role", "liskarm"),
  id: "changed",
  name: "雷蛇改",
};
liskarm.roles![0] = {
  ...liskarm.roles![0],
  id: "changed",
  name: "雷蛇改",
  strategyText: "获得 7 金券。",
  strategy: [{ do: "gain", res: { cash: 7 } }],
};

describe("替换官方卡", () => {
  it("七名起始角色和其他官方卡都能替换", () => {
    expect(official.role.length).toBeGreaterThanOrEqual(23);
    for (const role of BASE_ROLES)
      expect(official.role.map((r) => r.id)).toContain(role.id);
    for (const card of standIns) expect(inspect(pack(card))).toEqual([]);
  });

  it("沿用原效果的替身和官方卡打出一样的局", () => {
    // Parts without an official version start empty, and Rhodes Island has a
    // second board: those are never the same as the original.
    const kept = (Object.keys(official) as CardKind[])
      .flatMap((kind) => official[kind].map((o) => ({ ...o, kind })))
      .filter((o) => o.kind !== "entrepreneur" && !o.fixed && o.id !== "rhodes")
      .map((o) => {
        const card = standIns.find(
          (c) => c.kind === o.kind && c.replaces === o.id,
        )!;
        // The official id behind the prefix, so both games read the same.
        const text = JSON.stringify(card).replaceAll(
          `"id":"${card.id.slice(5)}"`,
          `"id":"${o.id}"`,
        );
        return { ...(JSON.parse(text) as ModuleDef), id: card.id };
      });
    expect(kept.length).toBeGreaterThan(50);
    installModules(
      kept.map((card) =>
        compile(card, { module: card.id, id: (name) => "fan-r-" + name }),
      ),
    );
    const play = (seed: number, swapped: boolean) => {
      let g = createGame(SEATS, {
        seed,
        expansion: true,
        oripathy: seed % 2 === 0,
        fanCards: swapped ? kept.map((c) => c.id) : [],
      });
      let r = seed * 7919 + 1;
      const random = () => (r = (r * 48271) % 2147483647) / 2147483647;
      const trail: string[] = [];
      while (g.phase !== "finished" && trail.length < 4000) {
        const id = SEATS.find((s) => getLegalActions(g, s.id).length)!.id;
        const all = getLegalActions(g, id);
        g = applyCommand(g, id, all[Math.floor(random() * all.length)].command);
        trail.push(
          JSON.stringify(
            g.players.map((p) => projectView(g, p.id)),
            (key, v) =>
              key === "replacedCards" || key === "companyStocks"
                ? undefined
                : v,
          )
            .replaceAll("fan-r-", "")
            // Which effect of a company is listed, not how it is worded.
            .replace(/(· \d 级：)[^"]*/g, "$1"),
        );
      }
      return trail;
    };
    for (const seed of [1, 2]) {
      const before = play(seed, false);
      const after = play(seed, true);
      expect(after.findIndex((v, n) => v !== before[n])).toBe(-1);
      expect(after).toHaveLength(before.length);
    }
  }, 60000);

  it("改过效果的起始角色顶替官方那张，仍算起始角色", () => {
    const hash = registerPack(pack(liskarm));
    const id = `fan-m${hash}-changed`;
    let g: GameState = createGame(SEATS, {
      seed: 5,
      fanCards: [moduleId(hash, "changed")],
    });
    for (const p of g.players) {
      expect(p.hand).toContain(id);
      expect(p.hand).not.toContain("liskarm");
      expect(p.hand).toHaveLength(5);
    }
    // The original is nowhere in this game, and untouched in any other.
    expect(JSON.stringify(g.players.map((p) => p.hand))).not.toContain(
      '"liskarm"',
    );
    expect(createGame(SEATS, { seed: 5 }).players[0].hand).toContain("liskarm");
    // Its new effect pays out, and the bots can finish a game with it.
    while (g.phase !== "actions")
      g = applyCommand(
        g,
        g.players.find((p) => getLegalActions(g, p.id).length)!.id,
        chooseBotCommand(
          projectView(
            g,
            g.players.find((p) => getLegalActions(g, p.id).length)!.id,
          ),
        )!,
      );
    g = structuredClone(g);
    const me = g.players[g.active];
    me.selected = id;
    me.hand = me.hand.filter((card) => card !== id);
    const cash = me.wallet.cash;
    g = applyCommand(g, me.id, { type: "role", mode: "strategy" });
    expect(g.players.find((p) => p.id === me.id)!.wallet.cash).toBe(cash + 7);
    for (let n = 0; g.phase !== "finished" && n < 5000; n++) {
      const actor = g.players.find((p) => getLegalActions(g, p.id).length)!;
      g = applyCommand(
        g,
        actor.id,
        chooseBotCommand(projectView(g, actor.id))!,
      );
    }
    expect(g.phase).toBe("finished");
  }, 30000);
});
