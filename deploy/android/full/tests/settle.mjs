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
            Buffer.from(mod.source)
              .toString()
              .replace(
                "execute(s, current);",
                "globalThis.traceStep?.(current); execute(s, current);",
              ) +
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
    const records = [],
      errors = [];
    const W = ["cash", "ore", "iron", "rock", "prime", "score"];
    const task = (kind, data = {}, actor = "a") => ({ kind, actor, data });
    const run = (s, ...tasks) => {
      s.queue = tasks;
      E.advance(s);
      return s;
    };
    const delta = (x, y) =>
      Object.fromEntries(
        W.map((k) => [k, y.wallet[k] - x.wallet[k]]).filter(([, n]) => n),
      );
    function snap(g) {
      return g.players.map((p) => ({
        w: p.wallet,
        enterprise: p.enterprise,
        built: p.built,
        selected: p.selected,
        hand: p.hand,
        discard: p.discard,
        removed: p.removed,
        persistent: p.persistent,
        claims: p.claims,
        city: p.city,
        expert: p.oripathy,
      }));
    }
    function init(inf = true) {
      const s = fixture(inf);
      s.scheduled = [];
      s.roleDualThisTurn = false;
      for (const p of s.players) {
        p.roleUsedThisTurn = false;
        p.revealed = false;
        p.coveredFlows = [];
        p.persistent = [];
        p.played = [];
        p.claims = [];
        if (p.oripathy) {
          p.oripathy.turnBlocked = false;
          p.oripathy.awards = [];
        }
      }
      for (const [i, n] of s.board.nodes.slice(4, 10).entries()) {
        const a = s.sites[n.id];
        a.resource = "rock";
        a.amount = 1;
        a.slots[0] = ["c", "d", "a", "a", "b", "a"][i];
      }
      for (const p of s.players.slice(1)) {
        s.sites[p.city].slots[0] = null;
        p.city = s.board.nodes[11 + p.seat].id;
        s.sites[p.city].resource = "rock";
        s.sites[p.city].amount = 1;
      }
      for (const [i, n] of s.board.roads.slice(0, 4).entries())
        if (!s.sites[n.id].publicRoad)
          s.sites[n.id].slots[0] = ["a", "b", "a", "d"][i];
      return s;
    }
    function play(g, c, who = "a") {
      return E.applyCommand(g, who, c);
    }
    function action(g, id) {
      const a = E.getLegalActions(g, "a").find((x) => x.id === id);
      assert(a, "未提供 " + id);
      return play(g, a.command);
    }
    function choose(s, id) {
      return play(s, { type: "choose", optionId: id }, s.decision.playerId);
    }
    let rec;
    globalThis.traceStep = (t) => {
      if (rec) rec.trace.push(t.actor + ":" + t.kind);
    };
    function end(s, policy) {
      for (let count = 0; s.decision; count++) {
        if (count >= 90) throw Error("90 次仍未结束 " + s.decision.title);
        const d = s.decision,
          ids = d.options.map((o) => o.id);
        assert(ids.length > 0, d.title);
        assert.equal(new Set(ids).size, ids.length, d.title + " 选项重复");
        const v = E.projectView(s, d.playerId);
        assert.deepEqual(
          v.decision.options.map((o) => o.id),
          ids,
          d.title,
        );
        let id =
          policy?.(d, ids, s, count) ??
          (d.kind === "harvest" &&
          ids.includes("done") &&
          ids.some((x) => x.startsWith("unselect:"))
            ? "done"
            : d.kind === "persistent-markers" ||
                d.title.includes("获得的指令数量")
              ? ids.at(-1)
              : null) ??
          (ids.includes("yes")
            ? "yes"
            : (ids.find(
                (x) =>
                  !["no", "skip", "pass", "done", "stop", "end"].includes(x),
              ) ?? ids[0]));
        rec.picks.push([d.playerId, d.kind, d.title, id, ids.length]);
        assert(ids.includes(id), d.title + " 无 " + id);
        s = choose(s, id);
      }
      assert(!s.parallel);
      assert.equal(s.queue.length, 0);
      return s;
    }
    function test(key, s, perform, verify, policy) {
      rec = { key, trace: [], picks: [] };
      records.push(rec);
      const b = clone(s);
      try {
        let z = end(perform(s), policy);
        rec.diff = delta(b.players[0], z.players[0]);
        rec.other = z.players
          .slice(1)
          .map((v, i) => delta(b.players[i + 1], v));
        rec.before = snap(b);
        rec.after = clone(snap(z));
        rec.scores = E.scoreGame(z).map((line) => line.expert);
        rec.counts = {
          main: z.mainRemaining,
          ordinary: z.extraOnly,
          blocked: z.roleBlocked,
          dual: z.roleDualThisTurn,
        };
        rec.effects = z.scheduled.map((x) => x.step.kind);
        rec.sites = Object.keys(z.sites)
          .filter(
            (k) => JSON.stringify(z.sites[k]) !== JSON.stringify(b.sites[k]),
          )
          .map((k) => [k, b.sites[k], z.sites[k]]);
        verify?.(z, b, rec, z.players[0], b.players[0]);
        return z;
      } catch (e) {
        rec.error = e.message;
        errors.push([key, e.message.slice(0, 125), e.stack.split("\n")[1]]);
      } finally {
        rec = null;
      }
    }
    const roleCases = () => {
      for (const role of D.ROLES)
        for (const mode of ["strategy", "tactic"]) {
          const key = role.id + ":" + mode,
            s = init(),
            p = s.players[0];
          p.selected = role.id;
          p.hand = p.hand.filter((r) => r !== role.id);
          p.discard = p.discard.filter((r) => r !== role.id);
          test(
            key,
            s,
            (g) => action(g, "role:" + mode),
            (z, b, r, p) => {
              assert.equal(p.played[0].mode, mode);
              assert.equal(p.played[0].role, role.id);
              assert(r.trace.some((t) => t.includes("finish-role")));
            },
          );
        }
    };
    const facilities = () => {
      for (const f of Object.values(D.FACILITY_BY_ID)) {
        const s = init(),
          p = s.players[0];
        p.built["3"] = { cardId: f.id, used: false };
        test(f.id, s, (g) => run(g, ...E.entrySteps(g, "a", f.id, "3")));
      }
    };
    const patterns = () => {
      for (const x of D.PATTERNS) {
        const s = init(),
          p = s.players[0];
        p.built = {};
        for (const [i, j, col] of x.shape)
          p.built[3 * i + j] = {
            cardId:
              {
                red: "quarry-red",
                yellow: "quarry-yellow",
                blue: "refinery-blue",
                wild: "core",
              }[col.split("|")[0]] || "core",
            used: false,
          };
        const z = test(
          "宣告:" + x.id,
          s,
          (g) => run(g, task("pattern-declare", { pattern: x.id })),
          (z, b, r, p) => {
            assert.equal(r.diff.score, x.score);
            assert(p.claims.some((v) => v.patternId === x.id));
            assert.equal(
              Object.values(p.built).filter((v) => v.used).length,
              x.shape.length,
            );
          },
        );
        if (z && D.specialReady(x, () => true))
          test(
            "技能:" + x.id,
            z,
            (g) => action(g, "special:" + x.id),
            (z, b, r, p) => {
              assert.equal(p.claims[0].cooldown, 1);
            },
          );
      }
    };
    const dilemmas = () => {
      for (const x of O.ALL_ENTREPRENEURS)
        for (const round of [1, 3, 5, 7])
          for (const side of ["A", "B"]) {
            const s = init(),
              p = s.players[0],
              key = x.id + ":" + round + side;
            s.round = round;
            run(s, task("o:entrepreneur-at", { who: x.id }));
            if (x.id === "fan-emma") {
              p.exclusiveCompany = "heide";
              s.activeEnterprises.push("heide");
              p.enterprise.heide = 0;
            }
            let z = test(
              key,
              s,
              (g) => choose(run(g, task("o:dilemma")), side),
              (z, b, r, p) => {
                assert.equal(p.oripathy.dilemmas.at(-1).side, side);
                assert.equal(p.oripathy.dilemmas.at(-1).round, round);
                if (x.id === "agnes" && round === 3 && side === "B")
                  assert.equal(p.enterprise.bank, 4);
                if (x.id === "pioneer" && round === 3)
                  for (const seat of z.players)
                    assert.equal(seat.enterprise.bank, 3);
                if (x.id === "fan-ivan" && round === 7 && side === "B")
                  assert.deepEqual(
                    r.picks
                      .filter((q) => q[1] === "fan-role-pick")
                      .map((q) => q[0]),
                    ["a", "b", "c", "d"],
                  );
              },
            );
            if (!z) continue;
            z = clone(z);
            z.players[0].oripathy.markers = x.id === "fan-caster-agent" ? 8 : 6;
            for (let a of E.getLegalActions(z, "a").filter(
              (x) =>
                x.command.type === "ability" &&
                !x.command.action.startsWith("guest:"),
            ))
              test(
                key + "/" + a.command.action,
                clone(z),
                (g) => play(g, a.command),
                (z, b, r, p, old) => {
                  const main = a.command.action.endsWith(":main");
                  assert.equal(r.counts.main, main ? 0 : 1);
                  if (
                    a.command.action.startsWith("dilemma:") ||
                    a.command.action.startsWith("tactical:")
                  )
                    assert.equal(p.oripathy.dilemmas.at(-1).used, true);
                  if (x.id === "agnes" && round < 7)
                    assert.equal(
                      p.oripathy.markers - old.oripathy.markers,
                      (main ? 0 : -2) + Number(round === 5),
                    );
                  if (x.id === "fan-caster-agent")
                    assert.equal(
                      old.oripathy.markers - p.oripathy.markers,
                      a.command.action === "exchange"
                        ? 1
                        : round === 1
                          ? 2
                          : side === "A"
                            ? 6
                            : 8,
                    );
                  if (
                    x.id === "martin" &&
                    (round === 5 || (round === 1 && side === "B"))
                  )
                    assert.equal(p.oripathy.blueprint.length, 8);
                },
              );
          }
    };
    const companies = () => {
      for (const id of Object.keys(D.ENTERPRISE_NAMES))
        for (const infected of id === "rhodes"
          ? [true, false]
          : [["stonehoove", "maylander", "fan-babel"].includes(id)])
          for (let level = 1; level <= 5; level++) {
            const s = init(infected),
              p = s.players[0];
            s.activeEnterprises = Array.from(
              new Set([id, ...s.activeEnterprises]),
            );
            p.enterprise[id] = level - 1;
            let k = id + ":" + level + ":" + Number(infected);
            test(
              "升级:" + k,
              clone(s),
              (g) => run(g, task("upgrade-at", { company: id })),
              (z, b, r, p) => assert.equal(p.enterprise[id], level),
            );
            if (E.unlocked(id, level, infected)) {
              p.enterprise[id] = level;
              test("特效:" + k, s, (g) =>
                choose(
                  run(g, task("trigger", { company: id })),
                  id + ":" + level,
                ),
              );
            }
          }
    };

    // Card-face expectations transcribed independently. C cash, O ore, I iron, R rock, P prime, S score.
    const parts = {
      C: "cash",
      O: "ore",
      I: "iron",
      R: "rock",
      P: "prime",
      S: "score",
    };
    function amount(text) {
      return Object.fromEntries(
        Array.from(text.matchAll(/([COIRPS])(-?\d+)/g), ([, k, n]) => [
          parts[k],
          Number(n),
        ]),
      );
    }
    const eventFaces = {
      green: ["O3/I2C2", "C7/O3", "R4/O3", "R4/O3", "O3/C7", "I2C2/R4"],
      yellow: [
        "R5/C4S1",
        "R5/C10",
        "R3I1/O4",
        "C-4+place/C10/O4",
        "road/R1O3/I3",
        "I3/O4",
        "I1R3/C13>I1",
        "I3/R2S1",
        "I3/O2C5",
        "I3/O4",
      ],
      red: [
        "O6/R7/C6+local",
        "I1P1/R3O3",
        "I4C5/R4O3",
        "R2O2I2/C18/P1C4",
        "P1R1/O3I2/C18>C3",
        "O1P1/R3I3",
      ],
    };
    function count(r, k) {
      return r.trace.filter((t) => t.endsWith(":" + k)).length;
    }
    function events() {
      for (const [tier, faces] of Object.entries(eventFaces))
        for (const [ix, word] of faces.entries())
          for (const extra of [false, true]) {
            const id = tier + "-" + ix;
            const a = (
              extra && id === "red-2"
                ? "S-1+company/R4O3/I4C5"
                : extra && id === "yellow-1"
                  ? word + "/I-1+up"
                  : word
            ).split("/");
            for (const [i, spec] of a.entries()) {
              let s = init();
              s.expansion = extra;
              const n = s.board.nodes.find(
                (v) =>
                  v.tier === tier &&
                  v.id !== s.players[0].city &&
                  !s.players.some((p) => p.city === v.id),
              );
              s.sites[n.id].resource = null;
              s.eventDecks[tier] = [id];
              test(
                "事件:" + id + ":" + Number(extra) + ":" + (i + 1),
                s,
                (g) => {
                  run(g, task("discover", { node: n.id }));
                  assert.equal(g.decision.options.length, a.length);
                  const select = g.decision.options[i];
                  rec.picks.push([
                    "a",
                    "event",
                    select.label,
                    select.id,
                    a.length,
                  ]);
                  return choose(g, select.id);
                },
                (z, b, r, p) => {
                  let [self, other = ""] = spec.split(">"),
                    expected = amount(self);
                  r.expected = spec;
                  if (spec.includes("up") || spec.includes("company"))
                    assert.equal(p.enterprise.bank, 3);
                  if (spec.includes("company")) {
                    expected.cash = 8;
                    assert(count(r, "trigger"));
                  }
                  assert.deepEqual(r.diff, expected);
                  for (const item of r.other)
                    assert.deepEqual(item, amount(other));
                  if (
                    spec === "road" ||
                    spec.includes("local") ||
                    spec.includes("place")
                  )
                    assert.equal(count(r, "place-at"), 1);
                },
                (d, ids, state) => {
                  if (
                    d.kind === "place" &&
                    (spec === "road" || spec.includes("local"))
                  ) {
                    const permitted = state.board.roads
                      .filter((v) => v.nodes.includes(n.id))
                      .map((v) => v.id);
                    if (spec.includes("local")) permitted.push(n.id);
                    assert.deepEqual(
                      ids,
                      E.influenceTargets(state, "a", "place").filter((k) =>
                        permitted.includes(k.split(":")[0]),
                      ),
                    );
                  }
                },
              );
            }
          }
    }
    const { RHINE_DEPARTMENTS } = await import(root + "original-labs.ts");
    function labs() {
      for (const [i, table] of [
        ["R3", "I2", "-build", "-build"],
        ["C7", "-replace", "-place", "C-25P3"],
        ["O3", "S1", "O-3P1", "O-3P1"],
      ].entries())
        for (const [j, word] of table.entries()) {
          const s = init();
          s.activeLab = i;
          s.players[0].enterprise.rhine = j + 1;
          test(
            "科室:" + RHINE_DEPARTMENTS[i].id + ":" + (j + 2),
            s,
            (g) => run(g, task("upgrade-at", { company: "rhine" })),
            (z, b, r, p) => {
              r.expected = word;
              if (word.startsWith("-")) {
                assert(count(r, word.slice(1)));
                assert(count(r, "pay-plain"));
              } else assert.deepEqual(r.diff, amount(word));
              if (i === 2 && j === 3) assert.equal(p.enterprise.rhine, 4);
            },
          );
        }
      for (const id of ["1184", "1185", "1186", "1187"]) {
        const g = init();
        g.oripathy.awards = Object.keys(O.AWARD_DETAIL);
        test(
          "授勋:" + id,
          g,
          (s) => {
            let z = choose(run(s, task("o:award-select")), id);
            assert(!z.oripathy.awards.includes(id));
            return id === "1184"
              ? action(z, "award:1184")
              : id === "1187"
                ? run(z, task("o:award-cleanup"))
                : z;
          },
          (z, b, r, p) => {
            assert.deepEqual(
              r.diff,
              amount({ 1184: "C8", 1185: "S1", 1186: "C20", 1187: "C3R1" }[id]),
            );
            assert.equal(p.oripathy.awards.includes(id), id === "1187");
            if (id === "1187") assert.equal(count(r, "shift-at"), 1);
            if (id === "1186")
              assert.equal(
                r.sites.filter(([k, b, a]) => a.publicRoad && !b.publicRoad)
                  .length,
                2,
              );
          },
        );
      }
    }
    function edgeCases() {
      for (const n of [0, 1, 2, 3, 4]) {
        const s = init();
        s.round = 8;
        s.players[0].persistent = [
          { roleId: "dorothy", markers: n, stash: [] },
        ];
        s.scheduled = [
          {
            at: "cleanup",
            step: task("remove", {
              who: "self",
              count: 1,
              source: "雷蛇 · 策略",
            }),
          },
        ];
        test(
          "雷蛇→多萝西:" + n,
          s,
          (g) => run(g, task("cleanup")),
          (z, b, r, p) => {
            assert.equal(
              r.picks.filter((q) => q[1] === "dorothy-cleanup").length,
              n > 0 ? 1 : 0,
            );
            assert.equal(count(r, "place-at"), n > 0 ? 1 : 0);
            assert.equal(
              p.persistent[0].markers,
              Math.min(4, n + 1) - (n > 0 ? 2 : 0),
            );
          },
        );
      }
      for (const mandatory of [true, false]) {
        const s = init(),
          p = s.players[0];
        run(s, task("o:entrepreneur-at", { who: "martin" }));
        p.oripathy.dilemmas.push({
          round: 5,
          side: "A",
          used: false,
          marker: true,
        });
        test(
          mandatory ? "技术研发置底" : "流形乙可停止",
          s,
          (g) => {
            const z = mandatory
              ? choose(
                  action(g, "expert:dilemma:5:quick"),
                  g.decision?.options?.[0]?.id ?? Eoption(g),
                )
              : run(g, task("o:market-bottom", { count: 2, excluded: [] }));
            assert.equal(
              z.decision.options.some((o) => o.id === "skip"),
              !mandatory,
            );
            return z;
          },
          (z, b, r, p) =>
            assert.equal(count(r, "market-remove-at"), mandatory ? 1 : 0),
          (d, ids) => (mandatory ? undefined : "skip"),
        );
      }
      function Eoption(s) {
        return action(s, "expert:dilemma:5:quick").decision.options[0].id;
      }
      const s = init(),
        p = s.players[0];
      p.claims = [0, 1].map(() => ({
        patternId: "military",
        cooldown: 0,
        uses: -1,
      }));
      test(
        "水手→重复宣告",
        s,
        (g) => {
          run(g, task("o:extra-action", { special: true }));
          assert.equal(
            g.decision.options.filter((o) => o.id === "military").length,
            1,
          );
          return choose(g, "military");
        },
        (z, b, r, p) => {
          assert.equal(count(r, "place-at"), 2);
          assert(p.claims.every((c) => c.cooldown === 1));
        },
      );
    }
    events();
    labs();
    edgeCases();

    for (const old of [false, true]) {
      const s = init(),
        p = s.players[0];
      s.legacyPhoneEffects = old;
      p.selected = "kaltsit";
      p.discard = [];
      s.activeEnterprises = ["bank", "mama", "fan-babel"];
      p.enterprise = { bank: 3, mama: 1, "fan-babel": 1 };
      test(
        "凯尔希可选公司" + (old ? "旧录像" : "新局"),
        s,
        (g) => {
          const x = action(g, "role:tactic");
          assert.deepEqual(
            x.decision.options.map((o) => o.id),
            old ? s.activeEnterprises : ["bank"],
          );
          return x;
        },
        (z, b, r, p) => {
          assert.equal(r.diff.cash, 28);
          assert(p.removed.includes("kaltsit"));
          for (const o of r.other) assert.equal(o.cash, 4);
        },
      );
    }
    {
      const s = init();
      s.round = 7;
      run(s, task("o:entrepreneur-at", { who: "fan-mizuki" }));
      test(
        "水月7B离港",
        s,
        (g) =>
          run(
            end(choose(run(g, task("o:dilemma")), "B")),
            task("fan:entrepreneur-mizuki:round"),
          ),
        (z, b, r, p) => {
          assert.equal(p.city, null);
          assert.equal(count(r, "place-at"), 3);
        },
      );
    }
    for (const role of ["liskarm", "w", "o-hellagur", "o-muelsyse"]) {
      const s = init();
      s.round = 8;
      s.players[0].selected = role;
      test(
        role + "收尾",
        s,
        (g) => run(end(action(g, "role:strategy")), task("cleanup")),
        (z, b, r, p) => {
          assert.equal(z.scheduled.length, 0);
          if (role === "o-muelsyse") {
            assert.equal(r.picks.filter((x) => x[1] === "place").length, 2);
            assert.equal(r.picks.filter((x) => x[1] === "shift-to").length, 2);
          } else assert(count(r, "remove-at") >= 1);
        },
      );
    }

    for (const x of O.ALL_ENTREPRENEURS) {
      const s = init();
      test(
        "企业家:" + x.id,
        s,
        (g) => run(g, task("o:entrepreneur-at", { who: x.id })),
        (z, b, r, p, old) => {
          r.title = x.name;
          r.face =
            "/assets/" +
            (x.face.startsWith("fan/") ? "" : "oripathy/") +
            x.face +
            ".webp";
          assert.equal(p.oripathy.entrepreneur, x.id);
          assert(!z.oripathy.entrepreneurs.includes(x.id));
          assert.equal(p.oripathy.markers, x.id === "pioneer" ? 2 : 0);
          if (x.id === "martin")
            assert.equal(new Set(p.oripathy.blueprint).size, 9);
          assert.deepEqual(
            p.hand.slice(old.hand.length),
            x.id === "fan-caster-agent"
              ? ["fan-hat-1", "fan-hat-2", "fan-hat-3"]
              : [],
          );
        },
      );
    }
    for (const n of [0, 3, 6])
      for (const i of [1, 2, 3]) {
        const s = init(),
          p = s.players[0],
          hat = "fan-hat-" + i;
        s.phase = "cleanup";
        p.oripathy.entrepreneur = "fan-caster-agent";
        p.oripathy.markers = n;
        p.oripathy.dilemmas = [1, 3, 5, 7].map((round) => ({
          round,
          side: "A",
          marker: round <= 3,
          used: false,
        }));
        p.hand.push("fan-hat-1");
        s.players[1].discard.push("fan-hat-2");
        p.discard.push("fan-hat-3");
        test(
          "邦德:" + i + ":" + n,
          s,
          (g) => {
            run(g, task("o:entrepreneur-cleanup"));
            if (n === 3)
              g = play(g, { type: "choose-many", optionIds: ["ore", "ore"] });
            if (n === 6) g = choose(g, "convert");
            assert(g.decision.options.some((o) => o.id === hat));
            return choose(g, hat);
          },
          (z, b, r, p) => {
            assert.equal(p.oripathy.markers, (n ? 1 : 0) + 2);
            assert.equal(p.removed.filter((v) => v === hat).length, 1);
            assert(
              !z.players.some(
                (q) =>
                  q.hand.includes(hat) ||
                  q.discard.includes(hat) ||
                  q.selected === hat,
              ),
            );
            if (i === 1) {
              assert.equal(r.diff.cash, 10);
              assert.equal(r.diff.rock, 3);
            }
            if (i === 2) {
              assert.equal(count(r, "place-at"), 1);
              assert.equal(count(r, "remove-at"), 1);
            }
            if (i === 3) {
              assert.equal(p.enterprise.bank, 3);
              assert.equal(r.diff.cash, -5);
              assert.equal(r.diff.score, 1);
            }
          },
          (d, ids) => {
            if (d.kind === "fan-intel") return "2";
            if (d.kind === "fan-cleanup") {
              assert(!ids.some((v) => v.startsWith("fan-hat-")));
              return "skip";
            }
            if (ids.includes("done")) return "done";
            if (ids.includes("finish")) return "finish";
            if (ids.includes("end")) return "end";
          },
        );
      }
    roleCases();
    facilities();
    patterns();
    dilemmas();
    companies();

    // Independent minimum outcomes for each side. In the fixed room, the first
    // trigger is Bank 1 (+8) and all flexible resource choices are rock.
    const roles = {
      liskarm: ["place-at=2 ~remove", "C-3 replace remove-at place-at"],
      elysium: ["R4", "O-3 relocate"],
      texas: ["C12 market-remove-at", "C-3 remove-at shift-at=2"],
      cannott: ["C195R-12O-12I-12P-5", "C24R-12S1 forced-sale"],
      tinman: ["C-27P2S1", "C10 recall-reward=2"],
      mountain: ["public-road-at S2", "C6 upgrade-at trigger"],
      mlynar: ["C8 upgrade-at trigger", "R1I1O1 upgrade-at"],
      w: ["place-at=3 ~remove", "C-4 remove-at=2 place-at=2 !"],
      kaltsit: ["S1 upgrade-at", "C8 trigger-all-company !"],
      closure: ["R1O1I1C8 trigger", "@ market-remove-at=2"],
      dorothy: ["remove-at=2 place-at=3", "@4"],
      silverash: ["C48R-12S1", "remove-at=4 place-at=2 !"],
      mudrock: ["construct pay-plain", "@"],
      passenger: ["R4S1 forced-take", "@5"],
      eunectes: ["relocate", "I3 market-remove-at=2"],
      "o-amiya": ["operative-draw", "@"],
      "o-silence": ["special", "S1 o:lock"],
      "o-ceobe": [
        "O-1 o:extra-action place-at",
        "o:ceobe-roll o:extra-action o:ceobe-give-at",
      ],
      "o-swire": ["C8O3 o:low-trigger=2", "@ o:swire-install"],
      "o-hellagur": [
        "place-at=3 ~remove",
        "o:hellagur-discard-at o:hellagur-cover-at",
      ],
      "o-gavial": ["relocate", "@ o:gavial-set"],
      "o-lin": ["C30R-10", "@2"],
      "o-jessica": ["C8 o:borrowed-company", "S-2 @ construct"],
      "o-muelsyse": [
        "place-at shift-at ~o:muelsyse-cleanup",
        "@ o:flow-receive-at=3",
      ],
      "o-flow-a": ["shift-at=2", "place-at !"],
      "o-flow-b": ["market-remove-at=2", "C8 !"],
      "o-flow-c": ["R2", "upgrade-at !"],
      "fan-heidi": ["C8 trigger ~upgrade", "upgrade-at=3 !"],
      "fan-hoolheyak": [
        "trigger=2 C0",
        "P2 remove-at=2 shift-at=2 upgrade-at=2",
      ],
      "fan-fiammetta": ["place-at recover-at upgrade-at", "@"],
      "fan-amiya-caster": ["C18 trigger", "C-10 @ upgrade-at"],
      "fan-vigil": ["I3 place-at", "@3"],
      "fan-archetto": ["roll=2 C15", "@"],
      "fan-executor-alter": ["R1O1 remove-at=2", "@"],
      "fan-proviso": ["S1 place-at=5", "@"],
      "fan-warmie": ["C18 recover-at=2", "@"],
      "fan-amiya-medic": [
        "R2I2O2 exchange-at=2",
        "pay-basic=6 fan-use-role=2 !",
      ],
      "fan-theresa": ["remove-at construct", "@"],
      "fan-hat-1": ["C10", "R3"],
      "fan-hat-2": ["place-at", "remove-at"],
      "fan-hat-3": ["upgrade-at", "C-5S1"],
      "fan-babel-ines": ["C8R3 trigger", "@"],
      "fan-babel-ascalon": ["place-at=2 shift-at", "@3"],
      "fan-babel-ghost": ["place-at remove-at=2 R2O2", "@ recover"],
      "fan-babel-hoederer": ["C10S1", "C-10 @4"],
      "fan-babel-logos": ["copy sell", "~fan:company-babel:sweep !"],
      "fan-babel-amiya": ["R4 place-at=5 upgrade-at=5", "construct=2 !"],
      "fan-babel-theresa": [
        "shift-at extra-main ~remove",
        "shuffle-facilities !",
      ],
      "fan-babel-wisadel": ["place-at=3", "remove-at !"],
    };
    const facilitiesSpec = {
      "o-settlement": "none",
      administration: "none",
      energy: "copy-entry R7",
      federal: "override-first",
      camp: "construct pay-plain",
      logistics: "S-1 construct-extension",
      urban: "C4",
      trade: "C195I-12R-12O-12P-5",
      industrial: "none",
      power: "relocate place-at=2",
      excavator: "R5",
      mercenary: "replace place-at",
      escort: "place-at=2",
      garage: "remove-at shift-at",
      core: "none",
      "fan-black-market": "C-60R20",
      "fan-city-cannon": "remove-at=2",
      "fan-command-annex": "none",
      "fan-artificial-beach": "none",
      "fan-trade-street": "C-60R48I-12O-12",
      "fan-future-0": "build construct",
      "fan-future-1": "place-at=2 ~shift",
      "fan-future-2": "C8 ~upgrade",
      "o-urban-red": "place-at",
      "o-urban-yellow": "P1",
      "o-urban-blue": "C12",
    };
    for (const [prefix, spec] of Object.entries({
      "o-rhodes": "operative-draw",
      office: "trigger C8",
      "fan-office-tower": "upgrade-at",
      extension: "none",
      refinery: "O6",
      quarry: "R7",
      smelter: "I4",
    }))
      for (const f of Object.keys(D.FACILITY_BY_ID))
        if (f.startsWith(prefix + "-")) facilitiesSpec[f] = spec;
    const special = {
      "o-offices": "upgrade-at trigger C8",
      "fan-large-platform": "C-16O1 extra-main",
      "fan-small-platform": "S-1O1",
      "fan-city-expansion": "construct shuffle-facilities S-1",
      "fan-investment-zoning": "C-6 upgrade-at extra-main",
      "fan-pioneer-insurance": "C-13S1 extra-main",
      military: "place-at",
      mobilize: "replace place-at",
      composite: "O-1I-3 relocate place-at=2",
      "city-expansion": "construct shuffle-facilities S-1",
      outpost: "place-at shift-at",
      commercial: "C4 extra-main",
      "enterprise-park": "upgrade-at",
      "industrial-core": "C-6 extra-main=2",
      efficient: "O-3 relocate=2",
      "command-center": "extra-main",
      security: "R-4I-2 replace=2",
    };
    const companySpec = {
      "fan-babel": [
        "passive",
        "upgrade-at",
        "C30P-1",
        "company-draw",
        "company-draw",
      ],
      rhodes: [
        "upgrade-at",
        "place-at C3",
        "operative-draw",
        "C10 rhodes-recall-at",
        "operative-draw",
      ],
      rhodesX: [
        "upgrade-at",
        "place-at C3",
        "C10 rhodes-recall-at",
        "operative-draw",
        "S2",
      ],
      heide: ["R4", "R-2C15", "S1", "refresh-market construct", "S2"],
      rhine: ["switch-lab", "R3", "I2", "construct", "construct"],
      bank: ["C8", "passive", "C20", "S1 opponent-loss", "S3"],
      raythean: [
        "O3",
        "S1",
        "pay construct",
        "S1",
        "construct shuffle-facilities",
      ],
      mama: ["passive", "C20S-1", "S1", "C-25S3", "S3"],
      blacksteel: ["place-at", "shift-at=2", "S1", "place-at=2", "S1"],
      rim: ["R1I1O1", "C-4 replace", "S1", "S-1 harvest", "S2"],
      stonehoove: [
        "remove-at o:security-place-at",
        "o:security-place-at=2 o:security-upgrade",
        "S1",
        "replace o:security-shift",
        "P1 o:security-contract",
      ],
      maylander: ["C4R2", "explore remove-at", "I-4S2", "o:award-at", "S2"],
    };
    const effects = {};
    for (const [k, v] of Object.entries(roles))
      for (let i = 0; i < 2; i++)
        effects[k + ":" + ["strategy", "tactic"][i]] = v[i];
    Object.assign(effects, facilitiesSpec);
    for (const [id, v] of Object.entries(special)) effects["技能:" + id] = v;
    for (const [name, arr] of Object.entries(companySpec))
      for (const [i, word] of arr.entries()) {
        let key =
          name.replace("X", "") +
          ":" +
          (i + 1) +
          ":" +
          Number(
            ["rhodesX", "fan-babel", "stonehoove", "maylander"].includes(name),
          );
        let active = {
          "fan-babel": "23",
          rhodes: "124",
          rhodesX: "123",
          heide: "124",
          rhine: "1",
          bank: "134",
          raythean: "135",
          mama: "234",
          blacksteel: "124",
          rim: "124",
          stonehoove: "124",
          maylander: "123",
        }[name].includes(i + 1);
        effects[(active ? "特效:" : "升级:") + key] = word;
        if (active) effects["升级:" + key] = "passive";
      }
    // Immediate dilemma outcomes in this fixture, before the round-start queue.
    for (const [who, sides] of Object.entries({
      thiago: { "1A": "I1O1R1", "1B": "C42S-1", "5A": "S-1", "5B": "S-1" },
      agnes: {
        "1A": "M2",
        "1B": "M2",
        "3A": "operative-draw",
        "3B": "C-8 M4 upgrade-at operative-draw",
        "5A": "M2",
        "7A": "S1",
        "7B": "P4",
      },
      paul: {
        "3A": "o:normal-place",
        "3B": "o:normal-place",
        "5A": "C15P1S-2",
        "5B": "C15P1S-1 operative-draw",
      },
      martin: {
        "3A": "o:core-at",
        "3B": "o:core-at construct-extension S-1",
        "5A": "C10 place-at",
        "5B": "C10",
      },
      pioneer: {
        "1A": "P1",
        "1B": "place-at=1",
        "3A": "P1 upgrade-at",
        "3B": "C18 upgrade-at",
        "5A": "operative-draw P2S-1 remove-at",
        "5B": "operative-draw S-1 place-at=2",
        "7A": "P1",
        "7B": "place-at=2",
      },
      "fan-caster-agent": { "1A": "M3 intel", "1B": "M3 intel" },
      "fan-emma": {
        "1A": "R5I1O1 trigger",
        "1B": "upgrade-at",
        "3A": "R8 partner",
        "3B": "I6 partner",
        "7A": "upgrade-at partner",
      },
      "fan-mizuki": {
        "3B": "S-1 construct",
        "5A": "upgrade-at",
        "5B": "construct",
      },
      "fan-ivan": {
        "1A": "S1 operative-draw cover",
        "1B": "S1 operative-draw install",
        "3A": "S-1",
        "3B": "S-1",
        "5A": "operative-draw",
        "5B": "operative-draw",
        "7B": "show",
      },
    }))
      for (const [side, e] of Object.entries(sides))
        effects[who + ":" + side] = e;
    function proof() {
      const all = new Map(records.map((r) => [r.key, r]));
      for (const [key, word] of Object.entries(effects)) {
        const row = all.get(key);
        try {
          assert(row, "没有触发");
          if (row.error) continue;
          row.expected = word;
          for (let token of word.split(" ")) {
            if (/^[COIRPS]-?\d/.test(token)) {
              for (const [k, n] of Object.entries(amount(token)))
                assert.equal(row.diff[k] || 0, n, token);
            } else if (/^M\d/.test(token))
              assert.equal(row.after[0].expert.markers, +token.slice(1));
            else if (token === "!")
              assert(
                row.after[0].removed.includes(key.split(":")[0]),
                "未离场",
              );
            else if (token[0] === "@") {
              const e = row.after[0].persistent.find(
                (v) => v.roleId === key.split(":")[0],
              );
              assert(e, "未留场");
              if (token.length > 1) assert.equal(e.markers, +token.slice(1));
            } else if (token[0] === "~")
              assert(row.effects.includes(token.slice(1)), "收尾 " + token);
            else if (token === "passive") {
              assert.deepEqual(row.diff, {});
              assert(!row.picks.length);
            } else if (token === "none") {
              assert.deepEqual(row.diff, {});
              assert.equal(row.trace.length, 0);
            } else {
              const [k, n] = token.split("=");
              if (n) assert.equal(count(row, k), +n, token);
              else assert(count(row, k), token);
            }
          }
        } catch (e) {
          if (row) row.error = e.message;
          errors.push([key, e.message.slice(0, 125)]);
        }
      }
      assert.equal(Object.keys(roles).length, D.ROLES.length);
      assert.equal(
        Object.keys(facilitiesSpec).length,
        Object.keys(D.FACILITY_BY_ID).length,
      );
    }
    for (const mode of ["无图纸", "异色", "彩色", "同色", "旧录像"]) {
      const s = init(),
        p = s.players[0];
      run(s, task("o:entrepreneur-at", { who: "martin" }));
      p.oripathy.dilemmas.push({
        round: 5,
        side: "A",
        used: false,
        marker: true,
      });
      p.oripathy.blueprint = mode === "无图纸" ? [] : ["o-urban-yellow@a-0"];
      s.market =
        mode === "彩色"
          ? ["energy@1"]
          : mode === "同色"
            ? ["quarry-yellow@0", "quarry-red@1"]
            : ["quarry-red@1"];
      const old = mode === "旧录像";
      if (old) s.legacyPhonePlacement = true;
      const legal = old || mode === "同色";
      test(
        "马丁5A·" + mode,
        s,
        (g) => {
          assert.equal(
            E.getLegalActions(g, "a").some(
              (a) => a.id === "expert:dilemma:5:quick",
            ),
            legal,
          );
          if (!legal) {
            let denied = false;
            try {
              play(clone(g), { type: "ability", action: "dilemma:5:quick" });
            } catch {
              denied = true;
            }
            assert(denied, "无图纸仍允许提交");
            return run(g, task("o:ability", { action: "dilemma:5:quick" }));
          }
          const x = action(g, "expert:dilemma:5:quick");
          if (old) {
            assert.equal(x.decision.kind, "market-remove");
            return x;
          }
          assert.equal(x.decision.kind, "o:blueprint-stack");
          assert.equal(x.decision.options.length, 1);
          const y = choose(x, x.decision.options[0].id);
          assert.equal(y.decision.kind, "market-remove");
          assert(!y.decision.options.some((o) => o.id === "skip"));
          assert.equal(y.market[0], "o-urban-yellow@a-0");
          return y;
        },
        (z, b, r, p) => {
          assert.equal(p.oripathy.dilemmas[0].used, legal);
          if (!legal) {
            assert.deepEqual(z.market, b.market);
            assert.deepEqual(z.facilityDeck, b.facilityDeck);
            assert.equal(r.picks.length, 0);
          } else assert.equal(count(r, "market-remove-at"), 1);
        },
      );
    }
    for (const mode of [
      "空指令卡",
      "已叠设施",
      "城市已满",
      "普通建设",
      "旧录像",
    ]) {
      const s = init(),
        p = s.players[0],
        normal = mode === "普通建设",
        full = mode === "城市已满",
        old = mode === "旧录像";
      if (old) s.legacyPhonePlacement = true;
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
          facilities:
            mode === "已叠设施"
              ? [
                  {
                    cardId: "refinery-yellow",
                    color: "yellow",
                    inverted: false,
                  },
                ]
              : [],
        },
      };
      s.market = ["quarry-red@0", "energy@2"];
      p.built = {};
      for (let i = 0; i < (full ? 12 : 11); i++)
        p.built[i] = {
          cardId:
            {
              1: "refinery-blue",
              3: "quarry-yellow",
              4: "quarry-yellow",
              5: "quarry-red",
            }[i] || "quarry-yellow",
          used: ![1, 3, 4, 5].includes(i),
        };
      test(
        "水月3B·" + mode,
        s,
        (g) => {
          run(
            g,
            normal
              ? task("build")
              : task("pattern-declare", { pattern: "o-emerging" }),
          );
          if (!normal) {
            assert.equal(g.decision.kind, "pattern");
            g = choose(g, g.decision.options[0].id);
          }
          if (full) {
            assert(!g.decision);
            return g;
          }
          assert.equal(g.decision.kind, "build");
          const opts = g.decision.options.filter((o) => o.id.includes("@"));
          assert(opts.length > 0);
          assert.equal(
            opts.some((o) => o.id.includes(":instruction:")),
            normal || old,
          );
          if (!normal && !old)
            assert(
              opts.every(
                (o) =>
                  o.id.includes(":11:") &&
                  D.FACILITY_BY_ID[o.id.split("@")[0]].color !== "wild",
              ),
            );
          return choose(
            g,
            opts.find(
              (o) =>
                o.id.includes(normal || old ? ":instruction:" : ":11:") &&
                o.id.startsWith("quarry-red"),
            ).id,
          );
        },
        (z, b, r, p, prev) => {
          assert.equal(
            p.instructions[3].facilities.length,
            prev.instructions[3].facilities.length + Number(normal || old),
          );
          if (!normal) assert.equal(p.wallet.score - prev.wallet.score, 4);
          if (full) {
            assert.deepEqual(z.market, b.market);
            assert.deepEqual(r.diff, { score: 4 });
          } else if (!normal && !old)
            assert.equal(p.built[11].cardId, "quarry-red");
        },
      );
    }
    proof();

    writeFileSync(resolve(out, "actual.json"), JSON.stringify(records));
    writeFileSync(
      resolve(out, "trace.txt"),
      records
        .map(
          (r) =>
            r.key +
            " " +
            (r.error ? "ERR " : "") +
            r.trace.map((k) => k.slice(2)).join(",") +
            " " +
            JSON.stringify(r.diff) +
            " " +
            r.effects,
        )
        .join("\n"),
    );
    writeFileSync(
      resolve(out, "failures.json"),
      JSON.stringify(errors, null, 2),
    );
    console.log(records.length, errors.length, errors.slice(0, 7));
    if (errors.length) process.exitCode = 1;
  },
  { includePublic: false },
);
