import { useEffect } from "react";
import { ROLE_BY_ID } from "../../../packages/rules/src/data.ts";
import { highResolutionArt } from "./art.ts";
import {
  FLICK,
  FLICK_LEAST,
  SLOP,
  backdropOf,
  glide,
  motionLevel,
  speedOf,
  type Trail,
} from "./phone/gesture.ts";
import { growFrom, justArrived } from "./phone/steps.ts";

/** One of the three places in the enlarged row, and the card standing there. */
type Place = {
  el: HTMLElement;
  img: HTMLImageElement;
  of: HTMLImageElement | null;
};

/** Cards that are answers: their picture opens, their name picks them. */
const CHOICES = [
  ".dilemma-choices .oripathy-choice-art",
  ".build-card > button:first-child",
  ".blueprint-card > button:first-child",
  ".action-row.has-art > .action-button",
  ".enterprise-offer-select",
  ".fan-hand.is-expanded .hand-card",
].join(",");
/** Where a picture is something else, or already has its own way to open. */
const ELSEWHERE =
  ".board-viewport, .phone-card-peek, .pinch-zoom, .fan-card, .build-city-grid";
/** A picture that is no button opens only where cards are being read. */
const READING = "dialog, .phone-card-focus, [popover], .phone-skill-panel";

/** Role cards are read in their upper part; from here down a tap chooses:
 * halfway through the lines of 策略. */
