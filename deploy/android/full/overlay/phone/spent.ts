/**
 * Lets go of entrances that are over. One that fills forwards keeps its layer
 * for as long as the thing stands there: a few minerals cut the map into
 * eighteen big ones, and a window opened over them had to wait for its paper.
 * An animation whose end is not how the thing looks by itself is left alone.
 */
document.addEventListener("animationend", (e) => {
  if (!document.documentElement.classList.contains("phone-device")) return;
  const el = e.target;
  if (!(el instanceof Element) || !el.getAnimations) return;
  for (const a of el.getAnimations()) {
    const effect = a.effect;
    if (
      !(a instanceof CSSAnimation) ||
      a.animationName !== e.animationName ||
      a.playState !== "finished" ||
      !(effect instanceof KeyframeEffect) ||
      effect.pseudoElement
    )
      continue;
    const fill = effect.getTiming().fill;
    if (fill !== "both" && fill !== "forwards") continue;
    const names = new Set(
      effect.getKeyframes().flatMap((frame) => Object.keys(frame)),
    );
    const style = getComputedStyle(el);
    const look = () =>
      [...names]
        .map((name) => style[name as "opacity"] ?? "")
        .join()
        .replaceAll("matrix(1, 0, 0, 1, 0, 0)", "none");
    const was = look();
    effect.updateTiming({ fill: "none" });
    if (look() !== was) effect.updateTiming({ fill });
  }
});
