import { useEffect, useRef, type CSSProperties } from "react";
import { assetUrl, optionalAssetUrl } from "../resource-media.ts";

export const COVER = "/assets/nomad-founders-cover.jpg";
export const POSTER = "/assets/nomad-table-backdrop.webp";
export function BoxArt() {
  return (
    <img
      className="box-art"
      src={optionalAssetUrl(COVER, POSTER)}
      alt=""
      draggable={false}
      onError={(e) => {
        if (!e.currentTarget.dataset.fallback) {
          e.currentTarget.dataset.fallback = "true";
          e.currentTarget.src = assetUrl(POSTER);
        }
      }}
    />
  );
}

export function District() {
  return (
    <svg className="district-sign" aria-hidden="true" viewBox="0 0 70 76">
      <path
        fill="#2a1d14"
        stroke="#efce91"
        strokeWidth="1.8"
        d="M4 6L19 2Q35 8 51 2L66 6Q60 14 65 28C77 65 45 63 35 73C25 63 -7 65 5 28Q10 14 4 6Z"
      />
      <path
        d="M10 12L20 9Q35 14 50 9L60 12L58 36Q59 53 35 64Q12 53 12 36Z"
        fill="#6c2619"
        stroke="#bd8746"
      />
      <circle cx="35" cy="33" r="15" fill="#efb75c" />
      <path
        d="M10 40L22 30L28 36L41 21L59 40L54 51L35 62L13 49Z"
        fill="#291912"
      />
      <path
        d="M17 43L22 34L26 39L24 38ZM27 42L41 25L50 35L42 31L39 38L38 33Z"
        fill="#ffe4a0"
      />
      <path
        d="M35 38L37 46L44 48L37 50L35 58L33 50L26 48L33 46Z"
        fill="#efbc70"
      />
    </svg>
  );
}

/** One painting, with light and wind moving independently of the camera. */
export function DuskCover({ active }: { active: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const layer = stage.current;
    if (!layer || !active) return;
    const motion = matchMedia(
      "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
    );
    let frame = 0;
    function pan(e?: PointerEvent) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const x =
          motion.matches && e ? (e.clientX / innerWidth - 0.5) * -14 : 0;
        const y =
          motion.matches && e ? (e.clientY / innerHeight - 0.5) * -10 : 0;
        layer!.style.setProperty("--sun-x", x + "px");
        layer!.style.setProperty("--sun-y", y + "px");
      });
    }
    function reset() {
      pan();
    }
    function sync() {
      window.removeEventListener("pointermove", pan);
      if (motion.matches)
        window.addEventListener("pointermove", pan, { passive: true });
      else reset();
    }
    sync();
    motion.addEventListener("change", sync);
    document.documentElement.addEventListener("pointerleave", reset);
    return () => {
      cancelAnimationFrame(frame);
      motion.removeEventListener("change", sync);
      window.removeEventListener("pointermove", pan);
      document.documentElement.removeEventListener("pointerleave", reset);
    };
  }, [active]);
  return (
    <div
      className="dusk-cover"
      ref={stage}
      aria-hidden="true"
      data-still={!active || undefined}
    >
      <div className="cover-camera">
        <BoxArt />
        <div className="sun-strike" />
        <div className="desert-wind" />
        <div className="sun-dust">
          {Array.from({ length: 24 }, (_, i) => (
            <i
              key={i}
              style={
                {
                  left: ((i * 37) % 108) - 8 + "%",
                  top: 24 + ((i * 13) % 76) + "%",
                  animationDuration: 8 + ((i * 7) % 11) + "s",
                  animationDelay: -((i * 9.71) % 16) + "s",
                  "--spark": (i % 4) * 0.65 + 1 + "px",
                } as CSSProperties
              }
            />
          ))}
        </div>
      </div>
    </div>
  );
}

const paths = {
  archive: "M3 5v6h6M4 10a9 9 0 1 1 1 7m7-10v6l4 2",
  practice:
    "M12 1v3m0 16v3M1 12h3m16 0h3M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0ZM9 15l2-4 4-2-2 4Z",
  guide: "M12 6Q7 3 2 4v15q5-1 10 2 5-3 10-2V4Q17 3 12 6v15",
  mail: "M2 5h20v14H2ZM2 6l10 8 10-8",
  search: "M16 16l6 6M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Z",
  sound: "M3 9v6h4l5 4V5L7 9ZM16 8q4 4 0 8m3-11q7 7 0 14",
  rules: "M4 3h16v18H4ZM8 3v18m4-13h5m-5 4h5",
  arrow: "M2 12h19m-7-7 7 7-7 7",
  pack: "M12 2l10 5v10l-10 5-10-5V7Zm0 20V12L2 7m10 5 10-5M7 4.5l10 5v5",
};
export function InkIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      className="ink-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
