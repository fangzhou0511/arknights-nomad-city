import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
  regionStandings,
} from "../packages/rules/src/engine.ts";
import { rankBotActions } from "../packages/rules/src/bot.ts";
import { facilityEffects } from "../packages/rules/src/fan/index.ts";
import { registerCards } from "../packages/rules/src/mods/register.ts";
import type { Block } from "../packages/rules/src/mods/blocks.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";
import { install, start } from "./fixtures/scenario-pack.ts";
import { MODES } from "./fixtures/table-rules.ts";

const cannon = "fan-city-cannon";
const industrial = "industrial";
const entries: Record<string, Block[]> = {
  clone: [{ do: "remove", count: "2" }],
  one: [{ do: "remove" }],
  rival: [{ do: "remove", whose: "opponent", count: 2 }],
  own: [{ do: "remove", whose: "self" }],
  place: [{ do: "place", count: 2 }],
  upgrade: [{ do: "upgrade" }],
  score: [{ do: "gain", res: { score: 3 } }],
  refund: [{ do: "gain", res: { cash: 18 } }],
  both: [
    { do: "gain", res: { score: 1 } },
    { do: "remove", count: 2 },
  ],
  conditional: [
    { do: "gain", res: { score: 50 } },
    { do: "remove", when: "false" },
  ],
  restricted: [{ do: "remove", at: "oneSite" }],
  dynamic: [{ do: "remove", count: "round" }],
  other: [{ do: "gain", who: "opponent", res: { score: 10 } }],
  extra: [{ do: "remove", count: 1000000 }],
};
const card = (name: string) => "fan-mestimate-" + name;
registerCards("estimate", [
  {
    id: "facility-sample",
    kind: "facility",
    name: "测试",
    facilities: Object.entries(entries).map(([id, entry]) => ({
      id,
      name: id,
      image: "",
      copies: 1,
      color: "yellow",
      cost: { rock: 2, ore: 2, iron: 2 },
      cashCost: 18,
      points: 0,
      entry,
      text: "无关文字",
    })),
  },
]);

