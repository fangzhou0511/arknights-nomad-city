import { fanExpert } from "../../../packages/rules/src/fan/index.ts";
import {
  ALL_ENTREPRENEURS,
  oripathyArt,
} from "../../../packages/rules/src/oripathy-data.ts";

type IdentityPlayer = {
  seat: number;
  oripathy?: { entrepreneur: string | null };
};
const PORTRAITS: Partial<
  Record<(typeof ALL_ENTREPRENEURS)[number]["id"], number>
> = {
  thiago: 0,
  martin: 1,
  paul: 2,
  agnes: 3,
};

/** Seat colours stay fixed; the selected identity determines every portrait. */
export function entrepreneurPresentation(player: IdentityPlayer) {
  const identity = ALL_ENTREPRENEURS.find(
    (who) => who.id === player.oripathy?.entrepreneur,
  );
  const portraits = fanExpert(identity?.id)?.portraits;
  const index = identity ? PORTRAITS[identity.id] : player.seat;
  return {
    identity,
    id: identity?.id ?? `seat-${player.seat}`,
    name: identity?.name ?? "企业家",
    avatar:
      index === undefined
        ? oripathyArt(identity!.face)
        : `/assets/avatar-${index}.webp`,
    portrait:
      index === undefined
        ? oripathyArt(identity!.face)
        : `/assets/entrepreneur-${index}.webp`,
    bust:
      index === undefined
        ? oripathyArt(identity!.face)
        : `/assets/entrepreneur-bust-${index}.webp`,
    ...portraits,
    fallback: portraits && identity ? oripathyArt(identity.face) : undefined,
    silhouette: identity?.id === "pioneer",
  };
}

/** A seat's name, then the entrepreneur it plays once one is drafted. */
export function entrepreneurTitle(player: IdentityPlayer & { name: string }) {
  const { identity } = entrepreneurPresentation(player);
  return identity ? `${player.name} · ${identity.name}` : player.name;
}
