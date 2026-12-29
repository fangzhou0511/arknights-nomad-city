import {
  ENTERPRISE_NAMES,
  FACILITY_BY_ID,
  PATTERN_BY_ID,
  RESOURCES,
  RESOURCE_NAMES,
  ROLE_BY_ID,
} from "../../../packages/rules/src/data.ts";
import type {
  PlayerView,
  Resource,
} from "../../../packages/rules/src/types.ts";

/** What one update of the table shows another player to have done. */
export type RivalDeed = {
  player: string;
  /** Said in a few words, in order; empty when only counts moved. */
  words: string[];
  /** Goods that came or went without any of the above, to be summed up. */
  goods: Partial<Record<Resource, number>>;
  /** The card just built, to be shown for a moment. */
  facility?: string;
  score: number;
  markers: number;
};
export type RivalNews = {
  deeds: RivalDeed[];
  /** Places on the map that changed, and who changed them. */
  sites: {
    id: string;
    by: string;
    change?: string;
    region?: string;
    /** One end of a move: where the piece or city left, or where it went. */
    end?: "from" | "to";
  }[];
};

const LEVEL = ["", "Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ"];
const unique = <T>(list: T[]) => [...new Set(list)];
const places = (all: string[]) => {
  const ids = unique(all);
  return ids.length > 2 ? `${ids.slice(0, 2).join("、")} 等` : ids.join("、");
};
/** How many of each, so that a second copy of a card still counts as new. */
const added = (before: string[], after: string[]) => {
  const left = [...before];
  return after.filter((id) => {
    const at = left.indexOf(id);
    if (at < 0) return true;
    left.splice(at, 1);
    return false;
  });
};
const cards = (p: PlayerView["players"][number]) =>
  Object.values(p.built).flatMap((b) => [
    b.cardId,
    ...(b.layers ?? []).map((l) => l.cardId),
  ]);

/**
 * Read from two public states alone, never from the journal's wording: what
 * the pieces, cities and counters show is what everyone at the table saw.
 */
