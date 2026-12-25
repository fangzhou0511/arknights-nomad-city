import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/test.ts";
import { fixture } from "./fixtures/table.ts";
import { RoomClient } from "../fixtures/room-client.ts";
import { RoomStore } from "../../apps/server/src/store.ts";
import { officialMap } from "../../apps/web/src/board-layout.ts";
import { shapeOf } from "../../packages/rules/src/board-map.ts";
import { chooseBotCommand } from "../../packages/rules/src/bot.ts";
import {
  applyCommand,
  createGame,
  projectView,
} from "../../packages/rules/src/engine.ts";
import { SCENARIO_EXAMPLES } from "../../packages/rules/src/mods/examples-scenario.ts";
import type { ScenarioDef } from "../../packages/rules/src/mods/compile.ts";
import { officialEvents } from "../../packages/rules/src/mods/official-events.ts";
import {
  PACK_FORMAT,
  type CardPack,
} from "../../packages/rules/src/mods/pack.ts";
import {
  moduleId,
  registerPack,
} from "../../packages/rules/src/mods/register.ts";
import type {
  GameState,
  MapDef,
  TableRules,
} from "../../packages/rules/src/types.ts";
import { acting } from "../fixtures/table-rules.ts";

const island = SCENARIO_EXAMPLES.island.scenario!.maps![0];
/** Gives the server and this process a scenario; returns its card. */
async function share(
  page: Page,
  maps: MapDef[],
  images: Record<string, string> = {},
  rules: TableRules = {},
  events?: ScenarioDef["events"],
) {
  const pack: CardPack = {
    format: PACK_FORMAT,
    name: "地图测试",
    images,
    cards: [
      {
        id: "m",
        kind: "scenario",
        name: "地图",
        scenario: { rules, maps, events },
      },
    ],
  };
  const sent = await page.request.post("/api/packs", { data: pack });
  expect(sent.ok()).toBe(true);
  return [moduleId(registerPack(pack), "m")];
}
/** Plays on by itself until `stop` says so. */
function play(game: GameState, stop: (g: GameState) => boolean) {
  for (let i = 0; i < 6000 && !stop(game); i++) {
    const id = acting(game)!;
    game = applyCommand(game, id, chooseBotCommand(projectView(game, id))!);
  }
  expect(stop(game)).toBe(true);
  return game;
}
/** Puts another game on the table of a room. */
async function deal(
  page: Page,
  id: string,
  make: (seats: GameState["players"]) => GameState,
  fanCards?: string[],
) {
  const store = new RoomStore(process.env.E2E_DATABASE_PATH!);
  try {
    const room = store.get(id)!;
    room.fanCards = fanCards;
    room.game = make(room.seats as never);
    room.revision++;
    store.save(room);
  } finally {
    store.close();
  }
  await page.reload();
  await expect(page.locator(".connection")).toContainText("已连接");
}

for (const count of [3, 4] as const)
  test(`官方 ${count} 人图写成剧本地图，画面一个点都不差`, async ({
    page,
  }, info) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { id } = await fixture(page, "actions", count);
    const fan = await share(page, [officialMap(count)]);
    const shots: Buffer[] = [];
    for (const cards of [undefined, fan]) {
      await deal(
        page,
        id,
        (seats) =>
          play(
            createGame(seats, { expansion: false, seed: 52, fanCards: cards }),
            (g) => g.round === 2 && g.phase === "actions",
          ),
        cards,
      );
      const board = page.locator(".board-surface");
      await expect(page.locator(".board-surface .board-art")).toHaveClass(
        `board-art board-${count}`,
      );
      await page.waitForLoadState("networkidle");
      await expect(page.locator(".turn-announcement")).toHaveCount(0);
      await page.mouse.move(2, 2);
      await page.waitForTimeout(600);
      shots.push(
        await board.screenshot({
          animations: "disabled",
          path: info.outputPath(`${cards ? "scenario" : "official"}.png`),
        }),
      );
    }
    // The game's own page may not read pictures from a data address.
    const blank = await page.context().newPage();
    const different = await blank.evaluate(
      async (files) => {
        const [a, b] = await Promise.all(
          files.map(async (file) => {
            const image = await createImageBitmap(
              await (await fetch(`data:image/png;base64,${file}`)).blob(),
            );
            const canvas = new OffscreenCanvas(image.width, image.height);
            const ctx = canvas.getContext("2d")!;
            ctx.drawImage(image, 0, 0);
            return ctx.getImageData(0, 0, image.width, image.height).data;
          }),
        );
        if (a.length !== b.length) return -1;
        let n = 0;
        for (let i = 0; i < a.length; i += 4)
          if (
            Math.abs(a[i] - b[i]) +
              Math.abs(a[i + 1] - b[i + 1]) +
              Math.abs(a[i + 2] - b[i + 2]) >
            6
          )
            n++;
        return n;
      },
      shots.map((s) => s.toString("base64")),
    );
    expect(different).toBe(0);
  });

