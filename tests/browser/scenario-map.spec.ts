import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { SCENARIO_EXAMPLES } from "../../packages/rules/src/mods/examples-scenario.ts";
import { PACK_FORMAT } from "../../packages/rules/src/mods/pack.ts";
import { test, expect } from "./fixtures/test.ts";
import { agree } from "./fixtures/ask.ts";

async function openCreator(page: Page) {
  await page.goto("/");
  await expect(page.locator(".entry-bootstrap")).toHaveCount(0);
  await page.getByRole("button", { name: "模组工坊" }).click();
  await page
    .getByRole("button", { name: /创作台/ })
    .first()
    .click();
}

for (const width of [1366, 1920])
  test(`地图编辑器 ${width}：加点、连线、拖动、改名、报错和撤销`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: width === 1366 ? 768 : 1080 });
    test.setTimeout(90000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await agree(page);
    const shot = (name: string) =>
      page.screenshot({ path: info.outputPath(`${name}.png`) });
    await openCreator(page);
    await page.getByRole("button", { name: /新建卡包/ }).click();
    const adding = page.getByRole("dialog");
    await adding.getByRole("button", { name: /^剧本/ }).click();
    await adding.getByRole("button", { name: "新建剧本" }).click();
    await page.getByRole("tab", { name: "地图" }).click();
    await expect(page.locator(".mk-map-starts button")).toHaveCount(7);
    await shot("starts");
    await page.getByRole("button", { name: /孤岛矿区/ }).click();
    const site = (id: string) => page.locator(`[data-site="${id}"]`);
    await expect(page.locator("[data-site]")).toHaveCount(28);
    await shot("editor");
    const check = page.locator(".mk-desk > header");
    await expect(check).toContainText("检查 ✓");

    // A new place stands alone until a road leads there.
    const stage = page.locator(".mk-map-stage > svg");
    const point = (x: number, y: number) =>
      stage.evaluate(
        (svg: SVGSVGElement, [px, py]) => {
          const p = svg.createSVGPoint();
          [p.x, p.y] = [px, py];
          const at = p.matrixTransform(svg.getScreenCTM()!);
          return { x: at.x, y: at.y };
        },
        [x, y],
      );
    const tap = async (x: number, y: number) => {
      const at = await point(x, y);
      await page.mouse.click(at.x, at.y);
    };
    await page.getByRole("button", { name: "＋ 黄色点" }).click();
    await tap(520, 310);
    await expect(site("A-04")).toBeVisible();
    await expect(page.locator(".mk-map-bad")).toContainText("走不到 A-04");
    await shot("alone");
    await page.getByRole("button", { name: "连航道" }).click();
    await site("A-04").click();
    await site("A-02").click();
    await expect(site("A-3")).toBeVisible();
    await expect(page.locator(".mk-map-bad")).toHaveCount(0);
    await site("E-01").click();
    await expect(page.locator(".mk-map-hint")).toContainText(
      "A-04、A-02、E-01",
    );
    await shot("road");

    await page.getByRole("button", { name: "选择和移动" }).click();
    const before = await site("A-04").boundingBox();
    const grip = await point(520, 310);
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    await page.mouse.move(grip.x + 30, grip.y + 20, { steps: 4 });
    await page.mouse.up();
    const after = await site("A-04").boundingBox();
    expect(Math.abs(after!.x - before!.x - 30)).toBeLessThan(2);
    expect(Math.abs(after!.y - before!.y - 20)).toBeLessThan(2);
    await page.getByRole("button", { name: "撤销", exact: true }).click();
    expect((await site("A-04").boundingBox())!.x).toBeCloseTo(before!.x, 0);

    await page.getByRole("button", { name: "F 区（新）" }).click();
    await expect(site("F-01")).toBeVisible();
    await page.getByRole("button", { name: "绿 · 起步" }).click();
    await page.getByLabel("起步获得：加一种").selectOption("cash");
    await shot("site");
    await page.keyboard.press("Escape");
    await page.getByLabel("F 区名字").fill("新岛");
    await page.getByRole("button", { name: "F 区分数加一" }).click();
    await shot("regions");
    await site("F-01").click();
    await page.keyboard.press("Delete");
    await expect(page.locator("[data-site]")).toHaveCount(29);
    await expect(check).toContainText("检查 ✓");

    // Dragged onto another place, both are pointed out.
    await site("A-01").hover();
    const one = await point(200, 170);
    const two = await point(420, 160);
    await page.mouse.move(one.x, one.y);
    await page.mouse.down();
    await page.mouse.move(two.x, two.y, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator(".mk-map-bad")).toContainText("叠在一起");
    await expect(site("A-02")).toHaveClass(/bad/);
    await shot("overlap");
    await page.getByRole("button", { name: /^检查 \d/ }).click();
    await expect(page.getByRole("dialog")).toContainText("资源点 A-02");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "撤销", exact: true }).click();
    await expect(check).toContainText("检查 ✓");
    await shot("mended");

    // The bench plays the map to its end, for as many as it is made for.
    await page.getByRole("button", { name: /试玩/ }).last().click();
    await expect(page.locator(".mk-bench")).toBeVisible();
    await shot("bench");
    await page.getByRole("button", { name: "自动试玩" }).click();
    await page.getByRole("button", { name: "打 5 局" }).click();
    await expect(page.locator(".mk-auto")).toContainText("没有卡住", {
      timeout: 40000,
    });
    await shot("played");
    expect(errors).toEqual([]);
  });

