import { useLayoutEffect, useRef, useState } from "react";
import { trayOf } from "../phone/tray.ts";

/** The handle on a phone's confirm bar, there only when its text is too long. */
export function TrayPull({
  chosen,
  auto,
}: {
  /** The chosen answer. */
  chosen: string | undefined;
  /** Long texts open by themselves; the player closes them. */
  auto: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const tray = useRef<ReturnType<typeof trayOf> | null>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const handle = ref.current!;
    tray.current = trayOf(handle.parentElement!, handle, setOpen);
    return () => tray.current?.end();
  }, []);
  // Nothing chosen any more: there is nothing left to read.
  useLayoutEffect(() => {
    if (!chosen) tray.current?.lower();
    else if (auto) tray.current?.raise();
  }, [chosen, auto]);
  useLayoutEffect(() => {
    tray.current?.measure();
    // On a busy phone the small print settles a little later than the choice.
    const later = setTimeout(() => tray.current?.measure(), 160);
    return () => clearTimeout(later);
  });
  return (
    <button
      ref={ref}
      type="button"
      className="tray-pull"
      hidden
      aria-label={open ? "收起说明" : "展开完整说明"}
    >
      <span aria-hidden="true">{open ? "收起 ▾" : "看全文 ▴"}</span>
    </button>
  );
}
