import { RESOURCES } from "./data.ts";
import type { GameState, RoleHit, Step, Wallet } from "./types.ts";

type Marks = {
  actor: string;
  side: RoleHit["side"];
  wallets: Wallet[];
  enterprise: Record<string, number>[];
  slots: Record<string, (string | null)[]>;
};

/** What others hold before a step of a role card; null outside role cards. */
export function roleHitMarks(s: GameState): Marks | null {
  if (!s.cause?.side) return null;
  return {
    actor: s.cause.actor,
    side: s.cause.side,
    wallets: s.players.map((p) => ({ ...p.wallet })),
    enterprise: s.players.map((p) => ({ ...p.enterprise })),
    slots: Object.fromEntries(
      Object.entries(s.sites).map(([id, site]) => [id, [...site.slots]]),
    ),
  };
}

/**
 * Note on the role card what the step just run did to the other players. Any
 * card can reach them through many effects, so the step loop compares before
 * and after rather than each effect saying it.
 */
export function noteRoleHits(s: GameState, before: Marks | null, step: Step) {
  if (!before) return;
  const card = s.players.find((p) => p.id === before.actor)?.played?.at(-1);
  if (!card) return;
  const hit = (target: string) => {
    const hits = (card.hits ??= []);
    let entry = hits.find((v) => v.side === before.side && v.target === target);
    if (!entry) hits.push((entry = { side: before.side, target }));
    return entry;
  };
  s.players.forEach((p, i) => {
    if (p.id === before.actor) return;
    for (const r of RESOURCES) {
      const change = p.wallet[r] - before.wallets[i][r];
      if (!change) continue;
      const wallet = (hit(p.id).wallet ??= {});
      wallet[r] = (wallet[r] ?? 0) + change;
    }
    for (const [company, level] of Object.entries(p.enterprise)) {
      const change = level - (before.enterprise[i][company] ?? 0);
      if (!change) continue;
      const enterprise = (hit(p.id).enterprise ??= {});
      enterprise[company] = (enterprise[company] ?? 0) + change;
    }
  });
  const lost: [string, string][] = [];
  const gained: [string, string][] = [];
  for (const [id, site] of Object.entries(s.sites))
    site.slots.forEach((owner, index) => {
      const was = before.slots[id]?.[index] ?? null;
      if (was === owner) return;
      if (was && was !== before.actor) lost.push([was, id]);
      if (owner && owner !== before.actor) gained.push([owner, id]);
    });
  for (const [owner, from] of lost) {
    const to = gained.find(([v]) => v === owner);
    if (to) {
      gained.splice(gained.indexOf(to), 1);
      (hit(owner).moved ??= []).push({ from, to: to[1] });
    } else (hit(owner).removed ??= []).push(from);
  }
  const data = (step.data ?? {}) as Record<string, any>;
  // Choices that name an opponent without changing anything of theirs.
  if (step.kind === "o:borrowed-company")
    hit(data.target).borrowed = {
      company: data.company,
      level: data.level,
    };
  if (step.kind === "o:ceobe-give-at") hit(data.to).given = "card";
  if (step.kind === "o:swire-install")
    for (const owner of data.owners) hit(owner).given = "marker";
}