test("给区块选地面，跟着资源点走；导出的底稿和地图对得上", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await agree(page);
  await openCreator(page);
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const adding = page.getByRole("dialog");
  await adding.getByRole("button", { name: /^剧本/ }).click();
  await adding.getByRole("button", { name: "新建剧本" }).click();
  await page.getByRole("tab", { name: "地图" }).click();
  await page.getByRole("button", { name: /孤岛矿区/ }).click();
  const painted = page.locator('.mk-map-stage image[href^="blob:"]');
  /** The colour of the ground at a spot of the map. */
  const colour = (x: number, y: number) =>
    painted.evaluate(
      async (el, [x, y]) => {
        const image = new Image();
        image.src = el.getAttribute("href")!;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const g = canvas.getContext("2d")!;
        // The picture covers the part of the map on show.
        const at = (name: string) => Number(el.getAttribute(name));
        const s = image.naturalWidth / at("width");
        g.drawImage(
          image,
          (x - at("x") - 12) * s,
          (y - at("y") - 12) * s,
          24 * s,
          24 * s,
          0,
          0,
          1,
          1,
        );
        return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
      },
      [x, y],
    );
  const blueish = async (x: number, y: number) => {
    const [r, , b] = await colour(x, y);
    return b - r;
  };
  await expect(painted).toHaveCount(1);
  // Snow round A-01, sand round B-01, and sea where nothing is.
  expect(await blueish(200, 170)).toBeGreaterThan(5);
  expect(await blueish(690, 180)).toBeLessThan(-12);
  expect(await blueish(460, 640)).toBeGreaterThan(30);

  const of = (id: string) => page.locator(`[data-ground-of="${id}"]`);
  const kind = (id: string) => page.locator(`[data-ground="${id}"]`);
  await of("A").click();
  await expect(kind("snow")).toHaveAttribute("aria-pressed", "true");
  await kind("sand").click();
  await expect.poll(() => blueish(200, 170)).toBeLessThan(-12);

  // The land goes with a place.
  const spot = (x: number, y: number) =>
    page.locator(".mk-map-stage > svg").evaluate(
      (svg: SVGSVGElement, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()!);
        return [p.x, p.y] as const;
      },
      [x, y],
    );
  await page.locator('[data-site="D-01"]').scrollIntoViewIfNeeded();
  const from = await spot(215, 805);
  const to = await spot(460, 640);
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => blueish(460, 640)).toBeLessThan(15);
  await page.getByRole("button", { name: "撤销" }).click();
  await expect.poll(() => blueish(460, 640)).toBeGreaterThan(30);

  // Out it goes, whole and square, with the places at their places.
  await page.keyboard.press("Escape");
  await page.locator(".mk-map-draft summary").click();
  for (const [button, name] of [
    ["带点位的底稿", "draft"],
    ["只要地面", "ground"],
  ]) {
    const file = page.waitForEvent("download");
    await page.getByRole("button", { name: button }).click();
    await (await file).saveAs(info.outputPath(`${name}.png`));
    await expect(page.locator(".mk-map-draft")).toContainText("已存成文件");
  }
  const files = ["draft", "ground"].map((name) =>
    readFileSync(info.outputPath(`${name}.png`)).toString("base64"),
  );
  const seen = await page.evaluate(async (files) => {
    const [a, b] = await Promise.all(
      files.map(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        [canvas.width, canvas.height] = [
          image.naturalWidth,
          image.naturalHeight,
        ];
        const g = canvas.getContext("2d")!;
        g.drawImage(image, 0, 0);
        return { size: [canvas.width, canvas.height], g };
      }),
    );
    const differs = (x: number, y: number) => {
      const [p, q] = [a, b].map(
        (v) => v.g.getImageData(x * 2 - 10, y * 2 - 10, 20, 20).data,
      );
      return p.reduce((n, v, i) => n + Math.abs(v - q[i]), 0) / p.length;
    };
    return {
      sizes: [a.size, b.size],
      place: differs(220, 180),
      sea: differs(460, 640),
    };
  }, files);
  expect(seen.sizes).toEqual([
    [2000, 2000],
    [2000, 2000],
  ]);
  expect(seen.place).toBeGreaterThan(10);
  expect(seen.sea).toBe(0);

  // Back to the plain one, all at once.
  await of("all").click();
  await page.getByRole("button", { name: "原来的" }).click();
  await page.locator('[data-decor="0"]').click();
  await expect(painted).toHaveCount(0);
  await page.getByRole("button", { name: "随便配一套" }).click();
  await expect(painted).toHaveCount(1);
  await expect(page.locator(".mk-desk > header")).toContainText("检查 ✓");
  expect(errors).toEqual([]);
});

