import { useEffect, useRef, type CSSProperties } from "react";
import { assetUrl, optionalAssetUrl } from "../resource-media.ts";

export const POSTER = "/assets/nomad-table-backdrop.webp";
export const COVER = import.meta.env.VITE_USE_POSTER
  ? import.meta.env.VITE_MANUAL_COVER ? "/assets/founders-manual-v71.jpg" : POSTER
  : "/assets/nomad-founders-cover.jpg";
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
    <img
      className="district-sign"
      src="/nomad-city.svg?ink105"
      alt=""
      draggable={false}
      width="64"
      height="64"
    />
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
