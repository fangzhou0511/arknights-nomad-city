// 第 27 版加的几项检查：大图只退一层、左右切换、角色牌点哪儿进大图、地图右上按钮、企业家抉择说明。
// regress.mjs 会调用；各函数只用传进来的工具，不自己开浏览器。
import { join } from "node:path";

const PEEK = "dialog.phone-card-peek[open]";
const state = (page) =>
  page.evaluate((sel) => {
    const peek = document.querySelector(sel);
    const box = (e) => {
      const r = e?.getBoundingClientRect();
      return (
        r && {
          l: r.left,
          t: r.top,
          r: r.right,
          b: r.bottom,
          w: r.width,
          h: r.height,
        }
      );
    };
    return {
      hand: !!document.querySelector(".fan-hand.is-expanded"),
      peek: peek && {
        src: peek.querySelector("[data-now] img").src,
        count: peek.querySelector(".peek-count")?.textContent,
        pick: peek.querySelector(".peek-pick:not([hidden])")?.textContent,
        image: box(peek.querySelector("[data-now] img")),
        buttons: [...peek.querySelectorAll("button:not([hidden])")].map(
          (b) => ({ name: b.className, ...box(b) }),
        ),
      },
      picked: document.querySelectorAll(".hand-card.picked").length,
      sheet: [...document.querySelectorAll("[data-sheet]")]
        .filter((e) => e.matches(":popover-open") && e.getClientRects().length)
        .map((e) => e.id)
        .join(),
      vw: innerWidth,
      vh: innerHeight,
    };
  }, PEEK);

/** 手指从 a 滑到 b。 */
async function swipe(t, a, b) {
  const send = (type, p) =>
    t.cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: p ? [{ x: p.x, y: p.y }] : [],
    });
  await send("touchStart", a);
  for (let i = 1; i <= 8; i++)
    await send("touchMove", {
      x: a.x + ((b.x - a.x) * i) / 8,
      y: a.y + ((b.y - a.y) * i) / 8,
    });
  await send("touchEnd");
  await t.page.waitForTimeout(900);
}

/** 手牌里第 nth 张可选角色牌，从牌顶算起 part 处的坐标。 */
const onCard = (page, part, nth = 1) =>
  page.evaluate(
    ({ part, nth }) => {
      const card = [
        ...document.querySelectorAll(
          ".fan-hand.is-expanded .hand-card.playable",
        ),
      ].at(nth);
      if (!card) return null;
      card.scrollIntoView({ block: "nearest", inline: "center" });
      const img = card.querySelector("img"),
        r = img.getBoundingClientRect();
      if (!img.naturalWidth || !img.naturalHeight) return null;
      const h = Math.min(
          r.height,
          (r.width * img.naturalHeight) / img.naturalWidth,
        ),
        top = r.top + (r.height - h) / 2;
      const x = r.left + r.width / 2,
        y = top + h * part;
      return {
        x,
        y,
        hit: !!document
          .elementFromPoint(x, y)
          ?.closest(".hand-card")
          ?.isSameNode(card),
      };
    },
    { part, nth },
  );

