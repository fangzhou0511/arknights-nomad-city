// Run against an isolated browser profile first (854 generates the temporary room).
// UI_LOG is the screenshot directory. With no CLI args, use an isolated MuMu
// preview instance. UI_SCENE selects a synthetic decision in that temporary room.
import { connect } from "./mumu.mjs";
import { open } from "./edge.mjs";
import { serve } from "../serve.mjs";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const out = process.env.UI_LOG || ".data/card-audit",
  [web, size = "854"] = process.argv.slice(2),
  mu = !web,
  server = web && serve(web);
mkdirSync(out, { recursive: true });
if (server) await once(server, "listening");
const width = +size,
  height = width === 854 ? 384 : 360,
  tag = mu ? "MuMu" : "Edge" + width;
let client, backup, tempId;
const scenario = process.env.UI_SCENE;
const js = (src, ...args) => {
  const code =
    typeof src === "function"
      ? "(" + src + ")(..." + JSON.stringify(args) + ")"
      : src;
  return mu ? client.js(code) : client.page.evaluate(code);
};
const poll = async (fn, label) => {
  for (let i = 0; i < 55; i++) {
    if (await fn()) return;
    await wait(300);
  }
  throw Error(label);
};
const cdp = (m, p) => (mu ? client.cdp(m, p) : client.cdp.send(m, p));
const snap = async (name) => {
  await wait(520);
  const r = await cdp("Page.captureScreenshot", { format: "png" });
  writeFileSync(
    resolve(out, tag + "-" + name + ".png"),
    Buffer.from(r.data, "base64"),
  );
};
const tap = async (q, text = "") => {
  const pt = await js(
    (q, t) => {
      const e = [...document.querySelectorAll(q)].find(
        (e) => !e.disabled && e.offsetWidth && e.innerText.includes(t),
      );
      if (!e) return null;
      e.scrollIntoView({ block: "nearest", behavior: "instant" });
      const { x, y, width: w, height: h } = e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(x + w / 2, y + h / 2))
        ? { x: x + w / 2, y: y + h / 2 }
        : null;
    },
    q,
    text,
  );
  if (!pt) throw Error("找不到或被挡住 " + q + text);
  await cdp("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [pt],
  });
  await wait(70);
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await wait(490);
};
try {
  client = mu
    ? await connect()
    : await open({
        port: server.address().port,
        width,
        height,
        notch: width === 740 ? 36 : width === 854 ? 46 : 0,
      });
  await poll(() => js('!!document.querySelector(".dusk-workshop")'), "首页");
  console.log(tag, await js("[innerWidth,innerHeight,devicePixelRatio]"));
  if (!scenario) {
    await wait(1800);
    await tap(".dusk-workshop");
    await poll(() => js('!!document.querySelector(".wm-top")'), "工坊");
    await snap("工坊");
    const metrics = await js(() => {
      const e = document.querySelector(".wm-top select"),
        f = document.querySelector(".wm-top input[type=search]"),
        c = document.createElement("canvas").getContext("2d");
      const room = (e, s) => {
        const css = getComputedStyle(e);
        c.font = css.fontSize + " " + css.fontFamily;
        return Math.floor(
          e.clientWidth -
            parseFloat(css.paddingLeft) -
            parseFloat(css.paddingRight) -
            c.measureText(s).width,
        );
      };
      return {
        space: Math.min(...[...e.options].map((o) => room(e, o.textContent))),
        hint: room(f, f.placeholder),
        icon: getComputedStyle(
          document.querySelector(".wm aside button[aria-pressed=true] path"),
        ).stroke,
        clip: [
          ...document.querySelectorAll(
            ".wm-top button,.wm-sub button,.wm aside button,.wm footer button",
          ),
        ]
          .filter((b) => b.scrollWidth > b.clientWidth + 1)
          .map((b) => b.innerText),
      };
    });
    console.log("文字余量", metrics);
    assert(metrics.hint >= 0 && metrics.space >= 0 && !metrics.clip.length);
    console.log(
      await js(() =>
        [
          ...document.querySelectorAll(
            ".wm-top :is(input:not([hidden]),select,button),.wm-sub button,.wm footer button,.wm aside button",
          ),
        ]
          .slice(0, 13)
          .map((e) => [
            e.value || e.innerText,
            e.clientWidth,
            e.scrollWidth,
            e.clientHeight,
          ]),
      ),
    );
    await tap(".wm aside button", "最近导入");
    assert(
      await js(
        'document.querySelector(".wm aside button[aria-pressed=true]").innerText.includes("最近导入")',
      ),
    );
    await tap(".wm aside button", "已安装");
    await tap(".wm-sub button", "列表");
    await tap(".wm-sub button", "画廊");
    if (!mu) {
      const pick = client.page.locator(".wm-top select");
      await pick.selectOption({ label: "已启用优先" });
      await snap("排序");
      await tap(".wm-sub > button", "安装全部");
      await wait(600);
      await snap("安装后");
      await tap(".wm-sub label input");
      await snap("批量操作");
      await tap(".wm-sub label input");
    }
    await tap(".wm-top button", "预设");
    await poll(() => js('!!document.querySelector(".wm-presets")'), "预设");
    await snap("预设");
    console.log("✓ 工坊筛选、列表与画廊、预设");
    await cdp("Page.reload", { ignoreCache: true });
    await wait(mu ? 3900 : 1700);
    await poll(() => js('!!document.querySelector(".dusk-workshop")'), "返回");
    await wait(700);
    await tap("button[aria-label=拓荒指南]");
    await poll(
      () => js('!!document.querySelector(".guide-mode-tabs")'),
      "指南",
    );
    await wait(600);
    await tap(".guide-mode-tabs button", "标记图例");
    await snap("地图图例");
    assert(
      await js(
        'document.querySelector(".guide-result").innerText.includes("反超")',
      ),
    );
    for (const [group, count] of [
      ["标记图例", 6],
      ["便捷操作", 9],
    ]) {
      if (group === "便捷操作") {
        await tap(".guide-mode-tabs button", group);
        await snap("便捷操作");
      }
      const names = await js(() =>
        [...document.querySelectorAll(".guide-result-list button span")].map(
          (e) => e.innerText,
        ),
      );
      assert.equal(names.length, count);
      for (const title of names.slice(1)) {
        await tap(".guide-result-list button", title);
        assert.equal(
          await js('document.querySelector("#guide-result-title").innerText'),
          title,
        );
        if (title.includes("托管")) await snap("托管说明");
      }
    }
    await tap(".guide-mode-tabs button", "功能查询");
    for (const term of ["超", "平", "1B", "托管"]) {
      await js((word) => {
        const el = document.querySelector("#guide-search");
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set.call(el, word);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }, term);
      await wait(270);
      assert(
        await js(
          (word) =>
            document.querySelector(".guide-result")?.innerText.includes(word),
          term,
        ),
      );
    }
    console.log("✓ 指南 15 条、超、平、1B、托管检索");
    await cdp("Page.reload", { ignoreCache: true });
    await wait(mu ? 3900 : 1700);
    await poll(
      () => js('!!document.querySelector(".dusk-workshop")'),
      "返回大厅",
    );
  }
  if (!scenario && !mu && width !== 854) process.exitCode = 0;
  else {
    let fixture;
    if (!mu && !scenario) {
      const data = await client.play({
        rules: {
          expansion: true,
          oripathy: true,
          expert: true,
          fanCards: ["entrepreneur-caster-agent"],
          installed: ["entrepreneur-caster-agent"],
        },
        bots: 3,
        until: (g) =>
          g.phase === "actions" &&
          !g.decision &&
          g.players[g.active]?.id === g.me,
        limit: 44000,
      });
      console.log(data);
      assert.equal(data.why, "hit");
      await wait(800);
      fixture = await js(async (id) => {
        const db = await new Promise((r) => {
          const req = indexedDB.open("nomad-city");
          req.onsuccess = () => r(req.result);
        });
        const raw = await new Promise((r) => {
          const q = db.transaction("rooms").objectStore("rooms").get(id);
          q.onsuccess = () => r(q.result);
        });
        db.close();
        return { raw, token: localStorage.getItem("nomad:seat:" + id), id };
      }, data.id);
      const room = JSON.parse(fixture.raw);
      const g = room.game;
      for (const [i, p] of g.players.entries()) {
        p.oripathy = {
          ...p.oripathy,
          entrepreneur: ["fan-caster-agent", "martin", "thiago", "paul"][i],
          markers: i === 0 ? 4 : 0,
          gangSlots: [],
          blueprint: [],
          dilemmas: [],
          used: [],
        };
        if (i === 0)
          p.prediction = { action: "explore", label: "探索", public: false };
      }
      fixture.raw = JSON.stringify(room);
      writeFileSync(".data/ui71-fixture.json", JSON.stringify(fixture));
    } else {
      fixture = JSON.parse(readFileSync(".data/ui71-fixture.json", "utf8"));
      const keys = await client.rooms();
      assert(!keys.includes(fixture.id));
      backup = await js(() =>
        Object.fromEntries(
          [
            "nomad:diy:1",
            "nomad:last-room",
            "nomad:nickname",
            "nomad:bot-delay",
            "nomad:recent-tables",
          ].map((k) => [k, localStorage.getItem(k)]),
        ),
      );
    }
    const placeScene = ["延伸枢纽", "核心指挥塔", "建设拖动", "宣告"].includes(
      scenario,
    );
    if (scenario?.startsWith("实测")) {
      const room = JSON.parse(fixture.raw),
        g = room.game,
        actor = room.hostId,
        p = g.players[0];
      assert.equal(actor, p.id);
      g.round = 7;
      g.queue = [];
      g.parallel = null;
      g.active = 0;
      g.first = 0;
      g.scheduled = [];
      g.expansion = true;
      for (const other of g.players) {
        other.oripathy.entrepreneur = null;
        other.persistent = [];
        other.oripathy.awards = [];
        other.oripathy.dilemmas = [];
      }
      delete p.prediction;
      p.wallet.cash = 37;
      const steps = [],
        add = (kind, data = {}) => steps.push({ actor, kind, data });
      if (scenario === "实测多萝西") {
        p.persistent = [{ roleId: "dorothy", markers: 1, stash: [] }];
        const site = g.sites[p.city];
        site.slots[0] = actor;
        g.scheduled = [
          {
            at: "cleanup",
            step: {
              kind: "remove-at",
              actor,
              data: { slot: p.city + ":0", source: "雷蛇" },
            },
          },
        ];
        add("cleanup");
      } else if (scenario.startsWith("实测水月")) {
        p.oripathy.entrepreneur = "fan-mizuki";
        p.oripathy.dilemmas = [
          { round: 3, side: "B", used: false, marker: false },
        ];
        p.instructions = {
          3: {
            roles: [],
            owners: [],
            resources: [],
            spent: [],
            facilities: [],
          },
        };
        p.built = {};
        p.wallet.rock = 10;
        p.wallet.ore = 5;
        p.wallet.iron = 5;
        p.wallet.score = 1;
        g.market = ["quarry-red@1", "refinery-yellow@0", "quarry-yellow@0"];
        for (let i = 0; i < (scenario.endsWith("满城") ? 12 : 11); i++)
          p.built[i] = {
            cardId:
              {
                1: "refinery-blue",
                3: "quarry-yellow",
                4: "quarry-yellow",
                5: "quarry-red",
                7: "core",
              }[i] || "quarry-yellow",
            used: ![1, 3, 4, 5].includes(i),
          };
        if (scenario.endsWith("普通")) add("build");
        else
          add("pattern-declare-at", {
            pattern: "o-emerging",
            cells: ["1", "3", "4", "5"],
          });
      } else if (scenario.startsWith("实测马丁")) {
        p.oripathy.entrepreneur = "martin";
        p.oripathy.blueprint = ["o-urban-yellow@a-0"];
        p.oripathy.dilemmas = [
          { round: 5, side: "A", used: false, marker: true },
        ];
        // Do not rely on the randomly dealt market or deck in the saved fixture.
        g.market =
          scenario === "实测马丁异色"
            ? ["quarry-red@0", "o-rhodes-red@0"]
            : [
                "energy@1",
                "quarry-yellow@0",
                "quarry-red@0",
                "quarry-red@1",
                "o-rhodes-red@0",
                "refinery-blue@0",
              ];
        g.facilityDeck = [
          ...g.facilityDeck.filter(
            (card) => !g.market.includes(card) && card !== "energy@2",
          ),
          "energy@2",
        ];
        add("o:ability", { action: "dilemma:5:quick" });
      } else {
        const n = g.board.nodes.find(
          (n) => n.tier === "red" && !g.sites[n.id].resource,
        );
        g.eventDecks.red = ["red-2"];
        add("discover", { node: n.id });
      }
      g.decision = {
        playerId: actor,
        kind: "optional",
        title: "执行效果",
        options: [
          { id: "begin", label: "开始结算", steps },
          { id: "no", label: "跳过", steps: [] },
        ],
      };
      fixture.raw = JSON.stringify(room);
    } else if (scenario?.startsWith("邦德")) {
      const { applyCommand } =
        await import("../../../../packages/rules/src/engine.ts");
      const room = JSON.parse(fixture.raw),
        g = room.game,
        actor = room.hostId,
        p = g.players.find((v) => v.id === actor);
      g.phase = "cleanup";
      g.round = 7;
      g.queue = [];
      g.parallel = null;
      p.oripathy.dilemmas = [1, 3, 5, 7].map((round) => ({
        round,
        side: "A",
        used: false,
        marker: round <= 3,
      }));
      p.oripathy.markers =
        scenario === "邦德零情报" ? 0 : scenario === "邦德士兵" ? 6 : 3;
      p.hand.push("fan-hat-1", "fan-hat-2", "fan-hat-3");
      g.decision = {
        playerId: actor,
        kind: "test",
        title: "收尾",
        options: [
          {
            id: "start",
            label: "收尾",
            steps: [{ actor, kind: "o:entrepreneur-cleanup", data: {} }],
          },
        ],
      };
      room.game = applyCommand(g, actor, { type: "choose", optionId: "start" });
      console.log(room.game.decision.options.map((o) => o.label));
      fixture.raw = JSON.stringify(room);
    } else if (scenario === "行动安排" || scenario === "多项技能") {
      const room = JSON.parse(fixture.raw),
        g = room.game,
        p = g.players.find((p) => p.id === room.hostId);
      const ids =
        scenario === "行动安排"
          ? ["commercial", "mobilize"]
          : [
              "commercial",
              "mobilize",
              "military",
              "industrial-core",
              "command-center",
            ];
      p.claims = ids.map((patternId) => ({
        patternId,
        cooldown: 0,
        uses: patternId === "commercial" || patternId === "mobilize" ? -1 : 2,
      }));
      p.wallet = { rock: 5, ore: 5, iron: 6, prime: 5, cash: 37, score: 14 };
      g.first = g.active;
      g.round = 6;
      g.lap = 1;
      g.mainDone = false;
      g.mainRemaining = 1;
      g.extraOnly = false;
      p.roleUsedThisTurn = false;
      fixture.raw = JSON.stringify(room);
    } else if (scenario === "动员配套体系") {
      const room = JSON.parse(fixture.raw),
        g = room.game,
        actor = room.hostId,
        me = g.players.find((p) => p.id === actor);
      g.patterns = ["mobilize", "commercial"];
      const built = (cardId, used = false) => ({ cardId, used });
      me.built = {
        3: built("quarry-red"),
        6: built("refinery-yellow", true),
        7: built("logistics", true),
        8: built("smelter-red", true),
        9: built("quarry-red"),
        10: built("core"),
        11: built("core"),
      };
      const cells = ["11", "10", "9"];
      g.decision = {
        playerId: actor,
        kind: "pattern",
        title: "宣告 动员配套体系 · 选择组合",
        private: false,
        options: [
          {
            id: "0",
            label: "城市格 12、11、10",
            steps: [
              {
                kind: "pattern-declare-at",
                actor,
                data: { pattern: "mobilize", cells },
              },
            ],
          },
        ],
      };
      fixture.raw = JSON.stringify(room);
    } else if (scenario === "私人图纸") {
      const room = JSON.parse(fixture.raw),
        g = room.game,
        actor = room.hostId,
        me = g.players.find((p) => p.id === actor);
      me.oripathy.entrepreneur = "martin";
      me.oripathy.blueprint = [
        "quarry-red@b1",
        "smelter-red@b2",
        "logistics@b3",
        "refinery-yellow@b4",
        "extension-yellow@b5",
        "extension-red@b6",
      ];
      g.market = Array.from({ length: 18 }, (_, i) => "smelter-red@m" + i);
      g.decision = {
        playerId: actor,
        kind: "o:blueprint-swap",
        title: "马丁：建设图纸与同色供应设施互换",
        private: false,
        options: g.market.map((market) => ({
          id: market + "|quarry-red@b1",
          label: "互换图纸",
          steps: [
            {
              kind: "o:blueprint-change",
              actor,
              data: { market, blueprint: "quarry-red@b1", mode: "swap" },
            },
          ],
        })),
      };
      fixture.raw = JSON.stringify(room);
    } else if (placeScene) {
      const room = JSON.parse(fixture.raw),
        g = room.game,
        actor = room.hostId,
        me = g.players.find((p) => p.id === actor);
      const kind = {
        延伸枢纽: "extend",
        建设拖动: "build",
        宣告: "pattern",
        核心指挥塔: "o:core",
      }[scenario];
      const title = {
        延伸枢纽: "物流中枢：是否建设延伸枢纽",
        建设拖动: "选择设施、城市位置与支付方式",
        宣告: "宣告 城区管理中心 · 选择组合",
        核心指挥塔: "选择额外核心指挥塔的位置",
      }[scenario];
      const options = [],
        item = (cardId) => ({ cardId, used: false });
      g.patterns = ["o-management", "o-emerging"];
      g.extensions = ["extension-yellow", "extension-red"];
      me.built = {
        0: item("logistics"),
        4: item("quarry-red"),
        7: item("core"),
      };
      g.players[1].built[0] = item("extension-blue");
      if (kind === "pattern") {
        me.built = {
          0: item("logistics"),
          3: item("refinery-yellow"),
          4: item("quarry-red"),
          7: item("core"),
          8: item("logistics"),
          11: item("refinery-yellow"),
          10: item("quarry-red"),
        };
        for (const cells of [
          ["0", "3", "4"],
          ["8", "11", "10"],
        ])
          options.push({
            id: String(options.length),
            label: "城市格 " + cells.map((x) => Number(x) + 1).join("、"),
            steps: [
              {
                kind: "pattern-declare-at",
                actor,
                data: { pattern: "o-management", cells },
              },
            ],
          });
      } else {
        for (let i = 0; i < 12; i++) {
          if (me.built[i]) continue;
          const add = (id, label) => options.push({ id, label, steps: [] });
          if (kind === "extend")
            for (const id of g.extensions)
              add(
                id + ":" + i,
                (id.endsWith("red") ? "红" : "黄") +
                  "色延伸枢纽 → 城市 " +
                  (i + 1),
              );
          if (kind === "o:core") add(String(i), "城市 " + (i + 1));
          if (kind === "build")
            for (const card of [
              "logistics",
              "refinery-yellow",
              "quarry-red",
              "smelter-red",
              "extension-yellow",
              "extension-blue",
            ]) {
              add(
                card + "@fx:" + i + ":resources",
                "城市 " + (i + 1) + " · 1 源石",
              );
              add(
                card + "@fx:" + i + ":cash",
                "城市 " + (i + 1) + " · 10 金券",
              );
            }
        }
        if (kind === "extend")
          options.push({ id: "no", label: "不建设", steps: [] });
      }
      g.decision = {
        playerId: actor,
        kind,
        title,
        private: false,
        options,
        from:
          kind === "build"
            ? { text: "雷神工业 · 5 级特效" }
            : kind === "extend"
              ? { text: "物流中枢 · 入场效果" }
              : undefined,
      };
      fixture.raw = JSON.stringify(room);
    } else if (scenario && scenario !== "切换") {
      const room = JSON.parse(fixture.raw),
        g = room.game,
        actor = room.hostId;
      const invest = scenario === "投资",
        many = scenario === "长事件",
        two = scenario === "双选";
      if (invest) g.players[0].oripathy.entrepreneur = "thiago";
      const labels = invest
        ? [1, 2, 3, 4, 5, 6].map((i) => "点数 " + i)
        : many
          ? Array.from(
              { length: 8 },
              (_, i) =>
                "第 " +
                (i + 1) +
                " 项，获得 4 源石，查看本次行动的资源变化及其他说明",
            )
          : two
            ? ["获得 3 源石", "获得 2 异铁、2 金券"]
            : ["支付 4 金券，放置影响力", "获得 10 金券", "获得 4 源石"];
      const target = g.board.nodes.find((n) => n.tier === "yellow").id;
      g.decision = {
        playerId: actor,
        private: false,
        kind: invest ? "o:investment-choose" : "event",
        title: invest
          ? "基金投资掷出 1、2、3"
          : (two ? "中立采石场" : many ? "多项选择测试" : "锈锤领地") +
            " · 选择事件结果",
        options: labels.map((label, i) => ({
          id: String(i),
          label,
          target: invest ? undefined : target,
          image:
            invest || many
              ? undefined
              : two
                ? "/assets/cards-154/0.webp"
                : "/assets/cards-167/3.webp",
          steps:
            !invest && !many && !two && i === 0
              ? [
                  { kind: "pay", actor, data: { cost: { cash: 4 } } },
                  { kind: "place", actor, data: {} },
                ]
              : [
                  {
                    kind: "gain",
                    actor,
                    data: {
                      reward:
                        !invest && !many && !two && i === 1
                          ? { cash: 10 }
                          : { ore: 4 },
                    },
                  },
                ],
        })),
      };
      fixture.raw = JSON.stringify(room);
    }
    await js(async ({ raw, id, token }) => {
      const db = await new Promise((r) => {
        const q = indexedDB.open("nomad-city");
        q.onsuccess = () => r(q.result);
      });
      const tx = db.transaction("rooms", "readwrite");
      tx.objectStore("rooms").put(raw, id);
      await new Promise((r, j) => {
        tx.oncomplete = r;
        tx.onerror = j;
      });
      db.close();
      localStorage.setItem("nomad:seat:" + id, token);
      localStorage.setItem(
        "nomad:diy:1",
        JSON.stringify([
          {
            format: "nomad-diy/1",
            name: "企业家测试",
            cards: ["entrepreneur-caster-agent"],
          },
        ]),
      );
    }, fixture);
    tempId = fixture.id;
    await client.visit(tempId);
    await wait(700);
    const swipePane = async (selector, upward, fraction = 0.42) => {
      const p = await js(
        (sel, frac) => {
          const e = document.querySelector(sel),
            b = e.getBoundingClientRect();
          const x = b.left + b.width * frac,
            lo = b.top + b.height * 0.18,
            hi = b.top + b.height * 0.83;
          return { x, lo, hi };
        },
        selector,
        fraction,
      );
      for (let i = 0; i <= 12; i++) {
        const y = p.lo + (p.hi - p.lo) * (upward ? 1 - i / 12 : i / 12);
        await cdp("Input.dispatchTouchEvent", {
          type: i ? "touchMove" : "touchStart",
          touchPoints: [{ x: p.x, y }],
        });
        await wait(32);
      }
      await cdp("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await wait(690);
    };
    const checkPanes = async (left, right) => {
      const read = () =>
        js(
          (l, r) =>
            [l, r, ".action-window .composer-body"].map((q) => {
              const el = document.querySelector(q);
              return [el.scrollTop, el.clientHeight, el.scrollHeight];
            }),
          left,
          right,
        );
      const before = await read();
      console.log("双栏初始", before);
      await swipePane(right, false, 0.13);
      const down = await read();
      await swipePane(right, true, 0.13);
      const up = await read();
      await swipePane(right, true, 0.13);
      const edge = await read();
      console.log("右栏下滑、上滑、到边界", down, up, edge);
      assert(down[1][0] < up[1][0], "右侧没有独立滑动");
      for (const step of [down, up, edge]) {
        assert.equal(step[0][0], before[0][0], "错滚到左侧");
        assert.equal(step[2][0], before[2][0], "错滚到外层");
      }
      await snap(scenario + "右栏");
      await swipePane(left, true);
      const l = await read();
      console.log("左栏上滑", l);
      assert(l[0][0] > before[0][0], "左侧没有独立滑动");
      assert.equal(l[1][0], edge[1][0], "左侧带动右侧");
      assert.equal(l[2][0], 0, "左侧带动外层");
      await snap(scenario + "左栏");
      await swipePane(right, false, 0.78);
      const reverse = await read();
      console.log("右侧反向滑回", reverse);
      assert(
        reverse[1][0] < l[1][0] &&
          reverse[0][0] === l[0][0] &&
          reverse[2][0] === 0,
      );
      await js(
        (l, r) => {
          document.querySelector(l).scrollTop = 0;
          document.querySelector(r).scrollTop = 0;
        },
        left,
        right,
      );
      await wait(330);
      console.log("✓", tag, scenario, "左右双向及边界滚动独立");
    };
    if (scenario?.startsWith("实测")) {
      const readGame = () =>
        js(async (id) => {
          const db = await new Promise((r) => {
            const q = indexedDB.open("nomad-city");
            q.onsuccess = () => r(q.result);
          });
          const stored = await new Promise((r) => {
            const q = db.transaction("rooms").objectStore("rooms").get(id);
            q.onsuccess = () => r(q.result);
          });
          db.close();
          const g = JSON.parse(stored).game,
            p = g.players[0];
          return {
            kind: g.decision?.kind,
            opts: g.decision?.options.map((v) => v.label),
            markers: p.persistent.find((v) => v.roleId === "dorothy")?.markers,
            cash: p.wallet.cash,
            iron: p.wallet.iron,
            ore: p.wallet.ore,
            rock: p.wallet.rock,
            last: g.facilityDeck.at(-1),
            ids: g.decision?.options.map((o) => o.id),
            points: p.wallet.score,
            supply: g.market,
            stored: p.instructions?.[3]?.facilities.length,
            cell12: p.built[11]?.cardId ?? null,
            used: p.oripathy.dilemmas[0]?.used,
          };
        }, tempId);
      const hit = async (q, t = "") => {
        await poll(
          () =>
            js(
              (s, w) =>
                [...document.querySelectorAll(s)].some(
                  (b) =>
                    b.offsetWidth && !b.disabled && b.innerText.includes(w),
                ),
              q,
              t,
            ),
          "等待 " + q + t,
        );
        await tap(q, t);
        await wait(460);
      };
      const ok = async () => {
        if (
          await js(
            '!!document.querySelector(".commit-tray .primary-button:not(:disabled)")',
          )
        )
          await hit(".commit-tray .primary-button");
      };
      const act = async (t) => {
        await hit(".action-button", t);
        await ok();
      };
      await act("开始结算");
      await wait(450);
      console.log("执行后", await readGame());
      if (scenario === "实测多萝西") {
        await act("存入");
        const result = await readGame();
        assert.equal(result.markers, 2);
        assert.equal(result.kind, "dorothy-cleanup");
        await snap("多萝西补足");
        await act("执行");
        const done = await readGame();
        assert.equal(done.markers, 0);
        assert.equal(done.kind, "place");
        await snap("多萝西放置");
      } else if (scenario === "实测马丁异色") {
        const done = await readGame();
        assert(!done.kind);
        assert.equal(done.used, false);
        assert.deepEqual(done.supply, ["quarry-red@0", "o-rhodes-red@0"]);
        assert.equal(done.last, "energy@2");
        await hit(".map-prompt button", "选择行动");
        await hit(".phone-thumb button", "更多技能");
        await poll(
          () =>
            js(
              '!!document.querySelector(".helm-controls .action-section button")',
            ),
          "完整行动列表",
        );
        const buttons = await js(() =>
          [
            ...document.querySelectorAll(
              ".helm-controls .action-section button",
            ),
          ]
            .filter((b) => b.offsetWidth)
            .map((b) => b.innerText),
        );
        console.log("可选行动", buttons);
        assert(buttons.length > 0);
        assert(!buttons.some((v) => /技术研发|建设图纸/.test(v)));
        await snap("马丁无同色");
      } else if (scenario.startsWith("实测水月")) {
        const normal = scenario.endsWith("普通"),
          full = scenario.endsWith("满城");
        const first = await readGame();
        assert.equal(first.points, normal ? 1 : 5);
        if (full) {
          assert(!first.kind);
          assert.equal(first.stored, 0);
          assert.equal(first.cash, 37);
          await snap("水月满城");
        } else {
          assert.equal(first.kind, "build");
          assert.equal(
            first.ids.some((v) => v.includes(":instruction:")),
            normal,
          );
          if (!normal) assert(first.ids.every((v) => v.includes(":11:")));
          if (
            await js(() =>
              [...document.querySelectorAll("button")].some(
                (b) => b.offsetWidth && b.innerText.includes("继续拓荒"),
              ),
            )
          )
            await hit("button", "继续拓荒");
          await hit(".build-picker .build-card > button:first-child strong");
          const legal = await js(() => ({
            inst: !!document.querySelector(".instruction-site:not(:disabled)"),
            city: [
              ...document.querySelectorAll(
                ".build-city-grid > button:not(:disabled)",
              ),
            ].map((b) => b.innerText),
          }));
          console.log("合法目标", legal);
          assert.equal(legal.inst, normal);
          assert.equal(legal.city.length, 1);
          await hit(
            normal
              ? ".instruction-site"
              : ".build-city-grid > button:not(:disabled)",
          );
          await snap(normal ? "水月普通建设" : "水月新兴建筑群");
          await hit(".payment-options > .action-button:not(:disabled)");
          await ok();
          const done = await readGame();
          assert.equal(done.stored, normal ? 1 : 0);
          assert.equal(done.cell12, normal ? null : "quarry-red");
          assert(!done.kind);
        }
      } else if (scenario === "实测马丁") {
        await hit(
          ".blueprint-card:not(.supply-target) button:first-child strong",
        );
        await hit(".supply-target.can-drop button:first-child strong");
        await ok();
        const before = await readGame();
        console.log(before);
        assert.equal(before.kind, "market-remove");
        assert(!before.opts.includes("完成整理"));
        await hit("button", "继续拓荒");
        await snap("马丁置底");
        await hit(".facility-choice button:first-child strong");
        await ok();
        const result = await readGame();
        assert(result.used);
        assert.notEqual(result.last, before.last);
        assert.equal(result.last, "energy@1");
      } else {
        const i = scenario.endsWith("2") ? 2 : 3;
        const before = await readGame();
        await hit(".event-option:nth-child(" + i + ")");
        await snap("残骸选项" + i);
        await hit(".event-confirm-buttons .primary-button");
        const result = await readGame();
        assert.equal(result.ore - before.ore, i === 2 ? 3 : 0);
        assert.equal(result.rock - before.rock, i === 2 ? 4 : 0);
        assert.equal(result.iron - before.iron, i === 3 ? 4 : 0);
        assert.equal(result.cash - before.cash, i === 3 ? 5 : 0);
      }
      console.log("✓", tag, scenario, await readGame());
    } else if (scenario?.startsWith("邦德")) {
      const hats = ".exchange-alternatives [data-hat]",
        end = ".batch-confirm .exchange-skip-btn",
        confirm = ".batch-confirm .primary-button",
        clear =
          ".batch-confirm button:not(.primary-button):not(.exchange-skip-btn)";
      await poll(
        () => js((q) => document.querySelectorAll(q).length === 3, hats),
        "未展示三顶灰礼帽",
      );
      await snap(scenario);
      assert(
        await js((q) => {
          const box = document
            .querySelector(".batch-options")
            .getBoundingClientRect();
          return [
            ...document.querySelectorAll(q + ",.exchange-grid button"),
          ].every((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.top >= box.top - 1 &&
              r.bottom <= box.bottom + 1 &&
              el.scrollWidth <= el.clientWidth + 1 &&
              el.scrollHeight <= el.clientHeight + 1
            );
          });
        }, hats),
        "灰礼帽或兑换按钮被遮挡",
      );
      assert(await js((q) => document.querySelector(q).disabled, confirm));
      if (scenario === "邦德") {
        await tap('.exchange-grid button[aria-label="增加 1 源石"]');
        await tap('.exchange-grid button[aria-label="增加 1 源石"]');
        await tap(confirm);
        await poll(
          () =>
            js(
              'document.querySelector(".exchange-heading")?.innerText.includes("1 / 1")',
            ),
          "批量兑换后剩下 1 情报",
        );
        await snap("兑换后邦德");
      }
      if (scenario === "邦德士兵") {
        await tap(".exchange-alternatives button", "换 1 至纯源石");
        await tap(confirm);
        await poll(
          () =>
            js(
              'document.querySelector(".exchange-heading")?.innerText.includes("1 / 1")',
            ),
          "士兵后剩下 1 情报",
        );
      }
      await tap(end);
      await snap("收尾提醒");
      await tap(clear, "返回选择");
      for (const label of ["灰礼帽之二", "灰礼帽之三", "灰礼帽之一"]) {
        await tap(hats, label);
        assert(
          await js(
            (t) =>
              document.querySelector(".batch-confirm").innerText.includes(t),
            label,
          ),
        );
      }
      await snap(scenario + "已选");
      await tap(confirm, "发动邦德");
      await poll(
        () =>
          js(
            'document.querySelector(".batch-heading")?.innerText.includes("分配资源")',
          ),
        "策略后执行计谋",
      );
      for (let i = 0; i < 3; i++)
        await tap('.batch-stepper button[aria-label="增加 1 异铁"]');
      await tap(confirm);
      await poll(
        () => js('document.body.innerText.includes("获得 2 情报")'),
        "获得情报",
      );
      await tap(".action-button", "获得 2 情报");
      await tap(".commit-tray .primary-button");
      await poll(
        () => js('!!document.querySelector(".exchange-grid")'),
        "返回收尾",
      );
      assert(!(await js((q) => !!document.querySelector(q), hats)));
      await snap(scenario + "结算");
      const result = await js(async (id) => {
        const db = await new Promise((r) => {
          const q = indexedDB.open("nomad-city");
          q.onsuccess = () => r(q.result);
        });
        const raw = await new Promise((r) => {
          const q = db.transaction("rooms").objectStore("rooms").get(id);
          q.onsuccess = () => r(q.result);
        });
        db.close();
        const p = JSON.parse(raw).game.players[0];
        return {
          wallet: p.wallet,
          markers: p.oripathy.markers,
          hat: p.removed.filter((v) => v === "fan-hat-1").length,
        };
      }, tempId);
      const before = JSON.parse(fixture.raw).game.players[0].wallet;
      assert.equal(result.hat, 1);
      assert.equal(result.wallet.cash, before.cash + 10);
      assert.equal(result.wallet.iron, before.iron + 3);
      assert.equal(result.markers, scenario === "邦德零情报" ? 2 : 3);
      assert.equal(
        result.wallet.ore,
        before.ore + (scenario === "邦德" ? 2 : 0),
      );
      assert.equal(
        result.wallet.prime,
        before.prime + (scenario === "邦德士兵" ? 1 : 0),
      );
      console.log(
        "✓",
        tag,
        scenario,
        "改选、收尾提醒、灰礼帽结算、禁止重复",
        result,
      );
    } else if (scenario === "行动安排" || scenario === "多项技能") {
      if (await js('!!document.querySelector(".peek-table")'))
        await tap(".peek-table");
      await tap(".map-prompt button", "选择行动");
      await tap(".phone-thumb button", "更多技能");
      await poll(
        () => js('!!document.querySelector(".helm-controls .helm-effect")'),
        "特殊行动",
      );
      const q = ".action-section[data-action-kind=special] button";
      await tap(q, "核心商业区");
      await snap(scenario);
      const boxes = await js(
        (q) =>
          [...document.querySelectorAll(q)].map((b) => {
            // Compare row positions independently of the pressed button’s 1px translation.
            const top = b.closest(".action-row").getBoundingClientRect().top,
              { width, height } = b.getBoundingClientRect(),
              title = b.querySelector("b");
            return [
              b.innerText,
              top,
              width,
              height,
              title.getBoundingClientRect().height,
              b.scrollWidth <= b.clientWidth + 1 &&
                b.scrollHeight <= b.clientHeight + 1,
            ];
          }),
        q,
      );
      console.log("特殊行动", boxes);
      assert(
        await js(
          'document.querySelector(".helm-controls").innerText.includes("先计谋后策略")',
        ),
      );
      assert(
        boxes.length >= 2 &&
          Math.abs(boxes[0][1] - boxes[1][1]) < 1 &&
          Math.abs(boxes[0][2] - boxes[1][2]) < 1 &&
          Math.abs(boxes[0][3] - boxes[1][3]) < 1 &&
          boxes[0][2] > (await js("innerWidth")) * 0.35 &&
          boxes.every((b) => b[4] < 27 && b[5]),
      );
      await tap(q, "动员配套体系");
      assert(
        await js(
          'document.querySelector(".commit-tray").innerText.includes("动员配套体系")',
        ),
      );
      await tap(".commit-tray button", "取消选择");
      console.log("✓", tag, scenario, "名称与效果分行、等宽、改选取消");
    } else if (scenario === "动员配套体系") {
      await poll(
        () => js('!!document.querySelector(".pattern-city-grid")'),
        "动员",
      );
      await tap(".pattern-combinations button");
      await snap(scenario);
      const seen = await js(() =>
        [...document.querySelectorAll(".pattern-city-grid .matched")].map(
          (e) => {
            const b = e.getBoundingClientRect();
            return [
              e.dataset.cell,
              e.contains(document.elementFromPoint(b.x + 8, b.bottom - 3)),
            ];
          },
        ),
      );
      console.log("动员高亮", seen);
      assert.deepEqual(seen, [
        ["9", true],
        ["10", true],
        ["11", true],
      ]);
      assert(
        await js(
          'document.querySelectorAll(".pattern-city-grid .used").length===3 && document.querySelector(".pattern-combinations").innerText.includes("核心商业区")',
        ),
      );
      await tap(".commit-tray .secondary-button", "取消选择");
      assert(
        await js('!document.querySelector(".pattern-city-grid .matched")'),
      );
      console.log("✓", tag, "动员配套体系下排高亮、已使用、取消正确");
    } else if (scenario === "私人图纸") {
      await poll(
        () => js('!!document.querySelector(".blueprint-columns")'),
        "图纸",
      );
      await snap("私人图纸");
      await checkPanes(
        ".blueprint-columns > section:first-child",
        ".blueprint-columns > section:last-child",
      );
    } else if (scenario === "宣告") {
      await poll(
        () => js('!!document.querySelector(".pattern-city-grid")'),
        "宣告",
      );
      for (let i = 0; i < 2; i++) {
        await tap(".pattern-combinations button:nth-child(" + (i + 1) + ")");
        await snap(scenario + (i + 1));
        const list = await js(() =>
          [...document.querySelectorAll(".pattern-city-grid .matched")].map(
            (e) => e.dataset.cell,
          ),
        );
        console.log("选中格", list);
        assert.deepEqual(list, i ? ["8", "10", "11"] : ["0", "3", "4"]);
      }
      console.log("✓", tag, "宣告换组");
    } else if (placeScene) {
      await poll(
        () => js('!!document.querySelector("[data-build-id]")'),
        "进入建设",
      );
      const extend = scenario === "延伸枢纽",
        build = scenario === "建设拖动";
      await snap(scenario + "初始");
      const btn = ".build-card:first-child [data-build-id]",
        slot = (i) => ".build-city-grid [data-drop='" + i + "']";
      const pos = async (q) =>
        js((q) => {
          const e = document.querySelector(q);
          if (!e) return null;
          const { x, y, width: w, height: h } = e.getBoundingClientRect();
          return { x: x + w / 2, y: y + h / 2 };
        }, q);
      const drag = async (from, to) => {
        const a = await pos(from),
          b = await pos(to);
        console.log("拖放", a, b);
        assert(
          a &&
            b &&
            a.y > 0 &&
            b.y > 0 &&
            a.y < (await js("innerHeight")) &&
            b.y < (await js("innerHeight")),
        );
        const origin = await pos(".build-city-grid");
        for (let i = 0; i <= 14; i++) {
          const t = i / 14;
          await cdp("Input.dispatchTouchEvent", {
            type: i ? "touchMove" : "touchStart",
            touchPoints: [
              { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
            ],
          });
          await wait(35);
          if (i === 8) {
            assert(
              await js('!!document.querySelector(".build-ghost")'),
              "拖放没触发",
            );
            const now = await pos(".build-city-grid");
            console.log("网格偏移", now.y - origin.y);
            assert(Math.abs(now.y - origin.y) < 2);
          }
        }
        await wait(80);
        await cdp("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
        await wait(540);
      };
      if (extend) {
        await tap(btn + " strong");
        await wait(250);
        assert(
          await js(
            "!!document.querySelector(\"[data-drop='3'][data-completes]\")",
          ),
          "样式提示",
        );
        await tap(".build-patterns-toggle");
        await snap("枢纽样式");
        assert(
          await js(
            'document.querySelector(".build-patterns ul").innerText.includes("城区管理中心")',
          ),
        );
        await tap(".build-patterns-toggle");
      }
      const isMoving = (i) =>
        js((q) => !!document.querySelector(q + "[data-moving]"), slot(i));
      await drag(btn, slot(3));
      await snap(scenario);
      assert(await isMoving(3), "未放入4号格");
      if (build) {
        assert(
          await js('!!document.querySelector(".modal-note")'),
          "缺少来源行",
        );
        await checkPanes(".build-choice", ".build-steps");
        const pos = await js(() => {
          const box = document.querySelector(".build-steps");
          box.scrollTop = 24;
          return box.scrollTop;
        });
        console.log("从已有滚动位置开始换格", pos);
        assert(pos > 0);
        await wait(120);
      }
      await drag(slot(3), slot(5));
      await snap(scenario + "换格");
      assert(await isMoving(5), "未移到6号格");
      if (build) {
        await drag(btn, slot(3));
        assert(await isMoving(3));
        assert(
          Math.abs(
            (await js('document.querySelector(".build-steps").scrollTop')) - 24,
          ) < 2,
          "拖动后右栏位置变化",
        );
        await tap(".payment-options button", "金券");
      }
      if (extend) {
        await tap(".build-card:nth-child(2) [data-build-id] strong");
        assert(!(await isMoving(5)));
        await tap(slot(6));
        assert(await isMoving(6));
        await tap(".special-build-terms button");
        assert(!(await isMoving(6)));
        await tap(btn + " strong");
        await tap(slot(3));
        assert(await isMoving(3));
        await tap(".commit-tray .secondary-button", "取消选择");
        assert(!(await isMoving(3)), "取消后格子应复原");
        await tap(slot(3));
      }
      assert(
        await js(
          '!!document.querySelector(".commit-tray .primary-button:enabled")',
        ),
        "确认按钮",
      );
      console.log("✓", tag, scenario, "拖动、换格、选择");
    } else if (scenario && scenario !== "切换") {
      const inv = scenario === "投资",
        option = inv ? ".investment-option" : ".event-option",
        buttons = inv ? ".investment-confirm" : ".event-confirm-buttons",
        commit = buttons + " .primary-button",
        cancel = buttons + " .secondary-button";
      await poll(
        () => js((q) => !!document.querySelector(q), option),
        "等待选项",
      );
      await wait(450);
      const reachable = (q) =>
        js((q) => {
          const el = document.querySelector(q),
            { x, y, width: w, height: h } = el.getBoundingClientRect();
          return (
            y >= 0 &&
            y + h <= innerHeight + 1 &&
            el.contains(document.elementFromPoint(x + w / 2, y + h / 2))
          );
        }, q);
      const dump = async () =>
        console.log(
          await js((q) => {
            let out = [],
              el = document.querySelector(q);
            while (el && el.tagName !== "BODY") {
              const r = el.getBoundingClientRect();
              out.push([
                el.className,
                Math.round(r.y),
                Math.round(r.height),
                el.scrollHeight,
                getComputedStyle(el).overflowY,
                getComputedStyle(el).touchAction,
              ]);
              el = el.parentElement;
            }
            return out;
          }, commit),
        );
      await dump();
      await snap(scenario + "初始");
      if (scenario === "长事件" || inv) {
        const box = await js((q) => {
          let el = document.querySelector(q);
          while (
            el &&
            !(
              el.scrollHeight > el.clientHeight + 2 &&
              ["auto", "scroll"].includes(getComputedStyle(el).overflowY)
            )
          )
            el = el.parentElement;
          if (!el) return null;
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x: x + width * 0.65, y: y + height * 0.8, h: height * 0.62 };
        }, option);
        assert(box, "长内容必须可以滚动");
        for (let i = 0; i <= 12; i++) {
          await cdp("Input.dispatchTouchEvent", {
            type: i ? "touchMove" : "touchStart",
            touchPoints: [{ x: box.x, y: box.y - (i * box.h) / 12 }],
          });
          await wait(28);
        }
        await cdp("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
        await wait(560);
        assert(
          await js((q) => {
            let el = document.querySelector(q);
            while (el) {
              if (el.scrollTop > 0) return true;
              el = el.parentElement;
            }
            return false;
          }, option),
          "上滑选项没有移动",
        );
      }
      const count = await js(
        (q) => document.querySelectorAll(q).length,
        option,
      );
      for (const i of [...new Set([1, 2, count])]) {
        const q = option + ":nth-child(" + i + ")";
        await tap(q);
        assert(
          await js(
            (q) => document.querySelector(q).classList.contains("picked"),
            q,
          ),
          "未选中" + i,
        );
        assert(
          (await reachable(cancel)) && (await reachable(commit)),
          "底栏被遮挡",
        );
        if (i === 1) {
          await snap(scenario + "首项");
          await tap(cancel);
          assert(await js((q) => document.querySelector(q).disabled, commit));
        }
      }
      await snap(scenario);
      await tap(commit);
      await poll(
        () => js((q) => !document.querySelector(q), option),
        "提交未生效",
      );
      await wait(400);
      const result = await js(async (id) => {
        const db = await new Promise((r) => {
          const q = indexedDB.open("nomad-city");
          q.onsuccess = () => r(q.result);
        });
        const a = await new Promise((r) => {
          const q = db.transaction("rooms").objectStore("rooms").get(id);
          q.onsuccess = () => r(q.result);
        });
        db.close();
        return JSON.parse(a).game.players[0].wallet.ore;
      }, tempId);
      assert.equal(
        result,
        JSON.parse(fixture.raw).game.players[0].wallet.ore + 4,
      );
      console.log("✓", tag, scenario, "改选、取消、确认、资源结算");
    } else {
      await snap("棋桌");
      console.log(await js("document.body.innerText.slice(-100)"));
      const peek = await js('!!document.querySelector(".peek-table")');
      if (peek) await tap(".peek-table");
      await tap(
        'button[popovertarget="phone-dashboard"],button[aria-label="查看资源、玩家与城市"]',
      );
      await wait(640);
      await snap("玩家上");
      assert(
        await js(
          'document.querySelector("#phone-dashboard").innerText.includes("预言")',
        ),
      );
      console.log(
        "状态",
        await js(() =>
          [
            ...document.querySelectorAll("#phone-dashboard .entrepreneur-info"),
          ].map((p) => [
            p.innerText,
            ...[
              ...p.querySelectorAll(
                ".entrepreneur-special span,.entrepreneur-special b,strong small",
              ),
            ].map((e) => getComputedStyle(e).color),
          ]),
        ),
      );
      await js(
        'document.querySelector("#phone-dashboard .player-row:last-of-type").scrollIntoView({block:"end"})',
      );
      await wait(600);
      await snap("玩家下");
      await tap("#phone-dashboard .player-row", "人机企业家 3");
      await snap("城市");
      async function readContrast(q, child) {
        const values = await js(
          (selector, parts) => {
            const rgb = (s) => s.match(/[.\d]+/g).map(Number);
            const light = (s) => {
              const [r, g, b] = rgb(s)
                .map((n) => n / 255)
                .map((n) =>
                  n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4,
                );
              return r * 0.2126 + g * 0.7152 + b * 0.0722;
            };
            return [...document.querySelectorAll(selector)].flatMap((btn) => {
              const bg = getComputedStyle(btn).backgroundColor,
                l = light(bg);
              return [...btn.querySelectorAll(parts)].map((e) => {
                const c = getComputedStyle(e),
                  u = light(c.color);
                return [
                  e.textContent,
                  btn.getAttribute("aria-pressed"),
                  c.color,
                  bg,
                  Number(
                    ((Math.max(l, u) + 0.05) / (Math.min(l, u) + 0.05)).toFixed(
                      2,
                    ),
                  ),
                  c.opacity,
                ];
              });
            });
          },
          q,
          child,
        );
        assert(values.length >= 4);
        console.log(
          q,
          "最低文字对比度",
          Math.min(...values.map((v) => v[4])),
          values.filter((v) => v[1] === "true"),
        );
        assert(
          values.every((v) => v[4] >= 4.5 && v[5] === "1"),
          JSON.stringify(values),
        );
      }
      for (const i of [1, 2, 3, 4]) {
        await tap(".city-window .city-owner:nth-child(" + i + ")");
        assert(
          await js(
            (q) =>
              document.querySelector(q).getAttribute("aria-pressed") === "true",
            ".city-window .city-owner:nth-child(" + i + ")",
          ),
        );
        await readContrast(
          ".city-window .city-owner",
          ".city-owner-name, small",
        );
        if (i === 1) await snap("城市本人");
      }
      await js(() => {
        const e = document.querySelector(".city-window .city-contents");
        let p = e;
        while (p) {
          if (
            p.scrollHeight > p.clientHeight + 4 &&
            getComputedStyle(p).overflowY === "auto"
          ) {
            p.scrollTop = 74;
            break;
          }
          p = p.parentElement;
        }
      });
      await snap("城市切换");
      await tap(".city-window .icon-button");
      if (await js('!!document.querySelector("#phone-dashboard")?.offsetWidth'))
        await tap("#phone-dashboard button", "×");
      await tap("button", "感染者档案");
      await poll(
        () => js('!!document.querySelector(".oripathy-roster")'),
        "档案",
      );
      for (const i of [2, 3, 4, 1]) {
        await tap(".oripathy-roster button:nth-child(" + i + ")");
        await readContrast(".oripathy-roster button", "span,small");
      }
      await snap("档案切换");
      console.log("✓ 城市、档案八次切换，姓名、你及编号保持对比度");
      console.log("✓ 配件盘、玩家城市");
    }
  }
} catch (e) {
  console.error(e);
  if (client) await snap("中断").catch(() => {});
  process.exitCode = 1;
} finally {
  if (mu && client && tempId && backup) {
    await js("location.href='/'").catch(() => {});
    await wait(4500);
    await js(
      async (id, b) => {
        await window.nomadDeleteSave(id);
        localStorage.removeItem("nomad:seat:" + id);
        for (const [k, v] of Object.entries(b))
          v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v);
      },
      tempId,
      backup,
    );
    await wait(1000);
    assert(!(await client.rooms()).includes(tempId));
  }
  if (client) await client.close();
  if (server) server.close();
}
