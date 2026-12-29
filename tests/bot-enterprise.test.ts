import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import {
  draftScore,
  defaultValues,
  effectWorth,
  enterpriseScore,
  roleSidePreference,
  remainingTriggers,
  upgradeWorth,
} from "../packages/rules/src/bot-enterprise.ts";
import { ENTERPRISE_TEXT } from "../packages/rules/src/data.ts";
import type { GameState, PlayerView } from "../packages/rules/src/types.ts";

/** p0's view in an expansion game once every city is on the map. */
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
    )
      return structuredClone(view);
    game = applyCommand(game, view.me, chooseBotCommand(view)!);
  }
}

const value = defaultValues();
const me = (view: PlayerView) => view.players.find((p) => p.id === view.me)!;
function withCompanies(view: PlayerView, levels: Record<string, number>) {
  view.activeEnterprises = Object.keys(levels);
  me(view).enterprise = { ...levels };
  return view;
}

describe("企业型人机的企业估值", () => {
  it("建设推演只给新解锁的后续触发估值，终局不重复计升级奖励", () => {
    const view = withCompanies(board(), { bank: 3, rim: 1 });
    view.round = 2;
    const early = remainingTriggers(view, { bank: 4, rim: 1 });
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThanOrEqual(2);
    expect(remainingTriggers(view, { bank: 3, rim: 1 })).toBe(0);
    view.round = 8;
    expect(remainingTriggers(view, { bank: 4, rim: 2 })).toBe(0);
  });
  it("触发特效时选收益最高的一级，而不是总选 1 级", () => {
    const view = withCompanies(board(), { bank: 5, mama: 0 });
    const fire = (level: number) =>
      enterpriseScore(view, "trigger", `bank:${level}`, "", value)!;
    expect(fire(4)).toBeGreaterThan(fire(3));
    expect(fire(3)).toBeGreaterThan(fire(1));
  });

  it("约翰老妈 4 级付得起 25 金券才算满额，付不起只算一部分", () => {
    const view = withCompanies(board(), { mama: 4 });
    me(view).wallet = { ...me(view).wallet, cash: 30 };
    const rich = effectWorth(view, "mama", 4, value);
    me(view).wallet = { ...me(view).wallet, cash: 5 };
    expect(effectWorth(view, "mama", 4, value)).toBeLessThan(rich);
    expect(rich).toBeGreaterThan(effectWorth(view, "mama", 3, value));
  });

  it("升级时优先能解锁更强特效或拿升级奖励的企业，早升比晚升值钱", () => {
    const view = withCompanies(board(), { bank: 3, rim: 1 });
    view.round = 2;
    const early = upgradeWorth(view, "bank", value);
    // 富森银行 4 级（得 1 分并让对手失 1 分）比雷姆必拓 2 级更值得升。
    expect(early).toBeGreaterThan(upgradeWorth(view, "rim", value));
    view.round = 8;
    expect(upgradeWorth(view, "bank", value)).toBeLessThan(early);
  });

  it("缺资源造高分设施时，能产这种资源的特效临时更值钱", () => {
    const view = withCompanies(board(), { raythean: 1 });
    me(view).wallet = { ...me(view).wallet, ore: 20 };
    const stocked = effectWorth(view, "raythean", 1, value);
    view.market = ["administration@0"];
    me(view).wallet = { ...me(view).wallet, ore: 0 };
    expect(effectWorth(view, "raythean", 1, value)).toBeGreaterThan(stocked);
  });

  it("凯尔希前期用策略升两级，企业高了以后用计谋一次触发全部特效", () => {
    const view = withCompanies(board(), { bank: 1, mama: 0 });
    me(view).selected = "kaltsit";
    view.round = 2;
    expect(roleSidePreference(view)).toBe("strategy");
    me(view).enterprise = { bank: 5, mama: 0 };
    me(view).wallet = { ...me(view).wallet, cash: 0 };
    view.round = 7;
    expect(roleSidePreference(view)).toBe("tactic");
  });

  it("玛恩纳照常用策略，只在差一点资源造高分设施时用计谋救急", () => {
    const view = withCompanies(board(), { bank: 1 });
    me(view).selected = "mlynar";
    view.market = ["administration@0"];
    me(view).wallet = {
      rock: 20,
      ore: 20,
      iron: 20,
      cash: 50,
      prime: 0,
      score: 0,
    };
    expect(roleSidePreference(view)).toBeNull();
    // Far short: the tactic's one of each does not bridge it.
    me(view).wallet = {
      rock: 0,
      ore: 0,
      iron: 0,
      cash: 50,
      prime: 0,
      score: 0,
    };
    expect(roleSidePreference(view)).toBeNull();
    // One 源岩 and one 源石 short of 行政中心 (3 each): the tactic bridges it.
    me(view).wallet = {
      rock: 2,
      ore: 2,
      iron: 3,
      cash: 50,
      prime: 0,
      score: 0,
    };
    expect(roleSidePreference(view)).toBe("tactic");
  });

  it("开局选企业按实测：雷神工业胜过约翰老妈，罗德岛在场时富森银行更值钱", () => {
    const view = board();
    view.activeEnterprises = ["rim"];
    expect(draftScore(view, "raythean", value)).toBeGreaterThan(
      draftScore(view, "mama", value),
    );
    const alone = draftScore(view, "bank", value);
    view.activeEnterprises = ["rhodes"];
    expect(draftScore(view, "bank", value)).toBeGreaterThan(alone);
  });

  it("没测过的自制企业按估算强度和已测企业比较", () => {
    const view = board();
    ENTERPRISE_TEXT.custom = "1 级：获得 3 分。\n2 级：获得 3 分。";
    ENTERPRISE_TEXT.weak = "1 级：获得 1 金券。";
    try {
      expect(draftScore(view, "custom", value)).toBeGreaterThan(
        draftScore(view, "weak", value),
      );
    } finally {
      delete ENTERPRISE_TEXT.custom;
      delete ENTERPRISE_TEXT.weak;
    }
  });

  it("没见过的自制企业按牌面文字估值", () => {
    const view = withCompanies(board(), { custom: 3 });
    ENTERPRISE_TEXT.custom = "1 级：获得 6 金券。\n3 级：获得 2 分。";
    try {
      expect(effectWorth(view, "custom", 3, value)).toBe(2 * value.score);
      expect(effectWorth(view, "custom", 1, value)).toBeCloseTo(6 * value.cash);
    } finally {
      delete ENTERPRISE_TEXT.custom;
    }
  });
});
