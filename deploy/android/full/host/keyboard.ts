// 键盘弹出和收起时，网页不重新排版：外壳只报键盘多高（安卓 11 起），
// 这里把输入框所在的那一层往上挪，刚好露出输入框；收起时再挪回来。
// 以前是系统把整个网页压矮，收起那一下网页还按矮的摆，会闪出一条窄窗。
const TYPES = /^(text|search|email|number|password|tel|url)$/;
/** 输入框下沿和键盘之间留的空。 */
const GAP = 10;
let keyboard = 0;
let layer: HTMLElement | null = null;
let shift = 0;

const editable = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && TYPES.test(el.type)) ||
  (el instanceof HTMLElement && el.isContentEditable);

/** 要挪的那一层：弹窗，或者最外面那个固定在屏幕上的面板，都没有就是整个页面。 */
function layerOf(el: HTMLElement): HTMLElement {
  const dialog = el.closest<HTMLElement>("dialog[open]");
  if (dialog) return dialog;
  let found: HTMLElement | null = null;
  for (
    let at: HTMLElement | null = el;
    at && at !== document.body;
    at = at.parentElement
  )
    if (getComputedStyle(at).position === "fixed") found = at;
  return (
    found ?? document.querySelector<HTMLElement>(".app-shell") ?? document.body
  );
}
// translate 和窗口自己的进出场动画（transform）互不影响；旧网页组件（104 以前）没有它。
const OWN = "translate" in document.documentElement.style;
const PROP = OWN ? "translate" : "transform";
const movedNow = (el: HTMLElement) =>
  OWN
    ? parseFloat(getComputedStyle(el).translate.split(" ")[1] ?? "0") || 0
    : new DOMMatrix(getComputedStyle(el).transform).m42;
function move(to: number) {
  if (!layer || to === shift) return;
  shift = to;
  layer.style.transition = document.documentElement.classList.contains("still")
    ? ""
    : PROP + " 170ms cubic-bezier(0.2, 0.7, 0.3, 1)";
  layer.style.setProperty(PROP, OWN ? `0 ${-to}px` : `translateY(${-to}px)`);
}
function letGo() {
  if (!layer) return;
  const was = layer;
  move(0);
  layer = null;
  setTimeout(() => {
    if (was === layer) return;
    was.style.removeProperty(PROP);
    was.style.removeProperty("transition");
  }, 220);
}
function place() {
  const box = document.activeElement;
  if (!keyboard || !editable(box)) return letGo();
  const next = layerOf(box);
  if (next !== layer) {
    letGo();
    layer = next;
    shift = 0;
  }
  // 正在挪的时候量，要减去这一刻已经挪了多少。
  const now = movedNow(layer);
  const r = box.getBoundingClientRect();
  const top = r.top - now,
    bottom = r.bottom - now;
  move(
    Math.round(
      Math.max(0, Math.min(top - 4, bottom + GAP - (innerHeight - keyboard))),
    ),
  );
}
/** 外壳报过一次高度，就不用再问。 */
let told = false;
(window as any).nomadKeyboard = (height: number) => {
  told ||= height > 0;
  keyboard = height;
  place();
};
const shell = (window as any).nomadShell as { covered?(): number } | undefined;
let asking = 0;
function ask() {
  clearTimeout(asking);
  if (told || !shell?.covered) return;
  const typing = editable(document.activeElement);
  const now = typing ? shell.covered() : 0;
  if (now !== keyboard) {
    keyboard = now;
    place();
  }
  if (typing) asking = window.setTimeout(ask, 250);
}
document.addEventListener("focusin", () => {
  place();
  ask();
});
document.addEventListener("focusout", () =>
  setTimeout(() => {
    place();
    ask();
  }),
);
