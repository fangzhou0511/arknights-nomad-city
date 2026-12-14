import { afterEach, describe, expect, it } from "vitest";
import { createGame } from "../packages/rules/src/engine.ts";
import {
  FACILITY_BY_ID,
  OPERATIVES,
  PATTERN_BY_ID,
  ROLE_BY_ID,
} from "../packages/rules/src/data.ts";
import {
  ENTREPRENEURS,
  ORIPATHY_OPERATIVES,
} from "../packages/rules/src/oripathy-data.ts";
import { FAN_MODULES } from "../packages/rules/src/fan/index.ts";
import type { FanModule, FanRole } from "../packages/rules/src/fan/types.ts";
import {
  FAN_CARDS,
  fanAllowed,
  fanMode,
  fanReady,
} from "../packages/shared/fan-cards.ts";

const seats = ["a", "b", "c"].map((id) => ({ id, name: id }));
const original = [...FAN_MODULES];
afterEach(() => {
  FAN_MODULES.splice(0, Infinity, ...original);
});
/** Puts a stand-in in the place of a card's plug-in. */
const standIn = (module: FanModule) => {
  const at = FAN_MODULES.findIndex((m) => m.id === module.id);
  FAN_MODULES.splice(at < 0 ? FAN_MODULES.length : at, at < 0 ? 0 : 1, module);
};
const games = (config: object, count = 200) =>
  Array.from({ length: count }, (_, i) =>
    createGame(seats, { ...config, seed: (i + 1) * 7919 }),
  );
const facilities = (g: ReturnType<typeof createGame>) => [
  ...g.market,
  ...g.facilityDeck,
];

const roleStandIn = (id: string): FanRole => ({
  card: ROLE_BY_ID[id],
  skills: ["策略", "计谋"],
  strategy: () => [],
  tactic: () => [],
});

describe("同人卡加入牌池", () => {
  // Cards of the Oripathy box stand in for fan cards at an expansion table,
  // where they are otherwise absent.
  const standIns = () => {
    standIn({
      id: "role-191",
      roles: [roleStandIn("o-silence"), roleStandIn("o-ceobe")],
    });
    standIn({
      id: "facility-black-market",
      facilities: [{ card: FACILITY_BY_ID["o-settlement"] }],
    });
  };
  const chosen = ["role-191", "facility-black-market", "pattern-086-1"];

  it("没选、或只选了未实装的卡，开局与原来完全一样", () => {
    const unready = FAN_CARDS.map((card) => card.id).filter(
      (id) => !fanReady(id),
    );
    for (const config of [
      {},
      { expansion: true },
      { oripathy: true, expert: true },
    ])
      for (const seed of [1, 52, 9001])
        expect(
          createGame(seats, { ...config, seed, fanCards: [...unready, "x"] }),
        ).toEqual(createGame(seats, { ...config, seed }));
  });

  it("角色与设施混洗后抽回原数量，新旧牌都可能留下或换下", () => {
    standIns();
    const plain = createGame(seats, { expansion: true, seed: 1 });
    const mixed = games({ expansion: true, fanCards: chosen });
    const roles = new Map<string, number>();
    const copies = new Set<string>();
    let fullSets = 0;
    for (const g of mixed) {
      expect(g.operativeDeck).toHaveLength(OPERATIVES.length);
      expect(new Set(g.operativeDeck).size).toBe(OPERATIVES.length);
      expect(facilities(g)).toHaveLength(facilities(plain).length);
      expect(new Set(facilities(g)).size).toBe(facilities(plain).length);
      for (const id of g.operativeDeck) roles.set(id, (roles.get(id) ?? 0) + 1);
      const fan = facilities(g).filter((id) => id.startsWith("o-settlement@"));
      for (const id of fan) copies.add(id);
      if (fan.length === 3) fullSets++;
    }
    expect([...roles.keys()].sort()).toEqual(
      [...OPERATIVES.map((r) => r.id), "o-silence", "o-ceobe"].sort(),
    );
    // Each of the ten operatives stays in 8 of 10 games on average.
    for (const count of roles.values()) {
      expect(count).toBeGreaterThan(130);
      expect(count).toBeLessThan(190);
    }
    expect(copies.size).toBe(3);
    expect(fullSets).toBeLessThan(mixed.length);
  });

  it("感染者局的罗德岛牌堆仍是 16 张", () => {
    standIn({ id: "role-191", roles: [roleStandIn("o-flow-a")] });
    for (const g of games({ oripathy: true, fanCards: ["role-191"] }, 20))
      expect(g.operativeDeck).toHaveLength(
        OPERATIVES.length + ORIPATHY_OPERATIVES.length,
      );
  });

  it("城市样式进入同级样式池，仍抽 4 张Ⅰ级和 2 张Ⅱ级", () => {
    standIns();
    const mixed = games({ expansion: true, fanCards: chosen });
    for (const g of mixed)
      expect(g.patterns.map((id) => PATTERN_BY_ID[id].level)).toEqual([
        1, 1, 1, 1, 2, 2,
      ]);
    // One of five level-2 patterns, two drawn: about 40 percent of games.
    const seen = mixed.filter((g) =>
      g.patterns.includes("fan-large-platform"),
    ).length;
    expect(seen).toBeGreaterThan(50);
    expect(seen).toBeLessThan(110);
  });

  it("换下的牌不留在对局状态里，也不写进记录", () => {
    standIns();
    for (const g of games({ expansion: true, fanCards: chosen }, 30))
      for (const id of [...OPERATIVES.map((r) => r.id), "o-silence", "o-ceobe"])
        if (!g.operativeDeck.includes(id))
          expect(JSON.stringify(g)).not.toContain(`"${id}"`);
  });

  it("企业家加入可选名单，原来的都保留；没选时不出现", () => {
    standIn({ id: "entrepreneur-mizuki", entrepreneurs: ["fan-mizuki"] });
    const official = ENTREPRENEURS.map((v) => v.id);
    const config = { oripathy: true, expert: true, seed: 5 };
    expect(
      createGame(seats, { ...config, fanCards: ["entrepreneur-mizuki"] })
        .oripathy!.entrepreneurs,
    ).toEqual([...official, "fan-mizuki"]);
    expect(createGame(seats, config).oripathy!.entrepreneurs).toEqual(official);
  });
});

describe("同人卡需要的扩展", () => {
  const base = { expansion: false, oripathy: false, expert: true };
  it("选入时自动打开，不关闭已经打开的扩展", () => {
    expect(fanMode(["facility-city-cannon"], base)).toEqual(base);
    for (const id of ["role-191", "pattern-325", "facility-office-tower"])
      expect(fanMode([id], base)).toEqual({ ...base, expansion: true });
    const all = { expansion: true, oripathy: true, expert: true };
    expect(
      fanMode(["entrepreneur-mizuki"], { ...base, expert: false }),
    ).toEqual(all);
    expect(fanMode([], all)).toEqual(all);
  });
  it("关掉扩展时，只去掉用不上的卡", () => {
    const ids = ["entrepreneur-mizuki", "role-191", "facility-city-cannon"];
    expect(
      fanAllowed(ids, { expansion: true, oripathy: true, expert: false }),
    ).toEqual(["role-191", "facility-city-cannon"]);
    expect(fanAllowed(ids, base)).toEqual(["facility-city-cannon"]);
  });
});