export async function checkPicture({
  t,
  vp,
  stage,
  snaps,
  check,
  putSnapshot,
  tapVisible,
  waitFor,
  outDir,
}) {
  const { page } = t;
  await putSnapshot(t, snaps.trim);
  // Cards may mount while their pictures are still decoding on a busy host.
  const ready = await waitFor(
    page,
    () => {
      const cards = [
        ...document.querySelectorAll(
          ".fan-hand.is-expanded .hand-card.playable",
        ),
      ];
      return (
        cards.length > 2 &&
        cards.every((c) => c.querySelector("img")?.naturalWidth > 0)
      );
    },
    20000,
  );
  if (!ready) throw new Error("角色牌图片未加载，不能计算点击位置");
  await page.waitForTimeout(400);
  const tap = async (part, nth) => {
    await onCard(page, part, nth);
    await page.waitForTimeout(250);
    const p = await onCard(page, part, nth);
    if (!p) return null;
    await page.touchscreen.tap(p.x, p.y);
    await page.waitForTimeout(700);
    return p;
  };
  const before = await state(page);
  const low = await tap(0.78);
  let s = await state(page);
  check(
    stage,
    "大图-点角色牌下半张直接选中",
    !!low?.hit && !s.peek && s.picked === before.picked + 1,
    `选中 ${before.picked}→${s.picked}`,
  );
  await tap(0.78);
  s = await state(page);
  check(
    stage,
    "大图-再点下半张取消选中",
    !s.peek && s.picked === before.picked,
    `选中 ${s.picked}`,
  );
  const high = await tap(0.3);
  s = await state(page);
  if (
    !check(
      stage,
      "大图-点角色牌上半张打开",
      !!high?.hit && !!s.peek,
      JSON.stringify(high),
    )
  )
    return;
  const inside = s.peek.buttons.every(
    (b) => b.l >= 0 && b.t >= 0 && b.r <= s.vw && b.b <= s.vh,
  );
  const clear = s.peek.buttons.every(
    (b) => b.r <= s.peek.image.l + 1 || b.l >= s.peek.image.r - 1,
  );
  check(
    stage,
    "大图-按钮都在屏内且不压牌面",
    inside && clear,
    s.peek.buttons
      .map((b) => b.name + Math.round(b.l) + "," + Math.round(b.t))
      .join(" "),
  );
  await t.shot(join(outDir, vp.tag + "-peek.png"));
  const seen = [[s.peek.src, s.peek.count]];
  const note = async () => {
    const now = await state(page);
    seen.push([now.peek?.src, now.peek?.count]);
    return now;
  };
  await tapVisible(page, PEEK + " .is-after");
  await page.waitForTimeout(500);
  await note();
  const [left, right, y] = [vp.width * 0.4, vp.width * 0.6, vp.height * 0.5];
  await swipe(t, { x: right, y }, { x: left, y });
  await note();
  await swipe(t, { x: left, y }, { x: right, y });
  await note();
  await tapVisible(page, PEEK + " .is-before");
  await page.waitForTimeout(500);
  await note();
  const same = (i, j) => seen[i][0] === seen[j][0] && seen[i][1] === seen[j][1];
  check(
    stage,
    "大图-箭头和左右滑切换",
    !!seen[0][1] && !same(0, 1) && !same(1, 2) && same(3, 1) && same(4, 0),
    seen.map((v) => v[1]).join(" → "),
  );
  await swipe(t, { x: right, y }, { x: right - 20, y });
  s = await note();
  check(
    stage,
    "大图-滑得太短不切换也不关",
    same(5, 4) &&
      Math.abs((s.peek.image.l + s.peek.image.r) / 2 - vp.width / 2) <
        vp.notch + 2,
    s.peek?.count,
  );
  // 放大后左右拖是看别处，不换牌。
  await tapVisible(page, PEEK + " .peek-zoom");
  await page.waitForTimeout(300);
  await swipe(t, { x: right, y }, { x: left, y });
  await note();
  check(stage, "大图-放大后拖动不换牌", same(6, 4), seen[6][1]);
  await tapVisible(page, PEEK + " .peek-zoom", "", 1);
  await page.waitForTimeout(300);
  for (const [name, act] of [
    ["点旁边", () => page.touchscreen.tap(vp.width * 0.27, 30)],
    ["点 ×", () => tapVisible(page, PEEK + " .peek-close")],
    ["返回键", () => page.evaluate(() => window.nomadBack())],
  ]) {
    if (!(await state(page)).peek) await tap(0.3);
    const open = !!(await state(page)).peek;
    await act();
    await page.waitForTimeout(400);
    s = await state(page);
    check(stage, `大图-${name}只退回选牌`, open && !s.peek && s.hand);
  }
  await tap(0.3);
  await tapVisible(page, PEEK + " .peek-pick");
  s = await state(page);
  check(
    stage,
    "大图-选这张后回到选牌",
    !s.peek && s.hand && s.picked === before.picked + 1,
    `选中 ${s.picked}`,
  );
}

