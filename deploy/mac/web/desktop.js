// The native menu and mouse both use the table's own controls, including
// the game's zoom limits. Ordinary trackpad scrolling remains available.

const controls = {
  larger: '.zoom-controls [aria-label="放大棋盘"]',
  smaller: '.zoom-controls [aria-label="缩小棋盘"]',
  fit: "[data-fit-map]",
  journal: '[data-open-journal][aria-expanded="false"]',
};
function command(action, pointer) {
  if (
    !Object.hasOwn(controls, action) ||
    document.querySelector('dialog[open], [aria-modal="true"]') ||
    document.activeElement?.matches(
      'input, textarea, select, [contenteditable="true"]',
    )
  )
    return;
  const table = document.querySelector(".playing-table .game-layout");
  const button = table?.querySelector(controls[action]);
  if (!button?.getClientRects().length || button.disabled) return;
  // Capture the pointer only during the synchronous click. The toolbar and
  // menu share the same post-layout adjustment as the wheel.
  pointerAnchor = pointer;
  try {
    button.click();
  } finally {
    pointerAnchor = undefined;
  }
}
let pointerAnchor;
let zoomFrame = 0;
document.addEventListener(
  "click",
  (event) => {
    const control = event.target.closest?.("button");
    if (
      !control?.matches(
        [controls.larger, controls.smaller, controls.fit].join(","),
      )
    )
      return;
    const viewport = control
      .closest(".game-layout")
      ?.querySelector(".board-viewport");
    const surface = viewport?.querySelector(".board-surface");
    if (!surface) return;
    cancelAnimationFrame(zoomFrame);
    const rect = viewport.getBoundingClientRect();
    const before = surface.getBoundingClientRect();
    const selected = surface.querySelector(
      '.deployment-slot[aria-pressed="true"], .board-hit.selected',
    );
    const focus = selected?.getBoundingClientRect();
    // Only follow a visible choice. Panning away must still let a player
    // inspect other areas, and a wheel gesture always follows the pointer.
    const track =
      !pointerAnchor &&
      focus &&
      focus.right > rect.left &&
      focus.left < rect.right &&
      focus.bottom > rect.top &&
      focus.top < rect.bottom;
    const x = pointerAnchor?.clientX ?? rect.left + rect.width / 2;
    const y = pointerAnchor?.clientY ?? rect.top + rect.height / 2;
    zoomFrame = requestAnimationFrame(() => {
      if (!surface.isConnected) return;
      if (control.matches(controls.fit)) return viewport.scrollTo(0, 0);
      const after = surface.getBoundingClientRect();
      if (before.width === after.width) return;
      if (track && selected.isConnected) {
        const box = selected.getBoundingClientRect();
        viewport.scrollBy(
          box.left + box.width / 2 - x,
          box.top + box.height / 2 - y,
        );
        return;
      }
      viewport.scrollBy(
        after.left + ((x - before.left) * after.width) / before.width - x,
        after.top + ((y - before.top) * after.height) / before.height - y,
      );
    });
  },
  true,
);
window.addEventListener("nomad-mac-command", (event) => command(event.detail));
let delta = 0,
  last = 0;
document.addEventListener(
  "wheel",
  (event) => {
    if (!event.metaKey || !event.target.closest(".board-viewport")) return;
    event.preventDefault();
    if (event.timeStamp - last > 200 || delta * event.deltaY < 0) delta = 0;
    last = event.timeStamp;
    delta += event.deltaY * (event.deltaMode ? 40 : 1);
    if (Math.abs(delta) < 36) return;
    command(delta < 0 ? "larger" : "smaller", event);
    delta = 0;
  },
  { passive: false },
);
