import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { gameAudio } from "../audio.ts";
import type { AudioCue } from "../audio-config.ts";
import "./studio-feedback.css";

const storage = "nomad:creator:feedback:1";
function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(storage) ?? "{}");
    return { quiet: raw.quiet === true, reduce: raw.reduce === true };
  } catch {
    return { quiet: false, reduce: false };
  }
}
const cues = {
  add: "place",
  flip: "cover",
  block: "lift",
  snap: "select",
  save: "confirm",
  trial: "open",
  publish: "reward",
} satisfies Record<string, AudioCue>;
type Kind = keyof typeof cues;
const channel = "creator-feedback";
export function studioPulse(kind: Kind, target?: HTMLElement | null) {
  document.dispatchEvent(
    new CustomEvent(channel, { detail: { kind, target } }),
  );
}
export function StudioPreferences() {
  const [prefs, update] = useState(read);
  const [failed, warn] = useState(false);
  const game = useSyncExternalStore(gameAudio.subscribe, gameAudio.snapshot);
  function toggle(key: keyof typeof prefs) {
    const next = { ...prefs, [key]: !prefs[key] };
    update(next);
    try {
      localStorage.setItem(storage, JSON.stringify(next));
      warn(false);
    } catch {
      warn(true);
    }
    document.dispatchEvent(
      new CustomEvent(channel + "-prefs", { detail: next }),
    );
  }
  return (
    <div className="mk-studio-options">
      <label>
        <input
          type="checkbox"
          checked={prefs.reduce}
          onChange={() => toggle("reduce")}
        />
        减少动效
      </label>
      <label>
        <input
          type="checkbox"
          checked={prefs.quiet}
          onChange={() => toggle("quiet")}
        />
        关闭编辑提示音
      </label>
      <small>系统减少动态效果时自动生效。弹窗和素材试听沿用游戏设置。</small>
      <button
        type="button"
        aria-pressed={game.muted}
        onClick={() => gameAudio.update({ muted: !game.muted })}
      >
        {game.muted ? "取消全局静音" : "全局静音"}
      </button>
      {failed && <small role="alert">本机未能保存偏好，本次编辑仍有效。</small>}
    </div>
  );
}

export function useStudioFeedback(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return;
    const desk = document.querySelector<HTMLElement>(".project-desk");
    if (!desk) return;
    const system = window.matchMedia("(prefers-reduced-motion: reduce)");
    let prefs = read(),
      lastSound = -Infinity,
      lastSnap = -Infinity,
      frame = 0;
    const running = new Map<HTMLElement, Animation>();
    function clear() {
      cancelAnimationFrame(frame);
      for (const animation of running.values()) animation.cancel();
      running.clear();
    }
    function sync() {
      desk!.toggleAttribute("data-quiet-studio", prefs.quiet);
      desk!.toggleAttribute(
        "data-reduced-studio",
        prefs.reduce || system.matches,
      );
      if (prefs.reduce || system.matches) clear();
    }
    const change = (event: Event) => {
      prefs = (event as CustomEvent).detail;
      sync();
    };
    function pulse(event: Event) {
      const { kind, target } = (
        event as CustomEvent<{ kind: Kind; target?: HTMLElement }>
      ).detail;
      if (!Object.hasOwn(cues, kind)) return;
      const now = performance.now();
      if (kind === "snap" && now - lastSnap < 180) return;
      if (kind === "snap") lastSnap = now;
      if (!prefs.quiet && now - lastSound > 120) {
        lastSound = now;
        void gameAudio.play(cues[kind]);
      }
      if (system.matches || prefs.reduce) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!desk?.isConnected) return;
        const selector = {
          add: ".mk-work",
          flip: ".mk-stage-view,.mk-one .mk-preview,.mk-one",
          block: ".mk-block.chosen",
          trial: ".mk-qt-answer",
          save: ".mk-name",
          publish: "header [role=status]",
          snap: "canvas",
        }[kind];
        const node = target?.isConnected
          ? target
          : desk.querySelector<HTMLElement>(selector);
        if (!node?.animate) return;
        running.get(node)?.cancel();
        const frames: Keyframe[] =
          kind === "flip"
            ? [
                {
                  transform: "perspective(700px) rotateY(-14deg)",
                  opacity: 0.78,
                },
                { transform: "perspective(700px) rotateY(0deg)", opacity: 1 },
              ]
            : kind === "add" || kind === "block"
              ? [
                  { translate: "0 5px", opacity: 0.72 },
                  { translate: "0 0", opacity: 1 },
                ]
              : [
                  {
                    boxShadow: "inset 0 0 0 2px #bd8b45",
                    filter: "brightness(1.1)",
                  },
                  {
                    boxShadow: "inset 0 0 0 0 transparent",
                    filter: "brightness(1)",
                  },
                ];
        const animation = node.animate(frames, {
          duration: kind === "snap" ? 120 : 190,
          easing: "ease-out",
        });
        running.set(node, animation);
        animation.onfinish = animation.oncancel = () => {
          if (running.get(node) === animation) running.delete(node);
        };
      });
    }
    const snap = (event: Event) =>
      studioPulse(
        "snap",
        event.target instanceof HTMLElement ? event.target : null,
      );
    sync();
    system.addEventListener("change", sync);
    document.addEventListener(channel, pulse);
    document.addEventListener(channel + "-prefs", change);
    document.addEventListener("creator-snap", snap);
    return () => {
      clear();
      system.removeEventListener("change", sync);
      document.removeEventListener(channel, pulse);
      document.removeEventListener(channel + "-prefs", change);
      document.removeEventListener("creator-snap", snap);
    };
  }, [active]);
}
