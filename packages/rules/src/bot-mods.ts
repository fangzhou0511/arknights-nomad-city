import { FACILITY_BY_ID } from "./data.ts";
import { resourceScoring } from "./engine.ts";
import { dilemmaSlot, roundsLeft } from "./bot-pace.ts";
import type { ChoiceContext } from "./bot-choices.ts";
import type { PlayerView, Resource, Wallet } from "./types.ts";

type Seat = PlayerView["players"][number];
const resources: Record<string, Resource> = {
  源岩: "rock",
  源石: "ore",
  异铁: "iron",
  金券: "cash",
  至纯源石: "prime",
  分: "score",
  分数: "score",
};

/** Only a complete, public, unconditional transaction. Don't run a pack's
 * blocks or expressions, or turn another player's reward into our income. */
function transaction(label: string, value: Wallet, wallet: Wallet) {
  if (!label || label.length > 180) return;
  if (
    /^(?:跳过|放弃|不换|结束|不发动|不支付|取消|停手|不行动|无效果)$/.test(
      label,
    )
  )
    return 0;
  const text = label.replace(/\s+/g, "").replace(/[。.]$/, "");
  const balance = { ...wallet };
  let short = false;
  let total = 0,
    sign = 1;
  for (const clause of text.split(/[，,、和并；;]/)) {
    const match =
      /^(获得|得到|得|支付|付|失去|消耗|扣除|换成)?(\d{1,4})(?:个|张)?(至纯源石|源岩|源石|异铁|金券|分数?)$/.exec(
        clause,
      );
    if (!match) return;
    if (match[1]) sign = /^(支付|付|失去|消耗|扣除)$/.test(match[1]) ? -1 : 1;
    const resource = resources[match[3]];
    const delta = sign * Number(match[2]);
    balance[resource] += delta;
    // An unpaid cost stops the following blocks, including the reward.
    if (resource !== "score" && balance[resource] < 0) short = true;
    total += delta * value[resource];
  }
  return short ? -110 : total;
}

function areaValue(c: ChoiceContext, p: Seat, region: string) {
  let worth = 0;
  for (const node of c.view.board.nodes) {
    if (node.region !== region) continue;
    const site = c.view.sites[node.id];
    if (site?.resource && (node.id === p.city || site.slots.includes(p.id)))
      worth += site.amount * c.value[site.resource];
  }
  return worth;
}

// A hat can be retired directly from the discard or another player's board.
// Each retirement resolves both skills, then grants intel and reopens cleanup.
function agentCleanup({ view, id, value }: ChoiceContext, p: Seat) {
  if (id === "fan-hat-1")
    return 10 * value.cash + 3 * Math.max(value.ore, value.rock, value.iron);
  if (id === "fan-hat-2" || id === "fan-hat-3") return value.score;
  const d = p.oripathy!.dilemmas;
  const soldier = d.some((x) => x.round === 3 && x.side === "A");
  const cost = d.some((x) => x.round === 7 && x.side === "B") ? 4 : 5;
  const intel = p.oripathy!.markers;
  const rates = resourceScoring(p, view.players.length, view.rules);
  // On the last cleanup, buy the nearest full point first. The next
  // decision recomputes the distances after each individual exchange.
  if (roundsLeft(view) <= 1) {
    if (id === "skip") return -1;
    if (id === "convert") {
      const steps = soldier
        ? rates.find((r) => r.resource === "prime")?.toNext
        : 1;
      const needed = steps && cost * steps;
      return needed && needed <= intel ? value.score / needed : 0;
    }
    if (id === "basic" || id === "cash") {
      const choices = rates.filter(
        (r) =>
          r.resource !== "prime" && (r.resource === "cash") === (id === "cash"),
      );
      return Math.max(
        0,
        ...choices.map((r) => {
          if (!r.toNext) return 0;
          const needed = Math.ceil(r.toNext / (id === "cash" ? 3 : 1));
          return needed <= intel ? value.score / needed : 0;
        }),
      );
    }
  }
  if (id === "convert") return soldier ? value.prime : value.score;
}

/** Compare the two faces where the public position gives a useful signal.
 * The usual seeded preference breaks ties and handles unsupported faces. */