/** The printed 4 player board with new land on its left, as made by hand. */
const joined = (): MapDef => ({
  ...officialMap(4),
  view: { x: -260, y: 58, w: 1222, h: 910 },
  decor: 2,
  props: [
    { kind: "core", x: -60, y: 400, size: 80 },
    { kind: "pipe", x: -215, y: 400, turn: 90 },
    { kind: "crystal", x: -200, y: 700, size: 130 },
  ],
  regions: {
    H: { name: "西荒", color: "#8b5e3c" },
  },
  nodes: [
    ...officialMap(4).nodes,
    { id: "H-01", tier: "yellow", x: -120, y: 230, slots: 2 },
    { id: "H-02", tier: "yellow", x: -160, y: 560, slots: 2 },
    { id: "H-03", tier: "red", x: -100, y: 820, slots: 2 },
  ],
  roads: [
    ...officialMap(4).roads,
    { id: "H-1", nodes: ["H-01", "G-03"], x: 10, y: 160, slots: 1 },
    { id: "H-2", nodes: ["H-01", "H-02"], x: -140, y: 400, slots: 1 },
    { id: "H-3", nodes: ["H-02", "H-03"], x: -130, y: 700, slots: 1 },
    { id: "H-4", nodes: ["H-03", "C-03"], x: 10, y: 830, slots: 2 },
  ],
});
test("官方 4 人图左边接新地：官方图留在原位，新地能点，元素和尘雾都在", async ({
  page,
  browser,
}, info) => {
  const { id, seatTokens } = await fixture(page, "select", 4);
  const map = joined();
  const events = officialEvents().filter((e) =>
    ["yellow-0", "yellow-1", "red-0"].includes(e.id),
  );
  const cards = await share(page, [map], {}, {}, { cards: events });
  await deal(
    page,
    id,
    (seats) =>
      play(
        createGame(seats, { expansion: false, seed: 5, fanCards: cards }),
        (g) =>
          g.round === 2 && g.phase === "actions" && acting(g) === seats[0].id,
      ),
    cards,
  );
  for (const [width, height, touch] of SCREENS) {
    const context = await browser.newContext({
      baseURL: info.project.use.baseURL,
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
      deviceScaleFactor: touch ? 2 : 1,
    });
    try {
      await context.addInitScript(
        ({ id, token }) => localStorage.setItem(`nomad:seat:${id}`, token),
        { id, token: seatTokens[0] },
      );
      const p = await context.newPage();
      await p.goto(`/room/${id}`);
      await expect(p.locator('.board-terrain[src^="blob:"]')).toHaveCount(1);
      await expect(p.locator('.board-props[src^="blob:"]')).toHaveCount(1);
      await expect(p.locator(".board-art.board-4.joined")).toHaveCount(1);
      await expect(p.locator(".board-glows i").first()).toBeAttached();
      await expect(p.locator(".turn-announcement")).toHaveCount(0);
      await p.waitForLoadState("networkidle");
      await p.waitForTimeout(500);
      await p.screenshot({ path: info.outputPath(`joined-${width}.png`) });
      const found = await p.evaluate(
        (sites) => {
          const svg = document.querySelector<SVGSVGElement>(
            ".board-surface > svg",
          )!;
          const wrong: string[] = [];
          for (const { id, f } of sites) {
            const hit = document.querySelector(`[data-site-id="${id}"]`)!;
            hit.scrollIntoView({ block: "center", inline: "center" });
            const c = new DOMPoint(
              f.x + f.w / 2,
              f.y + f.h / 2,
            ).matrixTransform(svg.getScreenCTM()!);
            const top = document
              .elementsFromPoint(c.x, c.y)
              .find((el) => el.closest("[data-site-id]"));
            if (top !== hit) wrong.push(id);
          }
          // The printed board lies where it was traced, the ground and the
          // scenery cover the part on show.
          const n = svg.getScreenCTM()!;
          const v = svg.viewBox.baseVal;
          const slip = (name: string, box: number[]) => {
            const r = document.querySelector(name)!.getBoundingClientRect();
            const [a, b] = [
              new DOMPoint(box[0], box[1]).matrixTransform(n),
              new DOMPoint(box[2], box[3]).matrixTransform(n),
            ];
            return Math.max(
              Math.abs(r.left - a.x),
              Math.abs(r.top - a.y),
              Math.abs(r.right - b.x),
              Math.abs(r.bottom - b.y),
            );
          };
          const shown = [v.x, v.y, v.x + v.width, v.y + v.height];
          return {
            wrong,
            slip: [
              slip(".board-art", [0, 0, 1000, 1000]),
              slip(".board-terrain", shown),
              slip(".board-props", shown),
            ],
          };
        },
        [...map.nodes, ...map.roads].map((s) => ({
          id: s.id,
          f: shapeOf(s).frame,
        })),
      );
      expect(found.wrong, `${width}`).toEqual([]);
      expect(Math.max(...found.slip), `${width}`).toBeLessThan(1);
      // Only what the author added is drawn over the printed board.
      await expect(p.locator(".board-surface")).not.toContainText("A-01");
    } finally {
      await context.close();
    }
  }
});

