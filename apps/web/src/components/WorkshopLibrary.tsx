import { useEffect, useRef, useState } from "react";
import { packsOf } from "../../../../packages/rules/src/mods/register.ts";
import { savedRooms } from "../network.ts";
import type { Pack, WorkshopData } from "../diy.ts";
import { historyLimit, loadRevision } from "../workshop-history.ts";
import { saveFile } from "../creator/save-file.ts";
import type { Part } from "../workshop-backup.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { Modal } from "./Modal.tsx";

export function WorkshopParts({
  files,
  close,
}: {
  files: Part[];
  close: () => void;
}) {
  const [saved, setSaved] = useState<string[]>([]);
  const [status, report] = useState("");
  return (
    <Modal
      title="分卷导出"
      className="dossier-window wm-sheet"
      paged={false}
      onClose={close}
    >
      <section className="wm-presets">
        <p>
          共 {files.length}{" "}
          卷。逐个点击保存，确认下载完成后再关闭。导入时请一起选中全部文件。
        </p>
        {files.map(({ name, text }) => (
          <div key={name}>
            <span>
              {name} · {Math.ceil(new Blob([text]).size / 1024)} KiB
            </span>
            <button
              onClick={() => {
                try {
                  report(saveFile(name, text));
                  setSaved((old) => [...new Set([...old, name])]);
                } catch {
                  report("保存失败，请重新保存这一卷");
                }
              }}
            >
              {saved.includes(name) ? "再次保存" : "保存分卷"}
            </button>
          </div>
        ))}
        <p role="status">{status}</p>
      </section>
    </Modal>
  );
}

// Only inspect rooms already in this device's own list. Never persist or export
// the response, or send the seat credential to an endpoint that does not need it.
function RoomReferences({ group }: { group: Pack }) {
  const [running, set] = useState(false),
    [status, say] = useState("");
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  async function check() {
    const controller = new AbortController();
    current.current = controller;
    set(true);
    const rooms = savedRooms(),
      hits: string[] = [];
    let failures = 0;
    const ids = new Set(group.cards),
      hashes = new Set(packsOf(group.cards));
    for (let i = 0; i < rooms.length; i += 3) {
      if (controller.signal.aborted) return;
      say("正在检查本机对局 " + (i + 1) + " / " + rooms.length);
      await Promise.all(
        rooms.slice(i, i + 3).map(async (id) => {
          const task = new AbortController();
          const close = () => task.abort();
          controller.signal.addEventListener("abort", close);
          const timer = setTimeout(close, 5000);
          try {
            const result = await fetch("/api/rooms/" + id, {
              signal: task.signal,
            });
            if (!result.ok) throw Error();
            const { fanCards } = await result.json();
            if (
              !Array.isArray(fanCards) ||
              !fanCards.every((v) => typeof v === "string")
            )
              throw Error();
            if (
              fanCards.some((v) => ids.has(v)) ||
              packsOf(fanCards).some((h) => hashes.has(h))
            )
              hits.push(id);
          } catch {
            failures++;
          } finally {
            clearTimeout(timer);
            controller.signal.removeEventListener("abort", close);
          }
        }),
      );
    }
    say(
      [
        hits.length
          ? "使用相同卡牌或内容编号的房间 " + hits.sort().join("、")
          : "在可读取的对局里没有找到相同卡牌或内容编号",
        failures ? "有 " + failures + " 个房间无法核对" : "",
        "只检查本机记录的房间当前选卡，不含其他设备、导出文件或各存档槽",
      ]
        .filter(Boolean)
        .join("。"),
    );
    set(false);
  }
  return (
    <>
      <button disabled={running} onClick={check}>
        检查本机对局
      </button>
      {status && <p role="status">{status}</p>}
    </>
  );
}

export function WorkshopReferences({
  data,
  group,
  rollback,
  dirty,
}: {
  data: WorkshopData;
  group: Pack;
  rollback: (p: CardPack) => Promise<void>;
  dirty: boolean;
}) {
  const row = data.activity?.find((r) => r.name === group.name);
  const sets = data.presets.filter((p) => p.enabled.includes(group.name));
  const dependencies = packsOf(group.cards);
  const others = data.packs.filter(
    (p) =>
      p.name !== group.name &&
      packsOf(p.cards).some((h) => dependencies.includes(h)),
  );
  const [error, say] = useState(""),
    [working, set] = useState(false);
  return (
    <section className="wm-pack-info">
      <p>
        本机更新　{row ? new Date(row.updated).toLocaleString() : "此前未记录"}
      </p>
      <p>
        引用本组的预设　
        {sets
          .map((v) => [v.name, v.version, v.tags].filter(Boolean).join(" · "))
          .join("、") || "无"}
      </p>
      {!!others.length && (
        <p>
          固定使用同一版本的其他清单　{others.map((p) => p.name).join("、")}
          。更新本组时这些清单保留原版。
        </p>
      )}
      <RoomReferences group={group} />
      {!!row?.past.length && (
        <details>
          <summary>可回退的版本 · {row.past.length}</summary>
          <p>
            最多保留最近 {historyLimit}{" "}
            份旧卡包。回退前会列出差异，确认后当前版本也会进入历史。
            {dirty ? "请先保存工坊设置。" : ""}
          </p>
          {row.past.map((r) => (
            <p key={r.hash}>
              {new Date(r.at).toLocaleString()} · {r.hash}
              <button
                disabled={working || dirty}
                onClick={async () => {
                  set(true);
                  say("");
                  try {
                    await rollback(await loadRevision(group.name, r.hash));
                  } catch (e) {
                    say(e instanceof Error ? e.message : "回退失败");
                  } finally {
                    set(false);
                  }
                }}
              >
                比较并回退
              </button>
            </p>
          ))}
          {error && <p role="alert">{error}</p>}
        </details>
      )}
    </section>
  );
}
