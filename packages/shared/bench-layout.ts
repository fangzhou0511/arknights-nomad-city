/** Draft-only trial settings. Recreate legal fields from the actual seed and never
 * interpret a saved key as a writable path on the game state. */
import {
  ENTERPRISE_NAMES,
  FACILITY_BY_ID,
  RESOURCE_NAMES,
  RESOURCES,
  ROLE_BY_ID,
} from "../rules/src/data.ts";
import { projectView } from "../rules/src/engine.ts";
import { companyLimit, fanModule } from "../rules/src/fan/index.ts";
import { setTrialStatus, statusStacks } from "../rules/src/mods/status.ts";
import { currency } from "../rules/src/mods/economy.ts";
import { goodsOf } from "../rules/src/fan/script.ts";
import {
  holder,
  readVariable,
  storedValue,
  variableHome,
} from "../rules/src/mods/variables.ts";
import type { GameState } from "../rules/src/types.ts";

type Value = string | number;
export type LayoutEdit = { id: string; value: Value };
export type LayoutField = LayoutEdit & {
  group: string;
  label: string;
  seat: number;
  min: number;
  max: number;
  private?: boolean;
  choices?: [string, string][];
  assign: (v: Value) => void;
};
const owner = (hash: string, id: string) =>
  id.startsWith("mod-" + hash + "-") ? "self/" + id.slice(21) : id;
const card = (hash: string, id: string) =>
  id.startsWith("fan-m" + hash + "-") ? "self/" + id.slice(22) : id;
const full = (hash: string, id: string) =>
  id.startsWith("self/") ? "fan-m" + hash + "-" + id.slice(5) : id;
