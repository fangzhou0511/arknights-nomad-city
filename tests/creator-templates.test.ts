import { existsSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../packages/rules/src/engine.ts";
import { FAN_MODULES } from "../packages/rules/src/fan/index.ts";
import { chooseBotCommand } from "../packages/rules/src/bot.ts";
import { packTrouble } from "../packages/rules/src/mods/compile.ts";
import { registerPack } from "../packages/rules/src/mods/register.ts";
import { nameParts, sayBlock } from "../packages/rules/src/mods/words.ts";
import { OripathyMapMarkers } from "../apps/web/src/components/OripathyMapMarkers.tsx";
import {
  allTemplates,
  cardTemplates,
} from "../packages/shared/card-templates.ts";
import { FACILITY_BY_ID, PATTERN_BY_ID } from "../packages/rules/src/data.ts";
import { EXAMPLES } from "../packages/rules/src/mods/examples.ts";
import { SCENARIO_EXAMPLES } from "../packages/rules/src/mods/examples-scenario.ts";
import { originals } from "../packages/rules/src/mods/originals.ts";
import {
  emptyPack,
  newCard,
  newOwnFacility,
  newRole,
} from "../apps/web/src/creator/model.ts";
import type { ModuleDef } from "../packages/rules/src/mods/compile.ts";
import {
  fromTemplate,
  partFromTemplate,
  partWouldLose,
  MAP_EXAMPLES,
  usedAt,
  usedTemplate,
  wouldLose,
} from "../apps/web/src/creator/templates.ts";
import { problemsOf, tidyPack } from "../packages/shared/ai-cards.ts";

describe("默认模板", () => {
  const known = originals();
  it("官方的角色、样式、合作企业都有，设施每种一张", () => {
    const ids = (kind: "role" | "pattern" | "company" | "facility") =>
      cardTemplates()[kind].map((t) => t.id);
    for (const kind of ["role", "pattern", "company"] as const)
      expect(
        known[kind].filter((v) => !ids(kind).includes(v.id)).map((v) => v.name),
      ).toEqual([]);
    const effects = new Set(
      ids("facility").map((id) => FACILITY_BY_ID[id].effect),
    );
    expect(
      known.facility
        .filter((v) => !effects.has(FACILITY_BY_ID[v.id].effect))
        .map((v) => v.name),
    ).toEqual([]);
  });
  it.each(allTemplates().map((t) => [t.kind, t.name, t] as const))(
    "%s %s：检查没有问题，插画都在",
    (_, __, t) => {
      expect(problemsOf(tidyPack({ cards: [t.card] }))).toEqual([]);
      expect(t.shows).toBeTruthy();
      // The official art is not part of the repository.
      if (existsSync("apps/web/public/assets/oripathy"))
        for (const [, path] of JSON.stringify(t).matchAll(
          /"(\/assets\/[^"?]+)/g,
        ))
          expect(existsSync(`apps/web/public${path}`), path).toBe(true);
    },
  );
  it("核心指挥塔、延伸枢纽：企业家附带一张，就能免费建到城市里", () => {
    const pick = (id: string) =>
      structuredClone(
        cardTemplates().facility.find((t) => t.id === id)!.card.facilities![0],
      );
    const who = structuredClone(
      cardTemplates().entrepreneur.find((t) => t.id === "martin")!.card,
    );
    who.facilities = [
      { ...pick("core"), id: "tower", points: 2 },
      { ...pick("extension-blue"), id: "hub" },
    ];
    who.expert!.on!.dilemma = [
      { do: "build", only: "card('tower')", free: true },
      { do: "build", only: "card('hub')", free: true },
    ];
    const pack = tidyPack({ cards: [who] });
    expect(problemsOf(pack)).toEqual([]);
    nameParts(who);
    expect(sayBlock(who.expert!.on!.dilemma[0])).toBe(
      "建设指定的设施「核心指挥塔」",
    );
    registerPack(pack);
    const module = FAN_MODULES.at(-1)!;
    let g = createGame(
      ["a", "b"].map((id) => ({ id, name: id })),
      {
        seed: 3,
        oripathy: true,
        expansion: true,
        expert: true,
        fanCards: [module.id],
      },
    );
    let mine = "";
    for (let n = 0; n < 200; n++) {
      const seat = g.players.find((p) => getLegalActions(g, p.id).length)!;
      const all = getLegalActions(g, seat.id);
      const next = all.find((a) => a.label.includes(who.name)) ?? all[0];
      g = applyCommand(g, seat.id, next.command);
      mine =
        g.players.find((p) => p.oripathy!.entrepreneur === module.expert!.id)
          ?.id ?? "";
      const p = g.players.find((v) => v.id === mine);
      if (p && Object.keys(p.built).length === 3) break;
    }
    const p = g.players.find((v) => v.id === mine)!;
    expect(
      Object.values(p.built).map((v) => FACILITY_BY_ID[v.cardId].name),
    ).toEqual(expect.arrayContaining(["核心指挥塔", "延伸枢纽"]));
    expect(Object.keys(p.built)).toHaveLength(3);
    expect(p.wallet.score).toBe(1);
    // Neither is ever dealt.
    const own = module.facilities!.map((f) => f.card.id);
    expect(
      [...g.market, ...g.facilityDeck].filter((v) =>
        own.includes(v.split("@")[0]),
      ),
    ).toEqual([]);
  });
  it("样式的图形和分数与官方一样", () => {
    for (const t of cardTemplates().pattern) {
      const { shape, score, level } = t.card.patterns![0];
      expect({ shape, score, level }).toEqual({
        shape: PATTERN_BY_ID[t.id].shape,
        score: PATTERN_BY_ID[t.id].score,
        level: PATTERN_BY_ID[t.id].level,
      });
    }
  });
  it("换上模板：编号还是自己的，没改过就不用问", () => {
    const pack = emptyPack();
    for (const [kind, list] of Object.entries(cardTemplates())) {
      let def = newCard(pack, kind as "role");
      const { id } = def;
      pack.cards = [def];
      expect(wouldLose(pack, def)).toBe(false);
      for (const t of list) {
        def = fromTemplate(pack, def, t.id);
        pack.cards = [def];
        expect(def).toMatchObject({ id, name: t.name });
        expect(usedTemplate(def)?.id).toBe(t.id);
        expect([t.name, wouldLose(pack, def)]).toEqual([t.name, false]);
        expect(problemsOf(pack)).toEqual([]);
      }
      expect(wouldLose(pack, { ...def, note: "我写的" })).toBe(true);
    }
  });
});

