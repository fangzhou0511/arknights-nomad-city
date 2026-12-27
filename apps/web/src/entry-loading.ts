import { COVER, POSTER } from "./components/DuskCover.tsx";
import { assetUrl, optionalAssetUrl } from "./resource-media.ts";

export type ArtworkStatus = "pending" | "loaded" | "failed";
export const ENTRY_EMBLEM = "/assets/official-arknights-logo.webp";

export function entryArtwork(invited: boolean, restoring: boolean): string[] {
  const brand = [ENTRY_EMBLEM, "/assets/official-nomad-logo.webp"];
  if (restoring) return brand;
  return [
    ...brand,
    POSTER,
    ...(invited
      ? []
      : [
          ...(optionalAssetUrl(COVER, POSTER) !== assetUrl(POSTER)
            ? [COVER]
            : []),
          ...[0, 1, 2, 3].map((i) => `/assets/entrepreneur-${i}.webp`),
        ]),
  ];
}

/** A resource completes only after decode; stalled images have a bounded retry path. */
export function decodeArtwork(
  src: string,
  signal: AbortSignal,
  img: HTMLImageElement = new Image(),
): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    function finish(ok: boolean) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      signal.removeEventListener("abort", abort);
      // WebKit can ignore assigning the same URL again after a failed request.
      if (!ok) img.removeAttribute("src");
      resolve(ok);
    }
    const abort = () => finish(false);
    const timer = setTimeout(() => finish(false), 8000);
    if (signal.aborted) {
      finish(false);
      return;
    }
    signal.addEventListener("abort", abort, { once: true });
    img.onload = () => {
      if (!img.naturalWidth) {
        finish(false);
        return;
      }
      if (img.decode)
        void img.decode().then(
          () => finish(true),
          () => finish(false),
        );
      else finish(true);
    };
    img.onerror = () => finish(false);
    img.src = assetUrl(src);
  });
}
