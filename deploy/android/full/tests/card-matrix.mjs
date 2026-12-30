// Node 24, from the V71 checkout. Expose effect builders only while loading this test.
// No edits to the game module, no new actions for clients.
import { registerHooks } from "node:module";
import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { withPhoneTree } from "../source-tree.mjs";
import { pathToFileURL } from "node:url";
await withPhoneTree(
  async (work) => {
    const root = pathToFileURL(resolve(work, "packages/rules/src")).href + "/";
    const hooks = registerHooks({
      load(url, ctx, next) {
        const mod = next(url, ctx);
        if (!url.endsWith("/packages/rules/src/engine.ts")) return mod;
        return {
          ...mod,
          source:
            Buffer.from(mod.source).toString() +
            "\nexport {roleSteps,entrySteps,unlocked,enterpriseLevelText,advance};\n",
        };
      },
    });
    const E = await import(root + "engine.ts");
    hooks.deregister();
    const D = await import(root + "data.ts"),
      O = await import(root + "oripathy-data.ts"),
      { FAN_MODULES } = await import(root + "fan/registry.ts");
    const out = process.env.UI_LOG || ".data/card-audit";
    mkdirSync(out, { recursive: true });
    const clone = structuredClone;
    const seats = ["a", "b", "c", "d"].map((id) => ({ id, name: "玩家" + id }));
    const base = E.createGame(seats, {
      seed: 42,
      oripathy: true,
      expert: true,
      expansion: true,
      fanCards: FAN_MODULES.map((m) => m.id),
    });
    const normal = E.createGame(seats, { seed: 42, expansion: true });
    function fixture(infected = true) {
      const g = clone(infected ? base : normal);
      g.activeEnterprises = ["bank", "raythean", "rhine", "blacksteel"];
      g.activeLab = 0;
      Object.assign(g, {
        round: 7,
        phase: "actions",
        active: 0,
        first: 0,
        queue: [],
        decision: null,
        parallel: null,
        mainDone: false,
        mainRemaining: 1,
        roleBlocked: false,
        extraOnly: false,
        cause: undefined,
      });
      for (const p of g.players) {
        p.wallet = {
          cash: 60,
          ore: 12,
          iron: 12,
          rock: 12,
          prime: 5,
          score: 8,
        };
        p.selected = "mountain";
        p.hand = ["liskarm", "elysium", "texas", "tinman"];
        p.discard = ["w", "kaltsit"];
        p.removed = [];
        if (p.oripathy) {
          p.oripathy.entrepreneur = null;
          p.oripathy.dilemmas = [];
          p.oripathy.markers = 0;
        }
        p.city = g.board.nodes[p.seat].id;
        p.enterprise = Object.fromEntries(
          g.activeEnterprises.map((c) => [c, 2]),
        );
        p.built = {
          7: { cardId: "core", used: false },
          6: { cardId: "quarry-yellow", used: false },
        };
      }
      for (let i = 0; i < 4; i++) {
        const n = g.board.nodes[i];
        const site = g.sites[n.id];
        site.resource = "ore";
        site.amount = 1;
        if (site.slots.length) site.slots[0] = i % 2 ? "b" : "a";
      }
      return g;
    }
    const rows = [],
      failures = [],
      kinds = new Set();
    const task = (kind, data = {}) => ({ kind, actor: "a", data });
    function run(g, steps) {
      g.queue = steps;
      E.advance(g);
      return g;
    }
    function select(g, id) {
      return E.applyCommand(g, g.decision.playerId, {
        type: "choose",
        optionId: id,
      });
    }
    let choices = 0,
      questions = 0;
    function check(g) {
      const d = g.decision;
      if (!d) return;
      const a = E.getLegalActions(g, d.playerId),
        v = E.projectView(g, d.playerId);
      const ids = d.options.map((o) => o.id);
      assert(
        ids.length && new Set(ids).size === ids.length,
        "空选择或重复 ID " + d.title + " " + ids,
      );
      assert.deepEqual(
        a.map((o) => o.command.optionId),
        ids,
        d.title,
      );
      assert.deepEqual(
        v.decision.options.map((o) => o.id),
        ids,
        d.title,
      );
      assert.deepEqual(
        v.actions.map((o) => o.command.optionId),
        ids,
        d.title,
      );
      for (const o of d.options)
        assert(o.label?.trim(), d.kind + " 空标签 " + o.id);
      questions++;
      kinds.add(d.kind);
    }
    function test(type, id, title, face, word, make) {
      const row = { type, id, title, face, word };
      rows.push(row);
      try {
        if (face)
          assert(
            existsSync(resolve("apps/web/public", face.replace(/^\//, ""))),
            "牌图不存在 " + face,
          );
        const g = fixture(),
          before = clone(g.players[0].wallet);
        const res = make(g, g.players[0]) ?? g;
        check(res);
        const d = res.decision;
        row.prompt = E.projectView(res, "a").decision?.title || "";
        row.options =
          E.projectView(res, "a").decision?.options.map((o) => o.label) || [];
        if (type === "抉择") row.back = d.options[1].image;
        if (type === "探索事件" && d?.options[0].image)
          row.face = d.options[0].image;
        row.kind = d?.kind;
        row.delta = Object.entries(res.players[0].wallet)
          .filter(([k, v]) => v !== before[k])
          .map(
            ([k, v]) =>
              D.RESOURCE_NAMES[k] +
              (v > before[k] ? "+" : "") +
              (v - before[k]),
          )
          .join("、");
        row.steps = res.queue.map((s) => s.kind);
        for (const o of d?.options ?? []) {
          const next = select(res, o.id);
          choices++;
          check(next);
          if (type === "抉择")
            assert.equal(next.players[0].oripathy.dilemmas.at(-1).side, o.id);
        }
      } catch (e) {
        failures.push([
          type,
          id,
          e.message.slice(0, 155),
          e.stack.split("\n").slice(1, 3),
        ]);
        row.error = e.message;
      }
    }
    for (const role of D.ROLES)
      for (const mode of ["strategy", "tactic"]) {
        test(
          "角色",
          role.id + ":" + mode,
          role.name + " · " + (mode === "strategy" ? "策略" : "计谋"),
          role.image,
          role[mode],
          (g, p) => {
            p.selected = role.id;
            const steps = E.roleSteps(g, "a", role.id, mode);
            assert(steps.length, "没有执行步骤");
            return run(g, steps);
          },
        );
      }
    for (const f of Object.values(D.FACILITY_BY_ID))
      test(
        "设施",
        f.id,
        f.name,
        f.image,
        D.FACILITY_EFFECT_TEXT[f.effect],
        (g, p) => {
          p.built["3"] = { cardId: f.id, used: false };
          const steps = E.entrySteps(g, "a", f.id, "3");
          if (f.effect !== "none" && f.effect !== "o-settlement")
            assert(steps.length, "无入场步骤 " + f.effect);
          return run(g, steps);
        },
      );
    for (const x of D.PATTERNS)
      test("城市样式", x.id, x.name, x.image, x.description, (g, p) => {
        const cells = x.shape.map(([r, c, col]) => {
          const k = String(3 * r + c),
            color = col.split("|")[0];
          p.built[k] = {
            cardId:
              {
                red: "quarry-red",
                yellow: "quarry-yellow",
                blue: "refinery-blue",
                wild: "core",
              }[color] || "core",
            used: false,
          };
          return k;
        });
        const matches = E.patternMatches(p, x.id);
        assert(matches.length, "形状不匹配 " + JSON.stringify(x.shape));
        run(g, [task("pattern-declare", { pattern: x.id })]);
        check(g);
        const next = select(g, g.decision.options[0].id);
        assert.equal(next.players[0].wallet.score, p.wallet.score + x.score);
        assert(next.players[0].claims.some((c) => c.patternId === x.id));
        if (!D.specialReady(x, () => true)) return next;
        const t = fixture();
        t.players[0].claims = clone(next.players[0].claims);
        const a = E.getLegalActions(t, "a").find(
          (a) => a.id === "special:" + x.id,
        );
        assert(a, "缺少特殊行动");
        const after = E.applyCommand(t, "a", a.command);
        assert.equal(after.players[0].claims[0].cooldown, 1);
        return after;
      });
    for (const x of D.EVENTS)
      for (const expansion of [false, true])
        for (const rich of [false, true])
          test(
            "探索事件",
            x.id + ":" + Number(expansion) + ":" + Number(rich),
            x.name,
            x.image,
            x.options.map((o) => o.label).join("／"),
            (g, p) => {
              g.expansion = expansion;
              if (!rich) for (const k in p.wallet) p.wallet[k] = 0;
              const n = g.board.nodes.find((n) => n.tier === x.tier);
              g.sites[n.id].resource = null;
              g.eventDecks[n.tier] = [x.id];
              run(g, [task("discover", { node: n.id })]);
              assert.equal(g.sites[n.id].resource, x.resource);
              assert.equal(g.sites[n.id].amount, x.amount);
              const labels = x.options
                .filter(
                  (o) =>
                    !o.cost ||
                    rich ||
                    Object.keys(o.cost).every((k) => k === "score"),
                )
                .map((o) => o.label);
              if (expansion && x.id === "yellow-1" && rich)
                labels.push("支付 1 异铁，提升一家企业");
              if (expansion && x.id === "red-2") labels.reverse();
              if (expansion && x.id === "red-2")
                labels.unshift(
                  "失去 1 分，选择一家企业提升一级并触发其企业特效",
                );
              assert.deepEqual(
                g.decision?.options.map((o) => o.label) ?? [],
                labels,
              );
              for (const opt of g.decision?.options ?? []) {
                const data = x.options.find((o) => o.label === opt.label);
                if (!data) continue;
                const after = select(g, opt.id);
                for (const [i, v] of g.players.entries())
                  for (const k of Object.keys(v.wallet)) {
                    const delta = i
                      ? data.others?.[k] || 0
                      : (data.gain?.[k] || 0) - (data.cost?.[k] || 0);
                    if (!data.effect || delta)
                      assert.equal(
                        after.players[i].wallet[k],
                        v.wallet[k] + delta,
                        opt.label + " " + k,
                      );
                  }
              }
            },
          );
    for (const x of O.ALL_ENTREPRENEURS)
      for (const [i, face] of x.dilemmas.entries()) {
        const round = i * 2 + 1;
        test(
          "抉择",
          x.id + ":" + round,
          x.name + " · 第" + round + "回合",
          O.oripathyArt(face),
          "A / B",
          (g, p) => {
            p.oripathy.entrepreneur = x.id;
            g.round = round;
            if (x.id === "fan-emma") {
              p.exclusiveCompany = "heide";
              g.activeEnterprises.push("heide");
              p.enterprise.heide = 0;
            }
            run(g, [task("o:dilemma")]);
            const opts = g.decision.options;
            assert.deepEqual(
              opts.map((o) => o.id),
              ["A", "B"],
            );
            assert.deepEqual(
              opts.map((o) => o.image),
              [O.oripathyArt(face), O.oripathyArt(face + "-back")],
            );
            assert(
              existsSync(resolve("apps/web/public", opts[1].image.slice(1))),
            );
            assert.notEqual(opts[0].label, opts[1].label);
          },
        );
      }
    for (const [k, v] of Object.entries(O.AWARD_DETAIL))
      test("授勋", k, O.AWARD_TEXT[k], O.oripathyArt(k), v, (g, p) => {
        g.oripathy.awards = Object.keys(O.AWARD_DETAIL);
        run(g, [task("o:award-select")]);
        check(g);
        const next = select(g, k);
        assert(!next.oripathy.awards.includes(k));
        if (k === "1185")
          assert.equal(next.players[0].wallet.score, p.wallet.score + 1);
        else if (k === "1186")
          assert.equal(next.players[0].wallet.cash, p.wallet.cash + 20);
        else assert(next.players[0].oripathy.awards.includes(k));
        return next;
      });
    for (const [id, name] of Object.entries(D.ENTERPRISE_NAMES))
      for (const infected of id === "rhodes"
        ? [false, true]
        : [["stonehoove", "maylander", "fan-babel"].includes(id)])
        for (let level = 1; level <= 5; level++)
          test(
            "企业",
            id + ":" + level + ":" + Number(infected),
            name + " · " + level + "级",
            (infected && O.oripathyEnterpriseImage(id)) ||
              D.ENTERPRISE_IMAGES[id],
            E.enterpriseLevelText({ oripathy: infected }, id, level),
            (g, p) => {
              if (!infected) {
                g = fixture(false);
                p = g.players[0];
              }
              g.activeEnterprises = [id, "bank", "rhine", "blacksteel"].filter(
                (v, i, arr) => arr.indexOf(v) === i,
              );
              p.enterprise[id] = level - 1;
              const up = run(g, [task("upgrade-at", { company: id })]);
              assert.equal(p.enterprise[id], level);
              if (!E.unlocked(id, level, infected)) return up;
              const t = fixture(infected);
              t.activeEnterprises = g.activeEnterprises;
              t.players[0].enterprise[id] = level;
              run(t, [task("trigger", { company: id })]);
              check(t);
              assert(
                t.decision?.options.some((o) => o.id === id + ":" + level),
                "未解锁",
              );
              return select(t, id + ":" + level);
            },
          );
    const { RHINE_DEPARTMENTS } = await import(root + "original-labs.ts");
    for (const [lab, dep] of RHINE_DEPARTMENTS.entries())
      for (const [lv, reward] of Object.entries(dep.rewards)) {
        const level = Number(lv);
        test(
          "莱茵科室",
          dep.id + ":" + lv,
          dep.name + " · " + lv + "级",
          null,
          JSON.stringify(reward),
          (g, p) => {
            g.activeLab = lab;
            p.enterprise.rhine = level - 1;
            run(g, [task("upgrade-at", { company: "rhine" })]);
            if (reward.cost)
              assert(g.decision?.options.length >= 2, "未询问付费");
          },
        );
      }

    // Use legal commands for secondary rewards and compare the visible list, including repeated claims.
    function grant(g, p, round, side) {
      p.oripathy.dilemmas.push({
        round,
        side,
        marker: round <= 3,
        used: false,
      });
    }
    for (const hat of [1, 2, 3])
      for (const n of [0, 3, 6])
        test(
          "邦德收尾",
          hat + ":" + n,
          "灰礼帽之" + hat + " · " + n + "情报",
          "/assets/fan/407.webp",
          "两个技能均结算，一次收尾只退一张",
          (g, p) => {
            g.phase = "cleanup";
            p.oripathy.entrepreneur = "fan-caster-agent";
            for (const r of [1, 3, 5, 7]) grant(g, p, r, "A");
            p.oripathy.markers = n;
            const hats = [1, 2, 3].map((i) => "fan-hat-" + i);
            p.hand.push(hats[0]);
            g.players[1].discard.push(hats[1]);
            p.discard.push(hats[2]);
            run(g, [task("o:entrepreneur-cleanup")]);
            check(g);
            const has = (s, k) => s.decision.options.some((o) => o.id === k);
            assert(hats.every((h) => has(g, h)));
            assert.equal(has(g, "convert"), n >= 5);
            let s = g;
            if (n === 3)
              s = E.applyCommand(g, "a", {
                type: "choose-many",
                optionIds: ["ore", "ore"],
              });
            else if (n === 6) s = select(g, "convert");
            const h = hats[hat - 1];
            s = select(s, h);
            const choice = (kind, id) => {
              assert.equal(s.decision?.kind, kind);
              check(s);
              s = select(s, id ?? s.decision.options[0].id);
            };
            if (hat === 1) {
              assert.equal(s.players[0].wallet.cash, p.wallet.cash + 10);
              for (const key of D.BASIC) choice("allocate", key);
              assert.equal(s.players[0].wallet.iron, p.wallet.iron + 1);
            } else if (hat === 2) {
              choice("place");
              choice("remove");
            } else {
              choice("upgrade", "bank");
              choice("optional", "yes");
              assert.equal(s.players[0].wallet.score, p.wallet.score + 1);
              assert.equal(s.players[0].wallet.cash, p.wallet.cash - 5);
            }
            choice("fan-intel", "2");
            assert.equal(s.players[0].oripathy.markers, (n === 0 ? 0 : 1) + 2);
            assert.equal(s.players[0].removed.filter((x) => x === h).length, 1);
            assert(
              s.players.every(
                (v) =>
                  !v.hand.includes(h) &&
                  !v.discard.includes(h) &&
                  v.selected !== h,
              ),
            );
            assert(!hats.some((h) => has(s, h)));
            return s;
          },
        );
    for (const show of [true, false])
      test(
        "邦德盖牌",
        String(show),
        show ? "付费公示" : "保持秘密",
        "/assets/fan/407.webp",
        "只看收到灰礼帽的对手原盖牌",
        (g, p) => {
          p.oripathy.entrepreneur = "fan-caster-agent";
          grant(g, p, 7, "A");
          p.oripathy.markers = 1;
          g.players[1].coveredFlows = ["fan-hat-1"];
          g.players[1].selected = "texas";
          run(g, [task("fan:entrepreneur-caster-agent:inspect")]);
          assert.deepEqual(
            g.decision.options.map((o) => o.id),
            ["b", "skip"],
          );
          let s = select(g, "b");
          assert(s.decision.title.includes("德克萨斯"));
          assert.equal(E.projectView(s, "c").decision.options.length, 0);
          s = select(s, show ? "show" : "skip");
          assert.equal(!!s.players[1].revealed, show);
          assert.equal(s.players[0].oripathy.markers, show ? 0 : 1);
          assert.equal(s.players[1].selected, "texas");
          return s;
        },
      );
    test(
      "多次宣告",
      "extra",
      "额外行动 · 军工化区域",
      null,
      "同名只列一次，放置数量仍为 2",
      (g, p) => {
        p.claims = [1, 2].map(() => ({
          patternId: "military",
          uses: -1,
          cooldown: 0,
        }));
        run(g, [task("o:extra-action", { special: true })]);
        const v = E.projectView(g, "a");
        for (const list of [v.actions, v.decision.options]) {
          const powers = list.filter((a) => a.id === "military");
          assert.equal(powers.length, 1);
          assert.match(powers[0].label, /放置 2/);
        }
        return select(g, "military");
      },
    );
    test(
      "多次宣告",
      "management",
      "城区管理中心",
      null,
      "收回标记时区分剩余次数，保留正确一枚",
      (g, p) => {
        p.claims = [2, 0].map((uses, i) => ({
          patternId: "efficient",
          uses,
          cooldown: 0,
          cells: [String(i)],
        }));
        run(g, [task("o:management")]);
        const v = E.projectView(g, "a");
        assert.equal(new Set(v.decision.options.map((o) => o.label)).size, 2);
        const after = select(g, "1");
        assert.equal(after.players[0].claims[0].uses, 2);
        assert.equal(after.players[0].wallet.prime, p.wallet.prime + 1);
        return after;
      },
    );
    for (const [k, title] of [
      ["o-ceobe:strategy", "普通主要行动"],
      ["industrial-core", "额外两次"],
      ["rim:4:0", "采集"],
      ["fan-small-platform", "免费采集"],
    ]) {
      const r = rows.find((r) => r.id === k);
      if (!r?.prompt.includes(title))
        failures.push([k, "提示未说明效果", r?.prompt]);
    }

    // Separate checks for unavailable branches and repeat permissions.
    for (const [n, used] of [
      [0, false],
      [1, false],
      [2, true],
    ])
      test(
        "收尾条件",
        "agnes5:" + n,
        "艾格尼丝 5B · " + n + " 指令",
        "/assets/oripathy/1399-back.webp",
        "仅一项未用战术，支付 1 指令",
        (g, p) => {
          g.phase = "cleanup";
          const e = p.oripathy;
          e.entrepreneur = "agnes";
          e.markers = n;
          e.dilemmas = [
            { round: 1, side: "A", used, marker: true },
            { round: 3, side: "B", used: true, marker: true },
            { round: 5, side: "B", used: true, marker: true },
          ];
          run(g, [task("o:entrepreneur-cleanup")]);
          const can = g.decision?.options.some((o) => o.id === "tactical");
          assert.equal(!!can, n > 0 && !used);
          if (can) {
            const t = select(g, "tactical");
            assert.deepEqual(
              t.decision.options.map((o) => o.id),
              ["1"],
            );
            const next = select(t, "1");
            assert.equal(next.players[0].oripathy.markers, n - 1);
            return next;
          }
        },
      );
    for (const x of D.PATTERNS)
      test(
        "行动限制",
        "limit:" + x.id,
        x.name,
        x.image,
        "使用次数、冷却、角色互斥与被动样式",
        (g, p) => {
          const c = {
            patternId: x.id,
            cooldown: 0,
            uses: x.level === 2 ? 2 : -1,
          };
          p.claims = [c];
          const offered = () =>
            E.getLegalActions(g, "a").filter((v) => v.id === "special:" + x.id)
              .length;
          const active = ![
            "o-emerging",
            "o-management",
            "relay",
            "fan-improved-burner",
          ].includes(x.id);
          assert.equal(offered(), Number(active));
          c.cooldown = 1;
          assert.equal(offered(), 0);
          c.cooldown = 0;
          p.roleUsedThisTurn = true;
          assert.equal(
            offered(),
            Number(active && (x.level === 1 || x.id === "command-center")),
          );
          p.roleUsedThisTurn = false;
          c.uses = 0;
          assert.equal(offered(), 0);
        },
      );
    for (const side of ["A", "B"])
      for (const doctor of [true, false])
        test(
          "收尾条件",
          "convert:" + side + ":" + doctor,
          "士兵或水手 · " + side + (doctor ? "（博士）" : ""),
          O.oripathyArt("fan/409/523" + (side === "B" ? "-back" : "")),
          "收尾 5 情报，博士少 1。快速行动也少 1",
          (g, p) => {
            g.phase = "cleanup";
            const e = p.oripathy;
            e.entrepreneur = "fan-caster-agent";
            grant(g, p, 3, side);
            if (doctor) grant(g, p, 7, "B");
            const price = 5 - Number(doctor),
              quick = (side === "A" ? 6 : 8) - Number(doctor);
            for (const n of [quick - 1, quick]) {
              const a = clone(g);
              a.phase = "actions";
              a.players[0].oripathy.markers = n;
              assert.equal(
                E.getLegalActions(a, "a").some(
                  (o) => o.id === "expert:dilemma:3:quick",
                ),
                n === quick,
              );
            }
            e.markers = price - 1;
            run(g, [task("o:entrepreneur-cleanup")]);
            assert(!g.decision.options.some((o) => o.id === "convert"));
            e.markers = price;
            g.decision = null;
            run(g, [task("o:entrepreneur-cleanup")]);
            check(g);
            const last = select(g, "convert");
            assert.equal(last.players[0].oripathy.markers, 0);
            const key = side === "A" ? "prime" : "score";
            assert.equal(last.players[0].wallet[key], p.wallet[key] + 1);
            return last;
          },
        );
    test(
      "收尾条件",
      "bond:retired",
      "邦德 · 灰礼帽已用尽",
      "/assets/fan/407.webp",
      "没有可退的牌，不再提供邦德",
      (g, p) => {
        g.phase = "cleanup";
        p.oripathy.entrepreneur = "fan-caster-agent";
        grant(g, p, 7, "A");
        p.removed = ["fan-hat-1", "fan-hat-2", "fan-hat-3"];
        p.oripathy.markers = 1;
        run(g, [task("o:entrepreneur-cleanup")]);
        assert.deepEqual(
          g.decision.options.map((o) => o.id),
          ["cash", "basic", "skip"],
        );
      },
    );

    const totals = {
      rows: rows.length,
      questions,
      choices,
      kinds: kinds.size,
      failures: failures.length,
    };
    writeFileSync(
      resolve(out, "matrix.json"),
      JSON.stringify({ totals, rows, failures }, null, 2),
    );
    console.log(totals);
    for (const f of failures.slice(0, 25)) console.log(f.slice(0, 3).join(" "));
    if (failures.length) process.exitCode = 1;
  },
  { includePublic: false },
);