/** 配件盘上开的窗口关掉后，配件盘还在。 */
export async function checkSheets({
  t,
  stage,
  snaps,
  check,
  putSnapshot,
  tapVisible,
}) {
  const { page } = t;
  await putSnapshot(t, snaps.actions);
  const closers = {
    返回键: () => page.evaluate(() => window.nomadBack()),
    点旁边: () => page.touchscreen.tap(4, 4),
  };
  for (const [name, act] of Object.entries(closers)) {
    if (!(await state(page)).sheet)
      await tapVisible(page, "button[popovertarget=phone-dashboard]");
    const before = await state(page);
    const opened = [];
    for (const label of ["城市", "合作", "企业", "档案", "详情"]) {
      const p = await tapVisible(
        page,
        "#phone-dashboard button:not([popovertarget])",
        label,
      );
      if (!p) continue;
      if (
        !(await page.evaluate(() => !!document.querySelector("dialog[open]")))
      )
        continue;
      await act();
      await page.waitForTimeout(400);
      const left = await page.evaluate(
        () => document.querySelectorAll("dialog[open]").length,
      );
      opened.push(
        label +
          (left ? "没关" : (await state(page)).sheet ? "" : "连配件盘也关了"),
      );
      break;
    }
    check(
      stage,
      `抽屉-${name}关窗口后配件盘还在`,
      before.sheet === "phone-dashboard" &&
        opened.length > 0 &&
        !/[了关]/.test(opened.join()),
      before.sheet + " " + opened.join(),
    );
  }
  await page.evaluate(() => window.nomadBack());
  await page.waitForTimeout(300);
  check(stage, "抽屉-再返回一次才关配件盘", !(await state(page)).sheet);
  await tapVisible(page, "button[popovertarget=phone-dashboard]");
  const open = (await state(page)).sheet;
  await page.touchscreen.tap(6, 200);
  await page.waitForTimeout(400);
  const now = await state(page);
  check(
    stage,
    "抽屉-点旁边关配件盘",
    !!open && !now.sheet,
    open + "→" + now.sheet,
  );
}

export async function checkMapButtons({
  t,
  vp,
  stage,
  check,
  tapVisible,
  snaps,
  putSnapshot,
  outDir,
}) {
  const { page } = t;
  await putSnapshot(t, snaps.actions);
  const look = () =>
    page.evaluate(() => {
      const of = (s) => {
        const e = document.querySelector(s),
          r = e?.getBoundingClientRect();
        return (
          e && {
            l: r.left,
            r: r.right,
            t: r.top,
            b: r.bottom,
            over: e.scrollWidth - e.clientWidth,
            text: e.textContent.trim(),
            on:
              e.getAttribute("aria-pressed") ?? e.getAttribute("aria-expanded"),
          }
        );
      };
      const zoom = [...document.querySelectorAll(".phone-zoom")].find(
        (e) => e.getClientRects().length,
      );
      if (zoom) zoom.dataset.look = "";
      return {
        zoom: of(".phone-zoom[data-look]"),
        pair: of(".region-influence-pair"),
        a: of(".region-influence-pair .phone-tactical"),
        b: of(".region-influence-pair .region-influence-toggle"),
        panel: of(".region-influence.is-floating, .region-influence-panel"),
        marks: document.querySelectorAll(
          ".tactical-badge, .region-badge, [class*=tactical-]",
        ).length,
      };
    });
  const s = await look();
  const row = [s.zoom, s.a, s.b];
  check(
    stage,
    "地图按钮-三个等高不溢出不相叠",
    row.every((e) => e && e.over <= 1) &&
      Math.abs(s.zoom.t - s.pair.t) <= 1 &&
      Math.abs(s.zoom.b - s.pair.b) <= 1 &&
      s.zoom.r <= s.pair.l &&
      s.a.r <= s.b.l + 1,
    JSON.stringify(
      row.map((e) => e && [e.text, Math.round(e.l), Math.round(e.r), e.over]),
    ),
  );
  check(
    stage,
    "地图按钮-态势和影响力各占一半",
    !!s.a && Math.abs(s.a.r - s.a.l - (s.b.r - s.b.l)) <= 2,
    `${Math.round(s.a?.r - s.a?.l)} / ${Math.round(s.b?.r - s.b?.l)}`,
  );
  await t.shot(join(outDir, vp.tag + "-map-buttons.png"));
  await tapVisible(page, ".phone-tactical");
  check(stage, "地图按钮-点态势", (await look()).a?.on === "true");
  await t.shot(join(outDir, vp.tag + "-map-tactical.png"));
  await tapVisible(page, ".phone-tactical");
  await tapVisible(page, ".region-influence-toggle");
  const open = await look();
  check(
    stage,
    "地图按钮-点影响力",
    open.b?.on === "true" &&
      (await page.evaluate(
        () => !!document.querySelector(".region-influence"),
      )),
    JSON.stringify(open.b),
  );
  await t.shot(join(outDir, vp.tag + "-map-influence.png"));
}