function fanDilemma(c: ChoiceContext, p: Seat) {
  const { view, id, value } = c;
  const round = dilemmaSlot(view);
  const side = (a: number, b: number) =>
    a === b ? undefined : id === "A" ? a : b;
  const levels = Object.entries(p.enterprise);
  const stock = p.availableMarkers;
  switch (p.oripathy?.entrepreneur) {
    case "fan-emma":
      if (round === 3)
        return side(stock > 1 ? 8 * value.rock + 2 : 0, 6 * value.iron);
      if (round === 5)
        return side(
          p.wallet.prime ? 5 : 0,
          (p.enterprise[p.exclusiveCompany ?? ""] ?? 0) > 0 ? 4 : 1,
        );
      if (round === 7) {
        const others = levels.filter(([k]) => k !== p.exclusiveCompany);
        const full = others.filter(([, n]) => n === 5).length;
        const unique = Object.values(p.built).filter(
          (b) => FACILITY_BY_ID[b.cardId]?.unique,
        ).length;
        return side(
          2 * full +
            (others.some(([, n]) => n === 4)
              ? c.difficulty === "hard"
                ? 2
                : 1
              : 0),
          unique,
        );
      }
      break;
    case "fan-ivan": {
      const own = p.revelation?.count ?? 0;
      if (round === 3) return side(1, Math.min(5, own));
      if (round === 5)
        return side(
          p.discard.length + Number(own >= 3),
          p.persistent.length + Number(own < 3),
        );
      if (round === 7) {
        const gifts = view.players
          .filter((v) => v.id !== p.id)
          .map((v) => Math.floor((v.revelation?.count ?? 0) / 4));
        const points = gifts.reduce((n, v) => n + 2 * v, own === 0 ? 2 : 0);
        return side(
          points - Math.max(0, ...gifts),
          Math.floor(own / 4) + (own === 13 ? 2 : 0),
        );
      }
      break;
    }
    case "fan-mizuki":
      if (round === 3 || round === 5) {
        const build =
          Object.keys(p.built).length < 12 &&
          view.market.some((v) => {
            const card = FACILITY_BY_ID[v.split("@")[0]];
            return (
              card &&
              (card.cashCost <= p.wallet.cash ||
                Object.entries(card.cost).every(
                  ([r, n]) => p.wallet[r as Resource] >= n,
                ))
            );
          });
        if (round === 3)
          return side(
            p.hand.length ? 2 : 0,
            build && p.wallet.score > 0 ? 3 : -1,
          );
        return side(levels.some(([, n]) => n >= 3) ? 4 : 1, build ? 3 : 0);
      }
      break;
    case "fan-caster-agent":
      if (c.difficulty === "hard") {
        // Beggar can turn one basic into three intel without needing a
        // second hat or paying five cash. Bond may retire any live hat.
        if (
          round === 5 &&
          stock >= 2 &&
          p.wallet.rock + p.wallet.iron + p.wallet.ore > 0
        )
          return side(0, Math.min(stock, 3) - 1);
        if (round === 7) {
          const live =
            3 - p.removed.filter((r) => r.startsWith("fan-hat-")).length;
          return side(Math.min(roundsLeft(view), live), 1);
        }
      }
      if (round === 1)
        return side(stock >= 4 ? 3 : 0, levels.some(([, n]) => n < 5) ? 2 : 0);
      if (round === 3) return side(6, p.oripathy.markers >= 8 ? 8 : 4);
      if (round === 5)
        return side(p.wallet.cash >= 7 ? 4 : 0, stock >= 3 ? 3 : 0);
      if (round === 7)
        return side(
          p.hand.some((r) => r.startsWith("fan-hat-")) ? 3 : 0,
          stock > 0 ? 2 : 0,
        );
      break;
  }
}

