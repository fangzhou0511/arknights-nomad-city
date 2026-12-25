import { useEffect, useRef } from "react";
import { drawIcon, ICONS } from "./face/icons.ts";
import { prepareKit } from "./face/kit.ts";

/** One of the signs printed in rule texts, small, for a button. */
export function Sign({ name, n = "" }: { name: string; n?: string }) {
  const el = useRef<HTMLCanvasElement>(null);
  const { w } = ICONS[name];
  useEffect(() => {
    void prepareKit().then(() => {
      const g = el.current?.getContext("2d");
      if (!g) return;
      g.clearRect(0, 0, 999, 99);
      drawIcon(g, name, 4, 4, 48, n);
    });
  }, [name, n]);
  return <canvas ref={el} width={48 * w + 8} height={56} aria-hidden="true" />;
}
