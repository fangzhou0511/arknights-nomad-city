import { useLayoutEffect, useRef } from "react";
import {
  ROLE_BY_ID,
  FACILITY_BY_ID,
} from "../../../../packages/rules/src/data.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { assetUrl } from "../resource-media.ts";
import { backImage } from "../components/CoveredBacks.tsx";
import { motionLevel } from "./gesture.ts";
import { skipRival } from "./rival-mode.ts";
import { isNextStep } from "./live-step.ts";

function visible(node: Element | null) {
  const r = node?.getBoundingClientRect();
  if (
    !r ||
    !r.width ||
    !r.height ||
    r.right <= 0 ||
    r.bottom <= 0 ||
    r.left >= innerWidth ||
    r.top >= innerHeight
  )
    return;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
type Point = NonNullable<ReturnType<typeof visible>>;
function capture() {
  const places = new Map<string, Point>();
  for (const n of document.querySelectorAll<HTMLElement>(
    ".hand-slot[data-role],[data-build-id],[data-art],.selected-role,.fan-toggle",
  )) {
    const rect = visible(n);
    if (rect)
      places.set(
        n.dataset.role ?? n.dataset.buildId ?? n.dataset.art ?? n.classList[0],
        rect,
      );
  }
  return places;
}
export function useCardFlights(
  game: PlayerView | null | undefined,
  room: string | null,
) {
  const last = useRef({ game, room }),
    places = useRef(new Map<string, Point>());
  useLayoutEffect(() => {
    if (!room) return;
    const remember = () => {
      if (motionLevel() === "off") return;
      for (const [key, point] of capture()) places.current.set(key, point);
    };
    document.addEventListener("click", remember, true);
    return () => document.removeEventListener("click", remember, true);
  }, [room]);
  useLayoutEffect(() => {
    const prev = last.current;
    last.current = { game, room };
    const starts = places.current;
    places.current = new Map();
    const level = motionLevel();
    if (
      !game ||
      !room ||
      room !== prev.room ||
      document.hidden ||
      level === "off" ||
      !isNextStep(prev.game, game)
    )
      return;
    const before = prev.game!.players.find((p) => p.id === game.me),
      me = game.players.find((p) => p.id === game.me);
    if (!before || !me) return;
    const now = capture();
    const cleanup: Array<() => void> = [];
    const used = new Set<string>();
    function fly(
      kind: string,
      id: string,
      image: string,
      selector: string,
      from?: Point,
      flip = false,
    ) {
      if (!image || used.has(id)) return;
      used.add(id);
      const dest = document.querySelector(selector);
      const to = visible(dest);
      const origin =
        from ??
        starts.get(id) ??
        starts.get(image) ??
        now.get(id) ??
        now.get(image);
      if (!to && !origin) return;
      if (!to || !origin || level === "calm") {
        const local = to ? dest : document.querySelector(city);
        const a = local?.animate(
          [{ filter: "brightness(1.65)" }, { filter: "brightness(1)" }],
          160,
        );
        if (a) cleanup.push(() => a.cancel());
        return;
      }
      const img = new Image();
      img.src = assetUrl(image);
      img.alt = "";
      img.dataset.flight = kind;
      img.style.cssText =
        "position:fixed;pointer-events:none;z-index:2147483645;width:44px;height:60px;object-fit:contain;left:-22px;top:-30px;border-radius:4px";
      (document.querySelector("dialog[open]") ?? document.body).append(img);
      const pose = (x: number, y: number, s: number) =>
        "translate3d(" + x + "px," + y + "px,0) scale(" + s + ")";
      const a = img.animate(
        [
          { transform: pose(origin.x, origin.y, 0.82) },
          {
            transform:
              pose(
                (origin.x + to.x) / 2,
                Math.max(32, (origin.y + to.y) / 2 - 32),
                1,
              ) + (flip ? " rotateY(85deg)" : ""),
            offset: 0.45,
          },
          { transform: pose(to.x, to.y, 0.55), opacity: 0 },
        ],
        { duration: 300, easing: "ease-out" },
      );
      a.onfinish = () => img.remove();
      cleanup.push(() => {
        a.cancel();
        img.remove();
      });
    }
    const city = "[data-city-anchor]";
    const shown = (s: string, fallback: string) =>
      visible(document.querySelector(s)) ? s : fallback;
    const seat = (id: string) => '[data-seat-id="' + CSS.escape(id) + '"]';
    for (const p of game.players) {
      const old = prev.game!.players.find((v) => v.id === p.id);
      if (!old) continue;
      const own = p.id === game.me;
      if (!own && skipRival()) continue;
      (p.coveredBacks ?? [])
        .slice(old.coveredBacks?.length ?? 0)
        .forEach((back, i) => {
          const rival = '[data-rival-id="' + CSS.escape(p.id) + '"]';
          const key = own
            ? i === 0 && p.selected !== before.selected
              ? p.selected
              : p.coveredFlows?.find((v) => !before.coveredFlows?.includes(v))
            : null;
          fly(
            "cover",
            key || "back-" + p.seat + "-" + i,
            backImage(back, p.seat),
            own
              ? shown(".selected-role", city)
              : shown(seat(p.id) + " .covered-back", rival),
            own
              ? (starts.get(key ?? "") ??
                  starts.get("fan-toggle") ??
                  visible(document.querySelector(".fan-toggle")))
              : visible(
                  document.querySelector(shown(seat(p.id), rival) + " img"),
                ),
            true,
          );
        });
    }
    for (const id of me.hand)
      if (!before.hand.includes(id))
        fly(
          "hand",
          id,
          ROLE_BY_ID[id]?.image,
          visible(
            document.querySelector(
              '.hand-slot[data-role="' + CSS.escape(id) + '"]',
            ),
          )
            ? '.hand-slot[data-role="' + CSS.escape(id) + '"]'
            : ".fan-toggle",
        );
    for (const { roleId: id } of me.persistent)
      if (!before.persistent.some((v) => v.roleId === id))
        fly(
          "stay",
          id,
          ROLE_BY_ID[id]?.image,
          shown(seat(me.id) + ' [data-role="' + CSS.escape(id) + '"]', city),
          starts.get(id) ??
            starts.get("selected-role") ??
            now.get("selected-role"),
        );
    for (const id of me.discard)
      if (!before.discard.includes(id))
        fly(
          "discard",
          id,
          ROLE_BY_ID[id]?.image,
          shown(seat(me.id), city),
          starts.get(id) ??
            starts.get("selected-role") ??
            now.get("selected-role"),
        );
    for (const [cell, b] of Object.entries(me.built)) {
      if (before.built[cell]?.cardId === b.cardId) continue;
      const key = [...starts.keys(), ...now.keys()].find(
        (k) => k.split("@")[0] === b.cardId,
      );
      fly(
        "build",
        key ?? b.cardId,
        FACILITY_BY_ID[b.cardId]?.image,
        shown(".mini-city span:nth-child(" + (+cell + 1) + ")", city),
      );
    }
    const stop = () => cleanup.splice(0).forEach((f) => f());
    document.addEventListener("visibilitychange", stop);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", stop);
    };
  }, [game?.revision, room]);
}
