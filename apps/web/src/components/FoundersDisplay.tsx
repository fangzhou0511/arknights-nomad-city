import { assetUrl } from "../resource-media.ts";
import { useState } from "react";

const FOUNDERS = [
  ["蒂亚戈·H·罗德里格斯", "声望与远见"],
  ["马丁·费舍尔", "建设与革新"],
  ["保罗·蒂尔曼", "势力与野心"],
  ["艾格尼丝·史密斯", "规划与决断"],
];

/**
 * Each printed face moves independently; focus and touch can lift a card too.
 *
 * The prints and the buttons are separate layers. A lifted print rises above
 * its neighbours and would otherwise keep the pointer over the area of the
 * card behind it, so that card could barely be reached. The buttons stay in
 * the resting fan order above the prints, so whichever card rests under the
 * pointer is the one that lifts.
 */
export function FoundersDisplay() {
  const [hovered, setHovered] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const active = hovered ?? picked;
  return (
    <div className="poster-founders" onPointerLeave={() => setHovered(null)}>
      <span className="founder-large-number" aria-hidden="true">
        105
      </span>
      {FOUNDERS.map(([name, theme], i) => (
        <span
          key={name}
          aria-hidden="true"
          className={`founder-card founder-card-${i} ${active === i ? "is-lifted" : ""}`}
        >
          <span className="founder-print">
            <img
              src={assetUrl(`/assets/entrepreneur-${i}.webp`)}
              alt=""
              draggable={false}
            />
            <span className="founder-card-label">
              <small>0{i + 1} / FOUNDER</small>
              <b>{theme}</b>
            </span>
          </span>
        </span>
      ))}
      {FOUNDERS.map(([name], i) => (
        <button
          key={name}
          type="button"
          className={`founder-card founder-card-${i} founder-hit ${active === i ? "is-lifted" : ""}`}
          aria-label={`查看企业家 ${name}`}
          aria-pressed={picked === i}
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse") setHovered(i);
          }}
          onFocus={(e) => {
            if (e.currentTarget.matches(":focus-visible")) setHovered(i);
          }}
          onPointerLeave={() => setHovered(null)}
          onBlur={() => setHovered(null)}
          onClick={() => setPicked(picked === i ? null : i)}
        >
          {/* Sizes the button exactly like its print; never shown. */}
          <img
            src={assetUrl(`/assets/entrepreneur-${i}.webp`)}
            alt=""
            draggable={false}
          />
        </button>
      ))}
      <div className="founder-caption" aria-live="polite">
        <span>
          {active === null
            ? "FOUR FOUNDERS / ONE FRONTIER"
            : FOUNDERS[active][1]}
        </span>
        <b>{active === null ? "四席之约 · 一同拓荒" : FOUNDERS[active][0]}</b>
      </div>
    </div>
  );
}
