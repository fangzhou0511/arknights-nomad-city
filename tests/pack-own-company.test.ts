/** Companies made in a pack are there for all of its cards to speak of. */
import { afterEach, describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import type { Block } from "../packages/rules/src/mods/blocks.ts";
import {
  packTrouble,
  type ModuleDef,
} from "../packages/rules/src/mods/compile.ts";
import { inspect, type CardPack } from "../packages/rules/src/mods/pack.ts";
import { moduleId, registerPack } from "../packages/rules/src/mods/register.ts";
import { cardWords } from "../packages/shared/ai-cards.ts";
import { clipCards, placeCards } from "../apps/web/src/creator/clip.ts";
import type { SideOf } from "../apps/web/src/creator/dilemma.ts";
import {
  followWords,
  keepNames,
  textPath,
} from "../apps/web/src/creator/follow-words.ts";
import {
  at,
  emptyPack,
  newCard,
  put,
  renamed,
} from "../apps/web/src/creator/model.ts";
import { addSkill } from "../apps/web/src/creator/skills.ts";
import { explainField, nameCompanies } from "../apps/web/src/creator/words.ts";

const trouble: string[] = [];
packTrouble.add((_, text) => void trouble.push(text));
afterEach(() => expect(trouble.splice(0)).toEqual([]));

const art = "/assets/oripathy/1381.webp";
const company = (): ModuleDef => {
  const card = newCard(emptyPack(), "company");
  return {
    ...card,
    name: "黑曜石工坊",
    company: { ...card.company!, name: "黑曜石工坊", image: art },
  };
};
const REF = "card('company')";
const facility = (entry: Block[]): ModuleDef => {
  const card = newCard(emptyPack(), "facility");
  return {
    ...card,
    facilities: [{ ...card.facilities![0], image: art, entry }],
  };
};
const packOf = (...cards: ModuleDef[]): CardPack => ({
  ...emptyPack("测试"),
  cards,
});
const A: SideOf = { round: 5, half: "a" };
const text = (def: ModuleDef) => String(at(def, textPath(A)));

describe("卡包里自己做的企业", () => {
  it("别的卡能问它的合作等级、提升它，也能让它加入本局", () => {
    const gainIf = (when: string, cash: number): Block => ({
      do: "gain",
      res: { cash },
      when,
    });
    const card = newCard(emptyPack(), "entrepreneur");
    const pack = packOf(
      {
        ...card,
        id: "tester",
        expert: {
          ...card.expert!,
          id: "tester",
          name: "测试员",
          image: art,
          dilemmas: card.expert!.dilemmas.map((d) => ({
            ...d,
            image: art,
          })) as never,
          on: {},
          scores: [],
          actions: [
            {
              id: "go",
              label: "试一下",
              timing: "main",
              do: [
                gainIf(`level(${REF}) >= 1`, 1),
                { do: "joinCompany", company: REF, who: "players" },
                { do: "upgradeAt", company: REF, count: 2 },
                gainIf(`level(${REF}) >= 2`, 20),
              ],
            },
          ],
        },
      },
      company(),
    );
    expect(inspect(pack)).toEqual([]);
    const hash = registerPack(pack);
    const id = `fan-m${hash}-company`;
    let g = createGame(
      ["a", "b", "c"].map((v) => ({ id: v, name: v })),
      {
        seed: 5,
        oripathy: true,
        expert: true,
        fanCards: pack.cards.map((v) => moduleId(hash, v.id)),
      },
    );
    const actor = () =>
      g.players.find((p) => getLegalActions(g, p.id).length)!.id;
    while (g.phase !== "actions" || g.decision || g.queue.length)
      g = applyCommand(g, actor(), chooseBotCommand(projectView(g, actor()))!);
    g = structuredClone(g);
    // As if it had not been drawn: the effect brings it to the table.
    g.activeEnterprises = g.activeEnterprises.filter((v) => v !== id);
    for (const p of g.players) delete p.enterprise[id];
    const me = g.players[g.active];
    const holder = g.players.find((p) =>
      p.oripathy!.entrepreneur?.endsWith("tester"),
    );
    if (holder && holder !== me)
      [me.oripathy, holder.oripathy] = [holder.oripathy, me.oripathy];
    else if (!holder) me.oripathy!.entrepreneur = `fan-m${hash}-tester`;
    const cash = me.wallet.cash;
    g = applyCommand(
      g,
      me.id,
      getLegalActions(g, me.id).find((a) => a.label.includes("试一下"))!
        .command,
    );
    for (let n = 0; g.decision && n < 30; n++)
      g = applyCommand(g, actor(), getLegalActions(g, actor())[0].command);
    const after = g.players.find((p) => p.id === me.id)!;
    expect(g.activeEnterprises).toContain(id);
    expect(after.enterprise[id]).toBe(2);
    expect(g.players.find((p) => p.id !== me.id)!.enterprise[id]).toBe(0);
    // Asked before it joined the answer was no, and yes afterwards.
    expect(after.wallet.cash - cash).toBe(20);
  });

  it("说明里写企业的名字；没有这家企业时检查会指出来", () => {
    const pack = packOf(
      facility([{ do: "gain", res: { cash: 1 }, when: `level(${REF}) >= 3` }]),
      company(),
    );
    expect(cardWords(pack, pack.cards[0]).join("\n")).toContain(
      "我和黑曜石工坊的合作等级 至少 3",
    );
    expect(inspect(pack)).toEqual([]);
    expect(inspect({ ...pack, cards: [pack.cards[0]] })).toEqual([
      {
        at: "cards.0.facilities.0.entry.0.when",
        text: "这张卡里没有叫「company」的牌，卡包里也没有这家企业",
      },
    ]);
  });

  it("企业改名，牌面上那句话跟着改；自己写的话不动", () => {
    const expert = newCard(emptyPack(), "entrepreneur");
    const made = company();
    nameCompanies([made]);
    const added = addSkill(expert, A, "main", [
      { do: "gain", res: { cash: 3 }, when: `level(${REF}) >= 2` },
    ] as never);
    const card = followWords(expert, added.def);
    expect(text(card)).toContain("我和黑曜石工坊的合作等级");
    let pack = packOf(card, made);
    // Letter by letter, and through an empty name.
    for (const name of ["黑曜石", "", "新", "新工厂"])
      pack = keepNames(pack, {
        ...pack,
        cards: [pack.cards[0], renamed(pack.cards[1], name)],
      });
    expect(text(pack.cards[0])).toBe(
      text(card).replace("黑曜石工坊", "新工厂"),
    );
    expect(explainField(REF)).toBe("新工厂");
    const own = {
      ...pack,
      cards: [
        put(pack.cards[0], textPath(A), "和新工厂够熟就拿 3 块钱。"),
        pack.cards[1],
      ],
    };
    const next = {
      ...own,
      cards: [own.cards[0], renamed(own.cards[1], "旧工厂")],
    };
    expect(keepNames(own, next).cards[0]).toBe(own.cards[0]);
  });

  it("和企业一起复制到别的卡包，编号撞了也还指着自己那家", () => {
    const from = packOf(
      facility([{ do: "upgradeAt", company: REF }]),
      company(),
    );
    const there = packOf(company());
    const next = placeCards(there, clipCards(from, from.cards));
    expect(next.cards[2].company!.id).toBe("company-2");
    expect(next.cards[1].facilities![0].entry).toEqual([
      { do: "upgradeAt", company: "card('company-2')" },
    ]);
    expect(inspect(next)).toEqual([]);
  });
});
