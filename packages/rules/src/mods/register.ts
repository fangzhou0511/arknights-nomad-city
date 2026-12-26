/**
 * Puts a checked pack's cards into the card tables, next to the official
 * ones. They only join a game that was set up with them.
 */
import {
  BASE_ROLES,
  FACILITY_BY_ID,
  PATTERN_BY_ID,
  ROLE_BY_ID,
  syncFanCards,
  removePackCards,
} from "../data.ts";
import {
  removeFanModules,
  addFanModules,
  FAN_EXPERTS,
  fanChanged,
} from "../fan/index.ts";
import type { FanModule } from "../fan/types.ts";
import { ALL_ENTREPRENEURS } from "../oripathy-data.ts";
import { compile, setOfficials, type ModuleDef } from "./compile.ts";
import { packHash, type CardPack } from "./pack.ts";

setOfficials({
  pattern: (id) => PATTERN_BY_ID[id].effect,
  facility: (id) => FACILITY_BY_ID[id].effect,
});

export const moduleId = (hash: string, card: string) => `mod-${hash}-${card}`;
/** The pack a card's id belongs to, if it is from one. */
export const packOf = (id: string) => /^mod-([0-9a-f]{16})-/.exec(id)?.[1];
export const packsOf = (ids: readonly string[]) => [
  ...new Set(ids.flatMap((id) => packOf(id) ?? [])),
];
export const packImage = (hash: string, key: string) =>
  key.startsWith("/assets/") ? key : `/assets/fan/mod-${hash}-${key}.webp`;

const loaded = new Map<string, CardPack>();
const registered = new Set<string>();
export const loadedPack = (hash: string) => loaded.get(hash);
export function installModules(modules: FanModule[]) {
  addFanModules(modules);
  syncFanCards();
  // A stand-in for a starting role counts as one wherever cards ask for it.
  for (const m of modules) {
    const [original] = m.replaces ?? [];
    const role = m.roles?.[0]?.card.id;
    if (
      role &&
      BASE_ROLES.some((r) => r.id === original) &&
      !BASE_ROLES.some((r) => r.id === role)
    ) {
      delete ROLE_BY_ID[role].operative;
      BASE_ROLES.push(ROLE_BY_ID[role]);
    }
  }
  for (const e of FAN_EXPERTS)
    if (!ALL_ENTREPRENEURS.some((v) => v.id === e.id))
      ALL_ENTREPRENEURS.push(e);
  fanChanged();
}
/** The cards alone are enough to play; pictures stay with the pack. */
export function registerCards(hash: string, cards: ModuleDef[]) {
  if (registered.has(hash)) return;
  registered.add(hash);
  const companies = cards.flatMap((v) => (v.company ? [v.company.id] : []));
  installModules(
    cards.map((card) =>
      compile(card, {
        module: moduleId(hash, card.id),
        id: (name) => `fan-m${hash}-${name}`,
        companies,
        image: (key) => packImage(hash, key),
      }),
    ),
  );
}
/** The server serves media from SQLite. Keep only the rule data in memory. */
export function registerServerPack(hash: string, pack: CardPack) {
  if (!loaded.has(hash)) {
    const { images: _images, sounds: _sounds, ...rules } = pack;
    loaded.set(hash, { ...rules, images: {} });
    registerCards(hash, pack.cards);
  }
}

export function releaseServerPacks(hashes: Set<string>) {
  if (!hashes.size) return;
  for (const hash of hashes) {
    loaded.delete(hash);
    registered.delete(hash);
  }
  const matches = (id: string) =>
    hashes.has(/^fan-m([0-9a-f]{16})-/.exec(id)?.[1] ?? "");
  removeFanModules((id) => hashes.has(packOf(id) ?? ""), matches);
  removePackCards(matches);
  for (let i = ALL_ENTREPRENEURS.length - 1; i >= 0; i--)
    if (matches(ALL_ENTREPRENEURS[i].id)) ALL_ENTREPRENEURS.splice(i, 1);
  fanChanged();
}

/** Safe to call again: a pack is known by its contents. */
export function registerPack(pack: CardPack): string {
  const hash = packHash(pack);
  if (!loaded.has(hash)) {
    loaded.set(hash, pack);
    registerCards(hash, pack.cards);
  }
  return hash;
}
