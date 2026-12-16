import type { FanModule } from "../types.ts";
import type { Player, Step } from "../../types.ts";

const side = (p: Player, n: number) =>
  p.oripathy?.dilemmas.find((d) => d.round === n)?.side;
const text: Record<string, string> = {
  "1A": "深化合作 · 专属企业提升并触发。每升一级专属企业你得三种基础资源各1，对手每升一级普通企业自选1资源。",
  "1B": "互利共赢 · 专属企业提升两级，所有对手从0级开始合作。",
  "3A": "源岩电铲 · 获得8源岩，发放合作标记。每次收尾你和持有标记的对手可各付2源岩放置1影响力。",
  "3B": "异铁制备 · 获得6异铁，发放合作标记。每次收尾你和持有标记的对手可各付3异铁得1至纯源石。",
  "5A": "源石科技 · 每回合一次可付1至纯源石将特殊行动改为快速行动。特殊行动支付1至纯源石，执行普通主要行动并提升一家企业。",
  "5B": "联盟革新 · 专属企业每次被触发，自选3个基础资源。特殊行动触发专属企业。",
  "7A": "珠璧联合 · 提升一家企业并授予对手合作标记。双方共享特效选择，快速行动互相触发。每家满级普通企业得2分。",
  "7B": "产业集群 · 每张唯一设施得1分。特殊行动降低专属企业一级，每张核心指挥塔以外的彩色唯一设施得三种基础资源各1。",
};
const partners = (ps: Player[], id: string) =>
  ps.filter((v) => v.id !== id && v.partnership);
