import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

/** How long the pointer rests on something before its note shows. */
const TIP_DELAY = 400;

type Tip = {
  left: number;
  top: number;
  /** How far the pointer sits from the middle, when kept inside the window. */
  shift: number;
  above: boolean;
  body: ReactNode;
};

/**
 * A styled note in place of the browser's own tooltip: it shows after the
 * pointer rests on an element, below it (above when near the bottom of the
 * window), and goes as soon as the pointer leaves. `show` and `hide` go on
 * the element's mouse events; render `tip` anywhere in the component.
 */
export function useHoverTip(className = "") {
  const [tip, setTip] = useState<Tip | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const hide = () => {
    window.clearTimeout(timer.current);
    setTip(null);
  };
  const show = (target: HTMLElement, body: ReactNode) => {
    window.clearTimeout(timer.current);
    setTip(null);
    timer.current = window.setTimeout(() => {
      const box = target.getBoundingClientRect();
      const above = box.bottom + 150 > window.innerHeight;
      const anchor = box.left + box.width / 2;
      const left = Math.min(Math.max(anchor, 150), window.innerWidth - 150);
      setTip({
        left,
        shift: anchor - left,
        top: above ? box.top - 8 : box.bottom + 8,
        above,
        body,
      });
    }, TIP_DELAY);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const element =
    tip &&
    createPortal(
      <div
        // In the top layer, so it also shows over a window opened as a dialog.
        popover="manual"
        ref={(el) => {
          if (el && !el.matches(":popover-open")) el.showPopover();
        }}
        className={`hover-tip ${className} ${tip.above ? "is-above" : ""}`}
        role="tooltip"
        style={
          {
            left: tip.left,
            top: tip.top,
            "--arrow-shift": `${tip.shift}px`,
          } as CSSProperties
        }
      >
        {tip.body}
      </div>,
      document.body,
    );
  return { show, hide, tip: element };
}
