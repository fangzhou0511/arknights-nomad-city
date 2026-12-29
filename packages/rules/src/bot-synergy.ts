import { dilemmaRoundOf, OFFICIAL_NUMBERS } from "./data.ts";
import { planningEnd, dilemmaSlot } from "./bot-pace.ts";
import { storesRemoved } from "./bot-removal-plan.ts";
import { applyCommand, projectView } from "./engine.ts";
import { expertStep, fanApiFor, fanExpert } from "./fan/index.ts";
import type { GameState, LegalAction, PlayerView } from "./types.ts";

const amount = (n: string) =>
  Number(n) || Math.max(0, "零一二三四五".indexOf(n.replace("两", "二")));
const provided = (text: string) =>
  amount(
    /移除(?:同区)?([一二两三四五\d]+)个(?:己方|自己(?:的)?)影响力/.exec(
      text,
    )?.[1] ?? "",
  );
const needed = (text: string) =>
  storesRemoved(text)
    ? amount(/用([一二两三四五\d]+)个放置/.exec(text)?.[1] ?? "")
    : 0;

/** Match a public source to the recipe it can fund. Future choices are
 * optional, so count only complete payments within the configured horizon. */
export function synergyPlan(view: PlayerView) {
  const p = view.players.find((p) => p.id === view.me)!;
  const e = fanExpert(p.oripathy?.entrepreneur);
  if (!e || !p.city) return;
  const slot = dilemmaSlot(view);
  const sides = ["A", "B"];
  const installed = p.oripathy?.dilemmas.some((d) =>
    needed(e.describe(d.round, d.side)),
  );
  if (installed && sides.some((side) => provided(e.describe(slot, side))))
    return { simulate: true, opportunity: () => 0 };
  if (!sides.some((side) => needed(e.describe(slot, side)))) return;
  const free = Object.values(view.sites).reduce(
    (n, s) => n + s.slots.filter((v) => v === null).length,
    0,
  );
  const opportunity = (side: string) => {
    const cost = needed(e.describe(slot, side));
    if (!cost || free < cost || p.availableMarkers < cost) return 0;
    let uses = 0;
    for (const future of OFFICIAL_NUMBERS.dilemmas) {
      const round = dilemmaRoundOf(view.rules, future);
      if (round <= view.round || round > planningEnd(view)) continue;
      const count = Math.max(
        ...sides.map((face) => provided(e.describe(future, face))),
      );
      uses += Math.floor((count * (planningEnd(view) - round + 1)) / cost);
    }
    return Math.min(uses, p.availableMarkers, free);
  };
  return { simulate: false, opportunity };
}

/** In a redrawn world, continue through the printed round hook and at
 * most one newly available quick action. Decline unrelated secret offers.
 * Never use a random discovery or leave a city off the board for scoring. */
export function synergyTrial(
  start: GameState,
  id: string,
  action: LegalAction,
  choose: (view: PlayerView) => LegalAction | null,
) {
  const seat = start.players.findIndex((p) => p.id === id);
  const player = start.players[seat];
  const slot = dilemmaSlot(start);
  let s = applyCommand(
    { ...start, queue: expertStep(player, "round") },
    id,
    action.command,
  );
  let played = false;
  for (let i = 0; i < 24; i++) {
    if (
      s.parallel ||
      s.randomState !== start.randomState ||
      s.round !== start.round ||
      s.queue.length > 24 ||
      s.scheduled.length ||
      s.enterpriseDeck.length !== start.enterpriseDeck.length ||
      s.operativeDeck.length !== start.operativeDeck.length ||
      s.facilityDeck.length !== start.facilityDeck.length ||
      Object.keys(start.eventDecks).some(
        (k) => start.eventDecks[k].length !== s.eventDecks[k].length,
      )
    )
      return;
    if (!s.decision) {
      if (s.queue.length) return;
      if (played) return s.players[seat].city ? s : undefined;
      // The other seats' role selections are not part of this isolated
      // comparison. Only inspect the skill this choice just unlocked.
      Object.assign(s, {
        phase: "actions",
        active: seat,
        lap: 1,
        mainDone: false,
        mainRemaining: 1,
        extraOnly: false,
      });
      const quick = projectView(s, id).actions.find(
        (a) =>
          a.group === "quick" &&
          a.command.action === "dilemma:" + slot + ":quick",
      );
      if (!quick) return s.players[seat].city ? s : undefined;
      s = applyCommand(s, id, quick.command);
      played = true;
      continue;
    }
    if (s.decision.playerId !== id || s.decision.kind === "o:dilemma") return;
    const v = projectView(s, id);
    let selected: LegalAction | null | undefined;
    if (s.decision.private) selected = v.actions.find((a) => a.id === "skip");
    else if (!s.players[seat].city) {
      const api = fanApiFor(s);
      const open = s.board.nodes.filter(
        (n) => s.sites[n.id].resource && api.canDock(s, id, n.id),
      );
      const areas = new Set(open.map((n) => n.region));
      let legal = v.actions.filter(
        (a) => areas.has(a.id) || open.some((n) => n.id === a.id),
      );
      if (s.decision.kind === "place") {
        const sites = [...s.board.nodes, ...s.board.roads];
        const cost = provided(
          fanExpert(player.oripathy?.entrepreneur)!.describe(
            slot,
            action.command.optionId!,
          ),
        );
        const focus = [...areas]
          .map((area) => {
            const local = sites.filter((site) => site.region === area);
            const own = local.reduce(
              (n, site) =>
                n + s.sites[site.id].slots.filter((x) => x === id).length,
              0,
            );
            const options = v.actions.filter((a) =>
              local.some((site) => a.id.startsWith(site.id + ":")),
            );
            return { own, options };
          })
          .filter((x) => x.own + x.options.length >= cost)
          .sort((a, b) => b.own - a.own)[0];
        if (focus && focus.own < cost) legal = focus.options;
      }
      selected = choose(legal.length ? { ...v, actions: legal } : v);
    } else selected = choose(v);
    if (!selected || selected.command.type !== "choose") return;
    s = applyCommand(s, id, selected.command);
  }
}
