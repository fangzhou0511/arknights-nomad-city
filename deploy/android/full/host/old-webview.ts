// 手机的 WebView 常比电脑浏览器旧，这里补上游戏用到而它可能没有的功能。
// 新内核什么都不做。

// 103 起才有。
AbortSignal.timeout ??= (ms: number) => {
  const controller = new AbortController();
  setTimeout(
    () => controller.abort(new DOMException("timed out", "TimeoutError")),
    ms,
  );
  return controller.signal;
};
// 116 起才有。
(AbortSignal as any).any ??= (signals: AbortSignal[]) => {
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      break;
    }
    signal.addEventListener("abort", () => controller.abort(signal.reason), {
      once: true,
      signal: controller.signal,
    });
  }
  return controller.signal;
};

// popover 114 起才有。用 data-popover-open 记打开状态；build-web.mjs 把样式里的
// :popover-open 另抄了一份认这个记号的，只在 html.no-popover 下生效。
if (!("popover" in HTMLElement.prototype)) {
  const OPEN = "data-popover-open";
  const root = document.documentElement;
  root.classList.add("no-popover");
  const style = document.createElement("style");
  style.textContent = `
:where(html.no-popover [popover]) { position: fixed; inset: 0; margin: auto; width: fit-content; height: fit-content; overflow: auto; }
:where(html.no-popover [popover]:not([${OPEN}])) { display: none; }`;
  document.head.prepend(style);

  const matches = Element.prototype.matches;
  Element.prototype.matches = function (selector: string) {
    return matches.call(this, selector.replace(/:popover-open/g, `[${OPEN}]`));
  };
  const open = () =>
    document.querySelectorAll<HTMLElement>(`[popover="auto"][${OPEN}]`);
  const prototype = HTMLElement.prototype as any;
  prototype.showPopover = function (this: HTMLElement) {
    if (this.getAttribute("popover") === "auto")
      for (const other of open())
        if (other !== this && !other.contains(this)) other.hidePopover();
    this.setAttribute(OPEN, "");
    this.style.setProperty("z-index", "2147483000", "important");
  };
  prototype.hidePopover = function (this: HTMLElement) {
    this.removeAttribute(OPEN);
    this.style.removeProperty("z-index");
  };
  prototype.togglePopover = function (this: HTMLElement) {
    if (this.hasAttribute(OPEN)) this.hidePopover();
    else this.showPopover();
  };
  const invoker = (event: Event) =>
    (event.target as Element).closest?.<HTMLElement>("[popovertarget]");
  document.addEventListener("click", (event) => {
    const button = invoker(event);
    if (!button || (button as HTMLButtonElement).disabled) return;
    const target = document.getElementById(
      button.getAttribute("popovertarget")!,
    );
    const action = button.getAttribute("popovertargetaction");
    if (action === "hide") target?.hidePopover();
    else if (action === "show") target?.showPopover();
    else target?.togglePopover();
  });
  // 点外面或按 Esc 关闭。
  document.addEventListener(
    "pointerdown",
    (event) => {
      const id = invoker(event)?.getAttribute("popovertarget");
      for (const element of open())
        if (!element.contains(event.target as Node) && element.id !== id)
          element.hidePopover();
    },
    true,
  );
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") for (const e of open()) e.hidePopover();
  });
}
