import {
  panelSources,
  unbound,
  showPanelItem,
  metered,
  type PanelDef,
  type PanelGate,
  type PanelItem,
} from "../../../../packages/rules/src/mods/panel.ts";
import { PanelCell, Dialogue } from "../components/WorkshopPanelFrame.tsx";
import { addressOf } from "./face/card.ts";
import { useEditing, Stepper, Picture } from "./fields.tsx";
function Media({
  label,
  value,
  change,
}: {
  label: string;
  value?: string;
  change: (id?: string) => void;
}) {
  const { pack } = useEditing();
  return (
    <label>
      {label}
      <select
        value={value ?? ""}
        onChange={(e) => change(e.target.value || undefined)}
      >
        <option value="">默认</option>
        {value && !Object.hasOwn(pack.images, value) && (
          <option value={value}>
            {value.startsWith("/") ? "内置图片" : "找不到图片"}
          </option>
        )}
        {Object.keys(pack.images).map((id) => (
          <option key={id}>{id}</option>
        ))}
      </select>
    </label>
  );
}
export function PanelStyle({ panel }: { panel: PanelDef }) {
  const { set } = useEditing();
  return (
    <div className="mk-goto">
      {(
        [
          ["columns", "桌面", 4],
          ["landscape", "手机横屏", 4],
          ["portrait", "手机竖屏", 2],
        ] as const
      ).map(([field, label, max]) => (
        <label key={field}>
          {label}
          <select
            value={panel[field] ?? ""}
            onChange={(e) =>
              set("panel." + field, Number(e.target.value) || undefined)
            }
          >
            <option value="">自动</option>
            {Array.from({ length: max }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1} 列
              </option>
            ))}
          </select>
        </label>
      ))}
      <Media
        label="背景"
        value={panel.backdrop}
        change={(id) => set("panel.backdrop", id)}
      />
      <small>
        图片可从「素材与主题」导入，横跨列数会随屏幕缩减，面板内滚动。
      </small>
    </div>
  );
}

export function CellStyle({
  item,
  edit,
}: {
  item: PanelItem;
  edit: (patch: Partial<PanelItem>) => void;
}) {
  const { def } = useEditing();
  const options = panelSources(def, "meter").filter((s) => !s.private);
  const gate = item.gate;
  return (
    <div className="wide mk-goto">
      {item.type !== "section" && (
        <label>
          跨列
          <Stepper
            label="组件列数"
            min={1}
            max={4}
            value={item.span ?? 1}
            onChange={(span) => edit({ span })}
          />
        </label>
      )}
      <label>
        跨行
        <Stepper
          label="组件行数"
          min={1}
          max={3}
          value={item.rows ?? 1}
          onChange={(rows) => edit({ rows })}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={!!item.boxed}
          onChange={(e) => edit({ boxed: e.target.checked || undefined })}
        />
        独立边框
      </label>
      {item.type === "dialogue" && (
        <Picture
          shape="figure"
          name="dialogue"
          label="上传或裁剪立绘"
          value={item.image}
          optional
          onChange={(image) => edit({ image })}
        />
      )}
      {item.type === "dialogue" && (
        <Media
          label="立绘"
          value={item.image}
          change={(image) => edit({ image })}
        />
      )}
      <label>
        显示条件
        <select
          value={gate?.source ?? ""}
          onChange={(e) =>
            edit({
              gate: e.target.value
                ? { source: e.target.value, op: "gte", value: 1 }
                : undefined,
            })
          }
        >
          <option value="">始终显示</option>
          {gate && !options.some((s) => s.id === gate.source) && (
            <option value={gate.source}>来源已失效</option>
          )}
          {options.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {gate && (
        <>
          <select
            aria-label="比较方式"
            value={gate.op}
            onChange={(e) =>
              edit({ gate: { ...gate, op: e.target.value as PanelGate["op"] } })
            }
          >
            <option value="gte">至少</option>
            <option value="lt">小于</option>
            <option value="eq">等于</option>
          </select>
          <Stepper
            label="比较值"
            min={-99999}
            max={99999}
            value={gate.value}
            onChange={(value) => edit({ gate: { ...gate, value } })}
          />
        </>
      )}
    </div>
  );
}
export function SampleCell({
  item,
  spectator,
  amount,
  showAll,
}: {
  item: PanelItem;
  spectator: boolean;
  amount: number;
  showAll: boolean;
}) {
  const { def, pack } = useEditing();
  if (!showAll && !showPanelItem(item.gate, amount)) return null;
  const body = () => {
    const source = panelSources(def, item.type).find(
      (v) => v.id === item.source,
    );
    if (
      spectator &&
      (item.type === "skills" ||
        item.type === "action" ||
        source?.private ||
        (!source && !unbound(item.type)))
    )
      return null;
    const title = (
      <span>
        {item.icon} {item.label}
      </span>
    );
    if (item.type === "section") return <strong>{title}</strong>;
    if (item.type === "dialogue")
      return <Dialogue item={item} src={addressOf(pack.images, item.image)} />;
    if (item.type === "skills")
      return (
        <>
          <strong>{title}</strong>
          {def.commands?.map((c) => (
            <button key={c.id} type="button" disabled>
              {c.icon} {c.label}
            </button>
          ))}
        </>
      );
    if (item.type === "text") return <p data-tone={item.tone}>{title}</p>;
    if (item.type === "action")
      return (
        <button type="button" disabled>
          {title}
          <small>选择目标</small>
        </button>
      );
    const sample =
      item.type === "cards"
        ? spectator
          ? "暗牌 × 2"
          : "示例牌 × 2"
        : item.type === "quest"
          ? "进行中"
          : item.type === "status"
            ? "2 层"
            : item.type === "stage"
              ? "行动 · 第 1 轮"
              : item.type === "entity"
                ? "北站 · 耐久 3"
                : metered(item.type)
                  ? Math.min(3, item.max ?? 10) + " / " + item.max
                  : "3";
    return (
      <div>
        {title}
        {(item.each ? ["玩家一", "玩家二"] : [""]).map((name) => (
          <div key={name} className="wm-panel-result">
            {name && <small>{name}</small>}
            {metered(item.type) && (
              <progress
                value={Math.min(3, item.max ?? 10)}
                max={item.max ?? 10}
              />
            )}
            <b>{source ? sample : "绑定失效"}</b>
          </div>
        ))}
      </div>
    );
  };
  const content = body();
  return content ? <PanelCell item={item}>{content}</PanelCell> : null;
}
