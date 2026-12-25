import { describe, expect, it } from "vitest";
import { formula } from "../packages/rules/src/mods/formula.ts";
import { EXAMPLES } from "../packages/rules/src/mods/examples.ts";
import {
  originals,
  type CardKind,
} from "../packages/rules/src/mods/originals.ts";
import { inspect, PACK_FORMAT } from "../packages/rules/src/mods/pack.ts";
import { registerPack } from "../packages/rules/src/mods/register.ts";
import {
  createBench,
  ME,
  newReport,
  outcome,
  playGame,
  runTest,
  START,
} from "../apps/web/src/creator/bench.ts";
import {
  adopt,
  at,
  emptyPack,
  fromOfficial,
  insert,
  KINDS,
  newBlock,
  namesAt,
  newCard,
  packSize,
  put,
  RECIPES,
  relocate,
  slotsOf,
  withoutSpare,
} from "../apps/web/src/creator/model.ts";
import { soundName, wav } from "../apps/web/src/creator/sounds.ts";
import { SCENARIO_EXAMPLES } from "../packages/rules/src/mods/examples-scenario.ts";
import { faceless } from "../apps/web/src/creator/pictures.ts";
import {
  describe as told,
  fromCondition,
  print,
  read,
  toCondition,
} from "../apps/web/src/creator/words.ts";
import { BLOCKS } from "../packages/rules/src/mods/blocks.ts";
import { applyCommand, getLegalActions } from "../packages/rules/src/engine.ts";

