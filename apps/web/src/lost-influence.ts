import type { PlayerView } from "../../../packages/rules/src/types.ts";

/**
 * My influence an opponent just took off the map: the slots that were mine
 * and no longer are, in an update whose new journal entries are an
 * opponent's, credited to whoever's entry removed that site. My own moves,
 * a reload, and a review never raise one.
 */
export function lostInfluence(
  before: PlayerView,
  after: PlayerView,
): { slot: string; by: string }[] {
  const me = after.me;
  const lastSeq = before.log.at(-1)?.seq ?? 0;
  const fresh = after.log.filter((e) => e.seq > lastSeq);
  const rival = fresh.findLast((e) => e.actor && e.actor !== me);
  if (!rival?.actor) return [];
  // Moving my own pieces in the same update is not a loss.
  if (fresh.some((e) => e.actor === me && /移动/.test(e.text))) return [];
  return Object.entries(after.sites).flatMap(([site, s]) =>
    s.slots.flatMap((owner, i) => {
      if (before.sites[site]?.slots[i] !== me || owner === me) return [];
      // The entry that removed this site names who did it; another seat's
      // later line in the same update (a shared harvest) does not.
      const by =
        fresh.findLast((e) => e.actor && e.text === `移除 ${site} 的影响力`)
          ?.actor ?? rival.actor!;
      return by === me ? [] : [{ slot: `${site}:${i}`, by }];
    }),
  );
}