export const emma: FanModule = {
  id: "entrepreneur-emma",
  expert: {
    id: "fan-emma",
    name: "艾玛·霍普金斯",
    face: "fan/330",
    dilemmas: ["fan/329/508", "fan/328/507", "fan/327/506", "fan/326/505"],
    portraits: {
      avatar: "/assets/fan/entrepreneur-emma-avatar.webp",
      bust: "/assets/fan/entrepreneur-emma-bust.webp",
    },
    describe: (n, b) => text[n + b],
    marked: (n) => n === 5 || n === 7,
    tableState: (p) => (p.partnership ? { partnership: true } : {}),
    visibleState: (p) => ({ exclusiveCompany: p.exclusiveCompany }),
    presentation: {
      tableMarkers: (p) =>
        p.partnership
          ? [
              {
                label: "企业合作",
                value: "",
                image: "/assets/fan/321.webp",
                note: "持有艾玛的企业合作标记，可参与收尾收益；珠璧联合生效后共享企业特效。",
              },
            ]
          : [],
    },
    endRound(p) {
      delete p.convertedSpecial;
    },
    convertSpecial: (p) =>
      side(p, 5) === "A" && !p.convertedSpecial
        ? {
            label: "源石科技 · 支付1至纯源石将特殊行动改为快速行动",
            required: 1,
          }
        : undefined,
    sharedLevel(s, owner, p, c) {
      if (side(owner, 7) !== "A") return 0;
      if (p === owner)
        return Math.max(
          0,
          ...partners(s.players, p.id).map((v) => v.enterprise[c] ?? 0),
        );
      return p.partnership && c === owner.exclusiveCompany
        ? owner.enterprise[c]
        : 0;
    },
    score(p, s, api) {
      const result: Record<string, number> = {};
      if (side(p, 7) === "A")
        result["珠璧联合"] =
          2 *
          Object.entries(p.enterprise).filter(
            ([c, l]) => c !== p.exclusiveCompany && l === 5,
          ).length;
      if (side(p, 7) === "B")
        result["产业集群"] = Object.values(p.built).filter(
          (b) => api.facility(b.cardId).unique,
        ).length;
      return result;
    },
    actions(p, add, s) {
      const c = p.exclusiveCompany;
      if (!c) return;
      for (const d of p.oripathy!.dilemmas) {
        if (!d.marker || d.used) continue;
        if (d.round === 5) {
          if (d.side === "A" && p.wallet.prime > 0)
            add(
              "dilemma:5:main",
              "源石科技 · 支付1至纯源石，执行主要行动并提升企业",
              true,
            );
          if (d.side === "B" && p.enterprise[c] > 0)
            add("dilemma:5:main", "联盟革新 · 触发专属企业", true);
        }
        if (d.round === 7) {
          if (d.side === "A" && partners(s.players, p.id).length)
            add("dilemma:7:quick", "珠璧联合 · 双方各触发一个特效");
          if (d.side === "B" && p.enterprise[c] > 0)
            add(
              "dilemma:7:main",
              "产业集群 · 专属企业降一级，按彩色唯一设施获得资源",
              true,
            );
        }
      }
    },
  },
  steps: {
    companies({ state: s, api, id, step }) {
      api.decide(
        s,
        id,
        "艾玛 · 从未入场的企业中选择专属合作企业",
        api.companies
          .filter((c) => !s.activeEnterprises.includes(c))
          .map((c) =>
            api.option(
              c,
              api.enterpriseName(c),
              [step("select", { c })],
              undefined,
              api.enterpriseImage(s, c),
            ),
          ),
        "fan-exclusive",
      );
    },
    select({ state: s, player: p, data: { c }, api, id }) {
      p.exclusiveCompany = c;
      p.enterprise[c] = 0;
      s.activeEnterprises.push(c);
      s.enterpriseDeck = s.enterpriseDeck.filter((v) => v !== c);
      if (c === "rhine")
        api.prepend(s, [api.task("switch-lab", id, { initial: true })]);
      api.log(s, id, "专属合作企业 · " + api.enterpriseName(c));
    },
    dilemma({ state: s, player: p, id, data: { round, side: b }, api, step }) {
      const company = p.exclusiveCompany!,
        a = b === "A",
        steps: Step[] = [];
      if (round === 1) {
        steps.push(api.task("upgrade-at", id, { company, count: a ? 1 : 2 }));
        if (a) steps.push(api.task("trigger", id, { company }));
        else for (const v of s.players) v.enterprise[company] ??= 0;
      }
      if (round === 3)
        steps.push(api.gain(id, a ? { rock: 8 } : { iron: 6 }), step("grant"));
      if (round === 7 && a)
        steps.push(api.task("upgrade", id), step("grant", { other: true }));
      api.prepend(s, steps);
    },
    grant({ state: s, id, data, api, step }) {
      api.decide(
        s,
        id,
        "艾玛 · 发放企业合作标记",
        s.players
          .filter((v) => !v.partnership && (!data.other || v.id !== id))
          .map((v) =>
            api.option(v.id, v.name, [step("partner", { target: v.id })]),
          ),
        "fan-partner",
      );
    },
    partner({ state: s, api, data }) {
      const v = api.player(s, data.target);
      v.partnership = true;
      api.log(s, v.id, "获得企业合作标记");
    },
    upgraded({
      state: s,
      id,
      api,
      player: p,
      data: { actor, company, count },
    }) {
      if (side(p, 1) !== "A") return;
      if (actor === id && company === p.exclusiveCompany)
        api.prepend(s, [
          api.gain(id, { rock: count, ore: count, iron: count }),
        ]);
      if (actor !== id && company !== p.exclusiveCompany)
        api.prepend(s, [api.task("allocate", actor, { count })]);
    },
    triggered({ state: s, id, api, player: p, data }) {
      if (side(p, 5) === "B" && data.company === p.exclusiveCompany)
        api.prepend(s, [api.task("allocate", id, { count: 3 })]);
    },
    cleanup({ state: s, id, player: p, api, step }) {
      if (side(p, 3))
        api.prepend(
          s,
          [p, ...partners(s.players, id)].map((v) =>
            step("offer", { actor: v.id }),
          ),
        );
    },
    offer({ state: s, player: p, api, data: { actor } }) {
      const a = side(p, 3) === "A",
        cost = a ? { rock: 2 } : { iron: 3 };
      if (
        !api.canPay(api.player(s, actor), cost) ||
        (a && !api.emptySlots(s, actor).length)
      )
        return;
      api.decide(
        s,
        actor,
        a
          ? "源岩电铲 · 支付2源岩放置1影响力"
          : "异铁制备 · 支付3异铁获得1至纯源石",
        [
          api.option("accept", "支付并发动", [
            api.pay(actor, cost),
            a ? api.task("place", actor) : api.gain(actor, { prime: 1 }),
          ]),
          api.option("skip", "跳过", []),
        ],
        "fan-partner-offer",
      );
    },
    convert({ player: p, api, state: s, id }) {
      p.convertedSpecial = true;
      api.prepend(s, [api.pay(id, { prime: 1 })]);
    },
    ability({ state: s, id, player: p, data, api }) {
      const n = Number(data.action.split(":")[1]),
        d = p.oripathy!.dilemmas.find((v) => v.round === n)!,
        company = p.exclusiveCompany!;
      if (!d.marker || d.used) throw Error("抉择不可用");
      d.used = true;
      if (n === 5)
        api.prepend(
          s,
          d.side === "A"
            ? [
                api.pay(id, { prime: 1 }),
                api.task("o:extra-action", id),
                api.task("upgrade", id),
              ]
            : [api.task("trigger", id, { company })],
        );
      else if (d.side === "A")
        api.decide(
          s,
          id,
          "珠璧联合 · 选择合作对手",
          partners(s.players, id).map((v) =>
            api.option(v.id, v.name, [
              api.task("trigger", id, {
                borrowFrom: v.id,
                source: "珠璧联合 · " + v.name,
              }),
              api.task("trigger", v.id, {
                borrowFrom: id,
                company,
                source: "珠璧联合 · 专属企业",
              }),
            ]),
          ),
          "fan-share",
        );
      else {
        p.enterprise[company]--;
        const count = Object.values(p.built).filter((b) => {
          const card = api.facility(b.cardId);
          return card.id !== "core" && card.unique && card.color === "wild";
        }).length;
        api.log(
          s,
          id,
          api.enterpriseName(company) +
            " 合作等级降低至 " +
            p.enterprise[company],
        );
        if (count)
          api.prepend(s, [
            api.gain(id, { rock: count, ore: count, iron: count }),
          ]);
      }
    },
  },
};
