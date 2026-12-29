import { readPack } from "./music-pack.ts";
self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    const pack = readPack(new Uint8Array(await file.arrayBuffer()));
    self.postMessage({ pack });
  } catch (error) {
    const message =
      error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
        ? error.message
        : "文件损坏或格式不正确，请选择原始音乐包 ZIP。";
    self.postMessage({ error: message });
  }
};
