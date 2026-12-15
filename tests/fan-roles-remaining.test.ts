import { expect, it } from "vitest";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import { FACILITIES, ROLE_BY_ID } from "../packages/rules/src/data.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { fanReady } from "../packages/shared/fan-cards.ts";
import type { Command, GameState, Step } from "../packages/rules/src/types.ts";

const AMIYA_CASTER = "fan-amiya-caster";
const VIGIL = "fan-vigil";
const ARCHETTO = "fan-archetto";
const EXECUTOR = "fan-executor-alter";
const PROVISO = "fan-proviso";
const WARMIE = "fan-warmie";
const AMIYA_MEDIC = "fan-amiya-medic";
const THERESA = "fan-theresa";
const roles = [
  ["role-238", AMIYA_CASTER],
  ["role-229", VIGIL],
  ["role-193", ARCHETTO],
  ["role-224", EXECUTOR],
  ["role-225", PROVISO],
  ["role-191", WARMIE],
  ["role-237", AMIYA_MEDIC],
  ["role-217", THERESA],
] as const;

function choose(state: GameState, optionId: string) {
  expect(
    state.decision?.options.map((option) => option.id),
    state.decision?.title,
  ).toContain(optionId);
  return applyCommand(state, state.decision!.playerId, {
    type: "choose",
    optionId,
  });
}

function table(oripathy = false) {
  let state = createGame(
    ["p0", "p1", "p2"].map((id) => ({ id, name: id })),
    { expansion: true, oripathy, seed: 42, fanCards: roles.map(([id]) => id) },
  );
  while (state.phase !== "actions")
    state = choose(state, state.decision!.options[0].id);
  state.active = state.first = 0;
  state.players[0].roleUsedThisTurn = false;
  state.players[0].wallet = {
    rock: 10,
    ore: 10,
    iron: 10,
    prime: 2,
    cash: 50,
    score: 0,
  };
  for (const site of Object.values(state.sites)) site.slots.fill(null);
  return state;
}

function play(state: GameState, role: string, mode = "tactic") {
  state.players[0].selected = role;
  return applyCommand(state, "p0", { type: "role", mode });
}

function run(state: GameState, kind: Step["kind"], data?: Step["data"]) {
  state.decision = {
    playerId: "p0",
    kind: "test",
    title: "结算",
    options: [
      { id: "go", label: "结算", steps: [{ kind, actor: "p0", data }] },
    ],
  };
  return choose(state, "go");
}

function first(state: GameState) {
  return choose(state, state.decision!.options[0].id);
}

function persistent(state: GameState, role: string, markers = 0) {
  state.players[0].persistent.push({ roleId: role, markers, stash: [] });
}

it.each([...roles, ["role-335", "fan-fiammetta"]] as const)(
  "%s 的两种双用顺序都能完成，选择中途存档可恢复",
  (_, role) => {
    for (const mode of ["strategy-tactic", "tactic-strategy"]) {
      let state = table();
      state.players[0].discard = [state.players[0].hand.pop()!];
      state.sites[state.board.roads[0].id].slots[0] = "p0";
      state = play(state, role, mode);
      for (let n = 0; state.decision; n++) {
        expect(n).toBeLessThan(70);
        const saved = JSON.parse(JSON.stringify(state)) as GameState;
        const option =
          state.decision.options.find((option) => option.id === "done") ??
          state.decision.options[0];
        state = choose(state, option.id);
        expect(JSON.parse(JSON.stringify(state))).toEqual(
          JSON.parse(JSON.stringify(choose(saved, option.id))),
        );
      }
      const player = state.players[0];
      expect(player.selected).toBeNull();
      expect(
        [
          ...player.discard,
          ...player.removed,
          ...player.persistent.map((effect) => effect.roleId),
        ].filter((id) => id === role),
      ).toHaveLength(1);
    }
  },
);

it("八张角色都以罗德岛干员登记", () => {
  for (const [catalogue, role] of roles) {
    expect(fanReady(catalogue)).toBe(true);
    expect(ROLE_BY_ID[role]).toMatchObject({ operative: true });
  }
});