test("在官方图左边接新地，摆建筑、改大小和形状，能放进工坊", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openCreator(page);
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const adding = page.getByRole("dialog");
  await adding.getByRole("button", { name: /^剧本/ }).click();
  await adding.getByRole("button", { name: "新建剧本" }).click();
  await page.getByRole("tab", { name: "地图" }).click();
  await page.getByRole("button", { name: /官方 4 人图旁边/ }).click();
  const check = page.locator(".mk-desk > header");
  const stage = page.locator(".mk-map-stage > svg");
  const spot = (x: number, y: number) =>
    stage.evaluate(
      (svg: SVGSVGElement, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()!);
        return [p.x, p.y] as const;
      },
      [x, y],
    );
  const press = async (x: number, y: number) =>
    page.mouse.click(...(await spot(x, y)));
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.mouse.move(...(await spot(...from)));
    await page.mouse.down();
    await page.mouse.move(...(await spot(...to)), { steps: 6 });
    await page.mouse.up();
  };
  await expect(check).toContainText("检查 ✓");

  // What is printed stays where it is.
  const printed = page.locator('[data-site="G-03"]');
  const before = await printed.getAttribute("x");
  await drag([146, 115], [300, 400]);
  expect(await printed.getAttribute("x")).toBe(before);
  await expect(
    page.locator(".mk-map-side, .mk-map-form").first(),
  ).toContainText("官方图上印好的");

  // Two places on the new land and the roads to them.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "H 区＋" }).click();
  for (const y of [230, 560]) {
    await page.getByRole("button", { name: "＋ 黄色点" }).click();
    await press(-130, y);
  }
  for (const [a, b] of [
    ["H-01", "G-03"],
    ["H-01", "H-02"],
  ]) {
    await page.locator('[data-tool="road"]').click();
    for (const id of [a, b]) {
      const box = (await page.locator(`[data-site="${id}"]`).boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }
  }
  await page.locator('[data-tool="move"]').click();
  await press(-20, 700);
  await expect(check).toContainText("检查 1");
  await page.getByRole("button", { name: "补上缺的事件" }).click();
  await expect(check).toContainText("检查 ✓");
  await expect(page.getByRole("button", { name: "补上缺的事件" })).toHaveCount(
    0,
  );

  // A building: put down, turned, copied, moved and taken away.
  const things = page.locator("[data-prop]");
  await page.locator('[data-tool="prop"]').click();
  await page.locator('[data-kind="refinery"]').click();
  await press(-215, 400);
  await expect(things).toHaveCount(1);
  const angle = page.getByLabel("元素角度");
  const was = Number(await angle.inputValue());
  await page.keyboard.press("e");
  await expect(angle).toHaveValue(String((was + 15) % 360));
  await page.getByRole("button", { name: "再来一个" }).click();
  await expect(things).toHaveCount(2);
  await drag([-181, 426], [-60, 660]);
  await expect(things.nth(1)).toHaveAttribute("cx", /^-(59|60|61)$/);
  await page.keyboard.press("Delete");
  await expect(things).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("wider.png") });
  await page.getByRole("button", { name: "完成" }).click();

  // What stands about by itself: which kinds, others, and made one's own.
  const picture = page.locator('.mk-map-stage image[href^="blob:"]').first();
  const shown = () => picture.getAttribute("href");
  let last = await shown();
  /** The picture on show is another one than before. */
  const repainted = async () => {
    await expect.poll(shown).not.toBe(last);
    last = await shown();
  };
  await page.locator(".mk-grows summary").click();
  await page.locator('[data-grow="storage"]').click();
  await repainted();
  await expect(page.locator(".mk-grows summary")).toContainText("仓储");
  await page.getByRole("button", { name: "换一批" }).click();
  await repainted();
  await page.getByRole("button", { name: /变成能改的/ }).click();
  await expect.poll(() => things.count()).toBeGreaterThan(5);

  // Longer still, and cut to a shape.
  const width = async () =>
    Number((await stage.getAttribute("viewBox"))!.split(" ")[2]);
  const wide = await width();
  await page.getByRole("button", { name: "左边加长" }).click();
  await expect.poll(width).toBe(wide + 50);
  await page.locator('[data-edge="hex"]').click();
  await expect(page.locator('.mk-map-stage image[href^="blob:"]')).toHaveCount(
    1,
  );
  await expect(check).toContainText("检查 ✓");
  await page.screenshot({ path: info.outputPath("hex.png") });
  expect(errors).toEqual([]);
});

