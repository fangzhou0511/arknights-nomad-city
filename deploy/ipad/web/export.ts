import { makeRecord } from "../../android/full/host/record.ts";

type ExportBridge = {
  postMessage(request: {
    id: string;
    action: "save" | "share";
    name: string;
    base64: string;
  }): Promise<{ id: string; status: string }>;
};

function bridge() {
  return (
    window as Window & {
      webkit?: { messageHandlers?: { nomadExport?: ExportBridge } };
    }
  ).webkit?.messageHandlers?.nomadExport;
}

function encode(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

let exporting = false;
export async function exportFile(
  name: string,
  file: Blob,
  how: "save" | "share",
): Promise<string> {
  if (file.size > 30000000) throw Error("压缩后超过 30 MB，请分批选择");
  if (exporting) throw Error("请先完成上一次导出");
  const target = bridge();
  if (!target) {
    const link = document.createElement("a");
    link.download = name;
    link.href = URL.createObjectURL(file);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    return "已请求下载，请在下载目录确认。";
  }
  exporting = true;
  try {
    const id = crypto.randomUUID();
    const reply = await target.postMessage({
      id,
      action: how,
      name,
      base64: await encode(file),
    });
    if (reply?.id !== id) throw Error("导出响应编号不匹配");
    if (reply.status === "cancelled") return "已取消";
    if (reply.status === "saved" && how === "save")
      return document.documentElement.dataset.client === "mac"
        ? "文件已保存"
        : "已保存到「文件」";
    if (reply.status === "shared" && how === "share") return "已分享";
    throw Error("导出未确认，请检查保存位置");
  } finally {
    exporting = false;
  }
}

type RecordAPI = {
  save(
    id: string,
    words: string,
    how: "save" | "share",
    feedback?: boolean,
  ): Promise<string>;
};
const api = (window as Window & { nomadRecord?: RecordAPI }).nomadRecord;
if (api)
  api.save = async (id, words, how, feedback = true) => {
    const { name, file } = await makeRecord(id, words, feedback);
    return exportFile(name, file, how);
  };