function table(owners: number[], state?: GameState) {
  let s =
    state ??
    createGame(
      ["p0", "p1"].map((id) => ({ id, name: id })),
      { seed: 42, expansion: true },
    );
  while (s.phase !== "actions")
    s = applyCommand(s, s.decision!.playerId, {
      type: "choose",
      optionId: s.decision!.options[0].id,
    });
  s.round = 8;
  for (const site of Object.values(s.sites)) site.slots.fill(null);
  for (const p of s.players) p.city = null;
  const slots = regionStandings(s)[0].sites.flatMap((id) =>
    s.sites[id].slots.map((_, i) => ({ id, i })),
  );
  owners.forEach((p, j) => {
    const { id, i } = slots[j];
    s.sites[id].slots[i] = s.players[p].id;
  });
  s.players[0].wallet = {
    rock: 0,
    ore: 0,
    iron: 0,
    prime: 0,
    cash: 24,
    score: 10,
  };
  return s;
}
function offers(s: GameState, ids: string[]) {
  s.market = ids.map((id) => id + "@t");
  return applyCommand(s, s.players[0].id, { type: "main", action: "build" });
}
function scores(
  view: PlayerView,
  difficulty: "normal" | "hard" | "easy" = "hard",
) {
  const ranking = rankBotActions(view, {
    difficulty,
    persona: "balanced",
    insight: true,
  });
  return (id: string) =>
    ranking.find((a) => a.action.command.optionId?.startsWith(id + "@"))!.score;
}
describe("按公开入场步骤估值", () => {
  it("同一局面，早期可收复的区块增益低于末轮", () => {
    const s = table([0, 1, 1]);
    for (const site of Object.values(s.sites)) site.amount = 0;
    const v = projectView(offers(s, [cannon, industrial]), "p0");
    const gap = (round: number) => {
      const score = scores({ ...v, round });
      return score(cannon) - score(industrial);
    };
    expect(gap(1)).toBeLessThan(gap(8));
    expect(gap(8)).toBeGreaterThan(0);
  });
  it("主要行动只看真能买的选项，保留能得分的其他建设", () => {
    const priority = (owners: number[], cash: number) => {
      const s = table(owners);
      s.patterns = [];
      s.market = [cannon + "@t", industrial + "@t"];
      s.players[0].wallet.cash = cash;
      const v = projectView(s, "p0");
      expect(
        v.buildTargets?.offers?.some((id) => id.startsWith(industrial + "@")),
      ).toBe(cash === 24);
      expect(projectView(s, "p1").buildTargets).toBeUndefined();
      return rankBotActions(v, {
        difficulty: "hard",
        persona: "balanced",
        insight: true,
      }).find((r) => r.action.command.action === "build")!.score;
    };
    expect(priority([0, 0], 18)).toBeLessThan(priority([], 18));
    expect(priority([], 18)).toBeLessThan(priority([0, 1, 1], 18));
    expect(priority([], 24)).toBe(priority([0, 1, 1], 18));
  });
  it.each(["normal", "hard"] as const)(
    "%s 同效果同价，争区值得拿，没目标或伤自己则不拿",
    (difficulty) => {
      for (const owners of [[0, 1, 1], [], [0], [0, 0], [0, 1]]) {
        const s = offers(table(owners), [
          industrial,
          cannon,
          card("clone"),
          card("both"),
        ]);
        const v = projectView(s, "p0");
        const copy = structuredClone(v);
        const score = scores(v, difficulty);
        expect(score(cannon)).toBeCloseTo(score(card("clone")));
        expect(score(cannon) > score(industrial)).toBe(owners.length === 3);
        expect(score(card("both")) - score(cannon)).toBeCloseTo(7);
        expect(v).toEqual(copy);
        expect(projectView(s, "p1").buildTargets).toBeUndefined();
      }
    },
  );
  it("第二次不能重复命中，限制归属准确，自己也会被迫移除", () => {
    const get = (owners: number[]) =>
      scores(
        projectView(
          offers(table(owners), [cannon, ...["one", "own", "rival"].map(card)]),
          "p0",
        ),
      );
    const single = get([1]);
    expect(single(cannon)).toBe(single(card("one")));
    const mixed = get([0, 1]);
    expect(mixed(cannon)).toBeLessThan(mixed(card("rival")));
    expect(mixed(card("own"))).toBeLessThan(mixed(card("rival")));
  });
  it("受保护的队友不在合法目标里", () => {
    const s = offers(
      table(
        [2, 1],
        start(
          4,
          install({ teams: { count: 2, score: "sum", safe: true } }),
          MODES.基础,
        ),
      ),
      [cannon],
    );
    const v = projectView(s, s.players[0].id);
    expect(v.buildTargets?.remove).toHaveLength(1);
    const [site, slot] = v.buildTargets!.remove![0].split(":");
    expect(v.sites[site].slots[Number(slot)]).toBe(s.players[1].id);
  });
  it("放置受库存限制，升级受等级上限限制", () => {
    const v = projectView(
      offers(table([1]), [card("place"), card("upgrade")]),
      "p0",
    );
    const initial = scores(v);
    const blocked = structuredClone(v);
    blocked.players[0].availableMarkers = 0;
    for (const c of blocked.activeEnterprises)
      blocked.players[0].enterprise[c] = 5;
    const capped = scores(blocked);
    expect(initial(card("place"))).toBeGreaterThan(capped(card("place")));
    expect(initial(card("upgrade"))).toBeGreaterThan(capped(card("upgrade")));
  });
  it("先合并支付和返还，再算终局资源阶梯", () => {
    const v = projectView(
      offers(table([]), [cannon, card("refund"), card("score")]),
      "p0",
    );
    const score = scores(v);
    expect(score(card("score")) - score(cannon)).toBeCloseTo(21);
    expect(score(card("refund"))).toBeGreaterThan(score(cannon));
    const free = structuredClone(v);
    free.actions.forEach((a) => (a.label = "免费"));
    expect(score(card("refund"))).toBeCloseTo(scores(free)(cannon));
  });
  it("可解的条件计入收益，限定地点、其他受益者与过多移除回退，简单档维持旧分", () => {
    const opaque = ["conditional", "restricted", "dynamic", "other"].map(card);
    for (const id of opaque) expect(facilityEffects(id)).toBeUndefined();
    const v = projectView(
      offers(table([0, 1, 1]), [...opaque, cannon, card("extra")]),
      "p0",
    );
    const normal = scores(v, "normal");
    const easy = scores(v, "easy");
    expect(normal(card("conditional"))).toBeGreaterThan(
      normal(card("restricted")),
    );
    for (const id of [...opaque.slice(1), card("extra")]) {
      expect(normal(id)).toBe(normal(card("restricted")));
      expect(easy(id)).toBe(easy(cannon));
    }
    expect(easy(card("conditional"))).toBe(easy(cannon));
  });
});
