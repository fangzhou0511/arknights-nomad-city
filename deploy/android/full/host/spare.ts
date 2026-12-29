// 给客人备一份「他自己回合」的局面：信号断几秒时，他的手机拿这份先算自己的操作。
// 别人的手牌、盖着的牌和所有牌堆都重新洗过，和人机推演用的是同一个办法，看不出真的是什么。
import { determinize } from "@pkg/packages/rules/src/bot-lookahead.ts";
import type { GameState } from "@pkg/packages/rules/src/types.ts";

const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
function shuffle(cards: string[]) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
}

/** 不轮到他，或者有别人的事夹在中间，就没有。 */
export function spareState(
  game: GameState | null,
  me: string,
): { log: number; state: GameState } | null {
  if (!game || game.phase !== "actions" || game.parallel) return null;
  if (game.players[game.active]?.id !== me) return null;
  if (game.decision && game.decision.playerId !== me) return null;
  if (game.queue.some((step) => step.actor && step.actor !== me)) return null;
  // 回退用的旧局面里有真牌，日志里有别人的私密记录，都不给。
  const { rollback, log, ...bare } = game;
  const state = determinize({ ...bare, log: [] } as GameState, me, random);
  for (const piles of Object.values(state.companyDecks ?? {}))
    for (const pile of Object.values(piles)) shuffle(pile);
  state.scheduled = state.scheduled.filter(
    ({ step }) => !step.actor || step.actor === me,
  );
  for (const p of state.players) {
    if (p.id === me) continue;
    if (p.prediction && !p.prediction.public) delete p.prediction;
    for (const one of Object.values(p.instructions ?? {}))
      one.roles = one.roles.map(() => "hidden");
  }
  return { log: log.length, state };
}
