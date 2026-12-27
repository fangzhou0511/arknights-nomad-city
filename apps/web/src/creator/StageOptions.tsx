import {
  PHASE_CHOICES,
  type PhaseDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import { Row, useEditing } from "./fields.tsx";
import { Plan } from "./Forms.tsx";
import { at, put } from "./model.ts";

type Go = (path: string) => void;

function Part({
  path,
  label,
  go,
  required = false,
}: {
  path: string;
  label: string;
  go: Go;
  required?: boolean;
}) {
  const { def, set } = useEditing();
  const name = at(def, path) as string | undefined;
  const parts = Object.keys(def.parts ?? {});
  const found = !!name && parts.includes(name);
  const add = () => {
    let next = label;
    for (let n = 2; parts.includes(next); n++) next = label + n;
    set("", put(put(def, "parts." + next, []), path, next));
    go("parts." + next);
  };
  return (
    <Row label={label} path={path} wide>
      <div className="mk-goto">
        <select
          aria-label={label + "段落"}
          value={name ?? ""}
          onChange={(e) => set(path, e.target.value || undefined)}
        >
          <option value="">
            {required ? "请选择一个段落" : "不执行额外效果"}
          </option>
          {name && !found && <option value={name}>缺少「{name}」</option>}
          {parts.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        {found ? (
          <button type="button" onClick={() => go("parts." + name)}>
            编辑积木
          </button>
        ) : (
          <button type="button" onClick={add}>
            ＋ 新建段落
          </button>
        )}
      </div>
    </Row>
  );
}

export function StageOptions({
  base,
  phase,
  go,
}: {
  base: string;
  phase: PhaseDef;
  go: Go;
}) {
  const { set } = useEditing();
  const list = phase.choices ?? [];
  const path = base + ".choices";
  const add = () => {
    let n = list.length + 1;
    while (list.some((c) => c.label === "方案 " + n)) n++;
    set(path, [...list, { label: "方案 " + n, part: "" }]);
  };
  return (
    <>
      <Part path={base + ".enter"} label="阶段开始" go={go} />
      {phase.how !== "once" && (
        <>
          <Plan
            base={base}
            rows={[
              [
                "commands",
                "允许快速及免费自定义行动",
                "flag",
                "只显示当前来源、费用、目标和次数允许的行动。",
              ],
              [
                "until",
                "满足后不再开始下一轮",
                "cond",
                "每轮结算完，由起始玩家判断。lap 表示刚完成的轮次。",
              ],
            ]}
            names={["lap"]}
          />
          <small className="mk-aside">
            {phase.how === "together"
              ? "所有人各自密选，齐答后从起始玩家依次结算。若参与条件、选项条件或行动资格失效，跳过这次选择。"
              : "从起始玩家开始，在每人行动前检查参与和选项条件。"}
            每轮每人选一项，只有一项会自动执行。没有可用选项会自动跳过。清空默认积木即可只使用备选方案或自定义行动。
          </small>
          {list.map((choice, j) => {
            const here = path + "." + j;
            return (
              <div className="mk-action wide" key={j}>
                <h4>
                  备选方案 {j + 1}
                  <button
                    type="button"
                    className="mk-x"
                    aria-label={"移除" + choice.label + "并保留段落"}
                    title="移除选项，保留段落"
                    onClick={() =>
                      set(
                        path,
                        list.length > 1
                          ? list.filter((_, k) => k !== j)
                          : undefined,
                      )
                    }
                  >
                    ×
                  </button>
                </h4>
                <Plan
                  base={here}
                  names={["lap"]}
                  rows={[
                    ["label", "选项文字", "text"],
                    ["when", "可选条件", "cond"],
                  ]}
                />
                <Part path={here + ".part"} label="方案效果" go={go} required />
              </div>
            );
          })}
          <div className="mk-goto">
            <button
              type="button"
              disabled={list.length >= PHASE_CHOICES}
              onClick={add}
            >
              ＋ 备选方案 · {list.length}/{PHASE_CHOICES}
            </button>
          </div>
        </>
      )}
      <Part path={base + ".exit"} label="阶段结束" go={go} />
      <small className="mk-aside">
        开始和结束的段落各执行一次，「我」是起始玩家。阶段结束段落执行完才清空阶段变量。
      </small>
    </>
  );
}
