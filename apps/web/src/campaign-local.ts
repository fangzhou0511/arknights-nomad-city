/** The campaign archive is local to this device. Save the chapter game,
 * entry snapshots and unlocked routes together, checking the revision on disk. */
import type { CardPack } from "../../../packages/rules/src/mods/pack.ts";
import type {
  CampaignDef,
  Chapter,
  Exit,
} from "../../../packages/rules/src/mods/campaign.ts";
import { createGame } from "../../../packages/rules/src/engine.ts";
import { ORIPATHY_RULES_VERSION } from "../../../packages/rules/src/oripathy-data.ts";
import { RULES_VERSION } from "../../../packages/rules/src/data.ts";
import { moduleId } from "../../../packages/rules/src/mods/register.ts";
import {
  statusStacks,
  setTrialStatus,
} from "../../../packages/rules/src/mods/status.ts";
import { valueError } from "../../../packages/rules/src/mods/variables.ts";
import type { GameState, Reward } from "../../../packages/rules/src/types.ts";
import { fanMode } from "../../../packages/shared/fan-cards.ts";
import { checkSelection } from "./workshop-check.ts";
export type Edition = { hash: string; pack: CardPack; c: CampaignDef };
type Carry = {
  wallet: Reward;
  roles: string[];
  statuses: [string, number][];
  choices: [string, number | boolean][];
};
type Entry = {
  id: string;
  title: string;
  scenario: string;
  seed: number;
  carry: Carry;
  attempts: number;
};
type Session = {
  chapter: string;
  attempt: number;
  game: GameState;
  resolved?: string;
};
export type Profile = {
  id: string;
  rev: number;
  name: string;
  hash: string;
  campaign: string;
  chapters: Entry[];
  run?: Session;
  log: string[];
};
function uid() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
}
async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("nomad-campaigns", 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore("archives", { keyPath: "id" });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}
export async function profiles(): Promise<Profile[]> {
  const db = await database();
  try {
    return await new Promise<Profile[]>((resolve, reject) => {
      const req = db.transaction("archives").objectStore("archives").getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}
export async function persist(p: Profile): Promise<Profile> {
  const db = await database();
  try {
    return await new Promise<Profile>((resolve, reject) => {
      const tx = db.transaction("archives", "readwrite");
      const store = tx.objectStore("archives");
      const next = { ...p, rev: p.rev + 1 };
      const old = store.get(p.id);
      old.onsuccess = () => {
        if ((old.result?.rev ?? 0) !== p.rev) {
          reject(Error("档案已在另一窗口更新，请返回战役目录重新打开"));
          tx.abort();
          return;
        }
        try {
          store.put(next);
        } catch (e) {
          reject(e);
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(next);
      tx.onabort = () =>
        reject(tx.error ?? Error("档案写入失败，请检查本机存储空间"));
    });
  } finally {
    db.close();
  }
}
function snapshot(
  d: Chapter,
  carry: Carry = { wallet: {}, roles: [], statuses: [], choices: [] },
): Entry {
  return {
    id: d.id,
    title: d.title,
    scenario: d.scenario,
    attempts: 0,
    seed: crypto.getRandomValues(new Uint32Array(1))[0] || 1,
    carry,
  };
}
export function fresh(ed: Edition, name: string): Profile {
  return {
    id: uid(),
    name,
    rev: 0,
    hash: ed.hash,
    campaign: ed.c.id,
    log: [],
    chapters: [snapshot(ed.c.chapters[0])],
  };
}
function script(ed: Edition, d: Chapter) {
  const card = ed.pack.cards.find((v) => v.id === d.scenario);
  if (!card?.scenario) throw Error("剧本缺失，请检查已安装版本");
  return card;
}
function bind(ed: Edition, p: Profile, id: string) {
  const chapter = ed.c.chapters.find((d) => d.id === id);
  const entry = p.chapters.find((t) => t.id === id);
  if (
    !entry ||
    !chapter ||
    p.hash !== ed.hash ||
    p.campaign !== ed.c.id ||
    entry.scenario !== chapter.scenario
  )
    throw Error("章节未解锁或卡包版本不符");
  return { entry, chapter };
}
export function compatible(game: GameState) {
  return (
    game.rulesVersion ===
    (game.oripathy ? ORIPATHY_RULES_VERSION : RULES_VERSION)
  );
}
function validCarry(
  ed: Edition,
  d: Chapter,
  value: Carry,
  lines: string[] = [],
): Carry {
  const card = script(ed, d);
  const dropped = (key: string) => lines.push(d.title + " · 不再继承 " + key);
  const wallet: Reward = {};
  for (const k of ed.c.resources ?? [])
    if (value.wallet[k]) wallet[k] = value.wallet[k];
  for (const k of Object.keys(value.wallet))
    if (!Object.hasOwn(wallet, k)) dropped(k);
  const roles = value.roles.filter((k) => {
    if (ed.c.roles?.includes(k)) return true;
    dropped(k);
    return false;
  });
  const statuses: Carry["statuses"] = [];
  for (const [k, v] of value.statuses) {
    const stat = card.statuses?.find(
      (t) => t.name === k && (t.host ?? "player") === "player",
    );
    if (!ed.c.statuses?.includes(k) || !stat) {
      dropped(k);
      continue;
    }
    const n = Math.min(v, stat.cap ?? 1);
    if (n !== v) lines.push(d.title + " · " + k + " " + v + " → " + n);
    statuses.push([k, n]);
  }
  const choices: Carry["choices"] = [];
  for (const [k, v] of value.choices) {
    const z = card.zones?.[k];
    if (
      !ed.c.choices?.includes(k) ||
      !z?.variable ||
      (z.variable.type !== "int" && z.variable.type !== "bool") ||
      z.variable.life !== "game" ||
      z.see === "self" ||
      z.variable.shared ||
      z.variable.countdown ||
      valueError(z.variable, v)
    ) {
      dropped(k);
      continue;
    }
    choices.push([k, v]);
  }
  return { wallet, roles, statuses, choices };
}
export function migrate(p: Profile, ed: Edition) {
  if (p.campaign !== ed.c.id || p.hash === ed.hash)
    throw Error("请选择同一战役的其他版本");
  const lines = [
    "版本 " + p.hash + " → " + ed.hash,
    "另建档案，原档保留。局内进度不能跨版本，进行中的章节改从入口快照开始。",
  ];
  const chapters: Entry[] = [];
  for (const t of p.chapters) {
    const d = ed.c.chapters.find((x) => x.id === t.id);
    if (!d) {
      lines.push("移除章节 " + t.id + " · " + t.title);
      continue;
    }
    lines.push(
      "保留 " +
        t.id +
        " · " +
        t.title +
        " → " +
        d.title +
        "（" +
        t.scenario +
        " → " +
        d.scenario +
        "）",
    );
    const interrupted = p.run?.chapter === t.id && !p.run.resolved;
    chapters.push({
      ...t,
      title: d.title,
      scenario: d.scenario,
      carry: validCarry(ed, d, t.carry, lines),
      attempts: interrupted ? Math.max(0, t.attempts - 1) : t.attempts,
    });
  }
  const first = ed.c.chapters[0];
  if (!chapters.some((t) => t.id === first.id)) {
    chapters.unshift(snapshot(first));
    lines.push("解锁新起点 " + first.title);
  }
  for (const d of ed.c.chapters)
    if (!chapters.some((t) => t.id === d.id)) lines.push("尚未解锁 " + d.title);
  const profile: Profile = {
    ...p,
    id: uid(),
    name: p.name + " · 迁移",
    rev: 0,
    hash: ed.hash,
    chapters,
    run: undefined,
    log: [...p.log, lines[0]],
  };
  return { profile, lines };
}
export function begin(p: Profile, ed: Edition, id: string): Profile {
  const { chapter: d, entry } = bind(ed, p, id);
  if (p.run && !p.run.resolved && p.run.chapter !== id)
    throw Error("请先完成当前章节");
  if (entry.attempts && !d.retry) throw Error("本章不允许重试");
  const cards = ed.pack.cards
    .filter((v) => !v.scenario || v.id === d.scenario)
    .map((v) => moduleId(ed.hash, v.id));
  const { blocked, final } = checkSelection([{ cards, name: ed.pack.name }]);
  if (blocked.length) throw Error(blocked.join(" · "));
  const game = createGame(
    Array.from({ length: d.seats }, (_, i) => ({
      id: "local-" + i,
      name: i ? "人机 " + i : p.name,
    })),
    {
      ...fanMode(final, { expansion: true, oripathy: false, expert: false }),
      seed: entry.seed,
      fanCards: final,
    },
    (game) => {
      const module = moduleId(ed.hash, d.scenario);
      if (game.script !== module) throw Error("未载入本章剧本");
      const hero = game.players[0];
      const carry = validCarry(ed, d, entry.carry);
      for (const k of ed.c.resources ?? [])
        hero.wallet[k] += carry.wallet[k] ?? 0;
      for (const name of carry.roles) {
        const key = "fan-m" + ed.hash + "-" + name;
        if (
          game.players.some((t) =>
            [
              ...t.hand,
              ...t.discard,
              t.selected,
              ...t.persistent.map((r) => r.roleId),
            ].includes(key),
          )
        )
          continue;
        game.operativeDeck = game.operativeDeck.filter((k) => k !== key);
        hero.hand.push(key);
      }
      for (const [k, v] of carry.statuses) {
        const stat = script(ed, d).statuses!.find((t) => t.name === k)!;
        setTrialStatus(game, module, hero, stat, v);
      }
      for (const [k, v] of carry.choices)
        ((hero.fanState ??= {})[module] ??= {})[k] = v;
    },
  );
  const attempt = entry.attempts + 1;
  return {
    ...p,
    chapters: p.chapters.map((v) =>
      v === entry ? { ...v, attempts: attempt } : v,
    ),
    run: { chapter: id, attempt, game },
  };
}
function choice(game: GameState, ed: Edition, d: Chapter, key: string) {
  return (
    game.players[0].fanState?.[game.script!]?.[key] ??
    script(ed, d).zones?.[key]?.start
  );
}
export function outcome(ed: Edition, p: Profile) {
  const run = p.run;
  if (!run || run.game.phase !== "finished" || run.resolved) return;
  const g = run.game;
  const { chapter: d } = bind(ed, p, run.chapter);
  const hero = g.players[0];
  const won = g.outcome?.won ?? g.winners.includes(hero.id);
  function qualifies(e: Exit) {
    switch (e.when) {
      case "always":
        return true;
      case "win":
        return won;
      case "loss":
        return !won;
      case "choice":
        return String(choice(g, ed, d, e.key!)) === e.value;
      case "quest":
      case "failed":
        return (
          hero.fanState?.[g.script!]?.[".quest." + e.key] ===
          (e.when === "quest" ? "已完成" : "已失败")
        );
      case "entity":
        return g.modEntities?.some(
          (t) =>
            t.module === g.script &&
            t.type === e.key &&
            (t.owner === hero.id || t.owner === null),
        );
    }
  }
  return { won, chapter: d, options: d.exits.filter(qualifies) };
}
export function settle(p: Profile, ed: Edition, index: number): Profile {
  const result = outcome(ed, p),
    run = p.run;
  if (!result || !run) throw Error("此局未结束或已经结算");
  const { options, chapter: d, won } = result;
  const selected = options[index];
  if (options.length && !selected) throw Error("请选择当前可用的路线");
  const dest = ed.c.chapters.find((t) => t.id === selected?.to);
  const g = run.game,
    hero = g.players[0],
    c = ed.c;
  const chapters = [...p.chapters];
  const notes: string[] = [];
  if (dest && !chapters.some((t) => t.id === dest.id)) {
    const carry: Carry = { wallet: {}, roles: [], statuses: [], choices: [] };
    for (const k of c.resources ?? [])
      if (hero.wallet[k] > 0) carry.wallet[k] = hero.wallet[k];
    const cards = [
      ...hero.hand,
      ...hero.discard,
      hero.selected,
      ...hero.persistent.map((v) => v.roleId),
    ];
    for (const k of c.roles ?? [])
      if (cards.includes("fan-m" + ed.hash + "-" + k)) carry.roles.push(k);
    for (const k of c.statuses ?? []) {
      const n = statusStacks(g, g.script!, hero.id, k);
      if (n > 0) carry.statuses.push([k, n]);
    }
    for (const k of c.choices ?? []) {
      const z = script(ed, d).zones?.[k];
      if (
        !z?.variable ||
        (z.variable.type !== "int" && z.variable.type !== "bool") ||
        z.variable.life !== "game" ||
        z.variable.shared ||
        z.variable.countdown ||
        z.see === "self"
      )
        continue;
      const v = choice(g, ed, d, k);
      if (typeof v === "number" || typeof v === "boolean")
        carry.choices.push([k, v]);
    }
    chapters.push(snapshot(dest, validCarry(ed, dest, carry, notes)));
  }
  const msg = [
    d.title + " #" + run.attempt,
    won ? "胜利" : "失败",
    selected?.label,
    selected?.ending ?? dest?.title ?? "未达成后续条件",
    ...notes,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    ...p,
    chapters,
    log: [...p.log, msg],
    run: { ...run, resolved: msg },
  };
}
