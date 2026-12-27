import { ask } from "../components/Ask.tsx";
import type { QuestDef } from "../../../../packages/rules/src/mods/quests.ts";
import { Plan, Section } from "./Forms.tsx";
import { Row, Stepper, Text, useEditing } from "./fields.tsx";
import { freeId } from "./model.ts";

export function Quests({ go }: { go: (path: string) => void }) {
  const { def, set, say } = useEditing();
  const list = def.scenario?.quests ?? [];
  const parts = Object.keys(def.parts ?? {});
  const save = (quests: QuestDef[]) =>
    set("scenario.quests", quests.length ? quests : undefined);
  const add = (after?: QuestDef, via: QuestDef["via"] = "done") => {
    if (list.length >= 24) return;
    const id = freeId("quest", new Set(list.map((d) => d.id)));
    const scope = after?.scope ?? "player";
    const table = scope === "table";
    save([
      ...list,
      {
        id,
        scope,
        name: "任务 " + (list.length + 1),
        text: table ? "有玩家达到 10 分" : "自己达到 10 分",
        when: table ? "any(players, p => p.score >= 10)" : "me.score >= 10",
        ...(after ? { after: after.id, via, hidden: after.hidden } : {}),
      },
    ]);
  };
  const move = (i: number, delta: number) => {
    const arr = list.slice(),
      at = i + delta;
    [arr[i], arr[at]] = [arr[at], arr[i]];
    if (
      arr.some((d, n) => d.after && arr.findIndex((x) => x.id === d.after) >= n)
    )
      return say("前置任务要排在分支前面");
    save(arr);
  };
  return (
    <Section
      anchor="quests"
      title="任务、剧情与结局"
      hint="每回合末按顺序检查，同一项只结算一次"
      start={!!list.length}
    >
      <small>
        先检查完成，再检查失败和截止。前一项的奖励做完才检查下一项，同一回合能连续解锁。个人任务按起始玩家顺序逐人结算，全桌任务只执行一次，式子中的「我」固定为第一座。
      </small>
      <div className="mk-goto">
        <button
          type="button"
          disabled={list.length >= 24}
          onClick={() => add()}
        >
          ＋ 新任务 · {list.length}/24
        </button>
      </div>
      {list.map((d, i) => {
        const path = "scenario.quests." + i;
        const update = (patch: Partial<QuestDef>) =>
          set(path, { ...d, ...patch });
        const parent = list.find((x) => x.id === d.after);
        const candidates = list
          .slice(0, i)
          .filter(
            (x) =>
              (d.scope === "player" || x.scope === "table") &&
              (d.hidden || !x.hidden),
          );
        const drop = async () => {
          const refs = list.filter((x) => x.after === d.id);
          if (refs.length)
            return say(
              "请先改动前置任务设置，仍有分支「" +
                refs.map((x) => x.name).join("」「") +
                "」",
            );
          if (
            await ask({
              title: "删除「" + d.name + "」？",
              text: "关联的段落继续保留。",
              yes: "删除任务",
            })
          )
            save(list.filter((_, j) => j !== i));
        };
        const target = (key: "reward" | "penalty", label: string) => {
          const part = d[key];
          return (
            <Row label={label} path={path + "." + key} wide>
              <div className="mk-goto">
                <select
                  aria-label={d.name + label}
                  value={part ?? ""}
                  onChange={(e) =>
                    update({ [key]: e.target.value || undefined })
                  }
                >
                  <option value="">不执行额外效果</option>
                  {part && !parts.includes(part) && (
                    <option value={part}>缺少「{part}」</option>
                  )}
                  {parts.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                {part && parts.includes(part) ? (
                  <button type="button" onClick={() => go("parts." + part)}>
                    编辑积木
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const id = freeId(key, new Set(parts));
                      const quests = list.map((q, n) =>
                        i === n ? { ...d, [key]: id } : q,
                      );
                      set("", {
                        ...def,
                        parts: { ...def.parts, [id]: [] },
                        scenario: { ...def.scenario, quests },
                      });
                      go("parts." + id);
                    }}
                  >
                    新建段落
                  </button>
                )}
              </div>
            </Row>
          );
        };
        return (
          <details data-quest-index={i} className="mk-action" key={d.id}>
            <summary>
              {i + 1} · {d.name} ·{" "}
              {d.hidden ? "隐藏" : d.scope === "table" ? "全桌" : "个人"}
              {parent
                ? " · " +
                  parent.name +
                  (d.via === "failed" ? "失败后" : "完成后")
                : ""}
            </summary>
            <div className="mk-goto">
              <button
                type="button"
                onClick={() => move(i, -1)}
                disabled={i === 0}
              >
                上移
              </button>
              <button
                type="button"
                onClick={() => move(i, 1)}
                disabled={i === list.length - 1}
              >
                下移
              </button>
              <button type="button" onClick={() => void drop()}>
                删除任务
              </button>
            </div>
            <Row label="任务范围" path={path + ".scope"}>
              <select
                value={d.scope}
                aria-label="任务范围"
                onChange={(e) => {
                  const scope = e.target.value as QuestDef["scope"];
                  update({
                    scope,
                    hidden: undefined,
                    ending: undefined,
                    defeat: undefined,
                    ...(parent?.scope === "player" && scope === "table"
                      ? { after: undefined, via: undefined }
                      : {}),
                  });
                }}
              >
                <option value="player">每人独立完成</option>
                <option value="table">全桌共同完成</option>
              </select>
            </Row>
            {d.scope === "player" && (
              <label>
                <input
                  type="checkbox"
                  checked={!!d.hidden}
                  onChange={(e) =>
                    update({ hidden: e.target.checked || undefined })
                  }
                />
                隐藏个人任务进度
              </label>
            )}
            {d.hidden && (
              <small>
                仅本人能在桌面看到进度，公共记录不显示结果。卡包文件仍有定义，奖励引起的公开变化仍能看见。
              </small>
            )}
            <Plan
              base={path}
              rows={[
                ["name", "任务名", "text"],
                ["text", "任务说明", "long"],
                ["when", "完成条件", "cond"],
                ["failWhen", "提前失败条件", "cond"],
              ]}
            />
            <Row label="开始回合" path={path + ".from"}>
              <Stepper
                label="开始回合"
                min={1}
                max={99}
                value={d.from ?? 1}
                onChange={(from) => update({ from })}
              />
            </Row>
            <Row
              label="截止回合"
              path={path + ".until"}
              hint="0 表示没有期限，截止回合仍能完成。"
            >
              <Stepper
                label="截止回合"
                max={99}
                value={d.until ?? 0}
                onChange={(v) => update({ until: v || undefined })}
              />
            </Row>
            <Row label="前置任务" path={path + ".after"}>
              <select
                aria-label="前置任务"
                value={d.after ?? ""}
                onChange={(e) =>
                  update({
                    after: e.target.value || undefined,
                    via: e.target.value ? "done" : undefined,
                  })
                }
              >
                <option value="">无需前置</option>
                {d.after && !candidates.some((x) => x.id === d.after) && (
                  <option value={d.after}>请更换前置任务</option>
                )}
                {candidates.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))}
              </select>
            </Row>
            {d.after && (
              <Row label="解锁要求" path={path + ".via"}>
                <select
                  aria-label="解锁要求"
                  value={d.via ?? "done"}
                  onChange={(e) =>
                    update({ via: e.target.value as QuestDef["via"] })
                  }
                >
                  <option value="done">前置成功</option>
                  <option value="failed">前置失败</option>
                </select>
              </Row>
            )}
            <Row
              label="互斥组"
              path={path + ".group"}
              hint="选填。同组有一项完成后，其余未结算任务关闭，按上方顺序优先。"
            >
              <Text
                label="互斥组"
                value={d.group}
                max={24}
                onChange={(group) => update({ group: group || undefined })}
              />
            </Row>
            {target("reward", "完成奖励")}
            {target("penalty", "失败效果")}
            {d.scope === "table" && (
              <>
                <small>
                  可选结局。填了文字就会在对应结果发生的回合结束游戏，先触发的结局优先。全员合作时分别判为成功或失败，其余模式仍按分数排名。
                </small>
                <Plan
                  base={path}
                  rows={[
                    ["ending", "成功结局", "text"],
                    ["defeat", "失败结局", "text"],
                  ]}
                />
              </>
            )}
            <div className="mk-goto">
              <button
                type="button"
                disabled={list.length >= 24}
                onClick={() => add(d)}
              >
                ＋ 成功分支
              </button>
              <button
                type="button"
                disabled={list.length >= 24}
                onClick={() => add(d, "failed")}
              >
                ＋ 失败分支
              </button>
            </div>
          </details>
        );
      })}
    </Section>
  );
}
