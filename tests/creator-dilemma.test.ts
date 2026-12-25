import { describe, expect, it } from "vitest";
import {
  alsoHere,
  DILEMMA,
  happens,
  settleSide,
  sharedBlocks,
  sideAt,
  sideBlocks,
  sidePath,
  SIDES,
} from "../apps/web/src/creator/dilemma.ts";
import { cardAt, cardsOf, tabAt } from "../apps/web/src/creator/hand.ts";
import {
  at,
  emptyPack,
  newCard,
  placeWords,
  put,
} from "../apps/web/src/creator/model.ts";
import { EXAMPLES } from "../packages/rules/src/mods/examples.ts";
import { OFFICIAL_EXAMPLES } from "../packages/rules/src/mods/examples-official.ts";
import { inspect } from "../packages/rules/src/mods/pack.ts";

const fresh = () => newCard(emptyPack(), "entrepreneur");
const [A1, B1, A3, B3] = SIDES;

describe("抉择牌每一面的效果", () => {
  it("条件只看回合和哪一面时能算出来，别的交给牌桌", () => {
    expect(happens("round == 3 || (round == 7 && side == 'A')", A3)).toBe(true);
    expect(happens("round == 3 || (round == 7 && side == 'A')", A1)).toBe(
      false,
    );
    expect(happens("round == 3 && me.cash > 3", A3)).toBeUndefined();
    expect(happens("round == 3 && me.cash > 3", A1)).toBe(false);
    expect(happens("me.cash >", A1)).toBeUndefined();
    expect(happens(undefined, A1)).toBe(true);
  });
  it("第一块积木带上条件，最后一块拿掉时条件也没了", () => {
    const def = fresh();
    expect(sideBlocks(def, A1)).toHaveLength(1);
    const path = sidePath(def, B3);
    expect(at(def, path)).toBeUndefined();
    const more = settleSide(put(def, path, [{ do: "place" }]), B3, path);
    expect(at(more, `${DILEMMA}.1`)).toEqual({
      do: "if",
      if: "round == 3 && side == 'B'",
      then: [{ do: "place" }],
    });
    expect(sidePath(more, B3)).toBe(path);
    expect(sideBlocks(more, A3)).toEqual([]);
    expect(inspect({ ...emptyPack(), cards: [more] })).toEqual(
      inspect({ ...emptyPack(), cards: [def] }),
    );
    expect(settleSide(put(more, path, []), B3, path)).toEqual(def);
    const first = sidePath(def, A1);
    const none = settleSide(put(def, first, []), A1, first);
    expect(none.expert!.on).toEqual({});
  });
  it("几面共用的积木不混进某一面，但每一面都看得到", () => {
    const def = put(fresh(), DILEMMA, [
      { do: "place", when: "round == 3" },
      { do: "if", if: "side == 'B' && round == 3", then: [{ do: "place" }] },
      { do: "gain", res: { cash: 1 }, when: "me.cash > 3" },
      {
        do: "if",
        if: "round == 1 && side == 'A'",
        then: [],
        else: [{ do: "place" }],
      },
    ]);
    expect(sharedBlocks(def).map((v) => v.path)).toEqual(
      [0, 2, 3].map((i) => `${DILEMMA}.${i}`),
    );
    expect(sidePath(def, B3)).toBe(`${DILEMMA}.1.then`);
    expect(alsoHere(def, A3).map((v) => v.sure)).toEqual([true, false, true]);
    expect(alsoHere(def, B1)).toHaveLength(2);
    expect(sideAt(def, `${DILEMMA}.1.then.0`)).toEqual(B3);
    expect(sideAt(def, `${DILEMMA}.0`)).toBeUndefined();
  });
  it("出错的地方能找到是哪张牌、哪一面", () => {
    const def = fresh();
    const pack = { ...emptyPack(), cards: [def] };
    expect(placeWords(pack, `cards.0.${DILEMMA}.0.then.0.res`)).toBe(
      "新企业家 › 第 1 回合 A 面 › 第 1 块",
    );
    expect(placeWords(pack, "cards.0.expert.dilemmas.1.b")).toBe(
      "新企业家 › 第 3 回合 B 面文字",
    );
    expect(tabAt(def, "expert.dilemmas.1.b")).toBe("side.3.b");
    expect(tabAt(def, `${DILEMMA}.0.then.0`)).toBe("side.1.a");
    expect(tabAt(def, "expert.name")).toBe("face");
  });
  it("每个示例的每一处都归到一张牌，标签和牌对得上", () => {
    for (const def of [
      ...Object.values(EXAMPLES),
      ...Object.values(OFFICIAL_EXAMPLES),
    ]) {
      const cards = cardsOf(def).map((c) => c.id);
      if (def.scenario) continue;
      expect(new Set(cards).size, def.name).toBe(cards.length);
      for (const id of cards)
        if (!id.startsWith("dilemma"))
          expect(cardAt(def, `card.${id}`), def.name).toBe(id);
      if (!def.expert) continue;
      const list = def.expert.on?.dilemma ?? [];
      const own = SIDES.filter((s) => sideBlocks(def, s).length).length;
      expect(own + sharedBlocks(def).length, def.name).toBe(list.length);
      // Nothing written for the sides is left out of sight.
      const seen = new Set(
        SIDES.flatMap((s) => alsoHere(def, s).map((v) => v.path)),
      );
      expect(seen.size, def.name).toBe(sharedBlocks(def).length);
    }
  });
});
