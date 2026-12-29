import { useState, useRef, useEffect } from "react";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { Modal } from "../components/Modal.tsx";
import { versions, verifyVersion, type Asset } from "./asset-transfer.ts";
import {
  buildProject,
  starts,
  systems,
  type System,
  type Starter,
} from "./starter-plan.ts";
import "./playbook.css";
import "./project-wizard.css";

export default function ProjectWizard({
  pack,
  index,
  apply,
  cancel,
}: {
  pack: CardPack;
  index: number;
  apply: (p: CardPack, index: number, tab: string) => void;
  cancel: () => void;
}) {
  const [before] = useState(pack);
  const [settings, write] = useState<Starter>({
    kind: "survive",
    title: "边境救援",
    prefix: "road",
    systems: starts.survive.starts,
    index,
    cost: 2,
    reward: 1,
    count: 3,
  });
  const [saved, fill] = useState<Asset[]>();
  const [plan, preview] = useState<ReturnType<typeof buildProject>>();
  const [failure, warn] = useState("");
  const [busy, working] = useState(false);
  const active = useRef(true),
    current = useRef(pack);
  current.current = pack;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  function patch(values: Partial<Starter>) {
    write({ ...settings, ...values });
    preview(undefined);
    warn("");
  }
  const stale = pack !== before;
  async function assets() {
    working(true);
    patch({ asset: undefined });
    try {
      const { rows } = await versions();
      if (active.current)
        fill(
          rows.filter(
            (a) => a.items[0]?.kind === "parts" && a.items[0].value?.component,
          ),
        );
    } catch {
      if (active.current) warn("暂时无法读取本机资产库，可不带资产继续。");
    } finally {
      if (active.current) working(false);
    }
  }
  function prepare() {
    try {
      preview(buildProject(pack, settings));
      warn("");
    } catch (e) {
      preview(undefined);
      warn(e instanceof Error ? e.message : "预览失败，请检查所选系统");
    }
  }
  async function commit() {
    if (!plan || stale || busy) return;
    working(true);
    try {
      if (settings.asset) await verifyVersion(settings.asset);
      if (active.current && current.current === before)
        apply(plan.next, plan.index, plan.tab);
    } catch (e) {
      if (active.current) warn(e instanceof Error ? e.message : "项目写入失败");
    } finally {
      if (active.current) working(false);
    }
  }
  const chosen = starts[settings.kind];
  const roleOnly = settings.kind === "base" && !settings.systems.length;
  return (
    <Modal
      title="玩法生成向导 · 组合项目"
      className="dossier-window mk-window mk-recipes"
      paged={false}
      onClose={cancel}
    >
      <div className="recipe-desk mk-project-wizard">
        <div className="recipe-types" role="group" aria-label="选择起点">
          {Object.entries(starts).map(([kind, preset]) => (
            <button
              type="button"
              key={kind}
              disabled={busy}
              aria-pressed={kind === settings.kind}
              onClick={() =>
                patch({
                  kind,
                  title: preset.title + "计划",
                  systems: preset.starts,
                  asset: undefined,
                })
              }
            >
              {preset.title}
            </button>
          ))}
        </div>
        <div className="recipe-compose">
          <h4>{chosen.title}</h4>
          <p>{chosen.hint}</p>
          <fieldset disabled={busy || stale}>
            <label>
              玩法名称
              <input
                maxLength={14}
                value={settings.title}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </label>
            {!roleOnly && (
              <label>
                写入位置
                <select
                  value={settings.index}
                  onChange={(e) => patch({ index: +e.target.value })}
                >
                  <option value={pack.cards.length}>新建独立剧本</option>
                  {pack.cards.map(
                    (v, i) =>
                      v.scenario && (
                        <option key={i} value={i}>
                          追加到 {v.name} · {v.id}
                        </option>
                      ),
                  )}
                </select>
              </label>
            )}
            <label>
              编号前缀
              <input
                maxLength={6}
                value={settings.prefix}
                onChange={(e) => patch({ prefix: e.target.value })}
              />
            </label>
            <div className="mk-project-numbers">
              {(["cost", "reward", "count"] as const).map((key) => (
                <label key={key}>
                  {key === "cost" ? "费用" : key === "count" ? "规模" : "奖励"}
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={settings[key] || ""}
                    onChange={(e) => patch({ [key]: +e.target.value })}
                  />
                </label>
              ))}
            </div>
            <small>
              规模决定库存、研究时长、货舱和任务期限。参数范围 1～20。
            </small>
            <div className="mk-project-systems">
              {(Object.keys(systems) as System[]).map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={settings.systems.includes(k)}
                    onChange={(e) =>
                      patch({
                        systems: e.target.checked
                          ? [...settings.systems, k]
                          : settings.systems.filter((i) => i !== k),
                        asset: undefined,
                      })
                    }
                  />
                  <span>
                    {systems[k][0]}
                    <small>{systems[k][1]}</small>
                  </span>
                </label>
              ))}
            </div>
            {!roleOnly && (
              <>
                <button type="button" onClick={assets}>
                  从资产库选配逻辑组件
                </button>
                {saved &&
                  (saved.length ? (
                    <label>
                      独立复制
                      <select
                        value={
                          settings.asset ? saved.indexOf(settings.asset) : -1
                        }
                        onChange={(e) =>
                          patch({ asset: saved[+e.target.value] })
                        }
                      >
                        <option value="-1">不添加</option>
                        {saved.map((a, i) => (
                          <option key={i} value={i}>
                            {a.title} · 资产第 {a.version} 版
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <small>资产库中暂无已收录的组件。</small>
                  ))}
              </>
            )}
          </fieldset>
        </div>
        <div className="recipe-check">
          <h4>写入预览</h4>
          <p>新增内容与已有编号冲突时自动分配新前缀。未应用前不会改变草稿。</p>
          {stale && <p role="alert">草稿已改变，请重新打开向导。</p>}
          {failure && (
            <p className="mk-bad" role="alert">
              {failure}
            </p>
          )}
          {plan && (
            <>
              <strong>
                前缀 {plan.prefix} · 新增{" "}
                {plan.next.cards.length - pack.cards.length} 张卡或剧本
              </strong>
              <ul>
                {plan.changes.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <small>
                应用后可以整批撤销。请到玩法页核对触发条件和参数，再进入完整试玩。
              </small>
            </>
          )}
          <div className="recipe-end">
            <button type="button" onClick={cancel}>
              取消
            </button>
            <button
              type="button"
              className="mk-red"
              disabled={busy || stale}
              onClick={plan ? commit : prepare}
            >
              {plan ? "应用并编辑" : "生成预览"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