const SCREENS = [
  [1366, 768, false],
  [1920, 1080, false],
  [640, 360, true],
  [800, 360, true],
  [915, 412, true],
] as const;
for (const look of ["drawn", "painted"] as const)
  test(`自制图在电脑和手机上，点哪里就是哪里（${look === "drawn" ? "自动画" : "自己的底图"}）`, async ({
    page,
    browser,
  }, info) => {
    const { id, seatTokens } = await fixture(page, "select", 2);
    // A painted map: every frame in one flat colour, so a slip would show.
    const frames = [...island.nodes, ...island.roads].map(
      (s) => shapeOf(s).frame,
    );
    const picture = await page.evaluate((frames) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1000;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#345";
      ctx.fillRect(0, 0, 1000, 1000);
      ctx.fillStyle = "#f0f";
      for (const f of frames) ctx.fillRect(f.x, f.y, f.w, f.h);
      return canvas.toDataURL("image/webp", 0.9);
    }, frames);
    const cards =
      look === "drawn"
        ? await share(page, [island])
        : await share(
            page,
            [{ ...structuredClone(island), image: "base", printed: true }],
            { base: picture },
          );
    const report: string[] = [];
    {
      await deal(
        page,
        id,
        (seats) =>
          play(
            createGame(seats, { expansion: false, seed: 5, fanCards: cards }),
            (g) =>
              g.decision?.kind === "initial-node" &&
              g.decision.playerId === g.players[0].id,
          ),
        cards,
      );
      for (const [width, height, touch] of SCREENS) {
        const context = await browser.newContext({
          baseURL: info.project.use.baseURL,
          viewport: { width, height },
          hasTouch: touch,
          isMobile: touch,
          deviceScaleFactor: touch ? 2 : 1,
        });
        try {
          await context.addInitScript(
            ({ id, token }) => localStorage.setItem(`nomad:seat:${id}`, token),
            { id, token: seatTokens[0] },
          );
          const p = await context.newPage();
          await p.goto(`/room/${id}`);
          const name = `${look}-${width}`;
          await expect(p.locator('[data-site-id="A-01"]')).toBeVisible();
          // A phone turns the drawing into one picture, a computer keeps it.
          const picture = look === "painted" || touch;
          await expect(p.locator(".board-art.board-own")).toHaveCount(
            picture ? 1 : 0,
          );
          await expect(p.locator(".own-map")).toHaveCount(picture ? 0 : 1);
          // The regions have grounds, which the author's own picture hides.
          await expect(p.locator('.board-terrain[src^="blob:"]')).toHaveCount(
            look === "drawn" ? 1 : 0,
          );
          await expect(p.locator(".turn-announcement")).toHaveCount(0);
          await p.screenshot({ path: info.outputPath(`${name}.png`) });
          const found = await p.evaluate(
            ({ sites, whole }) => {
              const svg = document.querySelector<SVGSVGElement>(
                ".board-surface > svg",
              )!;
              const wrong: string[] = [];
              let least = 1000;
              for (const { id, f } of sites) {
                const hit = document.querySelector(`[data-site-id="${id}"]`)!;
                hit.scrollIntoView({ block: "center", inline: "center" });
                const now = svg.getScreenCTM()!;
                const c = new DOMPoint(
                  f.x + f.w / 2,
                  f.y + f.h / 2,
                ).matrixTransform(now);
                const top = document
                  .elementsFromPoint(c.x, c.y)
                  .find((el) => el.closest("[data-site-id]"));
                if (top !== hit) wrong.push(id);
                const box = hit.getBoundingClientRect();
                least = Math.min(least, box.width, box.height);
              }
              let slip = 0;
              for (const art of document.querySelectorAll(
                '.board-art.board-own, .board-terrain[src^="blob:"]',
              )) {
                const r = art.getBoundingClientRect();
                const n = svg.getScreenCTM()!;
                // The author's own picture is 1000 × 1000; what is drawn
                // here covers the part on show.
                const v = svg.viewBox.baseVal;
                const [a, b] = whole
                  ? [
                      new DOMPoint(0, 0).matrixTransform(n),
                      new DOMPoint(1000, 1000).matrixTransform(n),
                    ]
                  : [
                      new DOMPoint(v.x, v.y).matrixTransform(n),
                      new DOMPoint(
                        v.x + v.width,
                        v.y + v.height,
                      ).matrixTransform(n),
                    ];
                slip = Math.max(
                  slip,
                  Math.abs(r.left - a.x),
                  Math.abs(r.top - a.y),
                  Math.abs(r.right - b.x),
                  Math.abs(r.bottom - b.y),
                );
              }
              return { wrong, slip, least: Math.round(least) };
            },
            {
              sites: [...island.nodes, ...island.roads].map((s) => ({
                id: s.id,
                f: shapeOf(s).frame,
              })),
              whole: look === "painted",
            },
          );
          report.push(`${name}：最小点击框 ${found.least}px`);
          expect(found.wrong, name).toEqual([]);
          expect(found.slip, name).toBeLessThan(1);
          // C-02 takes no start with two players, B-01 does.
          const start = p.locator('[data-site-id="B-01"]');
          await expect(start).toHaveClass(/legal/);
          await expect(p.locator('[data-site-id="C-02"]')).not.toHaveClass(
            /legal/,
          );
          if (touch) await start.tap();
          else await start.click();
          await expect(start).toHaveClass(/selected/);
          await p.screenshot({ path: info.outputPath(`${name}-start.png`) });
        } finally {
          await context.close();
        }
      }
    }
    console.log(report.join("\n"));
  });