it.each([false, true])(
  "阿米娅·术士跳过入场付款仍留场，当回合可用基础资源提升（感染者=%s）",
  (oripathy) => {
    let state = table(oripathy);
    const company = state.activeEnterprises[0];
    state.players[0].enterprise[company] = 0;
    state = choose(play(state, AMIYA_CASTER), "skip");
    expect(state.players[0].persistent[0].roleId).toBe(AMIYA_CASTER);
    expect(state.players[0].wallet.cash).toBe(50);
    state = choose(run(state, "cleanup"), "basic");
    for (let i = 0; i < 3; i++) state = choose(state, "ore");
    state = choose(state, company);
    expect(state.players[0].wallet.ore).toBe(7);
    expect(state.players[0].enterprise[company]).toBe(1);
  },
);

it("伺夜可选零直接弃牌，也可在收尾连续移除，最后一个标记用完即弃牌", () => {
  let state = choose(play(table(), VIGIL), "0");
  expect(state.players[0].discard).toContain(VIGIL);
  expect(state.players[0].persistent).toEqual([]);

  state = table();
  const roads = state.board.roads.slice(0, 3);
  roads.forEach((road) => {
    state.sites[road.id].slots[0] = "p1";
  });
  state = run(choose(play(state, VIGIL), "3"), "cleanup");
  for (const road of roads) {
    state = choose(state, "pay");
    expect(state.decision?.kind).toBe("remove");
    state = choose(state, `${road.id}:0`);
    expect(state.sites[road.id].slots[0]).toBeNull();
  }
  expect(state.players[0].wallet.iron).toBe(7);
  expect(state.players[0].persistent).toEqual([]);
  expect(state.players[0].discard).toContain(VIGIL);
});

it("空弦骰子逐次结算，合作等级提升按实际级数、免费建设也给金券", () => {
  let state = table();
  state.randomState = 8192;
  state = play(state, ARCHETTO, "strategy");
  const rolled = () => state.log.filter(({ text }) => /^空弦掷出 /.test(text));
  expect(rolled()).toHaveLength(1);
  for (let guard = 0; state.decision && guard < 10; guard++)
    state = first(state);
  expect(rolled()).toHaveLength(2);

  state = table();
  persistent(state, ARCHETTO);
  const company = state.activeEnterprises[0];
  state.players[0].enterprise[company] = 4;
  state = run(state, "upgrade-at", { company, count: 2 });
  expect(state.players[0].enterprise[company]).toBe(5);
  expect(state.players[0].wallet.cash).toBe(51);
  state = first(run(state, "build", { free: true }));
  expect(state.players[0].wallet.cash).toBe(53);
});

it("圣约送葬人按资源点数量给资源，收尾离场后移除不会再给自己补标记", () => {
  let state = table();
  const [node] = state.board.nodes;
  const [road] = state.board.roads;
  Object.assign(state.sites[node.id], { resource: "rock", amount: 3 });
  state.sites[node.id].slots[0] = "p0";
  state.sites[road.id].slots[0] = "p1";
  state = play(state, EXECUTOR, "strategy");
  state = choose(state, `${node.id}:0`);
  state = choose(state, `${road.id}:0`);
  expect(state.players[0].wallet.rock).toBe(13);
  expect(state.players[0].wallet.cash).toBe(54);

  state = table(true);
  persistent(state, EXECUTOR, 6);
  const [left, right] = state.board.roads;
  state.sites[left.id].slots[0] = "p0";
  state.sites[right.id].slots[0] = "p1";
  state = choose(run(state, "remove-at", { slot: `${left.id}:0` }), "yes");
  expect(state.players[0].persistent[0].markers).toBe(7);
  state = choose(run(state, "cleanup"), "yes");
  state = choose(state, "remove");
  state = choose(state, `${right.id}:0`);
  expect(state.decision?.kind).toBe("executor-spend");
  state = choose(state, "done");
  expect(state.players[0].removed).toContain(EXECUTOR);
  expect(state.players[0].persistent).toEqual([]);
});

it("但书等所有人放置后才结算，每名符合条件的对手各获得一次奖励", () => {
  let state = table();
  const [site, second] = state.board.nodes.filter(
    (node) =>
      node.tier !== "red" &&
      node.slots >= 2 &&
      state.players.every((player) => player.city !== node.id),
  );
  state.sites[site.id].resource = "ore";
  state.sites[second.id].resource = "ore";
  const opponentBefore = state.players[1].wallet.cash;
  state = choose(play(state, PROVISO, "strategy"), `${site.id}:0`);
  state = choose(state, `${second.id}:0`);
  expect(state.players[0].wallet.score).toBe(0);
  state = choose(state, `${site.id}:1`);
  state = choose(
    state,
    state.decision!.options.find(
      (option) => option.target !== site.id && option.target !== second.id,
    )!.id,
  );
  expect(state.players[0].wallet.score).toBe(1);
  expect(state.players[1].wallet.cash).toBe(opponentBefore + 5);
});