describe("专属牌也能从模板开始", () => {
  /** An entrepreneur with some cards of its own, as the buttons add them. */
  const host = (count = 1): ModuleDef => {
    const who = structuredClone(
      cardTemplates().entrepreneur.find((t) => t.id === "martin")!.card,
    );
    const ids = Array.from({ length: count }, (_, i) => `own-${i}`);
    who.roles = ids.map((id, i) => newRole(id, `专属角色 ${i + 1}`));
    who.expert!.attached = ids;
    who.facilities = [{ ...newOwnFacility(), id: "own-hall" }];
    return who;
  };
  const packOf = (def: ModuleDef) => tidyPack({ cards: [def] });
  it("模板都只带自己的东西，没有要一起搬的段落和记录", () => {
    for (const kind of ["role", "facility"] as const)
      for (const { name, card } of cardTemplates()[kind])
        expect([
          name,
          card.zones ?? card.parts ?? card.formulas ?? card.pieces,
        ]).toEqual([name, undefined]);
  });
  it("一张张换过去：编号、张数不变，没改过不用问，换走就不留发出来的牌", () => {
    let def = host();
    for (const [path, kind] of [
      ["roles.0", "role"],
      ["facilities.0", "facility"],
    ] as const) {
      const part = () => (kind === "role" ? def.roles![0] : def.facilities![0]);
      const { id } = part();
      expect(partWouldLose(packOf(def), def, path)).toBe(false);
      for (const t of cardTemplates()[kind]) {
        def = partFromTemplate(packOf(def), def, path, t.id);
        expect(part()).toMatchObject({ id, name: t.name });
        if (kind === "facility")
          expect(part()).toMatchObject({ copies: 0, special: true });
        expect(usedAt(def, path)?.id).toBe(t.id);
        expect([t.name, partWouldLose(packOf(def), def, path)]).toEqual([
          t.name,
          false,
        ]);
        expect(problemsOf(packOf(def))).toEqual([]);
        expect(def.roles!.length).toBe(t.id === "o-muelsyse" ? 4 : 1);
      }
      def = partFromTemplate(
        packOf(def),
        def,
        path,
        kind === "role" ? "texas" : "camp",
      );
    }
    expect(def.expert!.attached).toEqual(["own-0"]);
  });
  it("自己起的名字留着；改过效果会先问", () => {
    const def = host();
    def.roles![0].name = "我的人";
    const next = partFromTemplate(packOf(def), def, "roles.0", "texas");
    expect(next.roles![0].name).toBe("我的人");
    expect(partWouldLose(packOf(next), next, "roles.0")).toBe(false);
    const changed = structuredClone(next);
    changed.roles![0].strategy = [{ do: "place" }];
    expect(partWouldLose(packOf(changed), changed, "roles.0")).toBe(true);
  });
  it.each([0, 1, 2])("第 %s 组八张专属角色：人机能打完一局", (n) => {
    const list = cardTemplates().role.slice(n * 8, n * 8 + 8);
    let def = { ...host(8), id: `own-roles-${n}` };
    list.forEach((t, i) => {
      def = partFromTemplate(packOf(def), def, `roles.${i}`, t.id) as never;
    });
    expect(problemsOf(packOf(def))).toEqual([]);
    const wrong: string[] = [];
    const listen = (where: string, text: string) =>
      void wrong.push(`${where}：${text}`);
    packTrouble.add(listen);
    registerPack(packOf(def));
    const module = FAN_MODULES.at(-1)!;
    let g = createGame(
      ["a", "b"].map((id) => ({ id, name: id })),
      {
        seed: 7,
        oripathy: true,
        expert: true,
        fanCards: [module.id],
      },
    );
    const used = new Set<string>();
    for (let step = 0; g.phase !== "finished" && step < 4000; step++) {
      const seat = g.players.find((p) => getLegalActions(g, p.id).length)!;
      const all = getLegalActions(g, seat.id);
      // Bots like the cards they know, so each own role gets its turn here.
      const mine = all.filter((a) => a.id.includes("-own-"));
      const own =
        all.find((a) => a.label.includes(def.name)) ??
        mine.find((a) => !used.has(a.id)) ??
        mine[0];
      const move = own?.command ?? chooseBotCommand(projectView(g, seat.id))!;
      g = applyCommand(g, seat.id, move);
      for (const p of g.players)
        for (const v of p.played ?? [])
          if (v.role.includes("-own-")) used.add(v.role);
    }
    packTrouble.delete(listen);
    expect(g.phase).toBe("finished");
    expect(wrong).toEqual([]);
    expect(used.size).toBeGreaterThan(3);
  });
});

