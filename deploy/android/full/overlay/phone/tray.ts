import {
  FLICK,
  FLICK_LEAST,
  SLOP,
  glide,
  motionLevel,
  speedOf,
  type Trail,
} from "./gesture.ts";

/** The texts of the bar at the foot of a window, beside its buttons. */
const TEXTS =
  ":scope > strong, :scope > .action-explanation, :scope > .build-outlook";
/** So much of the list above stays in sight. */
const LIST = 64;

/**
 * The bar with the confirm button, pulled up to read all it says. It has two
 * heights and lies over the list, which keeps its size; the buttons stay in
 * their corner. Only its handle is dragged: the texts scroll as ever.
 */
export function trayOf(
  tray: HTMLElement,
  handle: HTMLButtonElement,
  tell: (open: boolean) => void,
) {
  let open = false,
    more = 0,
    stop = () => {};
  let pull: {
    id: number;
    y: number;
    from: number;
    open: boolean;
    trail: Trail;
    moved: boolean;
  } | null = null;
  let quiet = 0;
  /** Up by itself for a long text, until the player puts it down. */
  let wanted = false,
    byHand = false;

  const texts = () => [...tray.querySelectorAll<HTMLElement>(TEXTS)];
  const room = () =>
    Math.max(
      0,
      (tray.parentElement?.clientHeight ?? 0) -
        (tray.offsetHeight - more) -
        LIST,
    );
  /** How much higher it has to be for the longest text to stand whole. */
  const needed = () =>
    Math.min(
      room(),
      Math.max(
        0,
        ...texts().map((el) => el.scrollHeight - el.clientHeight + more),
      ),
    );
  const paint = (by: number) => {
    more = by;
    tray.style.setProperty("--tray-more", `${by}px`);
    tray.toggleAttribute("data-raised", by > 0);
  };
  /** The end of the list can be scrolled clear of the raised bar. */
  const leave = (by: number) =>
    tray.parentElement?.style.setProperty("--tray-room", `${by}px`);
  const set = (next: boolean, smooth = true) => {
    stop();
    const to = next ? Math.max(needed(), more > 0 && open ? more : 0) : 0;
    leave(to);
    open = next && to > 0;
    handle.setAttribute("aria-expanded", String(open));
    tell(open);
    const end = () => {
      if (!open) for (const el of texts()) el.scrollTop = 0;
      measure();
    };
    if (!smooth || motionLevel() !== "full") {
      paint(to);
      end();
    } else stop = glide(more, to, 160, paint, end);
  };
  const longText = () =>
    texts().some((el) => el.scrollHeight > el.clientHeight + 2);
  const offer = (long: boolean) => {
    if (handle.hidden !== long) return;
    handle.hidden = !long;
    // The end of the list can then be scrolled clear of the handle.
    tray.parentElement?.toggleAttribute("data-tray-pull", long);
  };
  /** The chosen answer stays in sight above the raised bar. */
  const clear = (raised: number) => {
    const list = tray.parentElement?.querySelector(".composer-body"),
      picked = list?.querySelector(".picked");
    if (!list || !picked) return;
    const under =
      picked.getBoundingClientRect().bottom -
      (tray.getBoundingClientRect().bottom -
        (tray.offsetHeight - more) -
        raised -
        24);
    if (under > 0) list.scrollTop += under;
  };
  /** A new choice: stand just as high as its text needs. */
  const raise = () => {
    if (pull) return;
    wanted = true;
    byHand = false;
    stop();
    const was = more;
    paint(0);
    const long = longText(),
      to = long ? needed() : 0;
    paint(was);
    if (!long) {
      if (open) set(false);
      else measure();
      return;
    }
    offer(true);
    open = to > 0;
    handle.setAttribute("aria-expanded", String(open));
    tell(open);
    leave(to);
    clear(to);
    if (motionLevel() !== "full" || Math.abs(to - was) < 2) paint(to);
    else stop = glide(was, to, 160, paint, measure);
  };
  /** After every choice: is there anything the low bar does not show? */
  const measure = () => {
    if (pull) return;
    if (open) {
      // It only ever grows while it is up, so choosing does not make it jump.
      const to = needed();
      if (to > more + 1) {
        paint(to);
        leave(to);
      }
      return;
    }
    const long = longText();
    offer(long);
    if (long && wanted) raise();
  };
  const cancel = () => {
    if (!pull) return;
    const was = pull;
    pull = null;
    if (was.moved) {
      open = was.open;
      stop();
      paint(was.from);
      measure();
    }
  };
  const down = (e: PointerEvent) => {
    quiet = 0;
    if (!e.isPrimary || pull) return cancel();
    stop();
    pull = {
      id: e.pointerId,
      y: e.clientY,
      from: more,
      open,
      trail: [[e.clientY, e.timeStamp]],
      moved: false,
    };
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      /* The finger has gone already. */
    }
  };
  const move = (e: PointerEvent) => {
    if (pull?.id !== e.pointerId) return;
    pull.trail.push([e.clientY, e.timeStamp]);
    const by = pull.y - e.clientY;
    if (!pull.moved && Math.abs(by) < SLOP) return;
    pull.moved = true;
    if (motionLevel() === "full")
      paint(Math.max(0, Math.min(needed(), pull.from + by)));
  };
  const up = (e: PointerEvent) => {
    if (pull?.id !== e.pointerId) return;
    const { y, from, trail, moved, open: was } = pull;
    pull = null;
    // Without moving it is a tap, and its click does the rest.
    if (!moved) return;
    quiet = performance.now() + 400;
    const by = y - e.clientY,
      speed = -speedOf(trail, e.clientY, e.timeStamp);
    const flick = Math.abs(speed) > FLICK && Math.abs(by) > FLICK_LEAST;
    const most = needed() || 1;
    open = false;
    wanted = false;
    byHand = true;
    set(flick ? speed > 0 : (from + by) / most > (was ? 0.65 : 0.35));
  };
  const click = (e: MouseEvent) => {
    if (e.isTrusted && performance.now() < quiet) {
      quiet = 0;
      return;
    }
    wanted = false;
    byHand = true;
    set(!open);
  };
  /** A second finger anywhere takes the bar back to where it was. */
  const second = (e: PointerEvent) => {
    if (pull && !e.isPrimary) cancel();
  };
  const blur = (e: Event) => {
    if (e.type !== "blur" || e.target === window) cancel();
  };
  /** Going back lowers the bar first; the window stays. */
  const back = (e: Event) => {
    // What came up by itself is not a layer of its own to step out of.
    if (!open || !byHand || !(e.target as Element).contains?.(tray)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    set(false);
  };
  const refit = () => {
    if (open) {
      paint(0);
      set(true, false);
    } else measure();
  };
  const events = new AbortController(),
    signal = events.signal;
  handle.addEventListener("pointerdown", down, { signal });
  handle.addEventListener("pointermove", move, { signal });
  handle.addEventListener("pointerup", up, { signal });
  handle.addEventListener("pointercancel", cancel, { signal });
  handle.addEventListener("click", click, { signal });
  window.addEventListener("pointerdown", second, { signal, capture: true });
  window.addEventListener("cancel", back, { signal, capture: true });
  window.addEventListener("blur", blur, { signal });
  window.addEventListener("resize", refit, { signal });
  document.addEventListener("visibilitychange", blur, { signal });
  return {
    measure,
    raise,
    lower: () => {
      wanted = false;
      if (open) set(false);
    },
    end: () => {
      stop();
      events.abort();
    },
  };
}
