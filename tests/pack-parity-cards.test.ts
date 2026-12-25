import { setImmediate } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  FACILITY_BY_ID,
  PATTERN_BY_ID,
  ROLE_BY_ID,
} from "../packages/rules/src/data.ts";
import {
  applyCommand,
  createGame,
  getLegalActions,
} from "../packages/rules/src/engine.ts";
import { FAN_COMPANIES } from "../packages/rules/src/fan/index.ts";
import { packTrouble } from "../packages/rules/src/mods/compile.ts";
import {
  officialCards,
  type OfficialKind,
} from "../packages/rules/src/mods/examples-official-cards.ts";
import { inspect, PACK_FORMAT } from "../packages/rules/src/mods/pack.ts";
import { registerPack } from "../packages/rules/src/mods/register.ts";
import type {
  GameState,
  LegalAction,
  Player,
} from "../packages/rules/src/types.ts";

/**
 * Every official role, facility, pattern and company beside the same one from
 * blocks. Both sit in the very same game, and the same choices have to lead
 * to the same table, step by step. `PARITY_SEEDS=1,2,3,4` plays more games
 * than the two of an ordinary run; do that after changing a block.
 */
const SEEDS = (process.env.PARITY_SEEDS ?? "1,2").split(",").map(Number);
const trouble: string[] = [];
const note = (where: string, text: string) =>
  void trouble.push(`${where}：${text}`);
beforeAll(() => void packTrouble.add(note));
afterAll(() => void packTrouble.delete(note));

const cards = officialCards();
const packOf = (kind: OfficialKind) => ({
  format: PACK_FORMAT as typeof PACK_FORMAT,
  name: `官方${kind}`,
  images: {},
  cards: Object.values(cards[kind]),
});
const KINDS = Object.keys(cards) as OfficialKind[];
const hashes = Object.fromEntries(
  KINDS.map((kind) => [kind, registerPack(packOf(kind))]),
);
/** What the pack's version of an official card is called on the table. */
const twins = (kind: OfficialKind, id: string): [string, string][] => {
  const all = [
    ...Object.keys(ROLE_BY_ID),
    ...Object.keys(FACILITY_BY_ID),
    ...Object.keys(PATTERN_BY_ID),
    ...FAN_COMPANIES.map((c) => c.id),
  ].filter((v) => v.includes(hashes[kind]));
  const def = cards[kind][id];
  const own = [
    ...(def.roles ?? []),
    ...(def.facilities ?? []),
    ...(def.patterns ?? []),
    ...(def.company ? [def.company] : []),
  ].map((v) => v.id);
  return own.map((v, i) => {
    const found = all.filter((x) => x.endsWith(`-${v}`));
    found.sort((a, b) => a.length - b.length);
    return [i ? `o-${v}` : id, found[0]];
  });
};

const plain = (label: string) =>
  label
    .replace(/^(特殊行动 · [^·]+?) · .*$/, "$1")
    .replace(/^([^·]+ · [1-5] 级)：.*$/, "$1")
    .replace(/ · 剩 \d+$/, "")
    .replace(/^(完成整理|完成选择)$/, "完成");
const key = (a: {
  label: string;
  command: { type: string; optionId?: string };
}) =>
  `${a.command.type}|${/:(cash|resources|free)$/.test(a.command.optionId ?? "") ? a.command.optionId : plain(a.label)}`;
