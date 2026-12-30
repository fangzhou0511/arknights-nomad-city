// The desktop ZIP contains credentials and may embed a SQLite backup. Inspect
// only a list of categories. Never put desktop values into markup or storage.
import { exportFile } from "./export.ts";
import { previewDesktop } from "./migration-desktop.ts";

async function openPreview(file: Blob) {
  const box = document.createElement("dialog");
  box.setAttribute("aria-label", "电脑换机包预览");
  const title = document.createElement("h2"),
    description = document.createElement("p");
  title.textContent = "电脑换机包 · 只读";
  description.textContent = "正在核对清单与摘要…";
  const close = document.createElement("button");
  close.textContent = "关闭";
  close.className = "primary-button";
  close.onclick = () => box.close();
  box.onclose = () => box.remove();
  box.append(title, description, close);
  document.body.append(box);
  box.showModal();
  try {
    const { labels, version } = await previewDesktop(file);
    description.textContent =
      version +
      " · " +
      labels.join("、") +
      "。仅核对文件格式和摘要，暂不导入电脑资料。";
  } catch {
    description.textContent =
      "无法预览。请选择完整的电脑换机包，压缩前后均不超过 30 MB。";
  }
}

window.addEventListener(
  "file67",
  (event) => {
    const file = (event as CustomEvent).detail;
    if (file instanceof File && /\.nomadmove$/i.test(file.name)) {
      event.stopImmediatePropagation();
      void openPreview(file);
    }
  },
  true,
);

// Backup68 restores one item at a time, spanning multiple databases and
// localStorage. Until cross-store rollback is available, only let a single
// game with no external pack writes reach the existing restore dialog.
type Item = {
  kind: string;
  group: number;
  body?: { packs?: Record<string, unknown>; room?: { fanCards?: string[] } };
};
function canRestore(items: Item[]) {
  const [one] = items;
  return (
    items.length === 1 &&
    one.kind === "game" &&
    [0, 1].includes(one.group) &&
    Object.keys(one.body?.packs ?? {}).length === 0 &&
    !one.body?.room?.fanCards?.some((id) => id.startsWith("mod-"))
  );
}

// Backup68 passes each inner record to importRecord as uncompressed UTF-8.
// Its 30 MB file limit applies independently of the outer gzip size.
function gameFile(item: Item) {
  const file = new Blob([JSON.stringify(item.body)]);
  if (file.size > 30_000_000)
    throw Error("换机包中的单局原文超过 30 MB，请改用单局导出。");
  return file;
}

type RecordAPI = {
  inspect67(file: Blob): Promise<{ bundle?: Item[] }>;
  bundle68(items: Item[], share: boolean): Promise<string>;
};
const api = (window as Window & { nomadRecord?: RecordAPI }).nomadRecord;
if (api) {
  const inspect = api.inspect67;
  api.inspect67 = async (file) => {
    const preview = await inspect(file);
    const items = preview.bundle;
    if (!items) return preview;
    if (!canRestore(items)) {
      const games = items.filter((item) => item.kind === "game").length;
      throw Error(
        "换机包只读预览 · 共 " +
          items.length +
          " 项，其中对局 " +
          games +
          " 项。为保留本机资料，请在原设备只选择一局不含工坊模组的对局再导出。",
      );
    }
    const game = await inspect(gameFile(items[0]));
    if (game.bundle) throw Error("嵌套换机包无法导入");
    return preview;
  };
  const platform =
    document.documentElement.dataset.client === "mac"
      ? "Mac"
      : navigator.userAgent.includes("iPhone")
        ? "iPhone"
        : "iPad";
  api.bundle68 = async (items, share) => {
    if (!items.length || items.length > 5000)
      throw Error("请分批选择，每包 1 到 5000 项");
    for (const item of items) if (item.kind === "game") gameFile(item);
    if (
      !canRestore(items) &&
      window.confirm?.(
        `此换机包仅供安卓端恢复，本版 ${platform} 无法恢复所选内容。请保留原应用及其资料，直到在安卓端验证恢复成功。仍要继续导出吗？`,
      ) !== true
    )
      return "已取消";
    const payload = new Blob([
      JSON.stringify({ format: "nomad-move/1", items }),
    ]);
    if (payload.size > 96000000) throw Error("解压后超过 96 MB，请分批选择");
    const packed = await new Response(
      payload.stream().pipeThrough(new CompressionStream("gzip")),
    ).blob();
    if (packed.size > 30000000) throw Error("压缩后超过 30 MB，请分批选择");
    return exportFile(
      "游城拓荒-换机-" + Date.now() + ".json.gz",
      packed,
      share ? "share" : "save",
    );
  };
}
