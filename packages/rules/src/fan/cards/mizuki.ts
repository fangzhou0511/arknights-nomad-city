import type { FanModule, FanContext, FanApi } from "../types.ts";
import type {
  Player,
  GameState,
  Instruction,
  Resource,
  Option,
  Step,
} from "../../types.ts";
const side = (p: Player, n: number) =>
  p.oripathy?.dilemmas.find((d) => d.round === n)?.side;
const card = (p: Player, n: number) => p.instructions![n];
const names: Record<Resource, string> = {
  rock: "源岩",
  ore: "源石",
  iron: "异铁",
  prime: "至纯源石",
  cash: "金券",
  score: "分",
};
const descriptions: Record<number, string[]> = {
  1: [
    "犹疑 · 同种资源采集满 3 个留指示物，收尾可取回一个。快速行动付回合数两倍金券采集一个区块",
    "深蓝之籽 · 收存被移除的标记，收尾用两个放置或三个替换、改公路",
  ],
  3: [
    "观望 · 一次性计谋用后禁用该面并留标记。可盖放手牌，快速行动发动一面",
    "深蓝之心 · 失去 1 分并建设。指令卡可放设施，每回合每色限倒置一张得 1 分，可跨回合移出倒置设施触发入场",
  ],
  5: [
    "决心 · 提升两级，选择五级企业进食。收尾帮助对手并触发企业特效",
    "深蓝之树 · 建设并可宣告，选择已宣告样式进食，保留原有标记和效果",
  ],
  7: [
    "人之光辉 · 每三个标记得 4 分。快速行动放一个标记，冻结分数并将得分转成标记",
    "如星空般湛蓝 · 城市离图并放置三次。移除同区两个己方影响力后停靠，再移动或移除两次",
  ],
};
function fed(d: Instruction) {
  return !!(
    d.owners.length ||
    d.roles.length ||
    d.facilities.length ||
    d.resources.length ||
    d.pattern ||
    d.company ||
    d.city
  );
}
function regions(s: GameState, p: Player) {
  const groups = new Map<string, string[]>();
  for (const site of [...s.board.nodes, ...s.board.roads]) {
    const slots = groups.get(site.region) ?? [];
    s.sites[site.id].slots.forEach((owner, i) => {
      if (owner === p.id) slots.push(site.id + ":" + i);
    });
    groups.set(site.region, slots);
  }
  return groups;
}
const docking = (s: GameState, p: Player, canDock: FanApi["canDock"]) =>
  [...regions(s, p)].filter(
    ([area, slots]) =>
      slots.length >= 2 &&
      s.board.nodes.some((n) => n.region === area && canDock(s, p.id, n.id)),
  );
