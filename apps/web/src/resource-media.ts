import { loadedPack } from "../../../packages/rules/src/mods/register.ts";

const cssMedia = {
  "--media-backdrop": "/assets/nomad-table-backdrop.webp",
  "--media-city": "/assets/city-model-0.svg",
  "--media-board": "/assets/board-4.webp",
  "--media-mask-3": "/assets/board-mask-3.svg",
  "--media-mask-4": "/assets/board-mask-4.svg",
};

/** Pictures of card packs come with the pack, so no server has to know them. */
const PACK_PICTURE =
  /^\/assets\/fan\/mod-([0-9a-f]{16})-([A-Za-z0-9_-]{1,40})\.webp$/;
const packUrls = new Map<string, string>();
function packPicture(src: string) {
  const known = packUrls.get(src);
  if (known) return known;
  const [, hash, key] = PACK_PICTURE.exec(src) ?? [];
  const data = hash && loadedPack(hash)?.images[key];
  if (!data) return;
  const [head, body] = data.split(",");
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(
    new Blob([bytes], { type: head.slice(5, -7) }),
  );
  packUrls.set(src, url);
  return url;
}

let localFiles = new Map<string, Blob>();
const urls = new Map<string, string>();

export function useLocalMedia(files: [string, Blob][]) {
  localFiles = new Map(files);
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
  for (const [property, path] of Object.entries(cssMedia)) {
    document.documentElement.style.setProperty(
      property,
      `url("${assetUrl(path)}")`,
    );
  }
}

function mediaPath(src: string) {
  return (
    src.startsWith(location.origin + "/")
      ? src.slice(location.origin.length)
      : src
  ).split(/[?#]/, 1)[0];
}

export function assetUrl<T extends string | null | undefined>(
  src: T,
): T | string {
  if (!src) return src;
  if (src.startsWith("/assets/fan/mod-")) return packPicture(src) ?? src;
  if (src === taskForce && urls.has(correctedFace))
    return urls.get(correctedFace)!;
  if (!localFiles.size) return src;
  const path = mediaPath(src);
  const file = localFiles.get(path);
  if (!file) return src;
  let url = urls.get(path);
  if (!url) {
    url = URL.createObjectURL(file);
    urls.set(path, url);
  }
  return url;
}

// 鹰角《感染者》规则书第 4 页。旧资源包把收尾费用排成了 2。
// 将下方“1 项”的字形作为 SVG 文本层显示在费用处，保留导入文件和校验摘要。
const taskForce = "/assets/oripathy/1399-back.webp";
const correctedFace = taskForce + "#official";
export async function prepareTaskForce(signal: AbortSignal) {
  if (urls.has(correctedFace)) return;
  const response = await assetFetch(taskForce, { signal });
  if (!response.ok) throw new Error("特勤小组牌面不可用");
  const file = await response.blob();
  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  if (signal.aborted || urls.has(correctedFace)) return;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1700" viewBox="0 0 1200 1700">
  <title>特勤小组 · 每收尾阶段一次，支付 1 指令</title>
  <image id="card" width="1200" height="1700" href="data:image/webp;base64,${source}"/>
  <svg x="797" y="1116" width="25" height="35" viewBox="501 1181 25 35" overflow="hidden"><use href="#card"/></svg>
  </svg>`;
  urls.set(
    correctedFace,
    URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })),
  );
}

/** Imported packs list every available file. Direct HTTP assets rely on img.onerror. */
export function optionalAssetUrl(src: string, fallback?: string) {
  if (fallback && !localFiles.size && import.meta.env.VITE_USE_ROLE_ART && src === "/assets/oripathy-poster.jpg")
    return assetUrl(import.meta.env.VITE_ROLE_HD ? "/assets/role-1307-hd.webp" : fallback);
  if (
    fallback &&
    localFiles.size &&
    !src.startsWith("/assets/fan/mod-") &&
    !localFiles.has(mediaPath(src))
  )
    return assetUrl(fallback);
  return assetUrl(src);
}

export function assetFetch(src: string, options?: RequestInit) {
  const file = localFiles.size ? localFiles.get(mediaPath(src)) : undefined;
  return file ? Promise.resolve(new Response(file)) : fetch(src, options);
}