export function modChoice(c: ChoiceContext, p: Seat): number | undefined {
  if (c.difficulty !== "normal" && c.difficulty !== "hard") return;
  const { view, kind, id, action, value } = c;
  const who = p.oripathy?.entrepreneur ?? "";
  const custom = who.startsWith("fan-m") && who !== "fan-mizuki";
  if (c.difficulty === "hard" && who === "fan-caster-agent") {
    if (kind === "fan-exchange" && p.wallet.cash < 2)
      return id === "cash" ? 3 * value.cash : 0;
    if (kind === "fan-cleanup") {
      const score = agentCleanup(c, p);
      if (score !== undefined) return score;
    }
    if (kind === "fan-predict") {
      // Only public construction costs and stocks. The previous tie
      // always selected deployment, even against a table ready to build.
      const ready = view.players.filter(
        (v) =>
          v.id !== p.id &&
          Object.keys(v.built).length < 12 &&
          view.market.some((ref) => {
            const card = FACILITY_BY_ID[ref.split("@")[0]];
            return (
              card &&
              (v.wallet.cash >= card.cashCost ||
                Object.entries(card.cost).every(
                  ([r, n]) => v.wallet[r as Resource] >= n,
                ))
            );
          }),
      ).length;
      if (ready >= (view.players.length - 1) / 2)
        return id === "build" ? ready : 0;
    }
  }
  if (kind === "o:dilemma") {
    if (!who.startsWith("fan-")) return;
    if (!custom) return fanDilemma(c, p);
    if (
      view.actions.some(
        (a) => transaction(a.label, value, p.wallet) === undefined,
      )
    )
      return;
    return transaction(action.label, value, p.wallet);
  }
  if (action.command.type === "ability") {
    const key = action.command.action;
    if (who === "fan-emma" && key === "dilemma:5:main") {
      const tech =
        p.oripathy?.dilemmas.find((d) => d.round === 5)?.side === "A";
      return tech ? 60 - value.prime : 46;
    }
    if (who === "fan-mizuki" && key === "dilemma:1:quick") {
      const best = Math.max(
        0,
        ...[...new Set(view.board.nodes.map((n) => n.region))].map((region) =>
          areaValue(c, p, region),
        ),
      );
      const net = best - 2 * view.round * value.cash;
      return net > 0 ? net : -110;
    }
    if (
      who === "fan-caster-agent" &&
      key === "exchange" &&
      p.oripathy?.dilemmas.some((d) => d.round === 3)
    ) {
      // Let search try freeing a marker or funding the next action. Keep
      // complete cleanup conversions, and stop as soon as the shortage ends.
      const cost = p.oripathy.dilemmas.some(
        (d) => d.round === 7 && d.side === "B",
      )
        ? 4
        : 5;
      if (
        c.difficulty === "hard" &&
        p.oripathy.markers % cost &&
        (p.availableMarkers === 0 || p.wallet.cash < 2)
      )
        return 3 * value.cash;
      return -110; // Can still convert to resources at cleanup.
    }
    if (
      !(custom && action.id.startsWith("expert:")) &&
      !action.id.startsWith("table:")
    )
      return;
    const net = transaction(action.label, value, p.wallet);
    if (net === undefined) return;
    // End turn scores -100. A pure loss must not displace it.
    if (net < 0) return -110;
    return action.group === "main" ? 3 * net : net;
  }
  if (kind === "fan-region" && who === "fan-mizuki") return areaValue(c, p, id);
  if (kind === "fan-cleanup" && who === "fan-caster-agent") {
    if (id === "convert") return value.score + 3;
    if (id === "skip") return roundsLeft(view) > 1 ? 4 : 0;
    if (id === "cash") return 3 * value.cash;
    if (id === "basic") return Math.max(value.iron, value.ore, value.rock);
  }
  if ((kind === "fan-partner" || kind === "fan-share") && who === "fan-emma") {
    if (id === view.me) return 100;
    const other = view.players.find((v) => v.id === id);
    if (other) return -other.wallet.score;
  }
  if (kind === "stage" && view.script && id === "go")
    return transaction(
      action.label.replace(/^行动\s*·\s*/, ""),
      value,
      p.wallet,
    );
  if (
    kind === "conditional" ||
    kind.startsWith("fan:") ||
    kind.startsWith("mod-")
  ) {
    if (
      custom ||
      view.script ||
      p.selected?.startsWith("fan-m") ||
      kind !== "conditional" ||
      p.persistent.some((v) => v.roleId.startsWith("fan-m")) ||
      Object.values(p.built).some((v) => v.cardId.startsWith("fan-m")) ||
      p.claims.some((v) => v.patternId.startsWith("fan-m"))
    )
      return transaction(action.label, value, p.wallet);
  }
}
