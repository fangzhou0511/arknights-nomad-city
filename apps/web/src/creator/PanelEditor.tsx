import { useState } from "react";
import { addressOf } from "./face/card.ts";
import { PanelStyle, CellStyle, SampleCell } from "./PanelControls.tsx";
import {
  WorkshopPanelFrame,
  type PanelDevice,
} from "../components/WorkshopPanelFrame.tsx";
import {
  FACE_THEMES,
  type FaceTheme,
} from "../../../../packages/rules/src/mods/faces.ts";
import { ask } from "../components/Ask.tsx";
import {
  unbound,
  metered,
  panelTypes,
  panelSources,
  type PanelDef,
  type PanelItem,
  type PanelKind,
} from "../../../../packages/rules/src/mods/panel.ts";
import { Row, Text, Stepper, useEditing } from "./fields.tsx";
import "./panel-editor.css";
export function PanelEditor() {
  const { def, set, pack } = useEditing();
  const [device, resize] = useState<PanelDevice>("desk");
  const [sample, number] = useState(3);
  const [showAll, toggle] = useState(false);
  const panel = def.panel;
  const [spectator, seePublic] = useState(false);
  const [kind, choose] = useState<PanelKind>("counter");
  const sources = panelSources(def, kind);
  const add = () => {
    if (!panel || panel.items.length >= 12) return;
    const source = sources[0];
    const item: PanelItem = {
      type: kind,
      label: source?.name.slice(0, 32) || "面板说明",
      ...(source ? { source: source.id } : {}),
      ...(metered(kind)
        ? { max: Math.max(1, Math.min(source?.max ?? 10, 99999)) }
        : {}),
    };
    set("panel.items", [...panel.items, item]);
  };
  const move = (index: number, by: number) => {
    if (!panel) return;
    const items = [...panel.items];
    items.splice(index + by, 0, ...items.splice(index, 1));
    set("panel.items", items);
  };
  const remove = async () => {
    if (
      await ask({
        title: "删除自定义面板？",
        text: "已绑定的变量、牌堆和行动都会保留。",
        yes: "删除面板",
      })
    )
      set("panel", undefined);
  };
  return (
    <details className="wide mk-player-panel">
      <summary>对局面板{panel ? " · " + panel.name : ""}</summary>
      <small>
        启用这张卡后显示在资源储备下。按钮只打开当前玩家已有的合法行动，暗牌仍按原有权限显示。
      </small>
      {!panel ? (
        <button
          type="button"
          onClick={() =>
            set("panel", {
              name: def.name.slice(0, 24) || "我的面板",
              items: [{ type: "counter", label: "当前回合", source: "round" }],
            })
          }
        >
          ＋ 添加面板
        </button>
      ) : (
        <>
          <Row label="面板标题" path="panel.name">
            <Text
              label="面板标题"
              value={panel.name}
              max={24}
              onChange={(v) => set("panel.name", v)}
            />
          </Row>
          <Row label="标题图标" path="panel.icon">
            <Text
              label="标题图标"
              max={8}
              value={panel.icon}
              onChange={(v) => set("panel.icon", v || undefined)}
            />
          </Row>
          <div className="mk-goto">
            <label>
              主题{" "}
              <select
                value={panel.theme ?? ""}
                onChange={(e) =>
                  set("panel.theme", (e.target.value as FaceTheme) || undefined)
                }
              >
                <option value="">跟随全包</option>
                {Object.entries(FACE_THEMES).map(([id, t]) => (
                  <option key={id} value={id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              边框{" "}
              <select
                value={panel.frame ?? ""}
                onChange={(e) =>
                  set(
                    "panel.frame",
                    (e.target.value || undefined) as PanelDef["frame"],
                  )
                }
              >
                <option value="">跟随全包</option>
                <option value="line">细线</option>
                <option value="double">双线</option>
                <option value="none">无边框</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!panel.dense}
                onChange={(e) =>
                  set("panel.dense", e.target.checked || undefined)
                }
              />{" "}
              紧凑布局
            </label>
          </div>
          <PanelStyle panel={panel} />
          <div className="mk-goto">
            <select
              aria-label="新组件类型"
              value={kind}
              onChange={(e) => choose(e.target.value as PanelKind)}
            >
              {Object.entries(panelTypes).map(([id, name]) => (
                <option value={id} key={id}>
                  {name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={
                panel.items.length >= 12 ||
                (!unbound(kind) && !sources.length) ||
                (kind === "skills" && !def.commands?.length)
              }
              onClick={add}
            >
              添加组件 · {panel.items.length}/12
            </button>
            <button type="button" onClick={() => void remove()}>
              删除面板
            </button>
          </div>
          {kind === "skills" && !def.commands?.length && (
            <small>请先添加自定义行动。</small>
          )}
          {!unbound(kind) && !sources.length && (
            <small>
              {kind === "action"
                ? "请先添加自定义行动、剧本行动或自己的企业家行动。"
                : "请先在本模块定义对应的" + panelTypes[kind] + "来源。"}
            </small>
          )}
          <div
            className="mk-player-sample"
            data-device={device}
            aria-label="面板布局预览"
          >
            <div className="mk-goto">
              <span>示例数据</span>
              <button
                type="button"
                aria-pressed={!spectator}
                onClick={() => seePublic(false)}
              >
                玩家预览
              </button>
              <button
                type="button"
                aria-pressed={spectator}
                onClick={() => seePublic(true)}
              >
                旁观预览
              </button>
            </div>
            <div className="mk-goto">
              {(
                [
                  ["desk", "桌面"],
                  ["landscape", "手机横屏"],
                  ["portrait", "手机竖屏"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={device === key}
                  onClick={() => resize(key)}
                >
                  {label}
                </button>
              ))}
              <Stepper
                label="条件示例数值"
                value={sample}
                min={-99999}
                max={99999}
                onChange={number}
              />
              <label>
                <input
                  type="checkbox"
                  checked={showAll}
                  onChange={(e) => toggle(e.target.checked)}
                />
                忽略显示条件
              </label>
            </div>
            <WorkshopPanelFrame
              panel={panel}
              design={pack.design}
              preview
              image={(key) => addressOf(pack.images, key)}
              device={device}
            >
              {panel.items.map((item, i) => (
                <SampleCell
                  item={item}
                  key={i}
                  spectator={spectator}
                  amount={sample}
                  showAll={showAll}
                />
              ))}
            </WorkshopPanelFrame>
            <small>
              示例数值统一用于判断显示条件。真实对局按当前玩家已公开的数据判断。
            </small>
            {spectator && (
              <small>
                旁观示例省略个人密令、私密记录和操作按钮。实际对局按已公开的牌显示。
              </small>
            )}
          </div>
          {panel.items.map((item, i) => {
            const path = "panel.items." + i;
            const options = panelSources(def, item.type);
            const source = options.find((v) => v.id === item.source);
            const edit = (patch: Partial<PanelItem>) =>
              set(path, { ...item, ...patch });
            return (
              <details key={i} className="mk-player-widget">
                <summary>
                  {i + 1}. {panelTypes[item.type]} · {item.label || "未命名"}
                </summary>
                <div className="mk-action">
                  <CellStyle item={item} edit={edit} />
                  <Row label="图标">
                    <Text
                      label="图标，可填文字或表情"
                      max={8}
                      value={item.icon}
                      onChange={(icon) => edit({ icon: icon || undefined })}
                    />
                  </Row>
                  <Row
                    label={
                      item.type === "text" || item.type === "dialogue"
                        ? "说明文字"
                        : "显示名称"
                    }
                    path={path + ".label"}
                  >
                    <Text
                      label="组件文字"
                      long={item.type === "text" || item.type === "dialogue"}
                      max={
                        item.type === "text" || item.type === "dialogue"
                          ? 160
                          : 32
                      }
                      value={item.label}
                      onChange={(label) => edit({ label })}
                    />
                  </Row>
                  {item.type === "text" && (
                    <Row label="消息样式" path={path + ".tone"}>
                      <select
                        aria-label="消息样式"
                        value={item.tone ?? ""}
                        onChange={(e) =>
                          edit({
                            tone: (e.target.value ||
                              undefined) as PanelItem["tone"],
                          })
                        }
                      >
                        <option value="">正文</option>
                        <option value="notice">提示</option>
                        <option value="warning">警告</option>
                      </select>
                    </Row>
                  )}
                  {!unbound(item.type) && (
                    <Row label="绑定" path={path + ".source"}>
                      <select
                        aria-label="绑定面板内容"
                        value={item.source}
                        onChange={(e) => {
                          const next = options.find(
                            (v) => v.id === e.target.value,
                          );
                          if (!next) return;
                          edit({
                            source: next.id,
                            each: next.each ? item.each : undefined,
                            label:
                              item.label === source?.name.slice(0, 32)
                                ? next.name.slice(0, 32)
                                : item.label,
                            ...(metered(item.type) && next.max && next.max > 0
                              ? { max: Math.min(next.max, 99999) }
                              : {}),
                          });
                        }}
                      >
                        {!source && (
                          <option value={item.source}>
                            原有绑定失效，请重新选择
                          </option>
                        )}
                        {options.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                    </Row>
                  )}
                  {metered(item.type) && (
                    <Row label="上限" path={path + ".max"}>
                      <Stepper
                        label="进度条上限"
                        value={item.max ?? 10}
                        min={1}
                        max={99999}
                        onChange={(max) => edit({ max })}
                      />
                    </Row>
                  )}
                  {source?.each && (
                    <label className="wide">
                      <input
                        type="checkbox"
                        checked={!!item.each}
                        onChange={(e) =>
                          edit({ each: e.target.checked || undefined })
                        }
                      />{" "}
                      逐名玩家展示
                    </label>
                  )}
                  <div className="mk-goto">
                    <button
                      type="button"
                      disabled={!i}
                      onClick={() => move(i, -1)}
                    >
                      上移
                    </button>
                    <button
                      type="button"
                      disabled={i + 1 === panel.items.length}
                      onClick={() => move(i, 1)}
                    >
                      下移
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        set(
                          "panel.items",
                          panel.items.filter((_, index) => index !== i),
                        )
                      }
                    >
                      删除组件
                    </button>
                  </div>
                </div>
              </details>
            );
          })}
        </>
      )}
    </details>
  );
}
