import { useState } from "react";
import { Report67 } from "../phone/Records67.tsx";
import { Modal } from "./Modal.tsx";

type Recorder = {
  build: { version: string; commit: string; at: string };
  save: (
    id: string,
    words: string,
    how: "share" | "save",
    feedback?: boolean,
  ) => Promise<string>;
  load: (file: Blob) => Promise<{ id: string; had: boolean }>;
};
/** Only the packaged app keeps a record of what happened around a game. */
export const recorder = () =>
  (window as unknown as { nomadRecord?: Recorder }).nomadRecord;
export const problemText = (error: unknown) =>
  String((error as Error)?.message ?? error);

/** One game as a file: to show it to somebody, or to find out what went wrong. */
export function RecordExport({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const [tab, select] = useState(0);
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [told, setTold] = useState<{ text: string; bad?: boolean } | null>(
    null,
  );
  const record = recorder()!;
  const send = (how: "share" | "save") => {
    setBusy(true);
    setTold({ text: "正在整理……" });
    record
      .save(id, words.trim(), how, tab === 2)
      .then(
        (text) => setTold(text ? { text } : null),
        (error: unknown) => setTold({ text: problemText(error), bad: true }),
      )
      .finally(() => setBusy(false));
  };
  return (
    <Modal
      title="分享与反馈"
      paged={false}
      className="dossier-window social-window compact64 export67"
      onClose={onClose}
    >
      <div className="social-body">
        <div className="row66 names67">
          {["分享对局", "分享战报", "反馈问题"].map((label, i) => (
            <button
              key={i}
              aria-pressed={tab === i}
              disabled={busy}
              onClick={() => {
                select(i);
                setTold(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === 1 ? (
          <Report67 id={id} />
        ) : (
          <>
            {tab === 2 ? (
              <>
                <textarea
                  value={words}
                  rows={2}
                  maxLength={500}
                  placeholder="哪里不对？例如第 3 回合点 E-03 无法移动"
                  onChange={(e) => setWords(e.target.value)}
                />
                <p>
                  附完整对局、运行记录、设备情况和设置，仅发给排查问题的人。
                </p>
              </>
            ) : (
              <>
                <b>可在另一台设备导入，继续或回看。</b>
                <p>
                  含玩家昵称、全部手牌、操作与存档。不会附带设备信息或运行日志。
                </p>
              </>
            )}
            <div className="row66">
              <button disabled={busy} onClick={() => send("save")}>
                存到手机
              </button>
              <button disabled={busy} onClick={() => send("share")}>
                {tab === 2 ? "分享反馈" : "分享给别人"}
              </button>
            </div>
            <small role="status">
              {told?.text || record.build.version + " · " + id}
            </small>
          </>
        )}
      </div>
    </Modal>
  );
}
