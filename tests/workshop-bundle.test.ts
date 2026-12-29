import { it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  BUNDLE,
  bundleText,
  planBundle,
  capabilities,
} from "../apps/web/src/workshop-bundle.ts";
import { checkSelection } from "../apps/web/src/workshop-check.ts";
import {
  defaults,
  normalize,
  planInstall,
  readWorkshop,
  saveWorkshop,
  type Pack,
} from "../apps/web/src/diy.ts";
import { packCards, usePack } from "../apps/web/src/card-packs.ts";
import { EXAMPLES } from "../packages/rules/src/mods/examples.ts";
import {
  packHash,
  readPack,
  type CardPack,
} from "../packages/rules/src/mods/pack.ts";
import { fanContent } from "../packages/rules/src/fan/index.ts";
import { createGame } from "../packages/rules/src/engine.ts";
import { fanSelection } from "../packages/shared/fan-cards.ts";

const plain: Pack = {
  format: "nomad-diy/1",
  name: "常用",
  cards: ["role-191", "pattern-325"],
};
const pack: CardPack = {
  format: "nomad-diy/2",
  name: "入门",
  images: {},
  cards: [EXAMPLES["pattern-325"], EXAMPLES["role-221"]],
};
const group = (body: CardPack): Pack => ({
  format: "nomad-diy/1",
  name: body.name,
  cards: fanSelection(packCards(body, usePack(body))),
});
const info = { name: "双人", version: "2", tags: "探索", changes: "调整地图" };
beforeEach(() => {
  let text: string | null = null;
  vi.stubGlobal("localStorage", {
    getItem: () => text,
    setItem: (_: string, v: string) => {
      text = v;
    },
  });
});
afterEach(() => vi.unstubAllGlobals());
it("预设元数据在整合包外层，旧清单和已有内容可重复应用，两次空库开局一致", async () => {
  const text = bundleText(info, [plain]);
  let game;
  for (let n = 0; n < 2; n++) {
    saveWorkshop(normalize([]));
    const pending = planBundle(JSON.parse(text), readWorkshop());
    expect(readWorkshop().packs).toEqual([]);
    const data = await pending.commit();
    expect(data.presets).toEqual([{ ...info, enabled: [plain.name] }]);
    expect(await planBundle(JSON.parse(text), data).commit()).toEqual(data);
    const result = createGame(
      ["a", "b"].map((id) => ({ id, name: id })),
      { fanCards: defaults(data), seed: 3, expansion: true },
    );
    if (game) expect(result).toEqual(game);
    game = result;
  }
});
it("重复卡只计一次，跨模组同卡替换依照引擎顺序占位和追加", () => {
  const swap = (name: string) =>
    group({
      name,
      format: "nomad-diy/2",
      images: {},
      cards: [{ ...EXAMPLES["role-221"], replaces: "liskarm" }],
    });
  const a = swap("A"),
    b = swap("B");
  const { blocked, notes, repeats, final } = checkSelection([
    b,
    a,
    { ...a, name: "清单" },
  ]);
  expect(blocked).toEqual([]);
  expect(repeats).toHaveLength(1);
  expect(notes).toHaveLength(1);
  const first = [...final].sort()[0];
  expect(notes[0]).toMatch(/额外加入/);
  expect(notes[0].startsWith(first === a.cards[0] ? "A" : "B")).toBe(true);
  expect(fanContent(final).swap("liskarm", "roles")[0]).toContain(
    first.split("-")[1],
  );
});
it("互斥剧本不能存为整合包，普通导入保留已有剧本", () => {
  const script = (name: string): CardPack => ({
    format: "nomad-diy/2",
    name,
    images: {},
    cards: [
      {
        id: "map",
        name: "地图",
        kind: "scenario",
        scenario: { rules: { rounds: 4 } },
      },
    ],
  });
  const a = group(script("甲")),
    b = group(script("乙"));
  expect(() => bundleText(info, [a, b])).toThrow(/一个剧本/);
  expect(planInstall([script("甲"), script("乙")]).paused).toEqual(["乙"]);
});
it("只分享所选的清单，未授权的依赖不能从临时加载的卡包中补齐", () => {
  const subset = {
    ...group(pack),
    name: "选一张",
    cards: [group(pack).cards[0]],
  };
  const bare = JSON.parse(
    bundleText({ ...info, ...{ tests: ["secret"] } }, [subset]),
  );
  expect(bare.dependencies[0]).not.toHaveProperty("body");
  expect(bare.preset).not.toHaveProperty("tests");
  expect(() => planBundle(bare, readWorkshop())).toThrow(/缺少依赖/);
  const full = JSON.parse(bundleText(info, [subset], [packHash(pack)]));
  const plan = planBundle(full, readWorkshop());
  expect(plan.preset.enabled).toEqual(["选一张"]);
  expect(plan.preview).toContain(packHash(pack));
  expect(readWorkshop().packs).toHaveLength(0);
  full.dependencies[0].body.note = "改动";
  expect(() => planBundle(full, readWorkshop())).toThrow(/编号不一致/);
});
it("旧版本依赖仍按内容编号精确匹配，同名的另一版本不能代替", async () => {
  const installed = group(pack);
  const original = saveWorkshop(normalize([installed]));
  const text = JSON.parse(bundleText(info, [installed]));
  const next = await planBundle(text, original).commit();
  expect(defaults(next)).toEqual(installed.cards);
  const seats = ["a", "b", "c"].map((id) => ({ id, name: id }));
  const oldRoom = { seed: 92, expansion: true, fanCards: defaults(next) };
  const first = createGame(seats, oldRoom);
  const newer = group({ ...pack, note: "新版" });
  saveWorkshop(normalize([newer]));
  expect(createGame(seats, oldRoom)).toEqual(first);
  expect(() => planBundle(text, readWorkshop())).toThrow(/缺少依赖/);
  expect(() =>
    planBundle({ ...text, format: "nomad-bundle/2" }, readWorkshop()),
  ).toThrow(/格式不支持/);
  expect(() => readPack(text)).toThrow(/格式/);
  expect(text.format).toBe(BUNDLE);
  expect(
    capabilities({
      ...pack,
      cards: [
        {
          ...pack.cards[0],
          parts: { a: [{ do: "if", if: "true", every: 2 }] },
        },
      ],
    }).join(),
  ).toContain("V55");
});
