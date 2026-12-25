import { afterEach, describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import { walletAfterBuild } from "../apps/web/src/build-preview.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import { FACILITY_BY_ID } from "../packages/rules/src/data.ts";
import { piecesOf } from "../packages/rules/src/fan/pieces.ts";
import type { Block } from "../packages/rules/src/mods/blocks.ts";
import {
  packTrouble,
  type ExpertDef,
  type ModuleDef,
  type PieceDef,
} from "../packages/rules/src/mods/compile.ts";
import {
  inspect,
  PACK_FORMAT,
  type CardPack,
} from "../packages/rules/src/mods/pack.ts";
import { moduleId, registerPack } from "../packages/rules/src/mods/register.ts";
import { emptyPack, newCard } from "../apps/web/src/creator/model.ts";
import type { GameState } from "../packages/rules/src/types.ts";

const SEATS = ["a", "b", "c"].map((id) => ({ id, name: id }));
const trouble: string[] = [];
const note = (_: string, text: string) => void trouble.push(text);
packTrouble.add(note);
afterEach(() => expect(trouble.splice(0)).toEqual([]));

/** An entrepreneur whose one main action does what a test is about. */
function expert(
  pieces: Record<string, PieceDef>,
  blocks: Block[],
  more: Partial<ExpertDef> = {},
): ModuleDef {
  const card = newCard(emptyPack(), "entrepreneur");
  return {
    ...card,
    id: "tester",
    ...(Object.keys(pieces).length ? { pieces } : {}),
    expert: {
      ...card.expert!,
      id: "tester",
      name: "测试员",
      image: "/assets/oripathy/1403.webp",
      dilemmas: card.expert!.dilemmas.map((d) => ({
        ...d,
        image: "/assets/oripathy/1381.webp",
      })) as ExpertDef["dilemmas"],
      on: {},
      scores: [],
      actions: [{ id: "go", label: "试一下", timing: "main", do: blocks }],
      ...more,
    },
  };
}
const packOf = (...cards: ModuleDef[]): CardPack => ({
  format: PACK_FORMAT,
  name: "测试",
  images: {},
  cards,
});
const actor = (g: GameState) =>
  g.players.find((p) => getLegalActions(g, p.id).length)?.id;
/** A table where the first player to act has the tested entrepreneur. */
function table(card: ModuleDef, seed = 5, ...others: ModuleDef[]) {
  const pack = packOf(card, ...others);
  expect(inspect(pack)).toEqual([]);
  const hash = registerPack(pack);
  let g = createGame(SEATS, {
    seed,
    oripathy: true,
    expert: true,
    fanCards: [card, ...others].map((c) => moduleId(hash, c.id)),
  });
  while (g.phase !== "actions" || g.decision || g.queue.length) {
    const id = actor(g)!;
    const own = getLegalActions(g, id).find((a) => a.label.includes("测试员"));
    g = applyCommand(
      g,
      id,
      own?.command ?? chooseBotCommand(projectView(g, id))!,
    );
  }
  g = structuredClone(g);
  const me = g.players[g.active];
  const holder = g.players.find((p) =>
    p.oripathy!.entrepreneur?.endsWith("tester"),
  );
  if (holder && holder !== me) {
    const mine = me.oripathy!;
    me.oripathy = holder.oripathy;
    holder.oripathy = mine;
  } else if (!holder) {
    me.oripathy!.entrepreneur = `fan-m${hash}-tester`;
  }
  Object.assign(me.wallet, { rock: 9, ore: 9, iron: 9, prime: 3, cash: 99 });
  return { g, me: me.id, kind: `${moduleId(hash, card.id)}/`, hash };
}
/** Uses the action and answers what comes up: by label, else the first. */
function use(g: GameState, id: string, ...answers: string[]) {
  const go = getLegalActions(g, id).find((a) => a.label.includes("试一下"));
  expect(go).toBeTruthy();
  g = applyCommand(g, id, go!.command);
  while (g.decision && g.decision.playerId === id) {
    const all = getLegalActions(g, id);
    const at = answers.findIndex((v) => all.some((a) => a.label.includes(v)));
    const pick =
      at < 0
        ? all[0]
        : all.find((a) => a.label.includes(answers.splice(at, 1)[0]))!;
    g = applyCommand(g, id, pick.command);
  }
  return g;
}
const player = (g: GameState, id: string) =>
  g.players.find((p) => p.id === id)!;
const mark: PieceDef = { label: "据点", color: "#c8553d", cap: 2 };

describe("卡包自己的特殊影响力", () => {
  it("放置、上限、不占玩家标记，牌桌上看得出来", () => {
    const { g, me, kind } = table(
      expert({ post: mark }, [{ do: "placePiece", piece: "post", count: 3 }]),
    );
    const before = projectView(g, me).players.find((p) => p.id === me)!;
    const next = use(g, me);
    const slots = piecesOf(next, me, `${kind}post`);
    expect(slots).toHaveLength(2);
    const view = projectView(next, me);
    expect(view.players.find((p) => p.id === me)!.availableMarkers).toBe(
      before.availableMarkers,
    );
    const [site, i] = slots[0].split(":");
    expect(view.sites[site].slots[Number(i)]).toBe(me);
    expect(view.pieces![slots[0]]).toEqual({ kind: `${kind}post`, by: me });
    // The action was the turn's main action, whatever its id is.
    expect(next.mainDone || next.players[next.active].id !== me).toBe(true);
  });

  it("用掉玩家标记的那种会占用标记", () => {
    const { g, me } = table(
      expert({ post: { ...mark, marker: true } }, [
        { do: "placePiece", piece: "post" },
      ]),
    );
    const left = (s: GameState) =>
      projectView(s, me).players.find((p) => p.id === me)!.availableMarkers;
    expect(left(use(g, me))).toBe(left(g) - 1);
  });

  it("不属于任何人的棋子占住格子，但不算谁的影响力", () => {
    const { g, me, kind } = table(
      expert({ rock: { ...mark, neutral: true } }, [
        { do: "placePiece", piece: "rock" },
      ]),
    );
    const next = use(g, me);
    const [slot] = piecesOf(next, me, `${kind}rock`);
    expect(slot).toBeTruthy();
    const count = (s: GameState) =>
      projectView(s, me).regionStandings!.map((r) =>
        r.players.map((p) => p.influence),
      );
    expect(count(next)).toEqual(count(g));
  });

  it("算几个影响力、区块加成会算进区块", () => {
    const total = (def: PieceDef) => {
      const { g, me } = table(
        expert({ post: def }, [{ do: "placePiece", piece: "post" }]),
      );
      const sum = (s: GameState) =>
        projectView(s, me)
          .regionStandings!.flatMap((r) => r.players)
          .filter((p) => p.playerId === me)
          .reduce((n, p) => n + p.total, 0);
      return sum(use(g, me)) - sum(g);
    };
    const plain = total(mark);
    expect(plain).toBeGreaterThan(0);
    expect(total({ ...mark, weight: 3 })).toBe(plain * 3);
    expect(total({ ...mark, regionBonus: 2 })).toBeGreaterThan(plain);
  });

  it("移除、移动、换种类，以及跟着发生的效果", () => {
    const { g, me, kind } = table(
      expert(
        {
          post: {
            ...mark,
            on: {
              placed: [{ do: "gain", res: { rock: 1 } }],
              moved: [{ do: "gain", res: { ore: 1 } }],
              removed: [{ do: "gain", res: { iron: 1 } }],
            },
          },
          flag: { ...mark, label: "旗帜" },
        },
        [
          { do: "placePiece", piece: "post", count: 2 },
          { do: "movePiece", piece: "post", whose: "self" },
          { do: "removePiece", piece: "post", whose: "self" },
          { do: "turnPiece", slot: "first(pieces('post'))", piece: "flag" },
        ],
      ),
    );
    const next = use(g, me);
    const change = (["rock", "ore", "iron"] as const).map(
      (r) => player(next, me).wallet[r] - player(g, me).wallet[r],
    );
    expect(change).toEqual([2, 1, 1]);
    expect(piecesOf(next, me, `${kind}post`)).toHaveLength(0);
    expect(piecesOf(next, me, `${kind}flag`)).toHaveLength(1);
  });

  it("受保护的棋子，对手的移除效果选不到", () => {
    const offered = (rules: Partial<PieceDef>) => {
      const guard = newCard(emptyPack(), "role");
      guard.id = "guard";
      guard.pieces = { post: { ...mark, ...rules } };
      guard.roles![0].image = "/assets/roles/liskarm.webp";
      const { g, me, hash } = table(
        expert({}, [
          { do: "remove", whose: "any" },
          { do: "shift", whose: "opponent" },
        ]),
        5,
        guard,
      );
      const rival = g.players.find((p) => p.id !== me)!.id;
      for (const site of Object.values(g.sites)) site.slots.fill(null);
      const slot = "A-01:0";
      const mine = "B-01";
      g.sites[slot.slice(0, -2)].slots[0] = rival;
      g.sites[mine].slots[0] = me;
      g.sites[mine].slots[1] = rival;
      g.pieces = {
        [slot]: { kind: `${moduleId(hash, "guard")}/post`, by: rival },
      };
      const seen: boolean[] = [];
      let next = applyCommand(
        g,
        me,
        getLegalActions(g, me).find((a) => a.label.includes("试一下"))!.command,
      );
      while (next.decision?.playerId === me && seen.length < 2) {
        const all = getLegalActions(next, me);
        if (/移除|移动/.test(next.decision.title))
          seen.push(all.some((a) => a.command.optionId === slot));
        next = applyCommand(
          next,
          me,
          all.find((a) => a.command.optionId !== slot)!.command,
        );
      }
      return seen;
    };
    expect(offered({})).toEqual([true, true]);
    expect(offered({ safe: "true" })).toEqual([false, false]);
    expect(offered({ fixed: "true" })).toEqual([true, false]);
  });

  it("写错的地方检查时会指出来", () => {
    const wrong = (card: ModuleDef) =>
      inspect(packOf(card))
        .map((v) => v.text)
        .join("；");
    expect(wrong(expert({}, [{ do: "placePiece", piece: "post" }]))).toContain(
      "没有叫「post」的特殊影响力",
    );
    expect(
      wrong(expert({}, [{ do: "gain", res: { cash: "count(pieces('x'))" } }])),
    ).toContain("没有叫「x」的特殊影响力");
    expect(
      wrong(expert({ a: { ...mark, neutral: true, offered: "true" } }, [])),
    ).toContain("不属于任何人");
    expect(wrong(expert({ a: { ...mark, only: "true" } }, []))).toContain(
      "什么情况下可以选它",
    );
    expect(wrong(expert({ a: { ...mark, sign: "两字" } }, []))).toContain(
      "一个字",
    );
    expect(wrong(expert({ a: { ...mark, cap: 99 } }, []))).not.toBe("");
    expect(
      wrong(expert({}, [], { plans: [{ card: "core", copies: 1 }] })),
    ).toContain("没有这张设施");
    const role = newCard(emptyPack(), "role");
    role.roles![0] = {
      ...role.roles![0],
      image: "/assets/roles/liskarm.webp",
      strategy: [{ do: "planMove", mode: "swap" }],
    };
    expect(wrong(role)).toContain("图纸只有企业家能用");
  });
});

describe("企业家自己的图纸和叠建", () => {
  const plans = [{ card: "o-urban-red", copies: 2 }];
  it("开局的图纸公开可见，能换、能拿、能弃", () => {
    const { g, me } = table(
      expert(
        {},
        [
          { do: "planGain", from: "card", card: "'o-urban-blue'", count: 2 },
          { do: "planGain", from: "deck", count: 1 },
          { do: "planGain", from: "market", count: 1 },
          { do: "planDrop", bottom: true },
        ],
        { plans },
      ),
    );
    const own = (s: GameState) => player(s, me).oripathy!.blueprint;
    expect(own(g)).toHaveLength(2);
    const next = use(g, me);
    expect(own(next)).toHaveLength(5);
    expect(new Set(own(next)).size).toBe(5);
    const other = next.players.find((p) => p.id !== me)!.id;
    expect(
      projectView(next, other).players.find((p) => p.id === me)!.oripathy!
        .blueprint,
    ).toEqual(own(next));
  });

  it("从图纸建设，叠在自己的设施上，拆掉后露出下面那张", () => {
    const seen: string[] = [];
    const { g, me } = table(
      expert(
        {},
        [
          { do: "build", from: "plans", free: true },
          { do: "log", text: "叠了 {count(me.stacks)} 格" },
          { do: "demolish" },
        ],
        {
          plans,
          stack: { points: "any" },
          on: { built: [{ do: "gain", res: { cash: 5 }, when: "stacked" }] },
        },
      ),
    );
    const cash = player(g, me).wallet.cash;
    const core = Object.keys(player(g, me).built)[0];
    const at = `城市 ${Number(core) + 1} `;
    let next = applyCommand(
      g,
      me,
      getLegalActions(g, me).find((a) => a.label.includes("试一下"))!.command,
    );
    const over = getLegalActions(next, me).find((a) => a.label.includes(at))!;
    expect(over.label).toContain("叠建");
    next = applyCommand(next, me, over.command);
    while (next.decision?.playerId === me) {
      const all = getLegalActions(next, me);
      seen.push(next.decision.title);
      if (next.decision.kind === "demolish") {
        expect(player(next, me).built[core]).toMatchObject({
          cardId: "o-urban-red",
          layers: [{ cardId: "core" }],
        });
        expect(player(next, me).wallet.cash).toBeGreaterThanOrEqual(cash + 5);
      }
      next = applyCommand(
        next,
        me,
        (all.find((a) => a.command.optionId === core) ?? all[0]).command,
      );
    }
    expect(seen).toContain("选择要拆掉的设施");
    expect(player(next, me).built[core].cardId).toBe("core");
    expect(next.log.some((v) => v.text.includes("叠了 1 格"))).toBe(true);
  });

  it("要求分数更高时，叠不了分数低的", () => {
    const { g, me } = table(
      expert({}, [{ do: "build", free: true }], {
        stack: { points: "more", influence: true },
      }),
    );
    const next = structuredClone(g);
    const cell = "4";
    player(next, me).built[cell] = { cardId: "o-urban-blue", used: false };
    const asked = applyCommand(
      next,
      me,
      getLegalActions(next, me).find((a) => a.label.includes("试一下"))!
        .command,
    );
    const over = getLegalActions(asked, me).filter((a) =>
      a.command.optionId?.includes(`:${cell}:`),
    );
    const points = FACILITY_BY_ID["o-urban-blue"].points;
    for (const a of over)
      expect(
        FACILITY_BY_ID[a.command.optionId!.split("@")[0]].points,
      ).toBeGreaterThan(points);
  });

  it("给对手补贴时，建设后还剩多少先不写死", () => {
    const { g, me } = table(expert({}, [], { subsidy: "round >= 2" }));
    const rival = g.players.find((p) => p.id !== me)!.id;
    for (const p of g.players) p.wallet.rock = 5;
    const left = (round: number, id: string) =>
      walletAfterBuild({ ...projectView(g, id), round }, "1 源岩", "resources");
    expect(left(1, rival)).toBeTruthy();
    expect(left(2, rival)).toBeNull();
    expect(left(2, me)).toBeTruthy();
  });

  it("特殊影响力和图纸都有的企业家，人机能打完整局", () => {
    const card = expert(
      { post: { ...mark, offered: "true", free: "true" } },
      [
        { do: "placePiece", piece: "post" },
        { do: "planMove", mode: "swap", anyColour: true },
      ],
      { plans, stack: { points: "same" }, subsidy: "round >= 3" },
    );
    let { g } = table(card, 9);
    for (let n = 0; g.phase !== "finished" && n < 5000; n++) {
      const id = actor(g)!;
      g = applyCommand(g, id, chooseBotCommand(projectView(g, id))!);
    }
    expect(g.phase).toBe("finished");
  }, 30000);
});
