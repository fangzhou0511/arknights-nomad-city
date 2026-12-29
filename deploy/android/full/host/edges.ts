// 和安卓外壳配合的两件事：刘海有多宽，屏幕两边什么时候不收「侧滑返回」。
// 在 Edge 里调试时没有外壳，什么都不做。
import { backWouldAsk } from "./back.ts";

const shell = (window as any).nomadShell as
  | { cutout(): string; keepEdges(top: number, bottom: number): void }
  | undefined;

/** 外壳在刘海换边（手机转了半圈）时也会调用。四个数：左 上 右 下，网页像素。 */
(window as any).nomadCutout = (text: string) => {
  const [left, top, right, bottom] = text.split(",").map(Number);
  const root = document.documentElement.style;
  for (const [name, size] of Object.entries({ left, top, right, bottom }))
    root.setProperty("--cut-" + name, (size || 0) + "px");
  dispatchEvent(new Event("resize"));
};
if (shell) {
  (window as any).nomadCutout(shell.cutout());
  let last = "";
  setInterval(() => {
    // 只有地图放大、能拖的时候才占用两边，而且此刻「返回」本来就没有东西可退。
    // 选到一半时侧滑仍然是返回；顶栏那一段一直能侧滑，用来退出。
    const map = document.querySelector(".phone-layout .board-viewport.can-pan");
    const box =
      map && !document.hidden && backWouldAsk()
        ? map.getBoundingClientRect()
        : null;
    const next = box
      ? Math.round(box.top) + "," + Math.round(box.bottom)
      : "0,0";
    if (next === last) return;
    last = next;
    const [top, bottom] = next.split(",").map(Number);
    shell.keepEdges(top, bottom);
  }, 400);
}
