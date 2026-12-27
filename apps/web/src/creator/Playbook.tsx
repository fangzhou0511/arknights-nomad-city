import { useMemo, useState } from "react";
import { Modal } from "../components/Modal.tsx";
import { useEditing } from "./fields.tsx";
import {
  templates,
  makePlaybook,
  type Recipe,
  type Settings,
} from "./playbook-plan.ts";
import { quickTrial } from "./quick-trial.ts";
import "./playbook.css";

export function Playbook({
  close,
  select,
  onProject,
}: {
  close: () => void;
  select: (i: number, tab?: string) => void;
  onProject?: () => void;
}) {
  const { pack, def, change, draftId, say } = useEditing();
  const [before] = useState(pack);
  const [index, into] = useState(
    def.scenario ? pack.cards.indexOf(def) : pack.cards.length,
  );
  const [settings, write] = useState<Settings>({
    kind: "shop",
    title: "商店",
    id: "shop",
    cost: 2,
    reward: 1,
    count: 3,
  });
  const patch = (v: Partial<Settings>) => write({ ...settings, ...v });
  const [keep, remember] = useState(true);
  const plan = useMemo(() => {
    try {
      const result = makePlaybook(pack, index, settings);
      const { card, example } = result;
      const values = {
        "我.cash": settings.cost,
        ...(settings.kind === "survive"
          ? { ["note." + settings.id + "-n.我"]: 0 }
          : {}),
        "我.iron": settings.count,
        "我.rock": settings.cost,
      };
      const trial = quickTrial(result.next, card, example, values);
      const key =
        "nomad.quick-trial.1." + JSON.stringify([draftId, card.id, example]);
      return { result, trial, key };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "生成前请修复剧本格式" };
    }
  }, [pack, settings, index, draftId]);
  const { result, trial, key } = plan;
  const [name, hint, parameter] = templates[settings.kind];
  function apply() {
    if (!result || !trial || !key || before !== pack) return;
    change(
      result.next,
      "生成" + name,
      "已生成「" + settings.title + "」，可以撤销",
    );
    if (keep && draftId && !trial.message) {
      try {
        if (localStorage.getItem(key)) say("已保留这个位置原有的试算案例");
        else
          localStorage.setItem(
            key,
            JSON.stringify([
              {
                name: settings.title + " · 示例",
                inputs: Object.fromEntries(
                  [...trial.inputs].map(([k, v]) => [k, v.value]),
                ),
                expected: trial.summary,
              },
            ]),
          );
      } catch {
        say("玩法已生成，本机没有存下示例");
      }
    }
    select(index, result.example);
    close();
  }
  return (
    <Modal
      title="玩法生成向导"
      paged={false}
      className="dossier-window mk-window mk-recipes"
      onClose={close}
    >
      <div className="recipe-desk">
        <div className="recipe-types">
          {onProject && <button type="button" onClick={onProject}>组合项目 ↗</button>}
          {(Object.keys(templates) as Recipe[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={settings.kind === k}
              onClick={() => patch({ kind: k, title: templates[k][0], id: k })}
            >
              {templates[k][0]}
            </button>
          ))}
        </div>
        <div className="recipe-compose">
          <h4>{name}</h4>
          <p>{hint}</p>
          <label>
            写入位置
            <select
              value={index}
              onChange={(e) => into(Number(e.target.value))}
            >
              <option value={pack.cards.length}>新建独立剧本</option>
              {pack.cards.map(
                (v, i) =>
                  v.scenario && (
                    <option key={v.id} value={i}>
                      {v.name} · {v.id}
                    </option>
                  ),
              )}
            </select>
          </label>
          <label>
            玩法名称
            <input
              maxLength={14}
              value={settings.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
          <label>
            编号前缀
            <input
              maxLength={12}
              value={settings.id}
              onChange={(e) => patch({ id: e.target.value })}
            />
          </label>
          {(["cost", "reward", "count"] as const).map((field) => (
            <label key={field}>
              {field === "cost"
                ? settings.kind === "weather"
                  ? "暴雨金券"
                  : settings.kind === "craft"
                    ? "源岩用量"
                    : "金券费用"
                : field === "reward"
                  ? "收益数量"
                  : parameter}
              <input
                type="number"
                min={1}
                max={20}
                value={settings[field] || ""}
                onChange={(e) => patch({ [field]: Number(e.target.value) })}
              />
            </label>
          ))}
          <small>
            生成普通剧本数据，可逐项修改。沿用已有面板，超限时请改选新剧本。
          </small>
        </div>
        <div className="recipe-check">
          <h4>写入预览</h4>
          {plan.error && (
            <p role="alert" className="mk-bad">
              {plan.error}
            </p>
          )}
          {result && trial && (
            <>
              <p>
                {result.card.name} · {result.source.id} / v
                {result.source.version}
              </p>
              <ul>
                {result.changes.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ul>
              <h4>单段示例</h4>
              <p>{result.example}</p>
              <p>{trial.message || trial.summary}</p>
              {!trial.message && draftId && (
                <label>
                  <input
                    type="checkbox"
                    checked={keep}
                    onChange={(e) => remember(e.target.checked)}
                  />{" "}
                  记作本机试算案例
                </label>
              )}
              <small>
                只计算选中段落，不判断外层触发。撤销卡包改动会保留本机案例。
              </small>
            </>
          )}
          {pack !== before && <p role="alert">草稿已变化，请重新打开向导。</p>}
          <div className="recipe-end">
            <button type="button" onClick={close}>
              取消
            </button>
            <button
              type="button"
              className="mk-red"
              disabled={!result || before !== pack}
              onClick={apply}
            >
              应用并编辑
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
