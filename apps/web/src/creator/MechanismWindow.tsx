import { useMemo, useState } from "react";
import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import type { Resource } from "../../../../packages/rules/src/types.ts";
import { Modal } from "../components/Modal.tsx";
import { clipboard, type BlockClip } from "./clip.ts";
import { comboProblem } from "./combo-fields.ts";
import { combos } from "./combos.ts";
import { useEditing } from "./fields.tsx";
import { sayBlock } from "./words.ts";
import { kindName } from "./model.ts";
import {
  defaults,
  mechanisms,
  makeMechanism,
  parameters,
  reason,
  recommendations,
  validPreset,
  type Preset,
  type Mechanism,
} from "./mechanisms.ts";
import "./mechanisms.css";

export function MechanismWindow({
  path,
  initial,
  cut,
  onInsert,
  onClose,
}: {
  path: string;
  initial: Preset;
  cut?: () => void;
  onInsert: (clip: BlockClip) => void;
  onClose: () => void;
}) {
  const { def, pack } = useEditing();
  const [p, set] = useState(initial);
  const [name, rename] = useState("");
  const [message, say] = useState("");
  const context = recommendations(def, path);
  const { id } = p;
  const ask = parameters(id);
  const blocked = reason(id, context.building, !!cut);
  const change = (patch: Partial<Preset>) => {
    set({ ...p, ...patch });
    say("");
  };
  const resource = (key: "cost" | "reward", label: string) => (
    <label>
      {label}
      <select
        value={p[key]}
        onChange={(e) => change({ [key]: e.target.value as Resource })}
      >
        {RESOURCES.filter(
          (v) => id !== "trade" || key !== "cost" || v !== "score",
        ).map((r) => (
          <option value={r} key={r}>
            {RESOURCE_NAMES[r]}
          </option>
        ))}
      </select>
    </label>
  );
  const number = (key: "amount" | "quantity" | "limit", label: string) => (
    <label>
      {label}
      <input
        type="number"
        step="1"
        min={id === "trade" && key === "limit" ? 0 : 1}
        max={id === "risk" && key === "amount" ? 6 : 99}
        value={Number.isFinite(p[key]) ? p[key] : ""}
        onChange={(e) => change({ [key]: e.target.valueAsNumber })}
      />
    </label>
  );
  const preview = useMemo(
    () =>
      !blocked && id !== "cut" && validPreset(p)
        ? makeMechanism(def, path, p)
        : null,
    [blocked, id, def, path, p],
  );
  const issue = useMemo(
    () => preview && comboProblem(pack, def, path, preview.clip),
    [preview, pack, def, path],
  );
  const list = [
    ...new Set([...context.ids, ...(Object.keys(mechanisms) as Mechanism[])]),
  ];
  const save = async (clip: BlockClip) => {
    try {
      const fresh = await combos.keep(name.trim() || mechanisms[id], clip);
      say(fresh ? "已存进更多组合，点击可重新填参数。" : "已存过相同组合。");
    } catch {
      say("保存失败，请检查浏览器存储空间。");
    }
  };
  return (
    <Modal
      title="机制模板"
      className="dossier-window mk-window mk-recipe"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-setup-body">
        <p>
          {kindName(def.kind)} · {context.label} ·{" "}
          {blocked ? "此处不能使用" : "此处可用"}
        </p>
        <label>
          选择机制
          <select
            value={id}
            onChange={(e) => {
              set(defaults(e.target.value as Mechanism));
              say("");
              rename("");
            }}
          >
            {list.map((v) => (
              <option key={v} value={v}>
                {mechanisms[v]}
                {context.ids.includes(v)
                  ? " · 推荐"
                  : reason(v, context.building, !!cut)
                    ? " · 受限"
                    : ""}
              </option>
            ))}
          </select>
        </label>
        {blocked ? (
          <p role="alert">{blocked}</p>
        ) : id === "cut" ? (
          <>
            <p>
              企业家建设规则。默认少付 1
              个基础资源。插入后选择谁建造、要少付的资源和数量。
            </p>
            <button type="button" className="mk-red" onClick={cut}>
              编辑造价减少
            </button>
          </>
        ) : (
          <>
            <div className="mk-recipe-grid">
              {ask.cost &&
                resource(
                  "cost",
                  id === "trade"
                    ? "支付资源"
                    : id === "choice"
                      ? "选项一"
                      : "比较资源",
                )}
              {ask.amount &&
                number(
                  "amount",
                  id === "risk"
                    ? "至少几点"
                    : id === "every"
                      ? "累计次数"
                      : id === "limit"
                        ? "每档设施数"
                        : id === "trade"
                          ? "支付数量"
                          : id === "choice"
                            ? "选项一数量"
                            : "需要数量",
                )}
              {ask.reward &&
                resource("reward", id === "choice" ? "选项二" : "奖励资源")}
              {ask.quantity &&
                number(
                  "quantity",
                  id === "choice"
                    ? "选项二数量"
                    : id === "place"
                      ? "影响力数量"
                      : ask.reward
                        ? "奖励数量"
                        : "奖励分数",
                )}
              {ask.limit &&
                number(
                  "limit",
                  id === "trade" ? "整局次数（0 不限）" : "分数上限",
                )}
            </div>
            {issue ? (
              <p role="alert">{issue}</p>
            ) : preview ? (
              <>
                <div className="mk-card-text">
                  <b>{preview.words}</b>
                  <ol>
                    {preview.clip.blocks.map((b, i) => (
                      <li key={i}>{sayBlock(b)}</li>
                    ))}
                  </ol>
                  <details>
                    <summary>查看完整积木</summary>
                    <pre>{JSON.stringify(preview.clip.blocks, null, 2)}</pre>
                  </details>
                </div>
                <button
                  type="button"
                  className="mk-red"
                  onClick={() => onInsert(preview.clip)}
                >
                  插入并继续编辑
                </button>
                <div className="mk-recipe-save">
                  <input
                    aria-label="组合名称"
                    maxLength={32}
                    placeholder={mechanisms[id]}
                    value={name}
                    onChange={(e) => rename(e.target.value)}
                  />
                  <button type="button" onClick={() => void save(preview.clip)}>
                    存成参数组合
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clipboard.put(preview.clip);
                      say(
                        "已放到创作台剪贴板。可在「加积木」里粘贴并调整参数。",
                      );
                    }}
                  >
                    复制组合
                  </button>
                </div>
                {message && <p role="status">{message}</p>}
              </>
            ) : (
              <p role="alert">
                {p.id === "trade" && p.cost === p.reward
                  ? "请选两种不同的资源。"
                  : p.id === "risk" && p.amount > 6
                    ? "骰子最多 6 点。"
                    : "请填 1 到 99 的整数，整局次数可填 0。"}
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