describe("创作台", () => {
  it("拍卖和同时选择后面的积木能用到结果，说明里不留英文名", () => {
    const { guild } = SCENARIO_EXAMPLES;
    const slots = slotsOf(guild).filter((s) => at(guild, s.path));
    const text = slots
      .flatMap((s) => told(at(guild, s.path), s.path))
      .map((l) => l.text)
      .join("\n");
    expect(text).toContain("拍下的玩家获得 1 至纯源石");
    expect(text).toContain("没人出价时");
    expect(text).not.toMatch(/winner|answers|price/);
    const of = (kind: string) => {
      const slot = slots.find((s) =>
        (at(guild, s.path) as { do: string }[]).some((b) => b.do === kind),
      )!;
      const list = at(guild, slot.path) as { do: string }[];
      return `${slot.path}.${list.findIndex((b) => b.do === kind)}`;
    };
    expect(namesAt(guild, `${of("auction")}.won.0`)).toEqual(
      expect.arrayContaining(["winner", "price"]),
    );
    expect(namesAt(guild, `${of("auction")}.none.0`)).not.toContain("winner");
    const vote = of("together");
    expect(namesAt(guild, vote)).not.toContain("answers");
    expect(namesAt(guild, vote.replace(/\d+$/, "9"))).toContain("answers");
  });
  it("音效取得到合法的名字，算进卡包大小，没用到的不发出去", () => {
    expect(soundName("敲 钟!.mp3", {})).toBe("敲钟");
    expect(soundName("敲钟.wav", { 敲钟: "" })).toBe("敲钟-2");
    expect(soundName("!!.ogg", {})).toBe("音效");
    const file = wav(new Float32Array(10));
    expect(file).toHaveLength(64);
    const sound = `data:audio/wav;base64,${btoa(String.fromCharCode(...file))}`;
    const card = newCard(emptyPack(), "role");
    const pack = {
      ...emptyPack(),
      sounds: { 用到: sound, 没用: sound },
      cards: [put(card, "roles.0.strategy", [{ do: "sound", name: "用到" }])],
    };
    expect(packSize(pack)).toBe(sound.length * 2);
    expect(Object.keys(withoutSpare(pack).sounds!)).toEqual(["用到"]);
  });
  it("每种卡的空白模板和官方卡替身都能直接用，只差图片时会自动画", () => {
    let pack = emptyPack();
    for (const { id } of KINDS)
      pack = { ...pack, cards: [...pack.cards, newCard(pack, id)] };
    expect(inspect(faceless(pack))).toEqual([]);
    const official = originals();
    for (const { id } of KINDS)
      for (const o of id === "scenario" ? [] : official[id]) {
        const card = fromOfficial(emptyPack(), id as CardKind, o.id);
        expect(inspect({ ...emptyPack(), cards: [card] }), o.name).toEqual([]);
      }
  });
  it("同一张示例加两次，编号自动错开", () => {
    let pack = emptyPack();
    for (const card of [EXAMPLES["company-babel"], EXAMPLES["company-babel"]])
      pack = { ...pack, cards: [...pack.cards, adopt(pack, card)] };
    expect(inspect(pack)).toEqual([]);
  });
  it("调色板里的每块积木和常用组合都有可用的初始设置", () => {
    const blocks = [
      ...Object.keys(BLOCKS).map((kind) => [newBlock(kind)]),
      ...RECIPES.map((r) => r.blocks),
    ];
    for (const strategy of blocks) {
      expect(told(strategy, "").length).toBeGreaterThan(0);
      for (const line of told(strategy, "")) expect(line.text).not.toBe("");
    }
  });
  it("示例里的每个式子改写后意思不变，说明里没有空行", () => {
    let count = 0;
    const visit = (v: unknown): void => {
      if (typeof v === "string") {
        const ast = read(v);
        if (!ast || ast[0] === "id") return;
        count++;
        expect(formula(print(ast)), v).toEqual(ast);
        const back = fromCondition(
          toCondition(v, new Set(["round"]), new Set()),
        );
        expect(formula(back), v).toEqual(ast);
      } else if (v && typeof v === "object") Object.values(v).forEach(visit);
    };
    for (const card of Object.values(EXAMPLES)) {
      visit(card);
      for (const slot of slotsOf(card)) {
        const blocks = at(card, slot.path);
        if (Array.isArray(blocks))
          for (const line of told(blocks, slot.path))
            expect(line.text.trim(), slot.path).not.toBe("");
      }
    }
    expect(count).toBeGreaterThan(300);
  });
  it("积木可以插入和搬动，不会搬进自己里面", () => {
    const start = { list: [{ do: "a", then: [{ do: "b" }] }, { do: "c" }] };
    const added = insert(start, "list", 1, { do: "d" });
    expect(added.list.map((v) => v.do)).toEqual(["a", "d", "c"]);
    expect(start.list).toHaveLength(2);
    const moved = relocate(added, "list.2", "list", 0);
    expect(moved.list.map((v) => v.do)).toEqual(["c", "a", "d"]);
    const inside = relocate(start, "list.0", "list.0.then", 0);
    expect(inside).toEqual(start);
  });
  it("试玩台摆好局面就能用这张卡，走过的步骤可以重走核对", () => {
    const card = EXAMPLES["role-221"];
    const pack = {
      format: PACK_FORMAT,
      name: "试玩",
      images: {},
      cards: [card],
    } as const;
    const hash = registerPack({ ...pack, cards: [card] });
    let g = createBench(card, hash, START);
    expect(g.players[0].id).toBe(ME);
    expect(g.players[0].selected).toContain(hash);
    const moves = [];
    for (let i = 0; i < 6; i++) {
      const id = g.players.find((p) => getLegalActions(g, p.id).length)!.id;
      const { command } = getLegalActions(g, id)[0];
      moves.push({ id, command });
      g = applyCommand(g, id, command);
    }
    const kept = {
      name: "一",
      card: card.id,
      hash,
      setup: START,
      moves,
      expect: outcome(g),
    };
    expect(runTest(card, hash, kept)).toEqual([]);
    expect(
      runTest(card, hash, {
        ...kept,
        expect: ["别的", ...kept.expect.slice(1)],
      }),
    ).toHaveLength(2);
    const report = newReport();
    for (const _ of playGame(card, hash, { ...START, seed: 3 }, report));
    expect(report).toMatchObject({ games: 1, finished: 1 });
    expect(report.uses.size).toBeGreaterThan(0);
  }, 30000);
});