type Rename = (text: string) => string;
const choicesOf = (actions: LegalAction[], rename: Rename) =>
  actions
    .map((action) => ({ action, key: rename(key(action)) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
const sorted = (v: object | undefined) =>
  Object.fromEntries(
    Object.entries(v ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
const table = (g: GameState, rename: Rename) => ({
  at: [g.phase, g.round, g.lap, g.active, g.randomState],
  players: g.players.map((p) => ({
    wallet: p.wallet,
    city: p.city,
    cards: [p.hand, p.discard, p.selected, p.coveredFlows ?? [], p.removed],
    lasting: p.persistent.map((v) => sorted({ ...v, owners: v.owners ?? [] })),
    built: p.built,
    claims: p.claims,
    enterprise: sorted(
      Object.fromEntries(
        Object.entries(p.enterprise).map(([k, v]) => [rename(k), v]),
      ),
    ),
    awards: p.oripathy!.awards,
    used: p.roleUsedThisTurn,
  })),
  sites: g.sites,
  security: [g.oripathy!.security, g.oripathy!.contracts, g.oripathy!.lock],
  marker: g.oripathy!.gavial?.node ?? g.placeMarks?.[0]?.place ?? null,
  supply: [g.market, g.facilityDeck, g.extensions, g.first, g.firstOverride],
  total: g.finalScores.map((v) => v.total),
});

const IN_BUILT = { red: "mercenary", yellow: "excavator", blue: "trade" };
/** Brings the card onto the table, again and again, the same in both games. */
function bring(g: GameState, kind: OfficialKind, id: string, name: string) {
  const p = g.players[g.round % g.players.length];
  if (kind === "role") {
    const holds = (v: Player) =>
      [v.hand, v.discard, v.coveredFlows ?? [], [v.selected]].some((list) =>
        list.includes(name),
      ) || v.persistent.some((x) => x.roleId === name);
    g.operativeDeck = g.operativeDeck?.filter((v) => v !== name);
    if (g.players.some(holds)) return;
    for (const v of g.players) v.removed = v.removed.filter((r) => r !== name);
    if (p.selected) p.hand.push(p.selected);
    p.selected = name;
    p.revealed = false;
  }
  if (kind === "facility") {
    const instance = `${name}@${g.round}`;
    const old = g.market[0];
    g.market[0] = instance;
    if (old) g.facilityDeck.push(old);
    if (id === "o-settlement" && g.round > 1 && !p.built["11"])
      p.built["11"] = { cardId: name } as Player["built"][string];
  }
  if (kind === "pattern") {
    const { level, shape } = PATTERN_BY_ID[id];
    if (!g.patterns.includes(name)) g.patterns[0] = name;
    if (g.round > 1)
      p.claims.push({
        patternId: name,
        cells: [],
        cooldown: 0,
        uses: level === 2 ? 2 : -1,
      });
    if (g.round === 3 || g.round === 5)
      for (const [row, col, color] of shape)
        p.built[`${row * 3 + col}`] = {
          cardId: IN_BUILT[String(color).split("|")[0] as "red"],
        } as Player["built"][string];
  }
  if (kind === "company" && !g.activeEnterprises.includes(name)) {
    const [old] = g.activeEnterprises.splice(0, 1, name);
    for (const [i, v] of g.players.entries()) {
      delete v.enterprise[old];
      v.enterprise[name] = i % 3;
    }
    g.activeLab = 0;
  }
}

/** The same game with the card from blocks wherever the official one is. */
function swapped(
  g: GameState,
  kind: OfficialKind,
  pairs: [string, string][],
): GameState {
  let text = JSON.stringify(g);
  for (const [official, twin] of pairs)
    text = text.replace(
      new RegExp(
        `"${official}(@\\d+)?"${kind === "company" ? "" : "(?!:)"}`,
        "g",
      ),
      (_, copy = "") => `"${twin}${copy}"`,
    );
  return JSON.parse(text) as GameState;
}

async function play(kind: OfficialKind, id: string, seed: number, own = false) {
  const pairs = twins(kind, id);
  const name = own ? pairs[0][1] : id;
  const rename: Rename = (text) =>
    pairs.reduce((v, [official, twin]) => v.replaceAll(twin, official), text);
  const title = cards[kind][id].name;
  let g = createGame(
    ["甲", "乙", "丙", "丁"]
      // With three players the lab nobody starts with is drawn at random.
      .slice(0, 2 + (id === "rhine" ? (seed % 2) * 2 : seed % 3))
      .map((v) => ({ id: v, name: v })),
    { seed, oripathy: true, expansion: true },
  );
  if (own) g = swapped(g, kind, pairs);
  let r = seed * 7919 + 1;
  const random = () => (r = (r * 48271) % 2147483647) / 2147483647;
  const trail: { table: string; choices: string[]; did: string }[] = [];
  let dealt = 0;
  let did = "";
  let used = 0;
  for (let n = 0; g.phase !== "finished" && n < 6000; n++) {
    if (g.phase === "actions" && dealt < g.round && !g.decision) {
      dealt = g.round;
      g = structuredClone(g);
      for (const p of g.players) {
        for (const k of ["rock", "ore", "iron"] as const) p.wallet[k] += 4;
        p.wallet.cash += 18;
        p.wallet.prime += 1;
      }
      bring(g, kind, id, name);
    }
    let who = "";
    let actions: LegalAction[] = [];
    for (const p of g.players) {
      actions = getLegalActions(g, p.id);
      if (actions.length) {
        who = p.id;
        break;
      }
    }
    if (!who) throw new Error(`第 ${seed} 局走到 ${n} 步时没人能动：${did}`);
    const all = choicesOf(actions, rename);
    if (g.decision && all.length === 1) {
      g = applyCommand(g, who, all[0].action.command);
      continue;
    }
    trail.push({
      table: rename(JSON.stringify(table(g, rename))),
      choices: all.map((v) => v.key),
      did,
    });
    const me = g.players.find((p) => p.id === who)!;
    const wish = all.filter(
      (v) =>
        v.key.includes(title) ||
        v.key.includes(id) ||
        /宣告|执行$|连用/.test(v.key) ||
        (kind === "role" &&
          me.selected === name &&
          /使用|策略|计谋|^role/.test(v.key)) ||
        (kind === "facility" && /建设/.test(v.key)) ||
        (kind === "company" && /触发|提升/.test(v.key)),
    );
    const from = wish.length && random() < 0.75 ? wish : all;
    let pick = from[Math.floor(random() * from.length)];
    if (pick.action.command.type === "end" && all.length > 1)
      pick = all[Math.floor(random() * all.length)];
    did = pick.key;
    if (did.includes(title) || did.includes(id)) used++;
    g = applyCommand(g, who, pick.action.command);
    if (trail.length % 60 === 0) await setImmediate();
  }
  trail.push({
    table: rename(JSON.stringify(table(g, rename))),
    choices: [],
    did,
  });
  const sides = ["策略", "计谋"].map(
    (side) =>
      g.log
        .filter((v) => v.text.startsWith(`使用 ${title} · `))
        .filter((v) => v.text.includes(side)).length,
  );
  return { end: g.phase, trail, used, sides };
}

describe("用积木重做的官方卡和官方版逐步一致", () => {
  it.each(KINDS)("%s 都没有写错的地方", (kind) => {
    expect(inspect(packOf(kind))).toEqual([]);
  });
  it.each(
    KINDS.flatMap((kind) =>
      Object.entries(cards[kind]).map(([id, c]) => [c.name, kind, id] as const),
    ),
  )(
    "%s（%s）",
    async (_, kind, id) => {
      for (const seed of SEEDS) {
        const official = await play(kind, id, seed);
        const blocks = await play(kind, id, seed, true);
        const at = official.trail.findIndex(
          (v, i) =>
            v.table !== blocks.trail[i]?.table ||
            v.choices.join() !== blocks.trail[i].choices.join(),
        );
        if (at >= 0)
          expect({ seed, at, ...official.trail[at] }).toEqual({
            seed,
            at,
            ...blocks.trail[at],
          });
        expect(official.end).toBe("finished");
        expect(blocks.trail.length).toBe(official.trail.length);
        expect(trouble).toEqual([]);
      }
    },
    60000,
  );
});
