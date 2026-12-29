import { useEffect } from "react";
import { assetUrl } from "../resource-media.ts";
import { highResolutionArt } from "../art.ts";
import {
  ENTERPRISE_IMAGES,
  FACILITY_BY_ID,
  ROLE_BY_ID,
} from "../../../../packages/rules/src/data.ts";
import {
  ALL_ENTREPRENEURS,
  oripathyArt,
  oripathyEnterpriseImage,
} from "../../../../packages/rules/src/oripathy-data.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { entrepreneurPresentation } from "../entrepreneur.ts";

/** Kept, or the browser lets the files go again. */
const held = new Map<string, HTMLImageElement>();

/** The cards the windows of this table will show, the soonest needed first. */
function artOf(game: PlayerView): string[] {
  const me = game.players.find((p) => p.id === game.me);
  const roles = [
    ...(me?.hand ?? []),
    ...(me?.persistent.map((v) => v.roleId) ?? []),
  ].map((id) => ROLE_BY_ID[id]?.image);
  const files = game.players.flatMap((p) => {
    const who = ALL_ENTREPRENEURS.find(
      (v) => v.id === p.oripathy?.entrepreneur,
    );
    return [
      entrepreneurPresentation(p).avatar,
      ...(who
        ? [
            oripathyArt(who.face),
            ...(p.oripathy?.dilemmas ?? []).map((d) =>
              oripathyArt(
                who.dilemmas[(d.round - 1) / 2] +
                  (d.side === "B" ? "-back" : ""),
              ),
            ),
          ]
        : []),
    ];
  });
  const boards = game.activeEnterprises.map((id) =>
    highResolutionArt(
      (game.oripathy && oripathyEnterpriseImage(id)) || ENTERPRISE_IMAGES[id],
    ),
  );
  const facilities = [
    ...game.market,
    ...game.players.flatMap((p) => Object.values(p.built).map((b) => b.cardId)),
  ].map((id) => FACILITY_BY_ID[id.split("@")[0]]?.image);
  return [
    ...new Set(
      [...roles, ...files, ...facilities, ...boards].filter(
        (src): src is string => !!src,
      ),
    ),
  ];
}

/**
 * Fetches those cards ahead, one at a time while nothing else is going on, so
 * a window opens with its pictures in place instead of grey boxes first.
 */
export function useWarmArt(on: boolean, game: PlayerView | null | undefined) {
  const wanted = on && game ? artOf(game).join("\n") : "";
  useEffect(() => {
    if (!wanted) return;
    const list = wanted.split("\n").filter((src) => !held.has(src));
    let timer = 0;
    const next = () => {
      const src = list.shift();
      if (!src) return;
      if (document.hidden) {
        list.unshift(src);
        timer = window.setTimeout(next, 2000);
        return;
      }
      const img = new Image();
      held.set(src, img);
      img.onload = img.onerror = () => {
        timer = window.setTimeout(next, 40);
      };
      img.src = assetUrl(src);
    };
    timer = window.setTimeout(next, 900);
    return () => clearTimeout(timer);
  }, [wanted]);
}