const price = (inverted: boolean) => ({
  rock: 1,
  ore: 1,
  iron: inverted ? 2 : 1,
});
const colors = { yellow: "黄", blue: "蓝", red: "红", wild: "彩" };
// The first operation spends a colour for both laps of this round. The second
// operation is attached to that individual card, even across rounds.
function targets(p: Player, canPay: FanApi["canPay"]) {
  const d = card(p, 3);
  return d.facilities.flatMap((f, i) =>
    (f.inverted || !d.spent.includes(f.color)) && canPay(p, price(f.inverted))
      ? [i]
      : [],
  );
}
function collect(ctx: FanContext) {
  const { state, id, api, player } = ctx;
  const area = new Set(
    state.board.nodes
      .filter(
        (n) =>
          state.sites[n.id].resource &&
          (n.id === player.city || state.sites[n.id].slots.includes(id)),
      )
      .map((n) => n.region),
  );
  api.decide(
    state,
    id,
    "犹疑 · 选择一个区块，按正常路费采集",
    [...area].map((region) =>
      api.option(region, region + " 区", [
        api.pay(id, { cash: state.round * 2 }),
        api.task("harvest", id, { region }),
      ]),
    ),
    "fan-region",
  );
}
function spendOwners(ctx: FanContext) {
  const { state, id, api, player, step, data } = ctx;
  const d = card(player, 1);
  const selected: string[] = data.selected ?? [];
  const pool = [...d.owners];
  for (const owner of selected) pool.splice(pool.indexOf(owner), 1);
  if (selected.length === data.count) {
    d.owners = pool;
    api.prepend(state, [step(data.effect)]);
    return;
  }
  api.decide(
    state,
    id,
    "深蓝之籽 · 选择归还的标记，剩 " + (data.count - selected.length) + " 个",
    [...new Set(pool)].map((owner) =>
      api.option(
        owner,
        api.player(state, owner).name +
          " · " +
          pool.filter((v) => v === owner).length +
          " 个",
        [step("return", { ...data, selected: [...selected, owner] })],
      ),
    ),
    "fan-return",
  );
}
function addClaim(p: Player, pattern: string, level: number) {
  const current = p.claims.filter((c) => c.patternId === pattern);
  p.claims.push({
    patternId: pattern,
    cells: [],
    cooldown: current.some((c) => c.cooldown) ? 1 : 0,
    uses: level === 2 ? (current.length ? 0 : 2) : -1,
  });
}
function adjust(ctx: FanContext) {
  const { state, id, api, player, step, data } = ctx;
  const pattern = card(player, 5).pattern!;
  const options: Option[] = [];
  if (api.stock(state, id) > 0)
    options.push(
      api.option("add", "放置自己的标记", [
        step("change", { add: true, count: data.count }),
      ]),
    );
  for (const v of state.players)
    if (v.claims.some((c) => c.patternId === pattern))
      options.push(
        api.option("remove:" + v.id, "移除" + v.name + "的标记", [
          step("change", { owner: v.id, count: data.count }),
        ]),
      );
  if (options.length)
    api.decide(
      state,
      id,
      "深蓝之树 · " + api.pattern(pattern).name + " · 剩 " + data.count + " 次",
      [...options, api.option("skip", "停止", [])],
      "fan-adjust",
    );
}
function cleanup(ctx: FanContext) {
  const { state, id, api, player, step, data } = ctx;
  const one = card(player, 1);
  const company = player.instructions?.[5]?.company;
  const options: Option[] = [];
  if (one && !data.taken)
    for (const r of new Set(one.resources)) {
      options.push(
        api.option(r, "犹疑 · 取回 1 " + names[r], [
          step("take", { resource: r }),
          step("cleanup", { ...data, taken: true }),
        ]),
      );
    }
  if (one?.owners.length >= 2) {
    for (const [effect, count, text] of [
      ["place", 2, "放置"],
      ["replace", 3, "替换"],
      ["road", 3, "建公路"],
    ] as const) {
      if (count > one.owners.length) continue;
      if (
        effect === "road" &&
        !state.board.roads.some((r) => !state.sites[r.id].publicRoad)
      )
        continue;
      if (effect === "replace" && !api.occupied(state, "any", id).length)
        continue;
      options.push(
        api.option(effect, "深蓝之籽 · 归还 " + count + " 个标记，" + text, [
          step("return", { count, effect }),
          step("cleanup", { ...data }),
        ]),
      );
    }
  }
  if (company) {
    if (!data.helped)
      options.push(
        api.option("help", "决心 · 帮助一位对手", [
          step("help"),
          step("cleanup", { ...data, helped: true }),
        ]),
      );
    if (!data.triggered)
      options.push(
        api.option("trigger", "决心 · 触发" + api.enterpriseName(company), [
          api.task("trigger", id, { company }),
          step("cleanup", { ...data, triggered: true }),
        ]),
      );
  }
  if (options.length) {
    if (!company || (data.helped && data.triggered))
      options.push(api.option("done", "完成收尾", []));
    api.decide(
      state,
      id,
      "水月 · 选择指令卡收尾效果",
      options,
      "fan-feed-cleanup",
    );
  }
}
export const mizuki: FanModule = {
  id: "entrepreneur-mizuki",
  expert: {
    id: "fan-mizuki",
    presentation: {
      patternNote(p, id) {
        if (p.instructions?.[5]?.pattern !== id) return;
        return {
          label: "进食样式",
          source: "水月 · 深蓝之树",
          lines: [
            "水月选中的样式，直接宣告时照常得分。",
            "对手宣告其他同级样式时，可在此放 1 个标记，额外宣告本样式。效果照常触发，改得 8 金券，不得分。",
            "水月宣告后，可在此增减最多 2 个标记。",
          ],
        };
      },
      buildSite: {
        name: "指令卡",
        label: "深蓝之心 · 建在指令卡上",
        hint: "正常得分和入场，不参与城市样式",
      },
      dossier: {
        title: "指令卡",
        slot(p, round, currentRound) {
          const stock = p.instructions?.[round];
          if (!stock) return;
          const active = fed(stock);
          const frozen = round === 7 && p.freezeRound === currentRound;
          return {
            stock,
            active,
            status:
              (active ? "进食" : "未进食") + (frozen ? " · 分数冻结" : ""),
            note: stock.city ? "移动城市离图" : undefined,
            disabledTactics: round === 3 ? p.disabledTactics : undefined,
          };
        },
      },
    },
    portraits: {
      avatar: "/assets/fan/entrepreneur-mizuki-avatar.webp",
      bust: "/assets/fan/entrepreneur-mizuki-bust.webp",
    },
    name: "水月",
    face: "fan/504",
    dilemmas: ["fan/503/540", "fan/502/539", "fan/501/538", "fan/500/537"],
    describe: (round, s) => descriptions[round][s === "A" ? 0 : 1],
    marked: (round, s) =>
      round === 7 || ((round === 1 || round === 3) && s === "A"),
    endRound(p) {
      delete p.freezeRound;
    },
    visibleState(p, viewer) {
      if (!p.instructions) return {};
      return {
        instructions: Object.fromEntries(
          Object.entries(p.instructions).map(([key, c]) => [
            key,
            {
              ...c,
              roles: p.id === viewer ? c.roles : c.roles.map(() => "hidden"),
            },
          ]),
        ),
        disabledTactics: p.disabledTactics,
        freezeRound: p.freezeRound,
        harvestTrack: p.harvestTrack,
      };
    },
    storedMarkers: (p, owner) =>
      Object.values(p.instructions ?? {}).reduce(
        (n, c) => n + c.owners.filter((v) => v === owner).length,
        0,
      ),
    storedFacilities: (p) =>
      Object.values(p.instructions ?? {}).flatMap((c) =>
        c.facilities.map((f) => f.cardId),
      ),
    buildingSlot(p) {
      const slot = p.instructions?.[3];
      if (!slot || side(p, 3) !== "B") return;
      return (cardId, color) => {
        slot.facilities.push({ cardId, color, inverted: false });
      };
    },
    keepOnce: (p) => side(p, 3) === "A",
    blocksTactic: (p, role) => p.disabledTactics?.includes(role) ?? false,
    tracksHarvest: (p) => side(p, 1) === "A",
    scoreOverride(p, round) {
      if (p.freezeRound !== round) return;
      return (n, stock) => {
        const amount = Math.max(0, Math.min(stock, n));
        card(p, 7).owners.push(...Array<string>(amount).fill(p.id));
        return n > 0
          ? "分数冻结，" + n + " 分改放 " + amount + " 个标记"
          : "分数冻结，不失分";
      };
    },
    blocksCity(s, p, node) {
      if (!p.instructions?.[7]?.city) return false;
      const area = s.board.nodes.find((n) => n.id === node)?.region;
      const counts = regions(s, p);
      return (
        !!area &&
        counts.get(area)?.length ===
          Math.max(...[...counts.values()].map((a) => a.length))
      );
    },
    score(p) {
      const cards = Object.values(p.instructions ?? {});
      const points = cards.reduce((n, d) => n + (fed(d) ? 1 : -1), 0);
      const result: Record<string, number> = {
        指令卡进食: Math.min(3, points),
      };
      if (side(p, 7) === "A")
        result["人之光辉"] = Math.floor(card(p, 7).owners.length / 3) * 4;
      return result;
    },
    actions(p, add, s, available, canPay, canDock) {
      for (const d of p.oripathy!.dilemmas) {
        const key = "dilemma:" + d.round + ":quick";
        if (d.round === 3 && d.side === "B") {
          if (targets(p, canPay).length)
            add(key, "深蓝之心 · 倒置得分或移出倒置设施触发入场");
          continue;
        }
        if (!d.marker || d.used) continue;
        if (d.round === 1 && p.city && p.wallet.cash >= 2 * s.round)
          add(key, "犹疑 · 支付 " + 2 * s.round + " 金券采集一个区块");
        if (d.round === 3 && card(p, 3).roles.length && !s.roleBlocked)
          add(key, "观望 · 发动一张盖牌的一个技能");
        if (d.round === 7) {
          if (d.side === "A" && available > 0)
            add(key, "人之光辉 · 放置标记并冻结分数");
          if (
            d.side === "B" &&
            card(p, 7).city &&
            docking(s, p, canDock).length
          )
            add(key, "如星空般湛蓝 · 移除两个影响力并重新停靠");
        }
      }
    },
  },
  steps: {
    dilemma({ state, id, player, data, api, step }) {
      (player.instructions ??= {})[data.round] = {
        owners: [],
        roles: [],
        facilities: [],
        resources: [],
        spent: [],
      };
      if (data.round === 3 && data.side === "B")
        api.prepend(state, [api.pay(id, { score: 1 }), api.task("build", id)]);
      if (data.round === 5)
        api.prepend(
          state,
          data.side === "A"
            ? [api.task("upgrade", id, { count: 2 }), step("company")]
            : [api.task("build", id), step("declare"), step("pattern")],
        );
    },
    round({ state, player, api, step }) {
      if (side(player, 3) === "B") card(player, 3).spent = [];
      const last = player.harvestTrack;
      if (side(player, 1) === "A")
        player.harvestTrack = {
          round: state.round,
          placed: [],
          previous: last?.round === state.round - 1 ? last.placed : [],
          totals: {},
        };
      const steps: Step[] = [];
      if (side(player, 3) === "A") steps.push(step("store"));
      if (side(player, 7) === "B" && player.city) steps.push(step("depart"));
      api.prepend(state, steps);
    },
    ability(ctx) {
      const { state, id, api, data, step, player } = ctx;
      const round = Number(data.action.split(":")[1]);
      const d = player.oripathy!.dilemmas.find((v) => v.round === round)!;
      if (round === 3 && d.side === "B") {
        api.prepend(state, [step("facility")]);
        return;
      }
      if (!d.marker || d.used) throw Error("指令卡无法发动");
      d.used = true;
      if (round === 1) collect(ctx);
      if (round === 3) api.prepend(state, [step("use")]);
      if (round === 7 && d.side === "A") {
        if (api.stock(state, id) <= 0) throw Error("标记不足");
        card(player, 7).owners.push(id);
        player.freezeRound = state.round;
      } else if (round === 7) api.prepend(state, [step("dock")]);
    },
    harvested({ player, api, state, id, data }) {
      const track = player.harvestTrack;
      if (!track || side(player, 1) !== "A") return;
      for (const key of Object.keys(data.reward) as Resource[]) {
        const n = (track.totals[key] ?? 0) + data.reward[key];
        track.totals[key] = n;
        if (
          n >= 3 &&
          !track.previous.includes(key) &&
          !track.placed.includes(key)
        ) {
          track.placed.push(key);
          card(player, 1).resources.push(key);
          api.log(state, id, "犹疑 · 放置一个" + names[key] + "指示物");
        }
      }
    },
    removed({ state, id, player, data, step, api }) {
      if (side(player, 1) !== "B") return;
      const owner: string = data.owner;
      if (
        api.stock(state, owner) <= 0 ||
        (owner !== id &&
          card(player, 1).owners.filter((v) => v === owner).length >= 2)
      )
        return;
      api.decide(
        state,
        id,
        data.gang
          ? "深蓝之籽 · 帮派影响力归还" +
              api.player(state, owner).name +
              "，收存其 1 个普通标记？"
          : "深蓝之籽 · 收存" +
              api.player(state, owner).name +
              "被移除的标记？",
        [
          api.option(
            "keep",
            data.gang ? "从其供应堆收存 1 个普通标记" : "放在指令卡上",
            [step("keep", { owner })],
          ),
          api.option("skip", data.gang ? "不收存" : "归还", []),
        ],
        "fan-keep",
      );
    },
    keep({ player, data }) {
      card(player, 1).owners.push(data.owner);
    },
    cleanup,
    take({ player, api, id, state, data }) {
      const list = card(player, 1).resources;
      list.splice(list.indexOf(data.resource), 1);
      api.prepend(state, [api.gain(id, { [data.resource]: 1 })]);
    },
    return: spendOwners,
    place({ state, api, id }) {
      api.prepend(state, [api.task("place", id)]);
    },
    replace({ state, api, id }) {
      api.prepend(state, [api.task("replace", id)]);
    },
    road({ state, api, id }) {
      api.decide(
        state,
        id,
        "深蓝之籽 · 选择航道改公路",
        state.board.roads
          .filter((r) => !state.sites[r.id].publicRoad)
          .map((r) =>
            api.option(
              r.id,
              r.id,
              [
                api.task("public-road-at", id, {
                  road: r.id,
                  noCompensation: true,
                }),
              ],
              r.id,
            ),
          ),
        "public-road",
      );
    },
    store({ state, id, api, step, player }) {
      if (player.discard.length >= player.hand.length) return;
      api.decide(
        state,
        id,
        "观望 · 可将一张手牌秘密盖在指令卡上",
        [
          ...player.hand.map((role) =>
            api.option(
              role,
              api.roleCard(role)!.name,
              [step("store-at", { role })],
              undefined,
              api.roleCard(role)!.image,
            ),
          ),
          api.option("skip", "不盖放", []),
        ],
        "fan-store",
        true,
      );
    },
    "store-at"({ state, id, api, player, data }) {
      player.hand.splice(player.hand.indexOf(data.role), 1);
      card(player, 3).roles.push(data.role);
      api.log(state, id, "观望 · 秘密盖放一张角色牌");
    },
    disable({ state, id, player, api, data }) {
      const role: string = data.role;
      if (!player.disabledTactics?.includes(role)) {
        (player.disabledTactics ??= []).push(role);
        if (api.stock(state, id) > 0) card(player, 3).owners.push(id);
        api.log(
          state,
          id,
          "观望 · " + api.roleCard(role)!.name + "的计谋本局不能再使用",
        );
      }
    },
    use({ state, id, player, api, step }) {
      api.decide(
        state,
        id,
        "观望 · 选择一张盖牌的一个技能",
        card(player, 3).roles.flatMap((role) =>
          (player.disabledTactics?.includes(role)
            ? ["strategy"]
            : ["strategy", "tactic"]
          ).map((side) =>
            api.option(
              role + ":" + side,
              api.roleCard(role)!.name +
                (side === "strategy" ? " · 策略" : " · 计谋"),
              [step("use-at", { role, side })],
              undefined,
              api.roleCard(role)!.image,
            ),
          ),
        ),
        "fan-use",
        true,
      );
    },
    "use-at"({ state, id, player, api, step, data }) {
      const roles = card(player, 3).roles;
      roles.splice(roles.indexOf(data.role), 1);
      player.roleUsedThisTurn = true;
      api.prepend(state, [
        api.task("fan-use-role", id, data),
        step("finish", { role: data.role }),
      ]);
    },
    finish({ player, data }) {
      const r = data.role;
      if (
        !player.hand.includes(r) &&
        !player.discard.includes(r) &&
        !player.persistent.some((e) => e.roleId === r) &&
        !player.removed.includes(r)
      )
        player.discard.push(r);
    },
    facility({ state, id, api, step, player }) {
      const d = card(player, 3);
      api.decide(
        state,
        id,
        "深蓝之心 · 每回合每种颜色限倒置一张，可移出任意倒置设施",
        targets(player, api.canPay).map((i) => {
          const f = d.facilities[i],
            c = api.facility(f.cardId);
          return api.option(
            String(i),
            colors[f.color] +
              " · " +
              c.name +
              (f.inverted
                ? " · 支付 1 源岩、1 源石、2 异铁移出并触发入场"
                : " · 支付 1 源岩、1 源石、1 异铁倒置并得 1 分"),
            [api.pay(id, price(f.inverted)), step("facility-at", { i })],
            undefined,
            c.image,
          );
        }),
        "fan-facility",
      );
    },
    "facility-at"({ state, id, api, player, data }) {
      const d = card(player, 3);
      const f = d.facilities[data.i];
      if (f.inverted) {
        d.facilities.splice(data.i, 1);
        api.prepend(state, api.entrySteps(state, id, f.cardId, "instruction"));
      } else {
        f.inverted = true;
        d.spent.push(f.color);
        api.prepend(state, [api.gain(id, { score: 1 })]);
      }
    },
    company({ state, id, api, step, player }) {
      api.decide(
        state,
        id,
        "决心 · 选择一家五级企业进食",
        state.activeEnterprises
          .filter((c) => player.enterprise[c] === 5)
          .map((company) =>
            api.option(
              company,
              api.enterpriseName(company),
              [step("company-at", { company })],
              undefined,
              api.enterpriseImage(state, company),
            ),
          ),
        "fan-company",
      );
    },
    "company-at"({ player, data }) {
      card(player, 5).company = data.company;
    },
    help({ state, id, api, player }) {
      const company = card(player, 5).company!;
      const others = state.players.filter((v) => v.id !== id);
      const low = others.filter((v) => v.enterprise[company] < 5);
      api.decide(
        state,
        id,
        "决心 · 选择一名对手" +
          (low.length ? "提升" : "触发") +
          api.enterpriseName(company),
        (low.length ? low : others).map((v) =>
          api.option(v.id, v.name, [
            api.task(low.length ? "upgrade-at" : "trigger", v.id, { company }),
          ]),
        ),
        "fan-help",
      );
    },
    declare({ state, id, api, player }) {
      if (api.stock(state, id) <= 0) return;
      const matches = state.patterns.filter((key) =>
        api.canDeclare(player, key),
      );
      if (matches.length)
        api.decide(
          state,
          id,
          "深蓝之树 · 可宣告一个城市样式",
          [
            ...matches.map((pattern) =>
              api.option(
                pattern,
                api.pattern(pattern).name,
                [api.task("pattern-declare", id, { pattern })],
                undefined,
                api.pattern(pattern).image,
              ),
            ),
            api.option("skip", "跳过", []),
          ],
          "fan-declare",
        );
    },
    pattern({ state, id, api, step, player }) {
      api.decide(
        state,
        id,
        "深蓝之树 · 选择一个已宣告的样式进食",
        [...new Set(player.claims.map((c) => c.patternId))].map((pattern) =>
          api.option(
            pattern,
            api.pattern(pattern).name,
            [step("pattern-at", { pattern })],
            undefined,
            api.pattern(pattern).image,
          ),
        ),
        "fan-pattern",
      );
    },
    "pattern-at"({ player, data }) {
      card(player, 5).pattern = data.pattern;
    },
    declared({ state, id, player, data, api, step }) {
      const key = player.instructions?.[5]?.pattern;
      if (!key) return;
      if (data.actor === id) {
        api.prepend(state, [step("adjust", { count: 2 })]);
        return;
      }
      if (
        key === data.pattern ||
        api.pattern(key).level !== api.pattern(data.pattern).level ||
        api.stock(state, data.actor) <= 0
      )
        return;
      api.decide(
        state,
        data.actor,
        "深蓝之树 · 是否额外宣告" + api.pattern(key).name + "？",
        [
          api.option("extra", "放置一个标记，结算宣告效果并获得 8 金券", [
            api.task("pattern-declare-at", data.actor, {
              pattern: key,
              cells: [],
              extraCash: 8,
            }),
          ]),
          api.option("skip", "不宣告", []),
        ],
        "fan-extra",
      );
    },
    adjust,
    change({ state, id, api, step, player, data }) {
      const pattern = card(player, 5).pattern!;
      const next: Step[] = [];
      if (data.add) addClaim(player, pattern, api.pattern(pattern).level);
      else {
        const other = api.player(state, data.owner);
        const i = other.claims.map((c) => c.patternId).lastIndexOf(pattern);
        other.claims.splice(i, 1);
        next.push(step("transfer"));
      }
      if (data.count > 1) next.push(step("adjust", { count: data.count - 1 }));
      api.prepend(state, next);
    },
    transfer({ state, id, api, step, player }) {
      if (api.stock(state, id) <= 0) return;
      const eligible = [1, 3, 7].filter(
        (n) => side(player, n) === (n === 1 ? "B" : "A"),
      );
      if (eligible.length)
        api.decide(
          state,
          id,
          "深蓝之树 · 可将自己的一个标记放到指令卡",
          [
            ...eligible.map((n) =>
              api.option(
                String(n),
                descriptions[n][n === 1 ? 1 : 0].split(" · ")[0],
                [step("transfer-at", { n })],
              ),
            ),
            api.option("skip", "不放置", []),
          ],
          "fan-transfer",
        );
    },
    "transfer-at"({ player, id, data }) {
      card(player, data.n).owners.push(id);
    },
    depart({ state, id, player, api }) {
      player.city = null;
      card(player, 7).city = true;
      api.log(state, id, "城市离开地图，停靠前无法采集、探索和移动城市");
      api.prepend(state, [api.task("place", id, { count: 3 })]);
    },
    dock({ state, id, api, step, player }) {
      const options = docking(state, player, api.canDock);
      api.decide(
        state,
        id,
        "选择停靠区块，移除该区两个自己的影响力",
        options.map(([region, slots]) =>
          api.option(region, region + " 区 · " + slots.length + " 个影响力", [
            step("cost", { region, count: 2 }),
          ]),
        ),
        "fan-dock",
      );
    },
    cost({ state, id, api, step, player, data }) {
      const { region, count } = data;
      const slots = regions(state, player).get(region)!;
      api.decide(
        state,
        id,
        "移除" + region + " 区的己方影响力 · 剩 " + count + " 个",
        slots.map((slot) =>
          api.option(
            slot,
            api.slotText(slot),
            [
              api.task("remove-at", id, { slot }),
              count > 1
                ? step("cost", { region, count: count - 1 })
                : step("destination", { region }),
            ],
            slot.split(":")[0],
          ),
        ),
        "remove",
      );
    },
    destination({ state, id, api, step, data }) {
      api.decide(
        state,
        id,
        "选择重新停靠的资源点",
        state.board.nodes
          .filter(
            (n) => n.region === data.region && api.canDock(state, id, n.id),
          )
          .map((n) =>
            api.option(n.id, n.id, [step("land", { to: n.id })], n.id),
          ),
        "fan-land",
      );
    },
    land({ state, id, player, api, step, data }) {
      delete card(player, 7).city;
      api.prepend(state, [
        api.task("relocate", id, { to: data.to, dock: true }),
        step("after"),
        step("after"),
      ]);
    },
    after({ state, id, api }) {
      const opts: Option[] = [];
      if (api.canMoveInfluence(state, id))
        opts.push(api.option("shift", "移动影响力", [api.task("shift", id)]));
      if (api.occupied(state, "any", id).length)
        opts.push(api.option("remove", "移除影响力", [api.task("remove", id)]));
      api.decide(state, id, "如星空般湛蓝 · 移动或移除一次", opts, "fan-after");
    },
  },
};
