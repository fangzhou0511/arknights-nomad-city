/** A small table where one player has the entrepreneur a test is about. */
import { afterEach, expect } from "vitest";
import {
  applyCommand,
  createGame,
  getLegalActions,
  projectView,
} from "../../packages/rules/src/engine.ts";
import { chooseBotCommand } from "../../packages/rules/src/bot.ts";
import type { Block } from "../../packages/rules/src/mods/blocks.ts";
import {
  packTrouble,
  type ExpertDef,
  type ModuleDef,
  type PieceDef,
} from "../../packages/rules/src/mods/compile.ts";
import {
  inspect,
  PACK_FORMAT,
  type CardPack,
} from "../../packages/rules/src/mods/pack.ts";
import {
  moduleId,
  registerPack,
} from "../../packages/rules/src/mods/register.ts";
import { emptyPack, newCard } from "../../apps/web/src/creator/model.ts";
import type { GameState } from "../../packages/rules/src/types.ts";

const SEATS = ["a", "b", "c"].map((id) => ({ id, name: id }));
const trouble: string[] = [];
const note = (_: string, text: string) => void trouble.push(text);
packTrouble.add(note);
afterEach(() => expect(trouble.splice(0)).toEqual([]));

/** An entrepreneur whose one main action does what a test is about. */
export function expert(
  pieces: Record<string, PieceDef>,
  blocks: Block[],
  more: Partial<ExpertDef> = {},
): ModuleDef {
  const card = newCard(emptyPack(), "entrepreneur");
  return {
    ...card,
    id: "tester",
    ...(Object.keys(pieces).length ? { pieces } : {}),
    expert: {
      ...card.expert!,
      id: "tester",
      name: "测试员",
      image: "/assets/oripathy/1403.webp",
      dilemmas: card.expert!.dilemmas.map((d) => ({
        ...d,
        image: "/assets/oripathy/1381.webp",
      })) as ExpertDef["dilemmas"],
      on: {},
      scores: [],
      actions: [{ id: "go", label: "试一下", timing: "main", do: blocks }],
      ...more,
    },
  };
}
export const packOf = (...cards: ModuleDef[]): CardPack => ({
  format: PACK_FORMAT,
  name: "测试",
  images: {},
  cards,
});
export const actor = (g: GameState) =>
  g.players.find((p) => getLegalActions(g, p.id).length)?.id;
/** A table where the first player to act has the tested entrepreneur. */
export function table(card: ModuleDef, seed = 5, ...others: ModuleDef[]) {
  const pack = packOf(card, ...others);
  expect(inspect(pack)).toEqual([]);
  const hash = registerPack(pack);
  let g = createGame(SEATS, {
    seed,
    oripathy: true,
    expert: true,
    fanCards: [card, ...others].map((c) => moduleId(hash, c.id)),
  });
  while (g.phase !== "actions" || g.decision || g.queue.length) {
    const id = actor(g)!;
    const own = getLegalActions(g, id).find((a) => a.label.includes("测试员"));
    g = applyCommand(
      g,
      id,
      own?.command ?? chooseBotCommand(projectView(g, id))!,
    );
  }
  g = structuredClone(g);
  const me = g.players[g.active];
  const holder = g.players.find((p) =>
    p.oripathy!.entrepreneur?.endsWith("tester"),
  );
  if (holder && holder !== me) {
    const mine = me.oripathy!;
    me.oripathy = holder.oripathy;
    holder.oripathy = mine;
  } else if (!holder) {
    me.oripathy!.entrepreneur = `fan-m${hash}-tester`;
  }
  Object.assign(me.wallet, { rock: 9, ore: 9, iron: 9, prime: 3, cash: 99 });
  return { g, me: me.id, kind: `${moduleId(hash, card.id)}/`, hash };
}
export const player = (g: GameState, id: string) =>
  g.players.find((p) => p.id === id)!;

export const wallet = (g: GameState, id: string) => player(g, id).wallet;
/** Answers for whoever is asked: by label, else by declining or the first. */
export function settle(g: GameState, ...answers: string[]) {
  const asked: string[] = [];
  for (let n = 0; g.decision && n < 200; n++) {
    const id = actor(g)!;
    const all = getLegalActions(g, id);
    if (g.decision) asked.push(`${id}|${g.decision.title}`);
    const at = answers.findIndex((v) => all.some((a) => a.label.includes(v)));
    const [want] = at < 0 ? [] : answers.splice(at, 1);
    const pick = want
      ? all.find((a) => a.label.includes(want))!
      : (all.find((a) => /^(?:不换|跳过|照常支付)/.test(a.label)) ?? all[0]);
    g = applyCommand(g, id, pick.command);
  }
  return { g, asked };
}
export const go = (g: GameState, id: string, ...answers: string[]) =>
  settle(
    applyCommand(
      g,
      id,
      getLegalActions(g, id).find((a) => a.label.includes("试一下"))!.command,
    ),
    ...answers,
  );