test("手机上做不了剧本，带来的剧本能看、能试玩", async ({
  page,
  browser,
}, info) => {
  const context = await browser.newContext({
    baseURL: info.project.use.baseURL,
    viewport: { width: 800, height: 360 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const p = await context.newPage();
    await openCreator(p);
    // No scenario, no sounds, nothing for several players at once.
    await p.getByRole("button", { name: /新建卡包/ }).click();
    const adding = p.getByRole("dialog");
    await expect(adding.locator(".mk-kinds button")).toHaveCount(5);
    await expect(adding.getByRole("button", { name: /^剧本/ })).toHaveCount(0);
    await adding.getByRole("button", { name: "新建角色" }).click();
    await expect(p.getByRole("button", { name: "新增剧本" })).toHaveCount(0);
    await p.getByRole("tab").nth(1).click();
    await p
      .getByRole("button", { name: /加一块积木/ })
      .first()
      .click();
    const blocks = p.getByRole("dialog", { name: "加积木" });
    await expect(blocks.locator('[data-block="choose"]')).toHaveCount(1);
    for (const id of ["together", "auction", "sound", "gainGood", "payGood"])
      await expect(blocks.locator(`[data-block="${id}"]`)).toHaveCount(0);
    await p.keyboard.press("Escape");
    await p.locator(".mk-desk > header button").first().click();
    // One made on a computer keeps all it has.
    const island = SCENARIO_EXAMPLES.island;
    await p
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: "孤岛.json",
        mimeType: "application/json",
        buffer: Buffer.from(
          JSON.stringify({
            format: PACK_FORMAT,
            name: "孤岛",
            images: {},
            cards: [island],
          }),
        ),
      });
    await expect(p.locator(".mk-read")).toContainText("请在电脑上改");
    await expect(p.locator(".mk-read .mk-map-picture")).toBeVisible();
    await expect(p.locator("[data-site]")).toHaveCount(0);
    await expect(p.locator('.mk-read image[href^="blob:"]')).toHaveCount(1);
    // The text goes around the map, never below it.
    for (const [width, height] of [
      [800, 360],
      [390, 800],
    ]) {
      await p.setViewportSize({ width, height });
      const [map, ...lines] = await p.locator(".mk-read").evaluate((el) =>
        [
          el.querySelector(".mk-map-picture")!,
          ...[...el.querySelectorAll(".mk-script > p")].flatMap((line) => {
            const range = document.createRange();
            return [...line.childNodes].map((part) => {
              const inner = part.nodeType === 1 ? part.firstChild! : part;
              range.selectNodeContents(inner);
              return range.cloneRange();
            });
          }),
        ].map((v) => {
          const { x, y, right, bottom } = v.getBoundingClientRect();
          return { x, y, right, bottom };
        }),
      );
      expect(map.right - map.x).toBeGreaterThan(200);
      expect(
        lines.filter(
          (v) =>
            v.x < map.right &&
            v.right > map.x &&
            v.y < map.bottom &&
            v.bottom > map.y,
        ),
      ).toEqual([]);
      await p.screenshot({ path: info.outputPath(`phone-${width}.png`) });
    }
  } finally {
    await context.close();
  }
  await page.close();
});

