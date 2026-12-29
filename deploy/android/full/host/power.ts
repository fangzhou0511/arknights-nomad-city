// 显示与省电：动画三档、屏幕多久可以熄。选择存在这台设备上，设置页见 components/DisplaySettings.tsx。
// 样式部分由 build-web.mjs 生成：html.still 照搬「减少动态效果」的规则，html.rest 让循环动画停在原地。
type Motion = "full" | "calm" | "off";
type Screen = "auto" | "on";
/** 完整档：这么久没碰屏幕，循环的装饰动画就先停住，一碰就继续。 */
const REST = 30_000;
/** 自动档：这么久没人碰、牌局也没动，就把屏幕交还给系统去熄。 */
const DARK = 5 * 60_000;
const shell = (window as any).nomadShell as
  { keepAwake?(on: boolean): void } | undefined;
const root = document.documentElement;
const read = <T extends string>(key: string, all: readonly T[]): T =>
  all.find((x) => x === localStorage.getItem(key)) ?? all[0];
let motion = read<Motion>("nomad:motion", ["full", "calm", "off"]);
let screen = read<Screen>("nomad:screen", ["auto", "on"]);

// 网页里的 JS 也会问「要不要减少动态效果」，让它得到同一个回答。
const QUERY = "(prefers-reduced-motion: reduce)";
const system = window.matchMedia.bind(window);
const reduce = system(QUERY);
const answer = {
  media: QUERY,
  get matches() {
    return motion === "off" || reduce.matches;
  },
  onchange: null,
  addEventListener: reduce.addEventListener.bind(reduce),
  removeEventListener: reduce.removeEventListener.bind(reduce),
};
window.matchMedia = (query) =>
  query === QUERY ? (answer as unknown as MediaQueryList) : system(query);

let touched = performance.now();
let active = touched;
let awake = true;
let timer = 0;
function update() {
  const now = performance.now();
  root.classList.toggle("still", motion === "off");
  // 简化档：窗口和提示只明暗一次，不移动（phone/motion.css）。
  root.classList.toggle("calm", motion === "calm");
  root.classList.toggle("rest", motion !== "full" || now - touched >= REST);
  const on = screen === "on" || now - active < DARK;
  if (on !== awake) shell?.keepAwake?.((awake = on));
  // 只在下一件事该发生时醒一次，不轮询。
  clearTimeout(timer);
  const next = [
    motion === "full" ? touched + REST - now : 0,
    screen === "auto" ? active + DARK - now : 0,
  ].filter((ms) => ms > 0);
  if (next.length) timer = window.setTimeout(update, Math.min(...next) + 50);
}
/** 牌局有新进展（包括人机走了一步）：屏幕继续亮着。 */
export function gameMoved() {
  active = performance.now();
  if (!awake) update();
}
function touch() {
  touched = active = performance.now();
  if (!awake || (motion === "full" && root.classList.contains("rest")))
    update();
}
for (const type of ["pointerdown", "pointermove", "wheel", "keydown"])
  addEventListener(type, touch, { capture: true, passive: true });
document.addEventListener("visibilitychange", () => document.hidden || touch());
update();

(window as any).nomadDisplay = {
  get: () => ({ motion, screen }),
  set(next: { motion?: Motion; screen?: Screen }) {
    motion = next.motion ?? motion;
    screen = next.screen ?? screen;
    localStorage.setItem("nomad:motion", motion);
    localStorage.setItem("nomad:screen", screen);
    touched = active = performance.now();
    update();
  },
};