export function rivalNews(before: PlayerView, after: PlayerView): RivalNews {
  const none = { deeds: [], sites: [] };
  if (before.me !== after.me || after.round < before.round) return none;
  // Who took this step: the journal names them first, also when they answer a
  // choice in another seat's turn. Failing that, the action now resolving, or
  // whoever's turn it was.
  const seq = before.log.at(-1)?.seq ?? -1;
  const acted = after.log.filter((e) => e.seq > seq).map((e) => e.actor);
  const doer =
    acted.find((id) => id) ??
    after.cause?.actor ??
    before.cause?.actor ??
    (before.phase === "actions" ? before.players[before.active]?.id : null);
  // A piece of theirs that went and one they then put down themselves are two
  // things; somebody else moving a piece leaves its owner out of the journal.
  const moves = (owner: string) =>
    owner === doer || !acted.includes(owner)
      ? Math.min(came[owner]?.length ?? 0, gone[owner]?.length ?? 0)
      : 0;
  const sites: RivalNews["sites"] = [];
  const gone: Record<string, string[]> = {};
  const came: Record<string, string[]> = {};
  const roads: string[] = [];
  for (const [id, now] of Object.entries(after.sites)) {
    const was = before.sites[id];
    if (!was) continue;
    const here = now.slots.filter((x) => x !== null);
    const there = was.slots.filter((x) => x !== null);
    const arrivals = added(there, here);
    const losses = added(here, there);
    for (const p of arrivals) (came[p] ??= []).push(id);
    for (const p of losses) (gone[p] ??= []).push(id);
    const opened = !!now.publicRoad && !was.publicRoad;
    if (opened) roads.push(id);
    const by = doer ?? arrivals[0] ?? losses[0];
    if (by && (arrivals.length || losses.length || opened))
      sites.push({
        id,
        by,
        change:
          arrivals.length && losses.length
            ? "换"
            : arrivals.length
              ? "+" + arrivals.length
              : losses.length
                ? "−" + losses.length
                : "路",
      });
  }
  for (const owner of Object.keys(came)) {
    const moved = moves(owner);
    const ends = [
      [gone[owner], "from", "−"],
      [came[owner], "to", "+"],
    ] as const;
    for (const [ids, end, sign] of ends)
      for (const id of (ids ?? []).slice(0, moved)) {
        const site = sites.find((s) => s.id === id);
        if (site?.change?.startsWith(sign)) site.end = end;
      }
  }
  const deeds = after.players.flatMap((p) => {
    if (p.id === after.me) return [];
    const old = before.players.find((x) => x.id === p.id);
    if (!old) return [];
    const own = !doer || doer === p.id || acted.includes(p.id);
    const words: string[] = [];
    const built = added(cards(old), cards(p));
    for (const id of built)
      words.push(`建设 ${FACILITY_BY_ID[id]?.name ?? "设施"}`);
    // The same pattern can be formed again elsewhere in the city.
    for (const id of added(
      old.claims.map((c) => c.patternId),
      p.claims.map((c) => c.patternId),
    ))
      words.push(`组成 ${PATTERN_BY_ID[id]?.name ?? "样式"}`);
    if (p.city && p.city !== old.city) {
      words.push(`${old.city ? "移动到" : "停靠"} ${p.city}`);
      if (old.city) sites.push({ id: old.city, by: p.id, end: "from" });
      sites.push({ id: p.city, by: p.id, end: old.city ? "to" : undefined });
    }
    const used = (p.played ?? []).slice(old.played?.length ?? 0);
    if (after.round === before.round)
      for (const u of used)
        words.push(`发动 ${ROLE_BY_ID[u.role]?.name ?? "角色"}`);
    const here = came[p.id] ?? [];
    const left = gone[p.id] ?? [];
    // Pieces that left one place and stand in another were moved.
    const moved = moves(p.id);
    const placed = here.slice(moved);
    if (moved)
      words.push(
        `${own ? "调度" : "被移动"} ${places(left.slice(0, moved))} → ${places(here.slice(0, moved))}`,
      );
    if (placed.length)
      words.push(
        `${own ? "放置" : "得到"} ${placed.length} 枚 · ${places(placed)}`,
      );
    for (const [company, level] of Object.entries(p.enterprise))
      if (level > (old.enterprise[company] ?? 0))
        words.push(
          `${ENTERPRISE_NAMES[company] ?? "企业"} ${LEVEL[level] ?? level} 级`,
        );
    if (doer === p.id) {
      for (const id of roads) words.push(`${id} 改成公路`);
      const removed = Object.entries(gone).flatMap(([owner, ids]) =>
        owner === p.id ? [] : ids.slice(moves(owner)),
      );
      if (removed.length)
        words.push(`移除 ${removed.length} 枚 · ${places(removed)}`);
      const shifted = Object.entries(gone).flatMap(([owner, ids]) =>
        owner === p.id ? [] : ids.slice(0, moves(owner)),
      );
      if (shifted.length) words.push(`移动别人的影响力 · ${places(shifted)}`);
    }
    // Only goods changed hands: say which, since nothing else shows it.
    const goods: RivalDeed["goods"] = {};
    if (!words.length)
      for (const r of RESOURCES) {
        const n = p.wallet[r] - old.wallet[r];
        if (r !== "score" && n) goods[r] = n;
      }
    const score = p.wallet.score - old.wallet.score;
    const markers = p.availableMarkers - old.availableMarkers;
    return words.length || Object.keys(goods).length || score || markers
      ? [
          {
            player: p.id,
            words,
            goods,
            facility: built.at(-1),
            score,
            markers,
          },
        ]
      : [];
  });
  return { deeds, sites };
}

/** What a rival has done lately, one entry per deed, the newest last. */
export type RivalStory = {
  /** The turn the entries belong to; another turn starts afresh. */
  turn: string;
  entries: { text: string; goods?: RivalDeed["goods"] }[];
};

const goodsText = (goods: RivalDeed["goods"]) =>
  RESOURCES.flatMap((r) => {
    const n = goods[r];
    return n ? [`${RESOURCE_NAMES[r]} ${n > 0 ? "+" : "−"}${Math.abs(n)}`] : [];
  }).join(" ");

/**
 * The stories after one more update. A run of small gains, five goods picked
 * one by one, reads as one entry with their sum.
 */
export function tellRivals(
  stories: Record<string, RivalStory>,
  before: PlayerView,
  deeds: RivalDeed[],
): Record<string, RivalStory> {
  let next = stories;
  const turn = `${before.round}:${before.phase}:${before.lap}:${before.active}`;
  for (const d of deeds) {
    if (!d.words.length && !Object.keys(d.goods).length) continue;
    const old = stories[d.player];
    // What they get in another seat's turn does not end their own story.
    const theirs =
      before.phase !== "actions" ||
      before.players[before.active]?.id === d.player;
    const same = old && (!theirs || old.turn === turn);
    const entries = same ? [...old.entries] : [];
    for (const text of d.words) entries.push({ text });
    if (!d.words.length) {
      const last = entries.at(-1);
      const goods = { ...last?.goods };
      for (const r of RESOURCES)
        if (d.goods[r]) goods[r] = (goods[r] ?? 0) + d.goods[r]!;
      if (last?.goods) entries.pop();
      const text = goodsText(goods);
      if (text)
        entries.push({
          text: before.phase === "harvest" ? `采集 ${text}` : text,
          goods,
        });
      if (!entries.length) continue;
    }
    next = {
      ...next,
      [d.player]: {
        turn: same ? old.turn : turn,
        entries: entries.slice(-6),
      },
    };
  }
  return next;
}
