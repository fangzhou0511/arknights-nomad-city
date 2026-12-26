import { useState } from "react";
import { ask } from "../components/Ask.tsx";
import type { ZoneDef } from "../../../../packages/rules/src/mods/library.ts";
import {
  variableError,
  type Variable,
} from "../../../../packages/rules/src/mods/variables.ts";
import { Row, Text, Stepper, useEditing } from "./fields.tsx";
import { references } from "./variable-clip.ts";
const counter = (
  life: Variable["life"] = "game",
  scope: Variable["scope"] = "player",
): ZoneDef => ({
  start: 0,
  variable: { type: "int", min: 0, max: 99, life, scope },
});
const flag: ZoneDef = {
  start: false,
  variable: { type: "bool", life: "phase", scope: "player" },
};
const presets: [string, ZoneDef][] = [
  ["建造次数", counter("round")],
  ["科研进度", counter()],
  ["污染度", counter("game", "table")],
  ["已发动", flag],
];
export function Variables({ onLocate }: { onLocate: (path: string) => void }) {
  const { def, set } = useEditing();
  const [name, enter] = useState("");
  const zones = def.zones ?? {};
  const available = (id: string) =>
    /^[\p{L}\p{N}_-]{1,24}$/u.test(id) &&
    id !== "__proto__" &&
    !Object.hasOwn(zones, id);
  const add = (id: string, z: ZoneDef) => {
    if (!available(id)) return;
    set("zones", { ...zones, [id]: { ...z, label: id.slice(0, 16) } });
    enter("");
  };
  return (
    <>
      <small className="wide">
        先定义变量，再用「改变变量」积木赋值。条件和数值的记录栏可以读取。编号固定，显示名可改。
      </small>
      <div className="mk-goto">
        {presets.map(([id, z]) => (
          <button
            key={id}
            type="button"
            disabled={!available(id)}
            onClick={() => add(id, z)}
          >
            ＋ {id}
          </button>
        ))}
      </div>
      <div className="mk-goto">
        <Text
          label="新变量编号"
          max={24}
          value={name}
          onChange={enter}
          placeholder="编号，用文字、数字、短横线或下划线"
        />
        <button
          type="button"
          disabled={!available(name)}
          onClick={() => add(name, counter())}
        >
          添加整数
        </button>
        <button
          type="button"
          disabled={!available(name)}
          onClick={() => add(name, flag)}
        >
          添加开关
        </button>
      </div>
      {name && !available(name) && (
        <small className="mk-bad wide">编号已被占用或含有不支持的字符。</small>
      )}
      {Object.entries(zones).map(([id, z]) => {
        const v = z?.variable;
        if (!v) return null;
        const refs = references(def, id);
        const base = "zones." + id;
        const update = (changes: Partial<ZoneDef>) =>
          set(base, { ...z, ...changes });
        const problem = variableError(z);
        const drop = async () => {
          if (
            refs.length ||
            !(await ask({
              title: "删除变量「" + id + "」？",
              text: "没有找到使用它的积木或式子。",
              yes: "删除",
            }))
          )
            return;
          const next = { ...zones };
          delete next[id];
          set("zones", Object.keys(next).length ? next : undefined);
        };
        return (
          <div key={id} className="mk-action">
            <h4>
              {id} · {v.type === "int" ? "整数" : "开关"}
              <button
                type="button"
                className="mk-x"
                disabled={!!refs.length}
                aria-label={"删除变量" + id}
                onClick={drop}
              >
                ×
              </button>
            </h4>
            <Row label="显示名">
              <Text
                label="变量显示名"
                value={z.label}
                max={16}
                onChange={(label) => update({ label })}
              />
            </Row>
            <Row label="谁能看见">
              <select
                aria-label="变量范围"
                value={v.scope === "table" ? "table" : (z.see ?? "all")}
                onChange={(e) => {
                  const option = e.target.value;
                  update({
                    see: option === "self" ? "self" : "all",
                    variable: {
                      ...v,
                      scope: option === "table" ? "table" : "player",
                    },
                  });
                }}
              >
                <option value="all">每人一份，公开</option>
                <option value="self">每人一份，仅自己可见</option>
                <option value="table">全桌共用，公开</option>
              </select>
            </Row>
            <Row label="保留多久">
              <select
                aria-label="变量保留多久"
                value={v.life}
                onChange={(e) =>
                  update({
                    variable: {
                      ...v,
                      life: e.target.value as Variable["life"],
                    },
                  })
                }
              >
                <option value="game">整局</option>
                <option value="round">本回合</option>
                <option value="phase">本阶段（含额外阶段）</option>
              </select>
            </Row>
            {v.type === "int" ? (
              (
                [
                  ["start", "初值"],
                  ["min", "下限"],
                  ["max", "上限"],
                ] as const
              ).map(([key, label]) => (
                <Row key={key} label={label}>
                  <Stepper
                    label={"变量" + label}
                    min={Number.MIN_SAFE_INTEGER}
                    max={Number.MAX_SAFE_INTEGER}
                    value={key === "start" ? Number(z.start) : v[key]}
                    onChange={(n) =>
                      update(
                        key === "start"
                          ? { start: n }
                          : { variable: { ...v, [key]: n } },
                      )
                    }
                  />
                </Row>
              ))
            ) : (
              <Row label="初值">
                <select
                  aria-label="开关初值"
                  value={String(z.start)}
                  onChange={(e) => update({ start: e.target.value === "true" })}
                >
                  <option value="false">否</option>
                  <option value="true">是</option>
                </select>
              </Row>
            )}
            {problem && <small className="mk-bad">{problem}</small>}
            <small>
              读取用 <code>note('{id}')</code>。
              {v.life === "phase" && "进入和退出额外阶段都会恢复初值。"}
              {z.see === "self" && "请勿把私密值写进对局记录。"}
              {refs.length ? "请先移除以下引用再删除。" : "还没有使用。"}
            </small>
            {!!refs.length && (
              <div className="mk-goto">
                {refs.map((path) => (
                  <button
                    key={path}
                    type="button"
                    title={path}
                    style={{
                      maxWidth: "100%",
                      whiteSpace: "normal",
                      overflowWrap: "anywhere",
                    }}
                    onClick={() => onLocate(path)}
                  >
                    查看引用 · {path}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