/** 九位企业家的抉择说明：每回合 A、B 各一条，长短接近。 */
export async function checkDraft({
  t,
  vp,
  stage,
  snaps,
  check,
  putSnapshot,
  waitFor,
  tapVisible,
  outDir,
  shots,
}) {
  const { page } = t;
  await putSnapshot(t, snaps.draft);
  if (
    !check(
      stage,
      "选企业家窗口打开",
      await waitFor(
        page,
        () => document.querySelectorAll(".draft-faces > button").length > 0,
      ),
    )
  )
    return;
  const n = await page.evaluate(
    () => document.querySelectorAll(".draft-faces > button").length,
  );
  const rows = [];
  for (let i = 0; i < n; i++) {
    await tapVisible(page, ".draft-faces > button", "", i);
    rows.push(
      await page.evaluate(() => {
        const box = document.querySelector(".draft-dilemmas"),
          other = document.querySelector(".draft-text > section"),
          lines = [...box.querySelectorAll("p")].map((p) => p.textContent);
        const orphan = [...box.querySelectorAll("p")]
          .filter((p) => {
            const g = document.createRange();
            g.selectNodeContents(p);
            const rs = [...g.getClientRects()],
              low = Math.max(...rs.map((q) => q.bottom)),
              top = Math.min(...rs.map((q) => q.top)),
              last = rs.filter((q) => q.bottom > low - 4);
            return (
              low - top > 24 &&
              Math.max(...last.map((q) => q.right)) -
                Math.min(...last.map((q) => q.left)) <
                45
            );
          })
          .map((p) => p.textContent);
        return {
          orphan,
          name: document.querySelector(".draft-text h3").textContent,
          count: lines.length,
          size: lines.join("").length,
          longest: Math.max(...lines.map((l) => l.length)),
          scroll:
            getComputedStyle(box).display === "contents"
              ? 0
              : box.scrollHeight - box.clientHeight,
          ability:
            getComputedStyle(box).display === "contents"
              ? 0
              : other.scrollHeight - other.clientHeight,
        };
      }),
    );
    if (shots) await t.shot(join(outDir, `${vp.tag}-draft-${i}.png`));
  }
  if (shots)
    console.log(vp.tag, "落单的字", rows.flatMap((r) => r.orphan).join(" | "));
  const said = rows
    .map(
      (r) =>
        `${r.name.slice(0, 3)}${r.size}字最长${r.longest}${r.scroll > 1 ? "滑" + r.scroll : ""}${r.ability > 1 ? "能力滑" + r.ability : ""}`,
    )
    .join(" ");
  check(
    stage,
    "企业家抉择-九位都写全八条",
    n === 9 && rows.every((r) => r.count === 8),
    said,
  );
  check(
    stage,
    "企业家抉择-每条不过长且各位相差不大",
    rows.every((r) => r.longest <= 40 && r.size >= 120 && r.size <= 255),
    said,
  );
  check(
    stage,
    "企业家抉择-宽屏不用滑",
    rows.every((r) => r.scroll <= 1 && r.ability <= 1),
    said,
  );
}
