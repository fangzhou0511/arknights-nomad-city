import { fanExpert } from "../../../packages/rules/src/fan/index.ts";
import { PLAYER_COLORS } from "../../../packages/rules/src/data.ts";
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

/** Nobody is printed for a fifth and sixth seat: a plain figure in its colour. */
const figure = (seat: number) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><rect width="300" height="400" fill="#4a4a42"/><path d="M0 400V250L300 90v310z" fill="${PLAYER_COLORS[seat]}" opacity=".45"/><path d="M150 52c40 0 62 30 62 70 0 30-12 56-30 70v26c0 14 84 30 100 74 8 26 10 70 10 108H8c0-38 2-82 10-108 16-44 100-60 100-74v-26c-18-14-30-40-30-70 0-40 22-70 62-70z" fill="#1d211f"/></svg>`,
  )}`;

/** Seat colours stay fixed; the selected identity determines every portrait. */
export function entrepreneurPresentation(player: IdentityPlayer) {
  const identity = ALL_ENTREPRENEURS.find(
    (who) => who.id === player.oripathy?.entrepreneur,
  );
  const portraits = fanExpert(identity?.id)?.portraits;
  const index = identity ? PORTRAITS[identity.id] : player.seat;
  const art = (kind: string) =>
    !identity && player.seat > 3
      ? figure(player.seat)
      : index === undefined
        ? oripathyArt(identity!.face)
        : `/assets/${kind}-${index}.webp`;
  return {
    identity,
    id: identity?.id ?? `seat-${player.seat}`,
    name: identity?.name ?? "企业家",
    avatar: art("avatar"),
    portrait: art("entrepreneur"),
    bust: art("entrepreneur-bust"),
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
