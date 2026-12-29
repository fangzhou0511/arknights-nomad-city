const KEY = "nomad:haptics";

export function getHaptics(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setHaptics(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // ignore storage errors
  }
}

/** Lightweight haptic feedback respecting user preference. */
let lastLight = -Infinity;
export function haptic(kind: "tap" | "turn" | "select" | "error") {
  if (!getHaptics()) return;
  try {
    const now = performance.now();
    if (kind === "select" && now - lastLight < 70) return;
    lastLight = now;
    navigator.vibrate?.(
      kind === "turn"
        ? 20
        : kind === "select"
          ? 6
          : kind === "error"
            ? [10, 45, 10]
            : 10,
    );
  } catch {
    // ignore unsupported environments
  }
}

// Exposed for automated regression tests.
(
  window as {
    nomadHaptics?: { get: () => boolean; set: (on: boolean) => void };
  }
).nomadHaptics = {
  get: getHaptics,
  set: setHaptics,
};