test("自制图的尘雾盖住红区，到开放回合散去", async ({ page }, info) => {
  const { id, seatTokens } = await fixture(page, "select", 2);
  const cards = await share(page, [island], {}, { redZone: { 2: 4 } });
  let step: ReturnType<typeof chooseBotCommand> = null;
  await deal(
    page,
    id,
    (seats) => {
      const other = seats[1].id;
      let game = createGame(seats, {
        expansion: false,
        seed: 9,
        fanCards: cards,
      });
      // The last move of round 3, when the other seat is the one to make it.
      for (let i = 0; i < 6000 && game.phase !== "finished"; i++) {
        const mover = acting(game)!;
        const command = chooseBotCommand(projectView(game, mover))!;
        const next = applyCommand(game, mover, command);
        if (game.round === 3 && next.round === 4 && mover === other) {
          step = command;
          return game;
        }
        game = next;
      }
      throw new Error("没有等到第 4 回合");
    },
    cards,
  );
  const fog = page.locator(".originium-fog");
  await expect(fog).toHaveClass(/is-sealed/);
  await expect(fog).toContainText("第 4 回合开放");
  const reds = island.nodes.map((n) => {
    const f = shapeOf(n).frame;
    return { x: f.x + f.w / 2, y: f.y + f.h / 2, red: n.tier === "red" };
  });
  expect(
    await fog
      .locator("clipPath path")
      .evaluate(
        (el, samples) =>
          samples.every(
            (p) =>
              (el as SVGGeometryElement).isPointInFill(
                new DOMPoint(p.x, p.y),
              ) === p.red,
          ),
        reds,
      ),
  ).toBe(true);
  await page.screenshot({ path: info.outputPath("sealed.png") });
  await page.evaluate(() => {
    (window as any).__cleared = false;
    document.addEventListener("animationstart", (e) => {
      if (e.animationName === "originium-clear")
        (window as any).__cleared = true;
    });
  });
  const friend = new RoomClient(info.project.use.baseURL!, id, seatTokens[1]);
  try {
    await friend.until((r) => r.game?.round === 3);
    friend.send({ type: "command", command: step! });
    await friend.until((r) => r.game?.round === 4);
  } finally {
    friend.close();
  }
  await expect(fog).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__cleared)).toBe(true);
  await page.screenshot({ path: info.outputPath("open.png") });
});