const READ_TO = 0.64;
const faceName = (src: string) =>
  src.split(/[?#]/)[0].split("/").at(-1)!.replace("-hd.", ".");
let roleFaces: Set<string> | undefined;
export const isRoleFace = (src: string | undefined) =>
  !!src &&
  (roleFaces ??= new Set(
    Object.values(ROLE_BY_ID).map((role) => faceName(role.image)),
  )).has(faceName(src));

/** Whether `y` lies in the part of a role card that chooses it. */
function choosesAt(card: HTMLImageElement, y: number) {
  if (!isRoleFace(card.getAttribute("src") ?? "")) return false;
  const box = card.getBoundingClientRect();
  // The card may stand in a taller box, with room left above and below it.
  const height = Math.min(
    box.height,
    (box.width * card.naturalHeight) / card.naturalWidth,
  );
  return y > box.top + (box.height - height) / 2 + height * READ_TO;
}

/** The other cards to choose from beside this one, in the order they stand. */
function rowOf(button: HTMLElement | null) {
  const kind = CHOICES.split(",").find((one) => button?.matches(one));
  for (
    let box = kind && button?.parentElement;
    box && box !== document.body;
    box = box.parentElement
  ) {
    const row = [...box.querySelectorAll<HTMLButtonElement>(kind!)].filter(
      (one) => one.offsetWidth && one.querySelector("img"),
    );
    if (row.length > 1) return row;
    if (box.matches("dialog, .fan-hand")) break;
  }
  return [];
}

/** The card or board picture under a finger, and the button it stands on. */
function cardUnder(x: number, y: number) {
  const stack = document.elementsFromPoint(x, y);
  const card = stack.find((el) => el instanceof HTMLImageElement) as
    HTMLImageElement | undefined;
  // Real cards and boards, not icons or portraits cut from them.
  if (!card || card.naturalWidth < 260 || card.naturalHeight < 180) return null;
  const hand = card.closest(".hand-card");
  if (hand) {
    const name = hand.querySelector(":scope > span")?.getBoundingClientRect();
    if (!hand.closest(".fan-hand.is-expanded") || (name && y >= name.top))
      return null;
  }
  if (card.closest(ELSEWHERE)) return null;
  if (card.clientHeight < 56) return null;
  const button = card.closest<HTMLElement>("button, a, summary, label");
  const top = stack[0];
  // The bar "选择" laid over the foot of a picture chooses, like a name does.
  if (top.matches(".oripathy-choice-art > span")) return null;
  if (top !== card && !card.contains(top) && !button?.contains(top))
    return null;
  if (button ? !button.matches(CHOICES) : !card.closest(READING)) return null;
  return { card, button: button as HTMLButtonElement | null };
}

/**
 * One tap on a card's picture shows it as large as the screen allows. There
 * two fingers, a double tap or the buttons zoom, one finger moves it, and the
 * card can be chosen. ‹ › or a swipe go on to the next card of the same row,
 * which comes in beside the finger; the first and the last one give a little.
 * A tap beside the picture, a pull downwards, × or going back closes it.
 */
export function useCardPreview(active: boolean) {
  useEffect(() => {
    if (!active) return;
    let sheet: HTMLDialogElement | null = null,
      pressed: ReturnType<typeof cardUnder> = null,
      /** Go on to the card before or after, if there is one. */
      turn: ((by: 1 | -1) => void) | null = null,
      start = { x: 0, y: 0 },
      quietUntil = 0,
      travelled = 0,
      tapped = 0;
    let fingers: { x: number; y: number; d: number; n: number } | null = null;
    /** Only three cards are ever kept: the one before, this one, the one after. */
    let places: Place[] = [];
    /** How far the three stand from their places, and how far down this one is. */
    let along = 0,
      fallen = 0,
      stop = () => {},
      /** The card coming up from its place in the row. */
      grown: Animation | null = null,
      back: ReturnType<typeof backdropOf> | null = null;
    /** One finger on a whole card: along the row, or down to close. */
    let swipe: {
      x: number;
      y: number;
      from: number;
      way: "" | "row" | "down" | "none";
      across: Trail;
      fall: Trail;
    } | null = null;
    const shown = { k: 1, x: 0, y: 0 };
    const pictureNow = () => places[1]?.img ?? null;

    const paint = (glideTo = false) => {
      const picture = pictureNow();
      if (!picture) return;
      // Enlarged, it may be moved until its edge meets the screen's edge.
      const w = picture.offsetWidth * shown.k,
        h = picture.offsetHeight * shown.k;
      const cx = picture.offsetLeft + picture.offsetWidth / 2,
        cy = picture.offsetTop + picture.offsetHeight / 2;
      const within = (v: number, c: number, size: number, room: number) => {
        if (shown.k === 1) return 0;
        const a = size / 2 - c,
          b = room - size / 2 - c;
        return Math.min(Math.max(a, b), Math.max(Math.min(a, b), v));
      };
      shown.x = within(shown.x, cx, w, innerWidth);
      shown.y = within(shown.y, cy, h, innerHeight);
      picture.style.transition = glideTo ? "transform 160ms ease-out" : "none";
      picture.style.transform = `translate(${shown.x}px, ${shown.y}px) scale(${shown.k})`;
    };
    /** Zoom so that what was under (ax, ay) comes to lie under (bx, by). */
    const zoom = (
      to: number,
      ax = innerWidth / 2,
      ay = innerHeight / 2,
      bx = ax,
      by = ay,
      glideTo = false,
    ) => {
      const picture = pictureNow();
      if (!picture) return;
      rest();
      const k = Math.min(6, Math.max(1, to));
      const cx = picture.offsetLeft + picture.offsetWidth / 2,
        cy = picture.offsetTop + picture.offsetHeight / 2;
      shown.x = bx - cx - ((ax - cx - shown.x) * k) / shown.k;
      shown.y = by - cy - ((ay - cy - shown.y) * k) / shown.k;
      shown.k = k;
      paint(glideTo);
    };
    /** From one card to the next: the neighbour waits just off the screen. */
    const pitch = () =>
      (innerWidth + Math.max(0, ...places.map((p) => p.img.offsetWidth))) / 2 +
      12;
    const slide = (to: number) => {
      along = to;
      const far = to ? pitch() : 0;
      places.forEach((place, i) => {
        const beside = i !== 1;
        place.el.style.visibility =
          beside && (!to || !place.of) ? "hidden" : "visible";
        place.el.style.transform = to
          ? `translate3d(${to + (i - 1) * far}px, 0, 0)`
          : "";
      });
    };
    const lower = (to: number) => {
      fallen = to;
      const now = places[1];
      if (!now || !sheet) return;
      now.el.style.transform = to ? `translate3d(0, ${to}px, 0)` : "";
      const tools = sheet.querySelector<HTMLElement>(".peek-tools");
      if (tools) tools.style.opacity = to ? String(1 - to / 120) : "";
      if (to) (back ??= backdropOf(sheet)).fade(to / (innerHeight * 0.75));
      else {
        back?.clear();
        back = null;
      }
    };
    /** Everything in its place at once, whatever was still moving. */
    const rest = () => {
      stop();
      grown?.cancel();
      if (along) slide(0);
      if (fallen) lower(0);
    };
    const settle = () => {
      stop();
      if (motionLevel() !== "full") return rest();
      if (fallen) stop = glide(fallen, 0, 150, lower);
      else if (along) stop = glide(along, 0, 190, slide);
    };
    const close = () => {
      const old = sheet;
      stop();
      back?.clear();
      sheet = fingers = turn = swipe = back = null;
      places = [];
      along = fallen = 0;
      if (old?.open) old.close();
      old?.remove();
    };
    /** Pulled down far enough: it goes on falling for a moment, then closes. */
    const drop = () => {
      const box = sheet;
      if (motionLevel() !== "full") return close();
      stop();
      stop = glide(fallen, fallen + innerHeight * 0.5, 110, lower, () => {
        if (sheet === box) close();
      });
    };
    const large = (of: HTMLImageElement) => {
      const plain = new URL(of.currentSrc || of.src, location.href);
      return plain.origin === location.origin
        ? highResolutionArt(plain.pathname)
        : of.src;
    };
    /** As large as the room beside the buttons lets it be. */
    const fit = ({ el, img }: Place) => {
      const style = getComputedStyle(el);
      const w =
          el.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight),
        h =
          el.clientHeight -
          parseFloat(style.paddingTop) -
          parseFloat(style.paddingBottom);
      if (!img.naturalWidth || w <= 0) return;
      const by = Math.min(w / img.naturalWidth, h / img.naturalHeight);
      img.style.width = `${Math.round(img.naturalWidth * by)}px`;
      img.style.height = `${Math.round(img.naturalHeight * by)}px`;
    };
    /**
     * Puts a card into one of the three places. The picture from the row is
     * there already and shows at once; the sharp one takes over when it can be
     * drawn, unless the place has been given to another card by then.
     */
    const fill = (place: Place, of: HTMLImageElement | null) => {
      if (place.of === of) return;
      place.of = of;
      place.el.toggleAttribute("data-empty", !of);
      if (!of) return;
      const put = (src: string) => {
        const img = new Image();
        img.draggable = false;
        img.alt = of.alt;
        img.decoding = "sync";
        img.src = src;
        return img;
      };
      const show = (img: HTMLImageElement) => {
        const old = place.img;
        img.style.transform = old.style.transform;
        place.img = img;
        old.replaceWith(img);
        fit(place);
      };
      const first = put(of.currentSrc || of.src);
      first.onload = () => place.img === first && fit(place);
      place.img.style.transform = "";
      show(first);
      const sharp = large(of);
      if (new URL(sharp, location.href).href === first.src) return;
      const next = put(sharp);
      next.decode().then(
        () => place.of === of && sheet && show(next),
        () => {
          /* There is no larger one: the first picture stays. */
        },
      );
    };
    /** The picture itself, without the room its box may leave around it. */
    const faceBox = (img: HTMLImageElement) => {
      const box = img.getBoundingClientRect();
      const by = Math.min(
        box.width / img.naturalWidth,
        box.height / img.naturalHeight,
      );
      const w = img.naturalWidth * by,
        h = img.naturalHeight * by;
      return new DOMRect(
        box.x + (box.width - w) / 2,
        box.y + (box.height - h) / 2,
        w,
        h,
      );
    };
    const open = (from: NonNullable<typeof pressed>) => {
      close();
      let { card, button } = from;
      const box = document.createElement("dialog");
      box.className = "phone-card-peek";
      places = [0, 1, 2].map(() => {
        const el = document.createElement("div");
        el.className = "peek-card";
        const img = new Image();
        el.append(img);
        return { el, img, of: null };
      });
      const tools = document.createElement("div");
      tools.className = "peek-tools";
      const tool = (
        text: string,
        label: string,
        name: string,
        act: () => void,
      ) => {
        const made = document.createElement("button");
        made.type = "button";
        made.textContent = text;
        made.className = name;
        made.setAttribute("aria-label", label);
        made.onclick = act;
        tools.append(made);
        return made;
      };
      const step = (by: number) =>
        zoom(shown.k * by, undefined, undefined, undefined, undefined, true);
      tool("×", "关闭大图", "peek-close", close);
      tool("＋", "放大", "peek-zoom", () => step(1.5));
      tool("－", "缩小", "peek-zoom", () => step(1 / 1.5));
      const isPicked = () => button?.getAttribute("aria-pressed") === "true";
      const pick = tool("", "", "peek-pick", () => {
        const [chosen, done] = [button, isPicked()];
        close();
        if (!done && chosen?.isConnected) chosen.click();
      });
      const row = rowOf(button);
      let index = row.indexOf(button as HTMLButtonElement);
      const faceAt = (at: number) =>
        (row[at]?.isConnected && row[at].querySelector("img")) || null;
      const count = document.createElement("span");
      count.className = "peek-count";
      const turners: HTMLButtonElement[] = [];
      const label = () => {
        pick.hidden =
          !button ||
          button.disabled ||
          (button.matches(".hand-card") && !button.matches(".playable"));
        pick.textContent = isPicked() ? "✓ 已选" : "选这张";
        pick.setAttribute("aria-label", isPicked() ? "已选择这张" : "选择这张");
        count.textContent = `${index + 1} / ${row.length}`;
        box.setAttribute("aria-label", card.alt || "牌面大图");
        turners.forEach(
          (one, i) => (one.disabled = !faceAt(index + (i || -1))),
        );
        places.forEach((place, i) => {
          place.el.toggleAttribute("data-now", i === 1);
          place.el.setAttribute("aria-hidden", String(i !== 1));
        });
      };
      box.append(...places.map((place) => place.el), tools);
      if (row.length) {
        turn = (by) => {
          const face = faceAt(index + by);
          if (!face) return settle();
          stop();
          grown?.cancel();
          if (fallen) lower(0);
          index += by;
          [button, card] = [row[index], face];
          tapped = 0;
          // The card in front steps aside with the rest: only the one that
          // falls off the far end gets a new picture.
          const far = pitch();
          Object.assign(shown, { k: 1, x: 0, y: 0 });
          places[1].img.style.transform = "";
          if (by > 0) places.push(places.shift()!);
          else places.unshift(places.pop()!);
          fill(places[1], face);
          fill(places[1 + by], faceAt(index + by));
          label();
          slide(along + by * far);
          settle();
          // Closing it finds the row where the last card looked at stands.
          row[index].scrollIntoView({ block: "nearest", inline: "nearest" });
        };
        turners.push(
          tool("‹", "上一张", "peek-turn is-before", () => turn?.(-1)),
          tool("›", "下一张", "peek-turn is-after", () => turn?.(1)),
        );
        tools.append(count);
      }
      label();
      box.addEventListener("cancel", (e) => {
        e.preventDefault();
        close();
      });
      box.addEventListener("click", (e) => {
        if (travelled > 10 || tools.contains(e.target as Node)) return;
        const [x, y] = [e.clientX, e.clientY];
        const face = pictureNow()!.getBoundingClientRect();
        if (x < face.left || x > face.right || y < face.top || y > face.bottom)
          return close();
        // A double tap on the picture zooms in, and the next one back out.
        if (e.timeStamp - tapped > 340) {
          tapped = e.timeStamp;
          return;
        }
        tapped = 0;
        zoom(shown.k > 1.05 ? 1 : 2.5, x, y, x, y, true);
      });
      box.addEventListener(
        "wheel",
        (e) => zoom(shown.k * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.x, e.y),
        { passive: true },
      );
      Object.assign(shown, { k: 1, x: 0, y: 0 });
      tapped = 0;
      sheet = box;
      document.body.append(box);
      box.showModal();
      fill(places[1], card);
      slide(0);
      fit(places[1]);
      grown = growFrom(
        places[1].el,
        faceBox(card),
        places[1].img.getBoundingClientRect(),
      );
      if (row.length) {
        fill(places[0], faceAt(index - 1));
        fill(places[2], faceAt(index + 1));
      }
    };

    const span = (t: TouchList) => {
      const a = t[0],
        b = t[1] ?? a;
      return {
        n: t.length,
        d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
      };
    };
    const touch = (e: TouchEvent) => {
      if (e.touches.length === 1) travelled = 0;
      // Two fingers on a card in its window open it as well.
      else if (!sheet && pressed) {
        open(pressed);
        pressed = null;
      }
      if (!sheet) return;
      fingers = span(e.touches);
      swipe = null;
      if (e.touches.length > 1) return rest();
      if (shown.k !== 1) return;
      // A card still on its way is caught where it is.
      stop();
      grown?.cancel();
      const { clientX: x, clientY: y } = e.touches[0];
      swipe = {
        x,
        y,
        from: along,
        way: along ? "row" : fallen ? "down" : "",
        across: [[x, e.timeStamp]],
        fall: [[y, e.timeStamp]],
      };
    };
    const drag = (e: TouchEvent) => {
      if (!sheet) return;
      if (e.cancelable) e.preventDefault();
      const now = span(e.touches);
      const was = fingers;
      fingers = now;
      // Whole on the screen, the cards go along with the finger.
      if (swipe && now.n === 1) {
        const s = swipe;
        const dx = now.x - s.x,
          dy = now.y - s.y;
        travelled = Math.max(travelled, Math.hypot(dx, dy));
        s.across.push([now.x, e.timeStamp]);
        s.fall.push([now.y, e.timeStamp]);
        if (!s.way && Math.max(Math.abs(dx), Math.abs(dy)) >= SLOP)
          s.way =
            Math.abs(dx) > Math.abs(dy)
              ? turn
                ? "row"
                : "none"
              : dy > 0
                ? "down"
                : "none";
        if (motionLevel() !== "full") return;
        if (s.way === "down") lower(Math.max(0, dy));
        else if (s.way === "row") {
          const to = s.from + dx;
          const open = !!places[to > 0 ? 0 : 2].of;
          // At either end the card gives a little and no more.
          slide(
            open
              ? to
              : Math.sign(to) * 64 * (1 - Math.exp(-Math.abs(to) / 170)),
          );
        }
        return;
      }
      if (!was || was.n !== now.n) return;
      travelled += now.n > 1 ? 99 : Math.hypot(now.x - was.x, now.y - was.y);
      if (now.n > 1)
        zoom((shown.k * now.d) / was.d, was.x, was.y, now.x, now.y);
      else if (shown.k > 1) {
        shown.x += now.x - was.x;
        shown.y += now.y - was.y;
        paint();
      }
    };
    const lift = (e: TouchEvent) => {
      const end = e.changedTouches[0];
      const s = swipe;
      swipe = null;
      fingers = sheet && e.touches.length ? span(e.touches) : null;
      if (!s || !sheet) return;
      if (e.type !== "touchend" || !end) return settle();
      const dx = end.clientX - s.x,
        dy = end.clientY - s.y;
      if (s.way === "down") {
        const speed = speedOf(s.fall, end.clientY, e.timeStamp);
        const flick = Math.abs(speed) > FLICK && dy > FLICK_LEAST;
        return (flick ? speed > 0 : dy > innerHeight * 0.26)
          ? drop()
          : settle();
      }
      const at = s.from + dx,
        speed = speedOf(s.across, end.clientX, e.timeStamp);
      const flick = Math.abs(speed) > FLICK && Math.abs(dx) > FLICK_LEAST;
      // A flick counts from where this finger began, also when it has caught a
      // card still on its way; flicked back the way it came, nothing turns.
      const goes = flick ? speed * dx > 0 : Math.abs(at) > 48;
      if (s.way === "row" && goes) turn?.((flick ? dx : at) < 0 ? 1 : -1);
      else settle();
    };
    /** Left in the middle of a swipe: as if the finger had never moved. */
    const leave = (e: Event) => {
      if (e.type === "blur" && e.target !== window) return;
      swipe = fingers = null;
      if (sheet) rest();
    };
    const refit = () => {
      if (!sheet) return;
      rest();
      for (const place of places) fit(place);
      paint();
    };
    const down = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      start = { x: e.clientX, y: e.clientY };
      // A mouse has the cards' own ways to look closer.
      pressed =
        sheet || e.pointerType === "mouse" || justArrived(e.target)
          ? null
          : cardUnder(e.clientX, e.clientY);
    };
    const move = (e: PointerEvent) => {
      if (
        e.isPrimary &&
        Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10
      )
        pressed = null;
    };
    const up = (e: PointerEvent) => {
      if (!e.isPrimary || !pressed) return;
      const card = pressed;
      pressed = null;
      // Low on a role card the button under the finger gets its click.
      if (card.button && choosesAt(card.card, start.y)) return;
      quietUntil = performance.now() + 400;
      open(card);
    };
    const cancel = () => (pressed = null);
    // The tap that opened the picture does nothing else.
    const click = (e: MouseEvent) => {
      if (performance.now() >= quietUntil || !e.isTrusted) return;
      quietUntil = 0;
      e.preventDefault();
      e.stopPropagation();
    };
    const menu = (e: Event) => e.preventDefault();
    addEventListener("pointerdown", down, true);
    addEventListener("pointermove", move, true);
    addEventListener("pointerup", up, true);
    addEventListener("pointercancel", cancel, true);
    addEventListener("touchstart", touch, { capture: true, passive: true });
    addEventListener("touchmove", drag, { capture: true, passive: false });
    addEventListener("touchend", lift, true);
    addEventListener("touchcancel", lift, true);
    addEventListener("click", click, true);
    addEventListener("contextmenu", menu);
    addEventListener("blur", leave);
    addEventListener("resize", refit);
    document.addEventListener("visibilitychange", leave);
    return () => {
      close();
      removeEventListener("pointerdown", down, true);
      removeEventListener("pointermove", move, true);
      removeEventListener("pointerup", up, true);
      removeEventListener("pointercancel", cancel, true);
      removeEventListener("touchstart", touch, true);
      removeEventListener("touchmove", drag, true);
      removeEventListener("touchend", lift, true);
      removeEventListener("touchcancel", lift, true);
      removeEventListener("click", click, true);
      removeEventListener("contextmenu", menu);
      removeEventListener("blur", leave);
      removeEventListener("resize", refit);
      document.removeEventListener("visibilitychange", leave);
    };
  }, [active]);
}