it("但书的计谋附在另一快速行动之后，提升并触发后归还剩余标记", () => {
  let state = table();
  persistent(state, PROVISO, 2);
  state = play(state, "elysium", "strategy");
  state = first(state);
  expect(state.decision?.title).toContain("快速行动后");
  state = choose(state, "yes");
  expect(state.decision?.kind).toBe("upgrade-trigger");
  state = first(state);
  while (state.decision) state = first(state);
  expect(state.players[0].removed).toContain(PROVISO);
  expect(state.players[0].persistent).toEqual([]);
});

it("温米只减主要行动的费用，三次移除按当回合实际数量累计", () => {
  let state = table();
  persistent(state, WARMIE);
  state.players[0].wallet.ore = 2;
  const available = state.board.nodes.filter((node) => node.tier !== "red");
  const destinations = available.filter((node) => node.slots >= 2);
  const road = state.board.roads.find(
    (road) =>
      road.nodes.filter((id) => available.some((node) => node.id === id))
        .length >= 2 &&
      road.nodes.some((id) => destinations.some((node) => node.id === id)),
  )!;
  const to = road.nodes.find((id) =>
    destinations.some((node) => node.id === id),
  )!;
  const from = road.nodes.find(
    (id) => id !== to && available.some((node) => node.id === id),
  )!;
  state.players.slice(1).forEach((player) => {
    player.city = null;
  });
  state.players[0].city = from;
  state.sites[from].resource = "rock";
  state.sites[to].resource = "ore";
  state.sites[road.id].slots[0] = "p1";
  state.sites[to].slots[0] = "p1";
  state.sites[to].slots[1] = "p2";
  const view = projectView(state, "p0");
  expect(
    view.actions.find((action) => action.command.action === "city")?.label,
  ).toContain("2 源石");
  expect(
    view.cityDestinations?.find((target) => target.target === to)?.label,
  ).toContain("2 源石");
  expect(run(structuredClone(state), "city").decision).toBeNull();
  state = applyCommand(state, "p0", { type: "main", action: "city" });
  state = choose(state, `${road.id}:${to}`);
  state = first(state);
  state = first(state);
  expect(state.players[0].wallet.ore).toBe(0);
  expect(state.sites[road.id].slots[0]).toBe("p0");
  expect(state.players[0].fanCityRemovals).toBe(3);
  state = run(state, "cleanup");
  expect(state.players[0].removed).toContain(WARMIE);
});

it("阿米娅·医疗先锁定两张初始角色，锡人收回第二张后仍能结算它", () => {
  let state = table(true);
  state.players[0].hand = ["tinman", "elysium", "o-amiya", WARMIE];
  state.players[0].discard = [];
  state = choose(play(state, AMIYA_MEDIC), "yes");
  for (let i = 0; i < 6; i++) state = choose(state, "rock");
  expect(state.decision!.options.map((option) => option.id)).toEqual([
    "tinman",
    "elysium",
  ]);
  state = choose(state, "tinman");
  state = choose(state, "elysium");
  expect(state.players[0].discard).toEqual(["tinman", "elysium"]);
  state = choose(state, "tactic");
  state = choose(state, "cash");
  state = choose(state, "cash");
  expect(state.players[0].hand).toContain("elysium");
  state = choose(state, "strategy");
  if (state.decision?.kind === "least") state = first(state);
  expect(state.players[0].hand).toContain("elysium");
  expect(state.players[0].played?.map((card) => card.role)).toEqual([
    AMIYA_MEDIC,
    "tinman",
    "elysium",
  ]);
  expect(state.players[0].removed).toContain(AMIYA_MEDIC);
});