/** A picture drawn in the page, as a file to choose. */
async function drawn(page: Page, name: string, w: number, h: number) {
  const data = await page.evaluate(
    ([w, h]) => {
      const el = document.createElement("canvas");
      [el.width, el.height] = [w, h];
      const g = el.getContext("2d")!;
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, w, h);
      if (w > 1000) {
        // A ground of green squares, with a red one in the middle.
        for (let x = 0; x < w; x += 100)
          for (let y = 0; y < h; y += 100) {
            g.fillStyle = (x + y) % 200 ? "#3d6b45" : "#6c8a52";
            g.fillRect(x, y, 100, 100);
          }
        g.fillStyle = "#e02020";
        g.fillRect(w / 2 - 60, h / 2 - 60, 120, 120);
      } else {
        g.fillStyle = "#2060e0";
        g.beginPath();
        g.arc(w / 2, h / 2, w * 0.3, 0, 7);
        g.fill();
      }
      return el.toDataURL("image/png").split(",")[1];
    },
    [w, h],
  );
  return { name, mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

test("导入背景图后自由放点，航道拖出弧度，元素用自己的图", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await agree(page);
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`) });
  await openCreator(page);
  await page.getByRole("button", { name: /新建卡包/ }).click();
  const adding = page.getByRole("dialog");
  await adding.getByRole("button", { name: /^剧本/ }).click();
  await adding.getByRole("button", { name: "新建剧本" }).click();
  await page.getByRole("tab", { name: "地图" }).click();
  await page
    .locator(".mk-map-starts input[type=file]")
    .setInputFiles(await drawn(page, "背景.png", 1600, 1000));
  const stage = page.locator(".mk-map-stage > svg");
  await expect(stage).toBeVisible();
  // The map has the shape of the picture and nothing on it.
  const [, , w, h] = (await stage.getAttribute("viewBox"))!
    .split(" ")
    .map(Number);
  expect((w - 26) / (h - 24)).toBeCloseTo(1.6, 1);
  await expect(page.locator("[data-site]")).toHaveCount(0);
  await expect(page.locator(".mk-map-hint")).toContainText("绿色资源点");
  const point = (x: number, y: number) =>
    stage.evaluate(
      (svg: SVGSVGElement, [px, py]) => {
        const p = svg.createSVGPoint();
        [p.x, p.y] = [px, py];
        const at = p.matrixTransform(svg.getScreenCTM()!);
        return { x: at.x, y: at.y };
      },
      [x, y],
    );
  const tap = async (x: number, y: number) => {
    const at = await point(x, y);
    await page.mouse.click(at.x, at.y);
  };
  const drag = async (from: [number, number], to: [number, number]) => {
    const [a, b] = [await point(...from), await point(...to)];
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
  };
  await tap(300, 300);
  await tap(1100, 300);
  await page.getByRole("button", { name: "＋ 黄色点" }).click();
  await tap(700, 760);
  await expect(page.locator("[data-site]")).toHaveCount(3);
  await page.getByRole("button", { name: "连航道" }).click();
  const site = (id: string) => page.locator(`[data-site="${id}"]`);
  await site("A-01").click();
  await site("A-02").click();
  await page.keyboard.press("Escape");
  await expect(site("A-1")).toBeVisible();
  await shot("placed");

  // A line taken hold of anywhere bends there.
  const way = page.locator('[data-way="A-1 A-01"]');
  const bends = page.locator('[data-bend^="A-01 "]');
  const line = () => way.getAttribute("d");
  const plain = await line();
  const middle = await way.evaluate((el: SVGPathElement) => {
    const p = el.getPointAtLength(el.getTotalLength() * 0.3);
    return [p.x, p.y] as [number, number];
  });
  await drag(middle, [middle[0], middle[1] + 170]);
  await expect(bends).toHaveCount(2);
  expect(await line()).not.toBe(plain);
  await expect(page.locator(".mk-map-ways")).toContainText("2 个拐点");
  await shot("bent");
  // A bend is dragged on; the curve stays when the place moves.
  const at = async (n: number) =>
    [
      Number(await bends.nth(n).getAttribute("cx")),
      Number(await bends.nth(n).getAttribute("cy")),
    ] as [number, number];
  const was = await at(0);
  expect(was[1]).toBeCloseTo(middle[1] + 170, -1);
  await drag(was, [was[0] + 60, was[1] + 40]);
  expect((await at(0))[0]).toBeCloseTo(was[0] + 60, -1);
  await drag([300, 300], [300, 420]);
  await site("A-1").click();
  await expect(bends).toHaveCount(2);
  // Removed by a double click, by the key, and all at once.
  await bends.nth(0).dblclick();
  await expect(bends).toHaveCount(1);
  await bends.nth(0).click();
  await page.keyboard.press("Delete");
  await expect(bends).toHaveCount(0);
  await expect(page.locator(".mk-map-ways")).toContainText("直线");
  await page.getByRole("button", { name: "通往 A-01 的航道恢复自动" }).click();
  await expect(bends).toHaveCount(1);
  await expect(page.locator(".mk-map-ways")).not.toContainText("拐点");

  // The places grow beside the picture and stay where they are on it.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "大一点" }).click();
  const small = (await stage.getAttribute("viewBox"))!.split(" ").map(Number);
  expect(small[2]).toBeLessThan(w);
  expect(Number(await site("A-02").getAttribute("x")) / small[2]).toBeCloseTo(
    (1100 - 45) / w,
    1,
  );

  // A picture of one's own, without the white around it.
  await page.getByRole("button", { name: "摆元素" }).click();
  await page
    .locator(".mk-own-looks input[type=file]")
    .setInputFiles(await drawn(page, "塔.png", 300, 300));
  await expect(page.locator("[data-own]")).toHaveCount(1);
  await expect(page.locator("[data-own]")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const corner = await page
    .locator("[data-own] img")
    .evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const el = document.createElement("canvas");
      [el.width, el.height] = [img.naturalWidth, img.naturalHeight];
      const g = el.getContext("2d")!;
      g.drawImage(img, 0, 0);
      const [mx, my] = [el.width >> 1, el.height >> 1];
      return [
        g.getImageData(1, 1, 1, 1).data[3],
        g.getImageData(mx, my, 1, 1).data[3],
      ];
    });
  expect(corner).toEqual([0, 255]);
  await tap(600, 200);
  await expect(page.locator("[data-prop]")).toHaveCount(1);
  await page.getByLabel("元素大小").fill("400");
  await shot("own");
  // Gone from the list, it is gone from the map; one step back brings both.
  await page.getByRole("button", { name: "删除自己的元素 1" }).click();
  await expect(page.locator("[data-prop]")).toHaveCount(0);
  await page.getByRole("button", { name: "撤销", exact: true }).first().click();
  await expect(page.locator("[data-prop]")).toHaveCount(1);

  // Let go over the map, a picture lands there.
  const { buffer } = await drawn(page, "灯.png", 240, 300);
  const files = await page.evaluateHandle((data) => {
    const all = new DataTransfer();
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    all.items.add(new File([bytes], "灯.png", { type: "image/png" }));
    return all;
  }, buffer.toString("base64"));
  const land = await point(300, 700);
  for (const type of ["dragover", "drop"])
    await stage.dispatchEvent(type, {
      dataTransfer: files,
      clientX: land.x,
      clientY: land.y,
    });
  await expect(page.locator("[data-prop]")).toHaveCount(2);
  await expect(page.locator("[data-own]")).toHaveCount(2);
  expect(
    Number(await page.locator('[data-prop="1"]').getAttribute("cx")),
  ).toBeCloseTo(300, -1);
  await expect(page.locator(".mk-over")).toHaveCount(0);

  // On the table it is all there: ground, scenery, and the bent road.
  await page.getByRole("button", { name: "连航道" }).click();
  await site("A-1").click();
  await site("A-03").click();
  await page.getByRole("button", { name: "选择和移动" }).click();
  await site("A-1").click();
  const drawnWay = await page
    .locator('[data-way="A-1 A-03"]')
    .evaluate((el: SVGPathElement) => {
      const p = el.getPointAtLength(el.getTotalLength() / 2);
      return [p.x, p.y] as [number, number];
    });
  await drag(drawnWay, [drawnWay[0] + 120, drawnWay[1]]);
  await expect(page.locator(".mk-desk > header")).toContainText("检查 ✓");
  await shot("ready");
  await page.getByRole("button", { name: /试玩/ }).last().click();
  await expect(page.locator(".mk-bench")).toBeVisible();
  await expect(page.locator('.board-props[src^="blob:"]')).toHaveCount(1);
  await page.waitForTimeout(1500);
  await shot("table");
  expect(errors).toEqual([]);
});
