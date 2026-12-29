import { motionLevel } from "./gesture.ts";
export const preference = () =>
  localStorage.getItem("nomad:rival-show") ?? "standard";
export function rivalMode() {
  if (
    motionLevel() !== "full" ||
    Number(localStorage.getItem("nomad:bot-delay") ?? 650) <= 150
  )
    return "fast";
  return preference();
}
const fingers = new Set<number>();
export function trackTouch() {
  const down = (e: PointerEvent) => fingers.add(e.pointerId);
  const up = (e: PointerEvent) => fingers.delete(e.pointerId);
  const clear = () => fingers.clear();
  document.addEventListener("pointerdown", down, true);
  document.addEventListener("pointerup", up, true);
  document.addEventListener("pointercancel", up, true);
  document.addEventListener("visibilitychange", clear);
  return () => {
    clear();
    document.removeEventListener("pointerdown", down, true);
    document.removeEventListener("pointerup", up, true);
    document.removeEventListener("pointercancel", up, true);
    document.removeEventListener("visibilitychange", clear);
  };
}
export const reading = () =>
  document.hidden ||
  fingers.size > 0 ||
  !!document.querySelector(
    "dialog[open], .floating-window,.phone-menu,.claim-show",
  );
export const skipRival = () =>
  document.querySelector(".phone-layout") &&
  (rivalMode() === "fast" || reading());
