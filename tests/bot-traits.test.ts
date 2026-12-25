import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
  regionStandings,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import {
  measure,
  personaBonus,
  personaFit,
  standings,
} from "../packages/rules/src/bot-personas.ts";
import {
  cityRoad,
  hopsFromCity,
  regionStanding,
  siteHops,
} from "../packages/rules/src/bot-traits.ts";
import { FACILITY_BY_ID } from "../packages/rules/src/data.ts";
import type {
  Command,
  GameState,
  LegalAction,
  PlayerView,
} from "../packages/rules/src/types.ts";

/** p0's view once every city is on the map, with the map cleared of influence. */
function board(): PlayerView {
  const players = ["p0", "p1", "p2"].map((id) => ({ id, name: id }));
  let game: GameState = createGame(players, { expansion: true, seed: 31 });
  for (;;) {
    const view = players
      .map((p) => projectView(game, p.id))
      .find((v) => v.actions.length)!;
    if (
      view.me === "p0" &&
      game.round >= 2 &&
      game.players.every((p) => p.city)
    ) {
      const copy = structuredClone(view);
      for (const site of Object.values(copy.sites))
        site.slots = site.slots.map(() => null);
      return copy;
    }
    game = applyCommand(game, view.me, chooseBotCommand(view)!);
  }
}

function choice(
  id: string,
  target?: string,
  command?: Command,
  label = id,
): LegalAction {
  return {
    id,
    label,
    group: "choice",
    target,
    command: command ?? { type: "choose", optionId: id },
  };
}

const city = (view: PlayerView) =>
  view.players.find((p) => p.id === view.me)!.city!;
const free = (view: PlayerView, node: string) =>
  !view.players.some((p) => p.city === node);

