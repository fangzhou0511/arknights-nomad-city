// WKWebView may scroll the visual viewport itself when showing the keyboard.
// Only lift the active input by the remaining occlusion, never on pinch zoom.
const viewport = window.visualViewport;
if (viewport) {
  let frame = 0;
  const report = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const hidden =
        Math.abs(viewport.scale - 1) < 0.01
          ? Math.max(0, innerHeight - viewport.height - viewport.offsetTop)
          : 0;
      (
        window as Window & { nomadKeyboard?: (px: number) => void }
      ).nomadKeyboard?.(Math.round(hidden));
    });
  };
  viewport.addEventListener("resize", report);
  viewport.addEventListener("scroll", report);
  window.addEventListener("pageshow", report);
}
export {};

// The touch search handler blurs the field on Enter to dismiss the keyboard.
// Hand focus back to its dialog so that Escape can still close it.
window.addEventListener("keydown", (event) => {
  if (
    event.key !== "Enter" ||
    event.isComposing ||
    event.keyCode === 229 ||
    !(event.target instanceof HTMLInputElement) ||
    !event.target.matches(
      'input[type="search"],input[enterkeyhint="search"]',
    ) ||
    document.activeElement !== document.body
  )
    return;
  event.target
    .closest<HTMLElement>('.floating-window[role="dialog"]')
    ?.focus({ preventScroll: true });
});
