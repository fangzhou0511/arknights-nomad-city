import { readQr } from "./qr-read.ts";
export async function photo64(source: Blob | string) {
  const blob =
    typeof source === "string"
      ? new Blob([Uint8Array.from(atob(source), (x) => x.charCodeAt(0))], {
          type: "image/png",
        })
      : source;
  if (!blob.size) throw Error("无法读取图片，请允许分享图片或从相册选择");
  if (blob.size > 12 * 1024 * 1024) throw Error("图片超过 12 MB，请裁剪后重试");
  const img = await createImageBitmap(blob).catch(() => {
    throw Error("图片打不开，请换一张截图");
  });
  try {
    const canvas = document.createElement("canvas"),
      ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    for (const max of [1280, 2048, 740]) {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const w = (canvas.width = Math.max(1, Math.round(img.width * scale))),
        h = (canvas.height = Math.max(1, Math.round(img.height * scale)));
      ctx.drawImage(img, 0, 0, w, h);
      const pixels = ctx.getImageData(0, 0, w, h).data,
        data = new Uint8Array(w * h);
      for (let i = 0; i < data.length; i++)
        data[i] =
          (pixels[i * 4] * 77 +
            pixels[i * 4 + 1] * 151 +
            pixels[i * 4 + 2] * 28) >>
          8;
      const text = readQr({ width: w, height: h, data });
      if (text) return text;
      if (scale === 1) break;
    }
    throw Error("没找到二维码，请裁剪到二维码附近重试");
  } finally {
    img.close();
  }
}
