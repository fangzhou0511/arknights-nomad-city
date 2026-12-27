import type { ChoiceContext } from "./bot-choices.ts";
import { roundsLeft } from "./bot-pace.ts";
import { regionStandings, resourceScoring } from "./engine.ts";
import { hasDilemma } from "./oripathy-experts.ts";
import type { PlayerView, RegionStanding } from "./types.ts";

type Seat = PlayerView["players"][number];
const siteOf = (slot: string) => slot.slice(0, slot.lastIndexOf(":"));

function regionScore(rows: RegionStanding[], p: Seat) {
  const expert = p.oripathy?.entrepreneur;
  const extra =
    expert === "pioneer" && hasDilemma(p, 7, "B")
      ? 2
      : expert === "agnes" && hasDilemma(p, 7, "A")
        ? 1
        : 0;
  return rows.reduce((sum, r) => {
    const own = r.winner === p.id || r.shared?.includes(p.id);
    const order =
      expert === "paul" &&
      hasDilemma(p, 7, "B") &&
      p.oripathy!.gangSlots.some((slot) => r.sites.includes(siteOf(slot)));
    return sum + (own ? r.points + extra : 0) + Number(order);
  }, 0);
}

/** Score the very same targets when deciding whether to collect and where.
 * This estimate also works when other seats still have cleanup choices. */
export function gangHarvestScore(c: ChoiceContext, target?: string) {
  const { view, value, difficulty } = c;
  const me = view.players.find((p) => p.id === view.me)!;
  if (
    difficulty === "easy" ||
    difficulty === "beginner" ||
    me.oripathy?.entrepreneur !== "paul"
  )
    return;
  const gang = me.oripathy.gangSlots;
  const before = regionStandings(view);
  const left = roundsLeft(view) - 1;
  // A lead is easier to recover early. At the end only whole points matter.
  const weight = left > 0 ? 1 / (1 + left * 0.5) : 1;
  const rivals = Math.max(1, view.players.length - 1);
  const score = (slot: string) => {
    const node = siteOf(slot);
    const site = view.sites[node];
    const index = Number(slot.slice(node.length + 1));
    if (!site?.resource || site.slots[index] !== me.id) return -100;
    const resource = site.resource;
    const slots = site.slots.slice();
    slots[index] = null;
    const sites = { ...view.sites, [node]: { ...site, slots } };
    const paul = {
      ...me,
      oripathy: { ...me.oripathy!, gangSlots: gang.filter((s) => s !== slot) },
    };
    // Removing a gang piece can put a normal one at Paul's city, even on
    // the site just vacated. Security and neutral slots are occupied in view.
    if (me.city && me.availableMarkers > 0 && hasDilemma(me, 1)) {
      const city = sites[me.city];
      const free = city.slots.indexOf(null);
      const region = view.board.nodes.find((n) => n.id === me.city)?.region;
      if (
        free >= 0 &&
        city.resource &&
        region !== view.oripathy?.lock?.region
      ) {
        const home = city.slots.slice();
        home[free] = me.id;
        sites[me.city] = { ...city, slots: home };
      }
    }
    const players = view.players.map((p) => (p.id === me.id ? paul : p));
    const after = regionStandings({ ...view, sites, players });
    const points = (p: Seat) => {
      if (resource === "score") return site.amount;
      const rate = resourceScoring(p, players.length, view.rules).find(
        (r) => r.resource === resource,
      );
      const gain = rate?.per
        ? Math.floor((rate.have + site.amount) / rate.per) - rate.points
        : 0;
      return (
        gain +
        (resource === "prime" &&
        p.oripathy?.entrepreneur === "pioneer" &&
        hasDilemma(p, 7, "A")
          ? Math.floor((p.wallet.prime + site.amount) / 4) -
            Math.floor(p.wallet.prime / 4)
          : 0)
      );
    };
    const income = site.amount * value[resource];
    let net = 0;
    for (const [i, p] of view.players.entries()) {
      const map = regionScore(after, players[i]) - regionScore(before, p);
      // Each other owner receives one harvest, regardless of slot count.
      const gets = p.id === me.id || site.slots.includes(p.id);
      const immediate = map + (gets ? points(p) : 0);
      const worth =
        weight * immediate * value.score + (gets ? (1 - weight) * income : 0);
      net += p.id === me.id ? worth : -worth / rivals;
    }
    if (left > 0) {
      // A full supply prevents all further gang deployments. A lone piece
      // away from the city also buys future harvests, especially with 3B.
      if (gang.length === 4) net += 3;
      if (me.city !== node && !slots.includes(me.id)) {
        net -=
          Math.min(1, left * 0.4) *
          income *
          (hasDilemma(me, 3, "B") ? 1 : 0.65);
      }
    }
    return net;
  };
  if (target) return score(target);
  const choices = gang.filter((slot) =>
    view.board.nodes.some((n) => n.id === siteOf(slot)),
  );
  return choices.length ? Math.max(...choices.map(score)) : -100;
}
