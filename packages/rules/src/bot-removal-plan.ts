import { ENTERPRISE_TEXT, ROLE_BY_ID, redZoneOpensAt } from "./data.ts";
import { fanExpert } from "./fan/index.ts";
import { teammate } from "./bot-teams.ts";
import type { Player, PlayerView } from "./types.ts";

export function storesRemoved(text: string) {
  return (
    /收存|收集|保存/.test(text) && /移除[^。；]{0,8}(标记|影响力)/.test(text)
  );
}

// Only an active, public removal hook can turn taking a piece into
// spendable stock. Never inspect an opponent's role or covered cards.
export function removalPool(p: Pick<Player, "oripathy" | "instructions">) {
  if (!p.instructions) return;
  const expert = fanExpert(p.oripathy?.entrepreneur);
  if (!expert) return;
  for (const d of p.oripathy!.dilemmas) {
    const card = p.instructions[d.round];
    if (!card) continue;
    const text = expert.describe(d.round, d.side);
    if (!storesRemoved(text)) continue;
    const digits: Record<string, number> = {
      一: 1,
      两: 2,
      二: 2,
      三: 3,
      四: 4,
      五: 5,
    };
    const n = /([1-9一两二三四五])\s*个?(?:标记)?[，、 ]*放置/.exec(text)?.[1];
    if (n)
      return {
        slot: d.round,
        cost: digits[n] ?? Number(n),
        owners: card.owners,
      };
  }
}

const takesPiece = (text: string, cash: number) => {
  const fee = /支付\s*(\d+)\s*金券/.exec(text);
  return (
    (!fee || cash >= Number(fee[1])) &&
    /(移除|替换)[^。；，]{0,11}影响力/.test(text)
  );
};

// A city held off the map needs a pair in a region with a landing site.
// Only break placement ties until a pair exists. The actual action menu
// remains authoritative for whether landing is legal.
function landing(
  view: PlayerView,
  base: number[],
  me: PlayerView["players"][number],
) {
  if (me.city || !Object.values(me.instructions ?? {}).some((c) => c.city))
    return;
  if (!view.decision) {
    for (const [i, a] of view.actions.entries())
      if (
        a.group === "quick" &&
        a.command.type === "ability" &&
        a.label.includes("停靠")
      )
        base[i] = Math.max(base[i], 64);
    return;
  }
  if (view.decision.kind === "fan-land" || view.decision.kind === "fan-dock") {
    for (const [i, a] of view.actions.entries()) {
      const choice = a.command.optionId ?? a.id;
      const sites = view.board.nodes.filter(
        (n) =>
          (n.id === choice || n.region === choice) &&
          !view.players.some((p) => p.city === n.id),
      );
      const best = Math.max(
        0,
        ...sites.map((n) => {
          const s = view.sites[n.id];
          return s.resource
            ? 1 + (!s.slots.includes(view.me) ? Math.min(3, s.amount) : 0)
            : 0;
        }),
      );
      base[i] += best;
    }
    return;
  }
  if (view.decision.kind !== "place") return;
  const slots = new Map<string, number>();
  const sites = new Map<string, string>();
  const open = new Set(
    view.board.nodes
      .filter(
        (n) =>
          (n.tier !== "red" ||
            view.round >= redZoneOpensAt(view.players.length, view.rules)) &&
          !view.players.some((p) => p.city === n.id),
      )
      .map((n) => n.region),
  );
  for (const n of [...view.board.nodes, ...view.board.roads]) {
    if (!open.has(n.region)) continue;
    sites.set(n.id, n.region);
    const mine = view.sites[n.id].slots.filter((s) => s === view.me).length;
    slots.set(n.region, (slots.get(n.region) ?? 0) + mine);
  }
  if ([...slots.values()].some((n) => n >= 2)) return;
  for (const [i, a] of view.actions.entries())
    if (a.target && slots.get(sites.get(a.target) ?? "") === 1) base[i] += 10;
}

export function planRemovals(view: PlayerView, base: number[]) {
  if (
    !view.oripathy?.expert ||
    view.script ||
    view.pieceKinds?.length ||
    view.companyStocks
  )
    return;
  const me = view.players.find((p) => p.id === view.me);
  if (!me?.instructions) return;
  landing(view, base, me);
  const kind = view.decision?.kind;
  if (
    kind &&
    ![
      "select-role",
      "operative-draw",
      "recall",
      "trigger",
      "o:low-trigger",
      "o:borrow-company",
      "upgrade",
      "upgrade-trigger",
      "enterprise",
      "fan-after",
      "optional",
      "conditional",
    ].includes(kind)
  )
    return;
  const pool = removalPool(me);
  if (!pool) return;
  const rivals = new Set(
    view.players
      .filter((p) => p !== me && !teammate(view, p.id))
      .map((p) => p.id),
  );
  // Don't encourage spending the last free piece on a replacement
  // when it cannot be placed. A removal can still yield a token.
  const rivalOnMap = Object.values(view.sites).some((s) =>
    s.slots.some((x) => x && rivals.has(x)),
  );
  if (!rivalOnMap) return;
  const close = (pool.owners.length + 1) % pool.cost === 0;
  const bump = close ? 4 : 2;
  const cash = me.wallet.cash;
  for (const [i, a] of view.actions.entries()) {
    if (base[i] <= -50) continue;
    const id = a.command.optionId ?? a.id;
    const useful = (t: string) =>
      takesPiece(t, cash) && (!t.includes("替换") || me.availableMarkers > 0);
    if (
      kind === "select-role" ||
      kind === "operative-draw" ||
      kind === "recall"
    ) {
      const role = ROLE_BY_ID[id];
      if (role && (useful(role.strategy) || useful(role.tactic)))
        base[i] += bump;
    } else if (a.command.type === "role") {
      const mode = a.command.mode ?? "";
      const r =
        ROLE_BY_ID[
          mode.startsWith("flow:") ? mode.split(":")[1] : (me.selected ?? "")
        ];
      if (
        r &&
        ((mode.includes("strategy") && useful(r.strategy)) ||
          (mode.includes("tactic") && useful(r.tactic)))
      )
        base[i] += bump;
    } else if (
      kind &&
      [
        "trigger",
        "o:low-trigger",
        "o:borrow-company",
        "upgrade",
        "upgrade-trigger",
        "enterprise",
      ].includes(kind)
    ) {
      const [company, level] =
        kind === "o:borrow-company" ? id.split(":").slice(-2) : id.split(":");
      const tier = level ? Number(level) : (me.enterprise[company] ?? 0) + 1;
      const text = ENTERPRISE_TEXT[company]
        ?.split("\n")
        .find((line) => line.startsWith(tier + " 级："));
      if (text && useful(text)) base[i] += bump * (level ? 1 : 0.5);
    } else if (kind && useful(a.label)) base[i] += bump;
  }
}
