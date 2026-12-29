import { useMemo } from "react";
import { qrCode } from "../phone/qr.ts";

export function QrCode({ text, label }: { text: string; label: string }) {
  const { path, size } = useMemo(() => {
    const grid = qrCode(text);
    let path = "";
    grid.forEach((row, r) =>
      row.forEach((on, c) => {
        if (on) path += `M${c + 4} ${r + 4}h1v1h-1z`;
      }),
    );
    return { path, size: grid.length + 8 };
  }, [text]);
  return (
    <svg
      className="qr-code"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label}
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#1b1a18" />
    </svg>
  );
}