describe("人机风格的差异化打法", () => {
  it("区控、得分估计和换路线按岩蹄安保合约归属计入影响力", () => {
    const game = createGame(
      ["p0", "p1"].map((id) => ({ id, name: id })),
      { oripathy: true, seed: 52 },
    );
    game.players[0].city = "B-01";
    game.players[1].city = "C-01";
    const target = "A-03";
    game.sites[target].slots[0] = "p0";
    game.oripathy!.security = ["A-01:0", "A-01:1", "A-02:0", "A-02:1"];
    const officialWinner = () =>
      regionStandings(game).find((r) => r.region === "A")!.winner;

    const withoutContract = projectView(game, "p0");
    expect(officialWinner()).toBe("p0");
    expect(regionStanding(withoutContract, target)).toEqual({
      mine: 1,
      strongest: 0,
    });

    game.oripathy!.contracts = ["p1"];
    const rivalContract = projectView(game, "p0");
    expect(officialWinner()).toBe("p1");
    expect(regionStanding(rivalContract, target)).toEqual({
      mine: 1,
      strongest: 2,
    });
    expect(measure(rivalContract).leads).toBe(
      measure(withoutContract).leads - 1,
    );
    expect(standings(rivalContract).get("p0")).toBe(
      standings(withoutContract).get("p0")! - 3,
    );
    expect(standings(rivalContract).get("p1")).toBe(
      standings(withoutContract).get("p1")! + 3,
    );
    expect(personaFit(rivalContract, "aggressive")).toBe(
      personaFit(withoutContract, "aggressive") + 0.5,
    );

    game.oripathy!.contracts = ["p0"];
    expect(officialWinner()).toBe("p0");
    expect(regionStanding(projectView(game, "p0"), target)).toEqual({
      mine: 3,
      strongest: 0,
    });
  });

  it("侵略型探索越远越好，保守型先把城市周围探一圈", () => {
    const view = board();
    const nodes = view.board.nodes
      .map((n) => n.id)
      .filter((n) => free(view, n));
    const near = nodes.find((n) => hopsFromCity(view, n) === 1)!;
    const far = nodes.find((n) => hopsFromCity(view, n) >= 4)!;
    const bonus = (persona: "aggressive" | "conservative", node: string) =>
      personaBonus(persona, view, choice(node, node), "explore", node);
    expect(bonus("aggressive", far)).toBeGreaterThan(bonus("aggressive", near));
    expect(bonus("conservative", near)).toBeGreaterThan(
      bonus("conservative", far),
    );
    // Two tolls (6 金券) or more make the aggressive seat think twice.
    const toll = (cost: number) =>
      personaBonus(
        "aggressive",
        view,
        choice(far, far, undefined, `${far} · 路费 ${cost} 金券`),
        "explore",
        far,
      );
    expect(toll(3)).toBe(bonus("aggressive", far));
    expect(toll(6)).toBe(toll(3) - 2);
  });

  it("侵略型移动城市时，能一次拆掉越多对手影响力越想走", () => {
    const view = board();
    const road = view.board.roads.find(
      (r) =>
        r.nodes.includes(city(view)) &&
        r.nodes.every((n) => n === city(view) || free(view, n)),
    )!;
    const node = road.nodes.find((n) => n !== city(view))!;
    const move = choice(`${road.id}:${node}`, node);
    const before = personaBonus("aggressive", view, move, "city", move.id);
    view.sites[road.id].slots[0] = "p1";
    view.sites[node].slots[0] = "p2";
    expect(personaBonus("aggressive", view, move, "city", move.id)).toBe(
      before + 5,
    );
    // Two pieces in reach make the city move itself the attraction.
    const main = choice("city", undefined, { type: "main", action: "city" });
    expect(personaBonus("aggressive", view, main, "", "city")).toBe(4);
  });

  it("保守型加固已有区块，侵略型只去抢对手占着的区块", () => {
    const view = board();
    const sites = [...view.board.nodes, ...view.board.roads];
    const regionOf = (id: string) => sites.find((s) => s.id === id)!.region;
    const regions = [...new Set(sites.map((s) => s.region))].filter(
      (r) =>
        !view.players.some((p) => p.city && regionOf(p.city) === r) &&
        sites.filter((s) => s.region === r).length >= 2,
    );
    const [held, empty] = regions;
    const [mine, next] = sites.filter((s) => s.region === held);
    view.sites[mine.id].slots[0] = "p0";
    // A site, not a road, so no road by the city adds its own lean.
    const target = view.board.nodes.find((s) => s.region === empty)!;
    const place = (persona: "aggressive" | "conservative", site: string) =>
      personaBonus(persona, view, choice(`${site}:0`, site), "place", "0");
    // One ahead: the conservative seat makes it two before spreading.
    expect(place("conservative", next.id)).toBeGreaterThan(0);
    expect(place("conservative", next.id)).toBeGreaterThan(
      place("conservative", target.id),
    );
    expect(place("aggressive", target.id)).toBe(0);
    // A rival's region where one more piece ties is worth a fight.
    view.sites[target.id].slots[0] = "p1";
    expect(place("aggressive", target.id)).toBe(3);
  });

  it("侵略型急着宣告且不碰Ⅱ级样式，建设型先做Ⅱ级样式", () => {
    const view = board();
    const declare = (pattern: string) =>
      choice(pattern, undefined, { type: "declare", patternId: pattern });
    const bonus = (persona: "aggressive" | "builder", pattern: string) =>
      personaBonus(persona, view, declare(pattern), "", pattern);
    expect(bonus("aggressive", "mobilize")).toBeGreaterThan(0);
    expect(bonus("aggressive", "efficient")).toBeLessThan(0);
    expect(bonus("builder", "efficient")).toBeGreaterThan(
      bonus("builder", "mobilize"),
    );
    // Money early pays the long explore routes; points alone can wait.
    view.round = 1;
    const early = bonus("aggressive", "commercial");
    expect(early).toBeGreaterThan(bonus("aggressive", "city-expansion"));
    view.round = 5;
    expect(bonus("aggressive", "commercial")).toBeLessThan(early);
  });

  it("保守型爱在只有航道的 R 区块布局", () => {
    const view = board();
    const placed = (road: { id: string }) =>
      personaBonus(
        "conservative",
        view,
        choice(`${road.id}:0`, road.id),
        "place",
        "0",
      );
    const cityRegions = new Set(
      view.players.map(
        (p) => view.board.nodes.find((n) => n.id === p.city)?.region,
      ),
    );
    const pair = view.board.roads
      .filter((r) => r.region === "R")
      .flatMap((r) =>
        view.board.roads
          .filter(
            (q) =>
              q.region !== "R" &&
              !cityRegions.has(q.region) &&
              siteHops(view, q.id) === siteHops(view, r.id) &&
              cityRoad(view, q.id) === cityRoad(view, r.id),
          )
          .map((q) => [r, q] as const),
      )[0];
    expect(pair).toBeDefined();
    const [rRoad, other] = pair!;
    expect(placed(rRoad)).toBe(placed(other) + 2);
  });

  it("建设型缺资源造不起高分设施时，先建产这种资源的设施", () => {
    const view = board();
    const me = view.players.find((p) => p.id === view.me)!;
    const build = (facility: string) => {
      const id = `${facility}@0:0:cash`;
      return personaBonus("builder", view, choice(id), "build", id);
    };
    view.market = ["administration@0"];
    me.wallet = { ...me.wallet, rock: 9, ore: 9, iron: 9 };
    const stocked = build("quarry-yellow");
    me.wallet = { ...me.wallet, rock: 0 };
    expect(build("quarry-yellow")).toBe(stocked + 3);
  });

  it("建设型供应区全是 0 分设施时，先想办法刷新供应区", () => {
    const view = board();
    const role = (id: string) =>
      personaBonus("builder", view, choice(id), "select-role", id);
    const zero = Object.values(FACILITY_BY_ID).find((c) => c.points === 0)!;
    const rich = Object.values(FACILITY_BY_ID).find(
      (c) => c.points >= 2 && !c.unique,
    )!;
    view.market = [`${zero.id}@0`];
    expect(role("texas")).toBe(3);
    const bury = personaBonus(
      "builder",
      view,
      choice(`${zero.id}@0`),
      "o:market-bottom",
      `${zero.id}@0`,
    );
    expect(bury).toBe(4);
    view.market = [`${zero.id}@0`, `${rich.id}@1`];
    expect(role("texas")).toBe(0);
  });

  it("建设型和别人共享资源点，不去拔资源点上别人的影响力", () => {
    const view = board();
    const node = view.board.nodes.find(
      (n) => free(view, n.id) && view.sites[n.id].slots.length >= 2,
    )!.id;
    view.sites[node] = { ...view.sites[node], resource: "rock", amount: 2 };
    const place = () =>
      personaBonus("builder", view, choice(`${node}:1`, node), "place", "1");
    const alone = place();
    view.sites[node].slots[0] = "p1";
    expect(place()).toBeGreaterThanOrEqual(1.5);
    expect(place()).toBeGreaterThan(alone);
    expect(
      personaBonus("builder", view, choice(`${node}:0`, node), "remove", "0"),
    ).toBe(-3);
  });

  it("企业型最后一回合建设：设施分低于资源掉档分才放弃", () => {
    const view = board();
    const me = view.players.find((p) => p.id === view.me)!;
    const zero = Object.values(FACILITY_BY_ID).find(
      (c) => c.points === 0 && c.effect === "none",
    )!;
    const rich = Object.values(FACILITY_BY_ID).find((c) => c.points >= 2)!;
    me.wallet = { ...me.wallet, iron: 6 };
    view.round = 8;
    const build = (card: string) =>
      personaBonus(
        "company",
        view,
        choice(`${card}@0:0`, undefined, undefined, "建设 · 6 异铁"),
        "build",
        `${card}@0:0`,
      );
    // Spending 6 iron drops one final point.
    expect(build(zero.id)).toBeLessThan(0);
    expect(build(rich.id)).toBeGreaterThanOrEqual(0);
  });

  it("企业型最后一回合精算资源分，差一点到下一档就去采", () => {
    const view = board();
    const me = view.players.find((p) => p.id === view.me)!;
    const node = view.board.nodes.find((n) => free(view, n.id))!.id;
    view.sites[node] = { ...view.sites[node], resource: "iron", amount: 1 };
    me.wallet = { ...me.wallet, iron: 5 };
    const harvest = () =>
      personaBonus("company", view, choice(node, node), "harvest", node);
    view.round = 7;
    const earlier = harvest();
    view.round = 8;
    expect(harvest()).toBe(earlier + 2);
  });
});
