import {
  PATTERN_BY_ID,
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../packages/rules/src/data.ts";
import { patternMatches } from "../../../packages/rules/src/engine.ts";
import {
  fanExpert,
  fanRoleLasting,
} from "../../../packages/rules/src/fan/index.ts";
import type {
  GameState,
  Player,
  PlayerView,
  Resource,
  Wallet,
} from "../../../packages/rules/src/types.ts";

/** Whether the payment asks again, so the price on the button can still drop. */
function asksAgain(game: PlayerView, mode: string) {
  if (mode !== "resources") return false;
  const me = game.players.find((p) => p.id === game.me)!;
  return (
    me.persistent.some(
      (v) =>
        v.markers > 0 &&
        (v.roleId === "passenger" || fanRoleLasting(v.roleId)?.paysBasics),
    ) ||
    // Which facility it is may matter; then no number is promised either.
    game.players.some(
      (p) =>
        fanExpert(p.oripathy?.entrepreneur ?? null)?.swaps?.(
          p as unknown as Player,
          game as unknown as GameState,
          game.me,
        ).length,
    ) ||
    game.players.some(
      (p) =>
        p.id !== game.me &&
        (fanExpert(p.oripathy?.entrepreneur ?? null)?.subsidy?.(
          p as unknown as Player,
          game as unknown as GameState,
        ) ||
          (p.oripathy?.entrepreneur === "martin" &&
            p.oripathy.dilemmas.some((d) => d.round === 5))),
    )
  );
}

/**
 * What is left after paying a build option, read from the price the rules put
 * on it. Null while a later step still settles the price: then no number is
 * promised. The facility's own entry effect is not counted.
 */
export function walletAfterBuild(
  game: PlayerView,
  price: string,
  mode: string,
): Wallet | null {
  const me = game.players.find((p) => p.id === game.me)!;
  if (mode === "free") return { ...me.wallet };
  if (asksAgain(game, mode)) return null;
  const names = new Map(RESOURCES.map((r) => [RESOURCE_NAMES[r], r]));
  const left = { ...me.wallet };
  for (const part of price.replace(/（.*$/, "").split("、")) {
    if (part === "免费") continue;
    const [, amount, name] = /^(\d+) (.+)$/.exec(part) ?? [];
    const type: Resource | undefined = names.get(name);
    if (!type) return null;
    left[type] -= Number(amount);
    if (left[type] < 0) return null;
  }
  return left;
}

/** Each pattern on offer: formed already, or formed by building in which cells. */
export function patternChances(
  game: PlayerView,
  instance: string,
  cells: string[],
) {
  const me = game.players.find((p) => p.id === game.me)!;
  const cardId = instance.split("@")[0];
  const forms = (built: typeof me.built, id: string) =>
    patternMatches({ ...me, built } as unknown as Player, id).length > 0;
  return game.patterns
    .filter((id) => PATTERN_BY_ID[id])
    .map((id) => {
      const now = forms(me.built, id);
      return {
        id,
        now,
        after:
          instance && !now
            ? cells.filter((c) =>
                forms({ ...me.built, [c]: { cardId, used: false } }, id),
              )
            : [],
        claimed: me.claims.some((c) => c.patternId === id),
      };
    });
}

export type BuildPaymentPreview = {
  kind: "free" | "pending" | "fixed";
  label: string;
  changes: { resource: Resource; before: number; after: number }[];
};

/** Separate payment balance preview from the card's own entry effect. */
export function describePayment(
  game: PlayerView,
  price: string,
  mode: string,
): BuildPaymentPreview {
  if (mode === "free") {
    return {
      kind: "free",
      label: "免费 · 余额不变",
      changes: [],
    };
  }
  const before = game.players.find((p) => p.id === game.me)!.wallet;
  const after = walletAfterBuild(game, price, mode);
  if (!after) {
    return {
      kind: "pending",
      label: "待抵扣",
      changes: [],
    };
  }
  const changes = RESOURCES.filter((r) => after[r] !== before[r]).map((r) => ({
    resource: r,
    before: before[r],
    after: after[r],
  }));
  return {
    kind: "fixed",
    label: changes.length ? "付款后" : "余额不变",
    changes,
  };
}