const integer = (v: Value) => Number(v);
const face = (copy: string) => copy.split("@")[0];
const take = (pile: string[], id: string) => {
  const i = pile.indexOf(id);
  if (i >= 0) pile.splice(i, 1);
};
export function layoutFields(g: GameState, ids: string[], hash: string) {
  const fields: LayoutField[] = [];
  const buildings = [
    ...new Set([...g.market, ...g.facilityDeck].map(face)),
  ].filter((id) => !!FACILITY_BY_ID[id] && !FACILITY_BY_ID[id].special);
  const buildOptions: [string, string][] = [
    ["", "空地"],
    ...buildings.map((id): [string, string] => [
      card(hash, id),
      FACILITY_BY_ID[id].name,
    ]),
  ];
  const seatOptions: [string, string][] = [
    ["", "空位"],
    ...g.players.map((p): [string, string] => [p.id, p.name]),
  ];
  const modules = ids.map((id) => fanModule(id)).filter((m) => m !== undefined);
  const key = (seat: number, kind: string, ...ids: string[]) =>
    JSON.stringify([seat, kind, ...ids]);
  for (const [seat, p] of g.players.entries()) {
    const number = (
      group: string,
      label: string,
      id: string,
      value: number,
      min: number,
      max: number,
      set: (v: number) => void,
    ) => {
      fields.push({
        seat,
        group,
        label,
        id,
        value,
        min,
        max,
        assign: (v) => set(integer(v)),
      });
    };
    const choice = (
      group: string,
      label: string,
      id: string,
      value: string,
      choices: [string, string][],
      assign: (v: string) => void,
    ) => {
      fields.push({
        seat,
        group,
        label,
        id,
        value,
        min: 0,
        max: 0,
        choices,
        assign: (v) => assign(String(v)),
      });
    };
    for (const r of RESOURCES)
      number(
        "资源",
        RESOURCE_NAMES[r],
        key(seat, "wallet", r),
        p.wallet[r],
        r === "score" ? -999 : 0,
        9999,
        (v) => {
          p.wallet[r] = v;
        },
      );
    for (const r of goodsOf(g))
      number(
        "资源",
        r.name,
        key(seat, "good", r.id),
        p.goods?.[r.id] ?? 0,
        currency(g, r.id)?.min ?? 0,
        r.max,
        (v) => {
          (p.goods ??= {})[r.id] = v;
        },
      );
    for (const c of g.activeEnterprises)
      number(
        "企业",
        ENTERPRISE_NAMES[c] ?? c,
        key(seat, "company", card(hash, c)),
        p.enterprise[c] ?? 0,
        0,
        companyLimit(c, g.round),
        (v) => {
          p.enterprise[c] = v;
        },
      );
    for (const m of modules)
      for (const d of m.statuses ?? []) {
        if ((d.host ?? "player") !== "player") continue;
        number(
          "变量与状态",
          d.name + " · " + owner(hash, m.id).replace(/^self\//, ""),
          key(seat, "status", owner(hash, m.id), d.name),
          statusStacks(g, m.id, p.id, d.name),
          0,
          d.cap ?? 1,
          (n) => setTrialStatus(g, m.id, p, d, n),
        );
      }
    for (const m of modules)
      for (const [id, z] of Object.entries(m.zones ?? {})) {
        const spec = z.variable;
        if (
          !spec ||
          (spec.type !== "int" && spec.type !== "bool") ||
          holder(g, p, spec) !== p ||
          variableHome(g, m.id, id, spec) !== m.id
        )
          continue;
        const current = readVariable(g, z, p.fanState?.[m.id]?.[id]);
        const label =
          (spec.scope === "table" ? "全桌 · " : "") +
          (z.label || id) +
          " · " +
          owner(hash, m.id).replace(/^self\//, "");
        const field = key(seat, "var", owner(hash, m.id), id);
        const write = (value: unknown) => {
          ((p.fanState ??= {})[m.id] ??= {})[id] = storedValue(g, spec, value);
        };
        if (spec.type === "bool")
          choice(
            "变量与状态",
            label,
            field,
            current ? "on" : "off",
            [
              ["off", "关"],
              ["on", "开"],
            ],
            (v) => write(v === "on"),
          );
        else
          number(
            "变量与状态",
            label,
            field,
            Number(current),
            spec.min,
            spec.max,
            write,
          );
        fields[fields.length - 1].private = z.see === "self";
      }
    // Only move cards that exist in this game. Do not duplicate hidden, covered or persistent cards.
    const roles = [...new Set([...p.hand, ...p.discard, ...g.operativeDeck])];
    for (const role of roles) {
      const initial = p.hand.includes(role)
        ? "hand"
        : p.discard.includes(role)
          ? "discard"
          : "deck";
      const opts: [string, string][] = [
        ["hand", "手牌"],
        ["discard", "弃牌"],
      ];
      if (initial === "deck") opts.unshift(["deck", "干员牌堆"]);
      choice(
        "手牌",
        ROLE_BY_ID[role]?.name ?? role,
        key(seat, "role", card(hash, role)),
        initial,
        opts,
        (v) => {
          if (initial === "deck" && !g.operativeDeck.includes(role))
            throw Error("同一张干员牌只能发给一个玩家");
          take(p.hand, role);
          take(p.discard, role);
          take(g.operativeDeck, role);
          (v === "hand"
            ? p.hand
            : v === "discard"
              ? p.discard
              : g.operativeDeck
          ).push(role);
        },
      );
    }
    for (let i = 0; i < 12; i++) {
      const cell = String(i);
      if (p.built[cell]) continue;
      choice(
        "设施",
        String(Math.floor(i / 3) + 1) + " 行 " + ((i % 3) + 1) + " 列",
        key(seat, "build", cell),
        "",
        buildOptions,
        (v) => {
          if (!v) return;
          const id = full(hash, v);
          if (
            FACILITY_BY_ID[id].unique &&
            Object.values(p.built).some((f) => f.cardId === id)
          )
            throw Error(
              "同一座城市不能放两张「" + FACILITY_BY_ID[id].name + "」",
            );
          const copy =
            g.facilityDeck.find((x) => face(x) === id) ??
            g.market.find((x) => face(x) === id);
          if (!copy)
            throw Error("「" + FACILITY_BY_ID[id].name + "」可用张数不足");
          const market = g.market.indexOf(copy);
          if (market >= 0) {
            const extra = g.facilityDeck.shift();
            if (extra) g.market[market] = extra;
            else g.market.splice(market, 1);
          } else take(g.facilityDeck, copy);
          p.built[cell] = { cardId: id, used: false };
        },
      );
    }
  }
  for (const [site, data] of Object.entries(g.sites))
    for (const [n, id] of data.slots.entries()) {
      const slot = site + ":" + n;
      if (
        g.pieces?.[slot] ||
        g.players.some((p) => p.oripathy?.gangSlots.includes(slot))
      )
        continue;
      fields.push({
        seat: -1,
        group: "地图",
        label: site + " · 第 " + (n + 1) + " 格",
        id: key(-1, "slot", site, String(n)),
        value: id ?? "",
        choices: seatOptions,
        min: 0,
        max: 0,
        assign: (v) => {
          data.slots[n] = v ? String(v) : null;
        },
      });
    }
  return fields;
}

export function arrangeTrial(
  g: GameState,
  ids: string[],
  hash: string,
  edits: LayoutEdit[],
) {
  if (!Array.isArray(edits) || edits.length > 1000)
    throw Error("局面设置数量不正确");
  const fields = layoutFields(g, ids, hash);
  const wanted = new Map(edits.map((e) => [e.id, e.value]));
  if (wanted.size !== edits.length) throw Error("局面设置里有重复项目");
  for (const f of fields) {
    if (!wanted.has(f.id)) continue;
    const v = wanted.get(f.id)!;
    wanted.delete(f.id);
    if (
      f.choices
        ? !f.choices.some(([id]) => v === id)
        : typeof v !== "number" ||
          !Number.isSafeInteger(v) ||
          v < f.min ||
          v > f.max
    )
      throw Error("「" + f.label + "」超出范围或已不存在，请重新摆局");
    if (v !== f.value) f.assign(v);
  }
  if (wanted.size)
    throw Error("选卡、种子或阶段变化，部分设置已失效，请重新摆局");
  if (
    edits.some((e) => e.id.startsWith("[-1,")) &&
    projectView(g, g.players[0].id).players.some((p) => p.availableMarkers < 0)
  )
    throw Error("地图上放置的影响力超出了玩家持有的标记数");
}