it("魔王的资源减免费用可以降到零，双用只记一次并在下回合消耗", () => {
  let state = table();
  const [road] = state.board.roads;
  const facility = FACILITIES.find(
    (card) =>
      !card.expansion &&
      !card.oripathy &&
      card.id !== "core" &&
      !card.id.startsWith("extension-") &&
      Object.values(card.cost).reduce((total, cost) => total + cost, 0) <= 3,
  )!;
  state.market = [`${facility.id}@0`];
  state.sites[road.id].slots[0] = "p0";
  state.players[0].wallet = {
    rock: 0,
    ore: 0,
    iron: 0,
    cash: 0,
    prime: 0,
    score: 0,
  };
  state = choose(play(state, THERESA, "strategy"), `${road.id}:0`);
  state = choose(
    state,
    state.decision!.options.find((option) => option.id.endsWith(":resources"))!
      .id,
  );
  expect(
    Object.values(state.players[0].built).some(
      (built) => built.cardId === facility.id,
    ),
  ).toBe(true);

  state = table();
  persistent(state, THERESA, 2);
  state = play(state, "tinman", "strategy-tactic");
  while (state.decision && !state.decision.title.includes("放置标记"))
    state = choose(
      state,
      state.decision.options.find(
        (option) => option.id === "no" || option.id === "cash",
      )?.id ?? state.decision.options[0].id,
    );
  state = choose(state, "yes");
  expect(state.decision).toBeNull();
  expect(state.players[0].persistent[0].markers).toBe(3);
  state = choose(run(state, "cleanup"), "yes");
  expect(state.players[0].fanDual?.round).toBe(state.round);
  state.phase = "actions";
  delete state.parallel;
  state.decision = null;
  state.queue = [];
  state.active = 0;
  state.first = 1;
  state = play(state, "tinman", "strategy-tactic");
  expect(state.players[0].fanDual).toBeUndefined();
});

it("魔王的双用机会可保留官方阿米娅，并且不用于流形角色", () => {
  const state = table(true);
  state.first = 1;
  state.oripathy!.pendingRulings = true;
  const player = state.players[0];
  player.selected = "tinman";
  player.coveredFlows = ["o-flow-a"];
  player.fanDual = { round: state.round, source: "魔王 · 赠与未来" };
  persistent(state, "o-amiya");
  const actions = projectView(state, player.id).actions;
  expect(
    actions.find((action) => action.id === "role:strategy-tactic")?.sources,
  ).toMatchObject([{ spent: false }, { name: "魔王 · 赠与未来", spent: true }]);
  expect(
    actions.find((action) => action.id === "role:flow:o-flow-a:strategy-tactic")
      ?.sources,
  ).toMatchObject([{ name: "阿米娅 · 合作协议", spent: true }]);
});

it.each([false, true])(
  "包含剩余角色的整局可结束并从指令重放（感染者=%s）",
  (oripathy) => {
    const additions: string[] = roles.map(([, role]) => role);
    const fiammetta = "fan-fiammetta";
    const prepare = () => {
      const state = table(oripathy);
      const [first, ...rest] = additions;
      state.operativeDeck = state.operativeDeck.filter(
        (role) => !additions.includes(role),
      );
      for (const player of state.players)
        player.hand = player.hand.filter((role) => !additions.includes(role));
      state.players[0].selected = first;
      state.players[1].selected = fiammetta;
      state.players[0].hand.push(...rest);
      return state;
    };
    let state = prepare();
    const history: { id: string; command: Command }[] = [];
    const used = new Set<string>();
    while (state.phase !== "finished") {
      expect(history.length).toBeLessThan(1600);
      const acting = state.players.find(
        (player) => projectView(state, player.id).actions.length > 0,
      )!;
      const view = projectView(state, acting.id);
      const nextRole = additions.find(
        (role) =>
          !used.has(role) &&
          view.actions.some(
            (action) => action.id === role || action.command.optionId === role,
          ),
      );
      const cover =
        state.phase === "select" && acting.id === "p0" && nextRole
          ? view.actions.find(
              (action) =>
                action.id === nextRole || action.command.optionId === nextRole,
            )
          : undefined;
      const role = acting.selected;
      const play =
        state.phase === "actions" &&
        role &&
        ((acting.id === "p0" && additions.includes(role)) ||
          (acting.id === "p1" && role === fiammetta))
          ? view.actions.find(
              (action) =>
                action.command.type === "role" &&
                action.command.mode === "tactic",
            )
          : undefined;
      if (play && role) used.add(role);
      const command =
        cover?.command ?? play?.command ?? chooseBotCommand(view)!;
      history.push({ id: acting.id, command });
      state = applyCommand(state, acting.id, command);
    }
    expect(used).toEqual(new Set([...additions, fiammetta]));
    let replay = prepare();
    for (const { id, command } of history)
      replay = applyCommand(replay, id, command);
    expect(replay).toEqual(state);
  },
  120000,
);