describe("剧本的示例", () => {
  it("官方原版地图能直接用，和别的地图分得开", () => {
    for (const card of MAP_EXAMPLES)
      expect(problemsOf(tidyPack({ cards: [card] }))).toEqual([]);
    const maps = [
      ...MAP_EXAMPLES,
      ...Object.values({ ...EXAMPLES, ...SCENARIO_EXAMPLES }),
    ]
      .filter((c) => c.scenario?.maps?.length)
      .map((c) => JSON.stringify(c.scenario!.maps));
    expect(maps.length).toBeGreaterThan(3);
    expect(new Set(maps).size).toBe(maps.length);
  });
});

it("卡包角色放在地图上的指示物看得到，同一处有几个也分得开", () => {
  const g = createGame(
    ["甲", "乙"].map((id) => ({ id, name: id })),
    { seed: 1, expansion: true },
  );
  const place = g.board.nodes[2].id;
  g.placeMarks = [
    { place, owner: "甲", role: "o-gavial" },
    { place, owner: "乙", role: "w" },
  ];
  const drawn = renderToStaticMarkup(
    createElement(OripathyMapMarkers, {
      game: projectView(g, "甲"),
      tip: null,
      onTip: () => {},
    }),
  );
  expect(drawn).toContain(`百炼嘉维尔指示物，位于 ${place}`);
  const at = [...drawn.matchAll(/transform="([^"]+)"/g)].map((v) => v[1]);
  expect(new Set(at).size).toBe(2);
});
