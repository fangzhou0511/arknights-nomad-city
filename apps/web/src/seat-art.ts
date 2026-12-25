import type { CSSProperties } from "react";
import { assetUrl } from "./resource-media.ts";

/** The fifth and sixth city are two of the printed ones in other colours. */
const TINTED: Record<number, [number, string]> = {
  4: [2, "hue-rotate(68deg)"],
  5: [3, "hue-rotate(38deg)"],
};
export function cityModel(seat: number): {
  src: string;
  style?: CSSProperties;
} {
  const [model, filter] = TINTED[seat] ?? [seat];
  return {
    src: assetUrl(`/assets/city-model-${model}.svg`),
    ...(filter ? { style: { filter } } : {}),
  };
}
