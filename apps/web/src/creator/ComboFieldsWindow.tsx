import { useState } from "react";
import { Modal } from "../components/Modal.tsx";
import { useEditing } from "./fields.tsx";
import { comboFields, comboProblem, changeField } from "./combo-fields.ts";
import { clipboard, type BlockClip } from "./clip.ts";
import { combos } from "./combos.ts";
import { sayBlock } from "./words.ts";

export function ComboFieldsWindow({
  path,
  initial,
  onInsert,
  onClose,
}: {
  path: string;
  initial: BlockClip;
  onInsert: (clip: BlockClip) => void;
  onClose: () => void;
}) {
  const { pack, def } = useEditing();
  const [clip, set] = useState(initial);
  const [name, rename] = useState("");
  const [message, say] = useState("");
  const fields = comboFields(initial);
  const changed = comboFields(clip);
  const issue =
    fields.length !== changed.length ||
    changed.some(
      (f) =>
        !Number.isInteger(f.value) ||
        f.value < (f.resource ? 0 : -99) ||
        f.value > 99,
    )
      ? "资源数量填 0 到 99，其他数值填 −99 到 99 的整数。"
      : comboProblem(pack, def, path, clip);
  return (
    <Modal
      title="调整组合参数"
      className="dossier-window mk-window mk-recipe"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-setup-body">
        <p>
          调整积木中的固定数量，原组合保持不变。自写的句子和公式请另行核对。
        </p>
        <div className="mk-recipe-grid">
          {fields.map((f, i) => (
            <label key={f.path}>
              {i + 1} · {f.label}
              <input
                type="number"
                min={f.resource ? 0 : -99}
                max={99}
                step={1}
                defaultValue={f.value}
                onChange={(e) => {
                  const n = e.target.valueAsNumber;
                  set((prev) => changeField(prev, f, n));
                  say("");
                }}
              />
            </label>
          ))}
        </div>
        {issue ? (
          <p role="alert">{issue}</p>
        ) : (
          <>
            <div className="mk-card-text">
              {clip.blocks.map(sayBlock).join("，")}
            </div>
            <button
              type="button"
              className="mk-red"
              onClick={() => onInsert(clip)}
            >
              插入并继续编辑
            </button>
            <div className="mk-recipe-save">
              <input
                aria-label="组合名称"
                maxLength={32}
                placeholder="新组合名称"
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
              <button
                type="button"
                disabled={!name.trim()}
                onClick={async () => {
                  try {
                    say(
                      (await combos.keep(name.trim(), clip))
                        ? "已存进更多组合。"
                        : "已存过相同组合。",
                    );
                  } catch {
                    say("保存失败，请检查浏览器存储空间。");
                  }
                }}
              >
                另存组合
              </button>
              <button
                type="button"
                onClick={() => {
                  clipboard.put(clip);
                  say("已复制组合。");
                }}
              >
                复制组合
              </button>
            </div>
            {message && <p role="status">{message}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
