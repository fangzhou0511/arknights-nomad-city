import { useEffect, useState } from "react";
import { historySpace } from "./creator-store.ts";
import type { Draft } from "./model.ts";

function total(drafts: Draft[]) {
  let text = 0,
    pictures = 0,
    sounds = 0;
  for (const { pack, ...draft } of drafts) {
    const { images, sounds: audio, ...content } = pack;
    text += new Blob([JSON.stringify({ ...draft, pack: content })]).size;
    for (const data of Object.values(images)) pictures += new Blob([data]).size;
    for (const data of Object.values(audio ?? {}))
      sounds += new Blob([data]).size;
  }
  return { text, pictures, sounds, bytes: text + pictures + sounds };
}
const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? Math.ceil(bytes / 1024) + " KiB"
    : (bytes / (1024 * 1024)).toFixed(1) + " MiB";

export function DraftSpace({ drafts, bin }: { drafts: Draft[]; bin: Draft[] }) {
  const [open, toggle] = useState(false);
  const [message, say] = useState("");
  useEffect(() => {
    if (!open) return;
    let live = true;
    say("正在统计…");
    historySpace()
      .then(({ versions, media }) => {
        if (!live) return;
        const current = total(drafts),
          deleted = total(bin).bytes;
        say(
          [
            "共约 " + size(current.bytes + deleted + versions + media),
            "草稿与测试 " + size(current.text),
            "草稿图片 " + size(current.pictures),
            "草稿音效 " + size(current.sounds),
            "历史版本 " + size(versions),
            "历史图片和音效（去重）" + size(media),
            "回收站 " + size(deleted),
          ].join(" · "),
        );
      })
      .catch(() => {
        if (live) say("空间统计失败，可收起后重试。");
      });
    return () => {
      live = false;
    };
  }, [open, drafts, bin]);
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary style={{ cursor: "pointer" }}>草稿占用空间</summary>
      <p aria-live="polite">{message}</p>
      <small>
        按内容估算，不含已安装卡包和对局。删掉的草稿仍占空间，可先备份再去回收站清理。
      </small>
    </details>
  );
}
