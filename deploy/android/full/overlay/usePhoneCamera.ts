import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

import { keepCamera, keptCamera } from "./phone/places.ts";

const FAR = 2.6;
/** A finger covers about this much around the point it reports. */
const REACH = 26;
/** Within this many pixels, two places are equally likely to be meant. */
const DOUBT = 9;
const CLOSE = 16;
const CHOICES = ".board-hit.legal, .deployment-slot";
/** A place that answers a tap by itself, not being one to put influence on. */
const GOES = ".board-hit[data-goes]";
/** So far inside a resource point's card the finger did not mean another. */
const INSIDE = 7;
const PIECES = ".city-drag-handle, .influence-drag-handle";

type Anchor = {
  /** The spot on the map, as a share of its width and height. */
  fx: number;
  fy: number;
  /** Where that spot should sit on the screen. */
  x: number;
  y: number;
  from?: DOMRect;
};

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The map camera on a phone: one finger pans, two fingers zoom, and a tap
 * beside a small target picks the nearest legal one. Panning is a scroll
 * position and zooming a width, so the board keeps reading taps correctly.
 */
export function usePhoneCamera({
  active,
  viewport,
  zoom,
  setZoom,
  selectedSite,
  follow,
  focusKey,
  idle,
  reading,
  onZoomTap,
  onCrowd,
}: {
  active: boolean;
  viewport: RefObject<HTMLDivElement | null>;
  zoom: number;
  setZoom: (zoom: number) => void;
  /** Changes with every choice to make on the map; empty when there is none. */
  selectedSite: string | null;
  focusKey: string;
  /** The place now being aimed at; brought into view if it is off screen. */
  follow: string;
  /** Somebody else is playing: show the whole map again. */
  idle: boolean;
  /** Nothing is to be chosen here: a double tap zooms wherever it lands. */
  reading: boolean;
  /** A double tap zoomed; its first tap may have opened a note on a place. */
  onZoomTap?: () => void;
  /** A tap that could mean several places: ask instead of guessing. */
  onCrowd?: (crowd: { x: number; y: number; sites: string[] }) => void;
}) {
  const now = useRef(zoom);
  now.current = zoom;
  const anchor = useRef<Anchor | null>(null);
  const own = useRef(false);
  /** The camera's own move, while it runs, and whether a finger is down. */
  const moving = useRef<Animation | null>(null);
  const held = useRef(false);
  const surface = () =>
    viewport.current?.querySelector<HTMLElement>(".board-surface") ?? null;

  function settle() {
    const at = anchor.current,
      view = viewport.current,
      map = surface();
    if (!at || !view || !map) return;
    anchor.current = null;
    map.style.transform = "";
    const box = map.getBoundingClientRect();
    view.scrollLeft += box.left + at.fx * box.width - at.x;
    view.scrollTop += box.top + at.fy * box.height - at.y;
    if (!at.from || still()) return;
    const end = map.getBoundingClientRect();
    moving.current?.cancel();
    const run = map.animate(
      [
        {
          transformOrigin: "0 0",
          transform: `translate(${at.from.left - end.left}px, ${at.from.top - end.top}px) scale(${at.from.width / end.width})`,
        },
        { transformOrigin: "0 0", transform: "none" },
      ],
      { duration: 280, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
    moving.current = run;
    run.onfinish = () => {
      if (moving.current === run) moving.current = null;
    };
  }
  /** The finger takes over where the map is, not where it was heading. */
  function takeOver() {
    const run = moving.current,
      view = viewport.current,
      map = surface();
    if (!run || !view || !map) return;
    moving.current = null;
    const seen = map.getBoundingClientRect();
    run.cancel();
    const rest = map.getBoundingClientRect();
    // Halfway through a zoom there is no resting place to stop at.
    if (Math.abs(seen.width / rest.width - 1) > 0.02) return;
    view.scrollLeft += rest.left - seen.left;
    view.scrollTop += rest.top - seen.top;
  }
  useLayoutEffect(settle, [zoom]);

  function go(next: number, at: Omit<Anchor, "from">, smooth: boolean) {
    const to = Math.round(Math.max(1, Math.min(FAR, next)) * 100) / 100;
    anchor.current = {
      ...at,
      from: smooth ? surface()?.getBoundingClientRect() : undefined,
    };
    if (to === now.current) settle();
    else setZoom(to);
  }
  function overview() {
    const view = viewport.current?.getBoundingClientRect();
    if (!view) return;
    go(
      1,
      {
        fx: 0.5,
        fy: 0.5,
        x: view.left + view.width / 2,
        y: view.top + view.height / 2,
      },
      true,
    );
  }
  /** Brings every place open to this choice into the clear part of the map. */
  function frameChoices(least = 1) {
    const view = viewport.current?.getBoundingClientRect(),
      map = surface()?.getBoundingClientRect();
    if (!view || !map) return false;
    const boxes = [
      ...viewport.current!.querySelectorAll(`${CHOICES}, ${PIECES}`),
    ].map((el) => el.getBoundingClientRect());
    if (!boxes.length) return false;
    const left = Math.min(...boxes.map((b) => b.left)),
      right = Math.max(...boxes.map((b) => b.right)),
      top = Math.min(...boxes.map((b) => b.top)),
      bottom = Math.max(...boxes.map((b) => b.bottom));
    // The columns at both sides hold the hand and the confirm buttons.
    const edge =
      viewport.current?.parentElement?.querySelector(".phone-rail-guide")
        ?.clientWidth ?? 0;
    const room = {
      left: view.left + edge,
      right: view.right - edge,
      top: view.top + 14,
      bottom: view.bottom - 14,
    };
    const fit = Math.min(
      (room.right - room.left) / (right - left + 30),
      (room.bottom - room.top) / (bottom - top + 30),
    );
    const next = Math.max(least, Math.min(2.1, now.current * fit));
    if (next < 1.2) {
      overview();
      return true;
    }
    go(
      next,
      {
        fx: ((left + right) / 2 - map.left) / map.width,
        fy: ((top + bottom) / 2 - map.top) / map.height,
        x: (room.left + room.right) / 2,
        y: (room.top + room.bottom) / 2,
      },
      true,
    );
    return true;
  }
  // Keep the requested point under the centre of the free viewport. Never
  // fight a manual pan, and don't change the anchor of a pinch gesture.
  function locateSite(selectedSite: string | null) {
    const view = viewport.current?.getBoundingClientRect(),
      map = surface();
    if (!selectedSite || !view || !map) return false;
    const hit = map.querySelector(
      '[data-site-id="' + CSS.escape(selectedSite) + '"]',
    );
    if (!hit) return false;
    own.current = true;
    const b = hit.getBoundingClientRect(),
      r = map.getBoundingClientRect();
    go(
      Math.max(1.85, now.current),
      {
        fx: (b.left + b.width / 2 - r.left) / r.width,
        fy: (b.top + b.height / 2 - r.top) / r.height,
        x: view.left + view.width / 2,
        y: view.top + view.height / 2,
      },
      true,
    );
    return true;
  }
  const locate = () => locateSite(selectedSite);
  function toggle() {
    own.current = true;
    if (now.current > 1.05) {
      overview();
      return;
    }
    if (locate() || frameChoices(1.6)) return;
    const view = viewport.current?.getBoundingClientRect();
    if (!view) return;
    const x = view.left + view.width / 2,
      y = view.top + view.height / 2;
    go(1.8, { fx: 0.5, fy: 0.5, x, y }, true);
  }

  const frame = useRef(frameChoices);
  frame.current = frameChoices;
  const whole = useRef(overview);
  whole.current = overview;
  const move = useRef(go);
  move.current = go;
  const ask = useRef(onCrowd);
  ask.current = onCrowd;
  const browsing = useRef(reading);
  browsing.current = reading;
  const tapped = useRef(onZoomTap);
  tapped.current = onZoomTap;
  const stop = useRef(takeOver);
  stop.current = takeOver;
  // A place chosen on the map is under the finger already; one chosen from a
  // list may not be. Only then does the map come along, without zooming.
  useEffect(() => {
    if (!active || !follow || held.current || now.current <= 1.05) return;
    const view = viewport.current?.getBoundingClientRect(),
      map = surface();
    const hit = map?.querySelector(
      '[data-site-id="' + CSS.escape(follow) + '"]',
    );
    if (!view || !map || !hit || moving.current) return;
    const b = hit.getBoundingClientRect(),
      r = map.getBoundingClientRect();
    const x = b.left + b.width / 2,
      y = b.top + b.height / 2;
    if (x > view.left && x < view.right && y > view.top && y < view.bottom)
      return;
    move.current(
      now.current,
      {
        fx: (x - r.left) / r.width,
        fy: (y - r.top) / r.height,
        x: view.left + view.width / 2,
        y: view.top + view.height / 2,
      },
      true,
    );
  }, [active, follow]);
  const framed = useRef("");
  useEffect(() => {
    if (!active || !focusKey) return;
    // Back from a list or a card to the same choice: the map stays where the
    // player had moved it to.
    if (framed.current === focusKey && own.current) return;
    framed.current = focusKey;
    own.current = false;
    const timer = setTimeout(() => {
      if (!own.current && !held.current) frame.current();
    }, 260);
    return () => clearTimeout(timer);
  }, [active, focusKey]);
  useEffect(() => {
    if (!active || !idle || own.current) return;
    const timer = setTimeout(() => {
      if (!own.current && !held.current && now.current > 1) whole.current();
    }, 900);
    return () => clearTimeout(timer);
  }, [active, idle]);

  useEffect(() => {
    const view = viewport.current;
    if (!active || !view) return;
    // The map drawn anew, after the room's front page, opens where it was.
    const was = keptCamera();
    if (was && was.zoom === now.current && was.zoom > 1.05) {
      const box = view.getBoundingClientRect();
      own.current = true;
      move.current(
        was.zoom,
        {
          fx: was.fx,
          fy: was.fy,
          x: box.left + box.width / 2,
          y: box.top + box.height / 2,
        },
        false,
      );
    }
    let noting = 0;
    const note = () => {
      cancelAnimationFrame(noting);
      noting = requestAnimationFrame(() => {
        const map = surface()?.getBoundingClientRect(),
          box = view.getBoundingClientRect();
        if (!map?.width || !box.width) return;
        keepCamera({
          zoom: now.current,
          fx: (box.left + box.width / 2 - map.left) / map.width,
          fy: (box.top + box.height / 2 - map.top) / map.height,
        });
      });
    };
    view.addEventListener("scroll", note, { passive: true });
    const touches = new Map<number, { x: number; y: number }>();
    let pan: {
      x: number;
      y: number;
      left: number;
      top: number;
      moved: boolean;
      vx: number;
      vy: number;
      lastX: number;
      lastY: number;
      time: number;
    } | null = null;
    let pinch: {
      gap: number;
      fx: number;
      fy: number;
      box: DOMRect;
      scale: number;
      x: number;
      y: number;
    } | null = null;
    /** The second tap of a double tap, still down: up and down it zooms. */
    let quick: {
      y: number;
      fx: number;
      fy: number;
      box: DOMRect;
      scale: number;
      x: number;
      at: number;
      moved: boolean;
    } | null = null;
    let quietUntil = 0,
      glide = 0,
      /** `free`: nothing was to be chosen when it landed. */
      lastTap = { time: 0, x: 0, y: 0, free: false };
    let aimed: { el: Element; until: number } | null = null;

    const pair = () => {
      const [a, b] = [...touches.values()];
      return {
        gap: Math.hypot(a.x - b.x, a.y - b.y),
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      };
    };
    const nearest = (x: number, y: number) => {
      let best: Element | null = null,
        reach = REACH;
      for (const el of view.querySelectorAll(CHOICES)) {
        const b = el.getBoundingClientRect();
        const away = Math.hypot(
          Math.max(b.left - x, 0, x - b.right),
          Math.max(b.top - y, 0, y - b.bottom),
        );
        if (away < reach) {
          reach = away;
          best = el;
        }
      }
      return best;
    };
    /** The places this tap could mean, nearest first; one when it is clear. */
    const crowd = (x: number, y: number) => {
      const sites = new Map<string, number>();
      for (const el of view.querySelectorAll<SVGElement>(CHOICES)) {
        const slot = el.dataset.placementSlot;
        const id =
          el.dataset.siteId ?? slot?.slice(0, slot.lastIndexOf(":")) ?? "";
        const b = el.getBoundingClientRect();
        const dx = Math.max(b.left - x, x - b.right),
          dy = Math.max(b.top - y, y - b.bottom);
        // Below zero inside a place: how far the finger is from its edge.
        const away =
          dx < 0 && dy < 0
            ? Math.max(dx, dy)
            : Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
        sites.set(id, Math.min(away, sites.get(id) ?? Infinity));
      }
      const order = [...sites].sort((a, b) => a[1] - b[1]);
      return order
        .filter(([, away]) => away <= CLOSE && away - order[0][1] < DOUBT)
        .slice(0, 4)
        .map(([id]) => id);
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || !e.isTrusted) return;
      cancelAnimationFrame(glide);
      held.current = true;
      stop.current();
      if (e.isPrimary) touches.clear();
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 1) {
        pinch = null;
        const piece = (e.target as Element).closest(PIECES);
        const map = surface();
        quick = null;
        if (
          !piece &&
          map &&
          // Even if the first tap has marked a place by now: two quick taps
          // are a zoom and never a yes to what the first one proposed.
          lastTap.free &&
          // By the finger, not by when the page got round to it: a slow redraw
          // after the first tap must not turn a zoom into a yes.
          e.timeStamp - lastTap.time < 320 &&
          Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30
        ) {
          const box = map.getBoundingClientRect();
          quick = {
            y: e.clientY,
            fx: (e.clientX - box.left) / box.width,
            fy: (e.clientY - box.top) / box.height,
            box,
            scale: 1,
            x: e.clientX,
            at: e.timeStamp,
            moved: false,
          };
        }
        pan = piece
          ? null
          : {
              x: e.clientX,
              y: e.clientY,
              left: view.scrollLeft,
              top: view.scrollTop,
              moved: false,
              vx: 0,
              vy: 0,
              lastX: e.clientX,
              lastY: e.clientY,
              time: performance.now(),
            };
        return;
      }
      const map = surface();
      if (touches.size !== 2 || !map) return;
      // Two fingers always mean the camera: drop a piece that was being held.
      e.stopPropagation();
      const svg = map.querySelector("svg");
      svg?.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true }));
      pan = null;
      own.current = true;
      const mid = pair(),
        seen = map.getBoundingClientRect();
      // From a one-finger zoom the second finger goes on where the map is.
      const [box, base] = quick?.moved ? [quick.box, quick.scale] : [seen, 1];
      if (quick?.moved) tapped.current?.();
      quick = null;
      pinch = {
        gap: Math.max(20, mid.gap) / base,
        fx: (mid.x - seen.left) / seen.width,
        fy: (mid.y - seen.top) / seen.height,
        box,
        scale: base,
        x: mid.x,
        y: mid.y,
      };
    };
    const drag = (e: PointerEvent) => {
      const finger = touches.get(e.pointerId);
      if (!finger || !e.isTrusted) return;
      finger.x = e.clientX;
      finger.y = e.clientY;
      if (pinch && touches.size >= 2) {
        e.stopPropagation();
        const mid = pair(),
          map = surface();
        pinch.scale = Math.max(
          0.9 / now.current,
          Math.min((FAR * 1.05) / now.current, mid.gap / pinch.gap),
        );
        pinch.x = mid.x;
        pinch.y = mid.y;
        if (map) {
          map.style.transformOrigin = "0 0";
          map.style.transform = `translate(${mid.x - pinch.fx * pinch.box.width * pinch.scale - pinch.box.left}px, ${mid.y - pinch.fy * pinch.box.height * pinch.scale - pinch.box.top}px) scale(${pinch.scale})`;
        }
        return;
      }
      if (quick && zoomBy(quick, e)) return;
      if (!pan) return;
      const dx = e.clientX - pan.x,
        dy = e.clientY - pan.y;
      if (!pan.moved && Math.hypot(dx, dy) < 10) return;
      pan.moved = true;
      own.current = true;
      e.stopPropagation();
      view.scrollLeft = pan.left - dx;
      view.scrollTop = pan.top - dy;
      const time = performance.now(),
        span = Math.max(1, time - pan.time);
      pan.vx = 0.6 * ((e.clientX - pan.lastX) / span) + 0.4 * pan.vx;
      pan.vy = 0.6 * ((e.clientY - pan.lastY) / span) + 0.4 * pan.vy;
      pan.lastX = e.clientX;
      pan.lastY = e.clientY;
      pan.time = time;
    };
    /**
     * One finger zooms about the place it came down on: 90 pixels down make
     * the map twice as large. The map's edges stay outside the screen's.
     */
    const zoomBy = (q: NonNullable<typeof quick>, e: PointerEvent) => {
      const dy = e.clientY - q.y;
      if (!q.moved) {
        const dx = Math.abs(e.clientX - q.x);
        if (Math.max(dx, Math.abs(dy)) < 10) return true;
        // Sideways it is a pan like any other.
        if (dx > Math.abs(dy)) {
          quick = null;
          return false;
        }
        q.moved = true;
        // No jump from the pixels it took to tell.
        q.y += Math.sign(dy) * 10;
        own.current = true;
        pan = null;
      }
      e.stopPropagation();
      const map = surface();
      if (!map) return true;
      q.scale = Math.max(
        1 / now.current,
        Math.min(FAR / now.current, 2 ** ((e.clientY - q.y) / 90)),
      );
      const room = view.getBoundingClientRect();
      const w = q.box.width * q.scale,
        h = q.box.height * q.scale;
      const within = (at: number, size: number, from: number, to: number) =>
        size >= to - from
          ? Math.min(from, Math.max(to - size, at))
          : (from + to - size) / 2;
      const left = within(q.x - q.fx * w, w, room.left, room.right),
        top = within(
          q.box.top + q.fy * (q.box.height - h),
          h,
          room.top,
          room.bottom,
        );
      map.style.transformOrigin = "0 0";
      map.style.transform = `translate(${left - q.box.left}px, ${top - q.box.top}px) scale(${q.scale})`;
      return true;
    };
    const finishQuick = () => {
      const q = quick;
      quick = null;
      const map = surface();
      if (!q?.moved || !map) return;
      tapped.current?.();
      const seen = map.getBoundingClientRect();
      const x = q.x,
        y = q.box.top + q.fy * q.box.height;
      move.current(
        now.current * q.scale,
        {
          fx: (x - seen.left) / seen.width,
          fy: (y - seen.top) / seen.height,
          x,
          y,
        },
        false,
      );
    };
    const finishPinch = () => {
      if (!pinch) return;
      const { fx, fy, x, y, scale } = pinch;
      pinch = null;
      pan = null;
      move.current(now.current * scale, { fx, fy, x, y }, false);
    };
    const up = (e: PointerEvent) => {
      if (!e.isTrusted || !touches.has(e.pointerId)) return;
      touches.delete(e.pointerId);
      held.current = touches.size > 0;
      const time = performance.now();
      if (pinch) {
        e.stopPropagation();
        quietUntil = time + 400;
        finishPinch();
        return;
      }
      const second = quick;
      if (second?.moved) {
        e.stopPropagation();
        quietUntil = time + 400;
        lastTap.time = 0;
        finishQuick();
        return;
      }
      quick = null;
      const swipe = pan;
      pan = null;
      if (!swipe) {
        // A finger left over from a pinch, or a piece: the board handles it.
        if (time < quietUntil) e.stopPropagation();
        return;
      }
      if (swipe.moved) {
        e.stopPropagation();
        quietUntil = time + 350;
        let { vx, vy } = swipe,
          last = time;
        if (time - swipe.time > 60) return;
        const coast = (t: number) => {
          const span = Math.min(40, t - last);
          last = t;
          view.scrollLeft -= vx * span;
          view.scrollTop -= vy * span;
          const slow = Math.pow(0.995, span);
          vx *= slow;
          vy *= slow;
          if (Math.hypot(vx, vy) > 0.03) glide = requestAnimationFrame(coast);
        };
        if (Math.hypot(vx, vy) > 0.15) glide = requestAnimationFrame(coast);
        return;
      }
      // The second tap of two where nothing is to be chosen. The first one has
      // had its answer already: it never waits for this.
      const zoomTap = () => {
        e.stopPropagation();
        lastTap.time = 0;
        quietUntil = time + 350;
        own.current = true;
        const map = surface()!.getBoundingClientRect();
        if (now.current > 1.05) whole.current();
        else
          move.current(
            2,
            {
              fx: (e.clientX - map.left) / map.width,
              fy: (e.clientY - map.top) / map.height,
              x: e.clientX,
              y: e.clientY,
            },
            true,
          );
      };
      if (second && e.timeStamp - second.at < 350) {
        tapped.current?.();
        return zoomTap();
      }
      const before = lastTap;
      const free = browsing.current;
      lastTap = {
        time: free ? e.timeStamp : 0,
        x: e.clientX,
        y: e.clientY,
        free,
      };
      const sites = ask.current ? crowd(e.clientX, e.clientY) : [];
      if (sites.length > 1) {
        e.stopPropagation();
        quietUntil = time + 400;
        ask.current?.({ x: e.clientX, y: e.clientY, sites });
        return;
      }
      const hit = e.target as Element;
      if (hit.closest(CHOICES) || hit.closest(GOES)) return;
      // Nothing can be done there, but why is worth telling.
      const card = hit
        .closest(".board-hit[data-tells]")
        ?.getBoundingClientRect();
      if (
        card &&
        Math.min(
          e.clientX - card.left,
          card.right - e.clientX,
          e.clientY - card.top,
          card.bottom - e.clientY,
        ) >= INSIDE
      )
        return;
      const near = nearest(e.clientX, e.clientY);
      if (near) {
        e.stopPropagation();
        aimed = { el: near, until: time + 500 };
        near.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            pointerType: "touch",
            isPrimary: true,
            clientX: e.clientX,
            clientY: e.clientY,
          }),
        );
        return;
      }
      if (
        e.timeStamp - before.time < 320 &&
        Math.hypot(e.clientX - before.x, e.clientY - before.y) < 30 &&
        !(e.target as Element).closest(".board-hit")
      )
        return zoomTap();
      lastTap = { time: e.timeStamp, x: e.clientX, y: e.clientY, free };
    };
    const lost = (e: PointerEvent) => {
      if (!e.isTrusted) return;
      touches.delete(e.pointerId);
      held.current = touches.size > 0;
      finishPinch();
      finishQuick();
      pan = null;
    };
    /** Away from the page in the middle of it: the map stays as it is. */
    const gone = (e: Event) => {
      if (e.type === "blur" && e.target !== window) return;
      touches.clear();
      held.current = false;
      finishPinch();
      finishQuick();
      pan = null;
      lastTap.time = 0;
    };
    const click = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      const time = performance.now();
      if (time < quietUntil) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!aimed || time > aimed.until) return;
      e.preventDefault();
      e.stopPropagation();
      const { el } = aimed;
      if (e.type === "click" && el.isConnected)
        el.dispatchEvent(
          new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            detail: 1,
            clientX: e.clientX,
            clientY: e.clientY,
          }),
        );
    };
    view.addEventListener("pointerdown", down, true);
    view.addEventListener("pointermove", drag, true);
    view.addEventListener("pointerup", up, true);
    view.addEventListener("pointercancel", lost, true);
    view.addEventListener("click", click, true);
    view.addEventListener("dblclick", click, true);
    window.addEventListener("blur", gone);
    document.addEventListener("visibilitychange", gone);
    return () => {
      window.removeEventListener("blur", gone);
      document.removeEventListener("visibilitychange", gone);
      cancelAnimationFrame(glide);
      cancelAnimationFrame(noting);
      view.removeEventListener("scroll", note);
      view.removeEventListener("pointerdown", down, true);
      view.removeEventListener("pointermove", drag, true);
      view.removeEventListener("pointerup", up, true);
      view.removeEventListener("pointercancel", lost, true);
      view.removeEventListener("click", click, true);
      view.removeEventListener("dblclick", click, true);
    };
  }, [active, viewport]);

  return { toggle, locate, locateSite };
}
