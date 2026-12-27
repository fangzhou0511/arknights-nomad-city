import { Fragment, useState } from "react";
import { ask } from "../components/Ask.tsx";
import { boardFor } from "../../../../packages/rules/src/data.ts";
import { LIMITS } from "../../../../packages/rules/src/mods/pack.ts";
import {
  GOOD_MAX,
  MOMENTS,
  PHASE_LAPS,
  PHASE_TIMES,
  type AwardDef,
  type EventDef,
  type PhaseTime,
  type ScenarioDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import { officialEvents } from "../../../../packages/rules/src/mods/official-events.ts";
import {
  ruleDifferences,
  SCENARIO_FORMAT,
} from "../../../../packages/rules/src/scenario.ts";
import type { TableRules } from "../../../../packages/rules/src/types.ts";
import { RulesWindow } from "../components/RulesWindow.tsx";
import { Picture, Row, Stepper, Text, Tick, useEditing } from "./fields.tsx";
import { FaceCard } from "./FaceEditor.tsx";
import { Quests } from "./Quests.tsx";
import { StageOptions } from "./StageOptions.tsx";
import { Plan, Section, useField } from "./Forms.tsx";
import { at, freeId, idsOf, removeAt } from "./model.ts";

type Go = (slot: string) => void;
const TIERS = [
  ["green", "绿色"],
  ["yellow", "黄色"],
  ["red", "红色"],
] as const;
const KINDS_OF_ORE = [
  ["rock", "源岩"],
  ["ore", "源石"],
  ["iron", "异铁"],
  ["prime", "至纯源石"],
] as const;
/** A choice from a few fixed values. */
function Pick({
  path,
  label,
  options,
  hint,
}: {
  path: string;
  label: string;
  hint?: string;
  options: readonly (readonly [string, string])[];
}) {
  const f = useField();
  return (
    <Row label={label} path={path} hint={hint}>
      <select
        aria-label={label}
        value={f.get(path) ?? options[0][0]}
        onChange={(e) => f.must(path)(e.target.value)}
      >
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </Row>
  );
}
/** The heading of one entry in a list, with its place in the order. */
function Head({ path, name }: { path: string; name: string }) {
  const { def, set } = useEditing();
  const cut = path.lastIndexOf(".");
  const list = path.slice(0, cut);
  const index = Number(path.slice(cut + 1));
  return (
    <h4>
      {name}
      <span>
        {index > 0 && (
          <button
            type="button"
            className="mk-x"
            aria-label={`把${name}往前移`}
            title="往前移"
            onClick={() => {
              const next = [...at(def, list)];
              [next[index - 1], next[index]] = [next[index], next[index - 1]];
              set(list, next);
            }}
          >
            ↑
          </button>
        )}
        <button
          type="button"
          className="mk-x"
          aria-label={`删除${name}`}
          onClick={async () => {
            if (!(await ask({ title: `删除「${name}」？`, yes: "删除" })))
              return;
            const next = removeAt(def, path);
            // An empty list means the same as none at all.
            const field = `scenario.${path.split(".")[1]}`;
            const left = at(next, field);
            const none = Array.isArray(left)
              ? !left.length
              : !left?.cards?.length && !left?.only;
            set(none ? field : "", none ? undefined : next);
          }}
        >
          ×
        </button>
      </span>
    </h4>
  );
}
function EffectButton({
  path,
  label = "效果",
  go,
}: {
  path: string;
  label?: string;
  go: Go;
}) {
  const { def, set } = useEditing();
  const blocks = at(def, path);
  return (
    <button
      type="button"
      className={blocks === undefined ? "none" : ""}
      onClick={() => {
        if (blocks === undefined) set(path, []);
        go(path);
      }}
    >
      {label}
      <small>
        {blocks === undefined ? "＋ 添加" : `${blocks.length} 块积木`}
      </small>
    </button>
  );
}
const add = <T,>(list: T[] | undefined, item: T) => [...(list ?? []), item];

export function ScenarioForm({ go }: { go: Go }) {
  const { def, set } = useEditing();
  const e = def.scenario!;
  const [rulesOpen, setRulesOpen] = useState(false);
  const changed = ruleDifferences(e.rules);
  return (
    <>
      <Section
        title="数值"
        hint="回合数、抉择、采集、路费、金券、计分、禁用官方卡"
      >
        <Row label="改了什么" path="scenario.rules" wide>
          <p className="mk-need">
            {changed.length
              ? changed.map((v) => `${v.label} ${v.to}`).join("；")
              : "和官方规则一样"}
          </p>
        </Row>
        <button
          type="button"
          className="mk-wide"
          onClick={() => setRulesOpen(true)}
        >
          改数值…
        </button>
      </Section>
      {rulesOpen && (
        <RulesWindow
          own
          title="剧本的数值"
          scenario={{
            format: SCENARIO_FORMAT,
            name: def.name,
            rules: e.rules ?? {},
          }}
          mode={{ expansion: true, oripathy: true, expert: true }}
          maps={e.maps}
          players={null}
          onChange={(next) =>
            set("scenario.rules", (next?.rules ?? {}) as TableRules)
          }
          onClose={() => setRulesOpen(false)}
        />
      )}
      <Section
        title="地图"
        hint={
          e.maps?.length
            ? `${e.maps.length} 张自制地图`
            : "用官方地图，也可以自己画"
        }
      >
        <button type="button" className="mk-wide" onClick={() => go("map")}>
          {e.maps?.length ? "编辑地图…" : "画自己的地图…"}
        </button>
      </Section>
      <Teams teams={e.teams} />
      <Goods goods={e.goods} />
      <Phases go={go} list={e.phases} />
      <Moments go={go} list={e.moments} />
      <Quests go={go} />
      <Section
        title="采集次数"
        hint="按回合或按玩家变；每回合都一样的在「数值」里改"
        start={!!e.harvest}
      >
        <Tick
          label="有时多采、少采或不采"
          value={!!e.harvest}
          onChange={(v) =>
            set(
              "scenario.harvest",
              v
                ? {
                    times: "round % 2 == 0 ? 2 : 1",
                    text: "双数回合连着采集 2 次。",
                  }
                : undefined,
            )
          }
        />
        {e.harvest && (
          <>
            <Plan
              base="scenario.harvest"
              rows={[
                ["times", "这回合采几次", "field"],
                ["text", "给玩家看的说明", "text"],
              ]}
            />
            <small className="mk-aside">
              每回合采集前给每名玩家各算一遍，「我」就是那名玩家。0 是跳过，最多
              3 次。
            </small>
          </>
        )}
      </Section>
      <Actions go={go} list={e.actions} />
      <Scores list={e.scores} />
      <Section title="提前结束" hint="每个回合结束时问一次" start={!!e.end}>
        <Tick
          label="符合条件就提前结束"
          value={!!e.end}
          onChange={(v) =>
            set(
              "scenario.end",
              v
                ? {
                    when: "max(map(players, p => p.score)) >= 40",
                    text: "有人的分数达到 40 分",
                  }
                : undefined,
            )
          }
        />
        {e.end && (
          <Plan
            base="scenario.end"
            rows={[
              ["when", "什么条件下", "cond"],
              ["text", "给玩家看的说明", "text"],
            ]}
          />
        )}
      </Section>
      <Events go={go} events={e.events} />
      <Awards go={go} awards={e.awards} />
    </>
  );
}
type Teams = NonNullable<ScenarioDef["teams"]>;
function Teams({ teams }: { teams: ScenarioDef["teams"] }) {
  const { set } = useEditing();
  const base = "scenario.teams";
  const put = (next: Teams | undefined) => set(base, next);
  const count = teams?.count ?? 0;
  return (
    <Section
      title="组队和合作"
      hint={["各打各的", "全员合作", "分 2 队", "分 3 队"][count]}
      start={!!teams}
    >
      <Row
        label="怎么分"
        wide
        path={`${base}.count`}
        hint={
          count === 2
            ? "4 人局或 6 人局能用"
            : count === 3
              ? "要有 6 人用的自制地图"
              : undefined
        }
      >
        <span className="mk-seg" role="group" aria-label="怎么分">
          {["各打各的", "全员合作", "2 队", "3 队"].map((name, n) => (
            <button
              type="button"
              key={name}
              aria-pressed={count === n}
              onClick={() => {
                if (!n) return put(undefined);
                const { goal: _, names: __, ...rest } = teams ?? { count: n };
                put({
                  ...rest,
                  count: n,
                  ...(n === 1
                    ? {
                        goal: {
                          when: "all(players, p => p.total >= 40)",
                          text: "每名玩家的终局总分都达到 40 分",
                        },
                      }
                    : {}),
                });
              }}
            >
              {name}
            </button>
          ))}
        </span>
      </Row>
      {teams && count === 1 && (
        <Plan
          base={`${base}.goal`}
          rows={[
            ["when", "终局时怎样算赢", "cond"],
            ["text", "给玩家看的目标", "text"],
          ]}
        />
      )}
      {teams && count > 1 && (
        <>
          <Pick
            path={`${base}.score`}
            label="队伍的分数"
            options={[
              ["sum", "队员分数相加"],
              ["lowest", "只算最低的那名队员"],
            ]}
          />
          <Row label="队名" path={`${base}.names`} wide>
            <span className="mk-formula-line">
              {Array.from({ length: count }, (_, i) => (
                <Text
                  key={i}
                  label={`第 ${i + 1} 队的名字`}
                  max={8}
                  placeholder={`${"甲乙丙"[i]}队`}
                  value={teams.names?.[i]}
                  onChange={(v) => {
                    const names = Array.from(
                      { length: count },
                      (_, n) => teams.names?.[n] ?? "",
                    );
                    names[i] = v;
                    const { names: _old, ...rest } = teams;
                    put(names.some(Boolean) ? { ...rest, names } : rest);
                  }}
                />
              ))}
            </span>
          </Row>
        </>
      )}
      {teams && (
        <Plan
          base={base}
          rows={[
            ["roads", "经过队友的航道不付路费", "flag"],
            ["safe", "不能移除、替换队友的影响力", "flag"],
            ...(count > 1
              ? [["regions", "区块里队友的影响力合起来算", "flag"] as const]
              : []),
          ].map((v) => v as [string, string, "flag"])}
        />
      )}
      {teams && (
        <small className="mk-aside">
          {count > 1 ? "按座位轮流分队，队友不挨着坐。" : ""}
          牌面上写的「对手」仍然包括队友，自己拼效果时可以用「队友」「别的队的玩家」。
        </small>
      )}
    </Section>
  );
}
const GOOD_COLORS = ["#c98f4a", "#6aa7c9", "#8a6bbf", "#5f9e6e"];
function Goods({ goods }: { goods: ScenarioDef["goods"] }) {
  const { set } = useEditing();
  const f = useField();
  const taken = new Set(goods?.map((v) => v.id));
  return (
    <Section
      anchor="goods"
      title="自定资源"
      hint={goods?.map((v) => v.name).join("、") || "例如 粮食、情报"}
      start={!!goods?.length}
    >
      {goods?.map((v, i) => {
        const base = `scenario.goods.${i}`;
        return (
          <div key={v.id} className="mk-action">
            <Head path={base} name={v.name || v.id} />
            <Row label="名字" path={`${base}.name`}>
              <Text
                label="名字"
                max={6}
                value={v.name}
                onChange={f.must(`${base}.name`)}
              />
            </Row>
            <Row label="颜色" path={`${base}.color`}>
              <input
                type="color"
                aria-label={`${v.name}的颜色`}
                value={v.color ?? GOOD_COLORS[0]}
                onChange={(x) => f.must(`${base}.color`)(x.target.value)}
              />
            </Row>
            <Row
              label="文字符号图标"
              path={`${base}.icon`}
              hint="选填 1～2 个字或符号。上传了图片时优先用图片。"
            >
              <Text
                label="自定资源文字符号图标"
                value={v.icon}
                max={8}
                placeholder="例如 粮、★"
                onChange={(text) => {
                  const icon = [...text.replace(/[\p{Cc}\p{Cf}\s]/gu, "")]
                    .slice(0, 2)
                    .join("");
                  set(`${base}.icon`, icon || undefined);
                }}
              />
            </Row>
            <Picture
              optional
              label="图标（可以没有）"
              name={v.id}
              shape="square"
              value={v.image}
              onChange={(x) => set(`${base}.image`, x)}
            />
            {(
              [
                ["start", "开局有几个", 0, 0, 99],
                ["max", "最多放几个", GOOD_MAX, 1, 999],
                ["rate", "终局几个换 1 分（0 是不计分）", 0, 0, 99],
              ] as const
            ).map(([key, label, usual, min, max]) => (
              <Row key={key} label={label} path={`${base}.${key}`}>
                <Stepper
                  label={label}
                  min={min}
                  max={max}
                  value={v[key] ?? usual}
                  onChange={f.must(`${base}.${key}`)}
                />
              </Row>
            ))}
          </div>
        );
      })}
      {(goods?.length ?? 0) < LIMITS.goods && (
        <button
          type="button"
          className="mk-wide"
          onClick={() =>
            set(
              "scenario.goods",
              add(goods, {
                id: freeId("good", taken),
                name: ["粮食", "情报", "信用", "人手"].find(
                  (n) => !goods?.some((v) => v.name === n),
                )!,
                color:
                  GOOD_COLORS.find((c) => !goods?.some((g) => g.color === c)) ??
                  GOOD_COLORS[0],
                start: 0,
                max: 20,
                rate: 0,
              }),
            )
          }
        >
          ＋ 加一种资源
        </button>
      )}
      <small className="mk-aside">
        用积木「获得自定资源」「支付自定资源」来发和收，探索事件也能带上，采集时一起拿。
      </small>
    </Section>
  );
}
/** The round as it is played, with every place a phase can be put in. */
const ROUND: (string | { at: PhaseTime })[] = [
  "企业家抉择",
  { at: "round" },
  "盖放角色",
  { at: "covered" },
  "玩家行动",
  { at: "reap" },
  "采集",
  { at: "harvest" },
  "收尾",
  { at: "end" },
];
const PHASE_NAMES = ["交易阶段", "外交阶段", "情报阶段", "整备阶段"];
function Phases({ go, list }: { go: Go; list: ScenarioDef["phases"] }) {
  const { set } = useEditing();
  const f = useField();
  const full = (list?.length ?? 0) >= LIMITS.phases;
  const put = (at: PhaseTime) =>
    set(
      "scenario.phases",
      add(list, {
        name:
          PHASE_NAMES.find((n) => !list?.some((v) => v.name === n)) ??
          `新阶段 ${(list?.length ?? 0) + 1}`,
        note: "金券换源岩",
        at,
        how: "turns",
        laps: 1,
        pass: true,
        join: "me.cash >= 3",
        text: "每人可以支付 3 金券，获得 1 源岩。",
        do: [
          { do: "pay", res: { cash: 3 } },
          { do: "gain", res: { rock: 1 } },
        ],
      }),
    );
  return (
    <Section
      anchor="phases"
      title="新阶段"
      hint="在一回合里插进自己起名的阶段"
      start={!!list?.length}
    >
      <ol className="mk-round" aria-label="一回合的流程">
        {ROUND.map((step) =>
          typeof step === "string" ? (
            <li key={step}>{step}</li>
          ) : (
            <Fragment key={step.at}>
              {list?.map(
                (v, i) =>
                  v.at === step.at && (
                    <li key={i} className="own">
                      <button
                        type="button"
                        title="看这个阶段的设置"
                        onClick={() =>
                          document
                            .getElementById(`mk-phase-${i}`)
                            ?.scrollIntoView({ block: "center" })
                        }
                      >
                        {v.name || "没有名字"}
                        {v.note && <small>{v.note}</small>}
                      </button>
                    </li>
                  ),
              )}
              <li className="gap">
                <button
                  type="button"
                  disabled={full}
                  aria-label={`在${PHASE_TIMES[step.at]}加一个阶段`}
                  title={
                    full
                      ? `最多 ${LIMITS.phases} 个新阶段`
                      : `在${PHASE_TIMES[step.at]}加一个阶段`
                  }
                  onClick={() => put(step.at)}
                >
                  ＋
                </button>
              </li>
            </Fragment>
          ),
        )}
      </ol>
      <small className="mk-aside">点 ＋ 就在那个位置插进一个阶段。</small>
      {list?.map((v, i) => {
        const base = `scenario.phases.${i}`;
        return (
          <div key={i} id={`mk-phase-${i}`} className="mk-action">
            <Head path={base} name={v.name || `第 ${i + 1} 个阶段`} />
            <Plan
              base={base}
              rows={[
                ["name", "名字", "text"],
                ["note", "副标题（直说做什么）", "text"],
              ]}
            />
            <Pick
              path={`${base}.at`}
              label="放在哪里"
              options={Object.entries(PHASE_TIMES)}
            />
            <Pick
              path={`${base}.how`}
              label="怎么进行"
              options={[
                ["turns", "从起始玩家开始，每人轮流"],
                ["together", "同时密选，按起始玩家顺序结算"],
                ["once", "只做一次，「我」是起始玩家"],
              ]}
              hint={
                v.how === "once"
                  ? "只执行默认积木和进出段落。参与及方案设置保留，切回多人模式后生效。"
                  : undefined
              }
            />
            {v.how !== "once" && (
              <Row
                label={v.pass ? "最多几轮" : "每人几轮"}
                path={`${base}.laps`}
              >
                <Stepper
                  label={v.pass ? "最多几轮" : "每人几轮"}
                  min={1}
                  max={PHASE_LAPS}
                  value={v.laps ?? 1}
                  onChange={f.must(`${base}.laps`)}
                />
              </Row>
            )}
            <Plan
              base={base}
              rows={[
                ...(v.how !== "once"
                  ? [
                      ["pass", "允许停手，本阶段后续轮次不再参加", "flag"] as const,
                      ["join", "什么人才轮到", "cond"] as const,
                    ]
                  : []),
                ["when", "哪些回合有这个阶段", "cond"],
                ["text", "给玩家看的说明", "long"],
              ].map((x) => x as [string, string, "text"])}
            />
            <div className="mk-goto">
              <EffectButton
                path={`${base}.do`}
                label={v.how === "once" ? "做什么" : "默认方案"}
                go={go}
              />
            </div>
            <StageOptions base={base} phase={v} go={go} />
          </div>
        );
      })}
    </Section>
  );
}
function Moments({ go, list }: { go: Go; list: ScenarioDef["moments"] }) {
  const { set } = useEditing();
  return (
    <Section
      anchor="moments"
      title="到时候发生什么"
      hint="同一时机的从上往下做"
      start={!!list?.length}
    >
      {list?.map((m, i) => {
        const base = `scenario.moments.${i}`;
        return (
          <div key={i} className="mk-action">
            <Head path={base} name={m.name || `第 ${i + 1} 项`} />
            <Plan base={base} rows={[["name", "名字", "text"]]} />
            <Pick
              path={`${base}.at`}
              label="什么时候"
              options={Object.entries(MOMENTS)}
            />
            <Plan
              base={base}
              rows={[
                ...(m.at === "turn"
                  ? []
                  : [["once", "只做一次，由起始玩家做", "flag"] as const]),
                ["when", "什么条件下", "cond"],
                ["text", "给玩家看的说明", "long"],
              ].map((v) => v as [string, string, "text"])}
            />
            <div className="mk-goto">
              <EffectButton path={`${base}.do`} go={go} />
            </div>
          </div>
        );
      })}
      <button
        type="button"
        className="mk-wide"
        onClick={() =>
          set(
            "scenario.moments",
            add(list, {
              name: "补给",
              at: "round",
              text: "每回合开始时，每人获得 2 金券。",
              do: [{ do: "gain", res: { cash: 2 } }],
            }),
          )
        }
      >
        ＋ 加一件事
      </button>
    </Section>
  );
}
function Actions({ go, list }: { go: Go; list: ScenarioDef["actions"] }) {
  const { set } = useEditing();
  const f = useField();
  return (
    <Section
      anchor="actions"
      title="人人可用的行动"
      hint="每名玩家的回合里都多一个按钮"
      start={!!list?.length}
    >
      {list?.map((a, i) => {
        const base = `scenario.actions.${i}`;
        return (
          <div key={a.id} className="mk-action">
            <Head path={base} name={a.label || a.id} />
            <Plan base={base} rows={[["label", "按钮文字", "words"]]} />
            <Pick
              path={`${base}.timing`}
              label="算什么行动"
              options={[
                ["main", "主要行动"],
                ["quick", "快速行动"],
                ["free", "不占行动"],
              ]}
            />
            <Row label="最多用几次" path={`${base}.limit`}>
              <span className="mk-formula-line">
                <select
                  aria-label="次数怎么算"
                  value={a.per ?? "turn"}
                  onChange={(v) => f.must(`${base}.per`)(v.target.value)}
                >
                  <option value="turn">每次行动</option>
                  <option value="round">每回合</option>
                  <option value="game">整局</option>
                </select>
                <Stepper
                  label="次数"
                  min={1}
                  max={20}
                  value={a.limit ?? 1}
                  onChange={f.must(`${base}.limit`)}
                />
              </span>
            </Row>
            <Plan
              base={base}
              rows={[
                ["when", "什么时候能用", "cond"],
                ["text", "给玩家看的说明", "long"],
              ]}
            />
            <div className="mk-goto">
              <EffectButton path={`${base}.do`} go={go} />
            </div>
          </div>
        );
      })}
      <button
        type="button"
        className="mk-wide"
        onClick={() =>
          set(
            "scenario.actions",
            add(list, {
              id: freeId("action", new Set(list?.map((a) => a.id))),
              label: "摆摊 · 2 个基础资源换 5 金券",
              timing: "quick",
              per: "round",
              when: "me.basicTotal >= 2",
              text: "每回合一次：支付任意 2 个基础资源，获得 5 金券。",
              do: [
                { do: "payBasic", count: 2 },
                { do: "gain", res: { cash: 5 } },
              ],
            }),
          )
        }
      >
        ＋ 加一个行动
      </button>
    </Section>
  );
}
function Scores({ list }: { list: ScenarioDef["scores"] }) {
  const { set } = useEditing();
  const taken = new Set(list?.map((v) => v.name));
  let name = "剧本得分";
  for (let n = 2; taken.has(name); n++) name = `剧本得分 ${n}`;
  return (
    <Section
      title="终局计分"
      hint="打完以后每名玩家各算一遍"
      start={!!list?.length}
    >
      {list?.map((v, i) => (
        <div key={i} className="mk-action">
          <Head path={`scenario.scores.${i}`} name={v.name || "计分项"} />
          <Plan
            base={`scenario.scores.${i}`}
            rows={[
              ["name", "名字", "text"],
              ["points", "多少分", "field"],
              ["when", "什么条件下", "cond"],
              ["text", "给玩家看的说明", "long"],
            ]}
          />
        </div>
      ))}
      <button
        type="button"
        className="mk-wide"
        onClick={() =>
          set(
            "scenario.scores",
            add(list, {
              name,
              points: "count(me.facilities)",
              text: "城市里每个设施得 1 分。",
            }),
          )
        }
      >
        ＋ 加一项计分
      </button>
    </Section>
  );
}
/** How many events of each colour the maps need, and how many there are. */
function EventNeeds({
  cards,
  maps,
}: {
  cards: EventDef[];
  maps: ScenarioDef["maps"];
}) {
  const lines = TIERS.map(([tier, name]) => {
    const boards = maps?.length ? maps : [boardFor(3), boardFor(4)];
    const need = boards.map(
      (b) => b.nodes.filter((v) => v.tier === tier).length,
    );
    const have = cards
      .filter((c) => c.tier === tier)
      .reduce((n, c) => n + (c.copies ?? 1), 0);
    return {
      name,
      have,
      need: Math.max(...need),
      least: Math.min(...need),
    };
  });
  return (
    <p className="mk-need">
      {lines.map((v) => (
        <span key={v.name} className={v.have < v.least ? "mk-bad" : ""}>
          {v.name} {v.have} 张（要 {v.least}
          {v.need > v.least &&
            `，${maps?.length ? "大一点的地图" : "四人局"}要 ${v.need}`}
          ）{" "}
        </span>
      ))}
    </p>
  );
}
function Events({ go, events }: { go: Go; events: ScenarioDef["events"] }) {
  const { def, set, pack } = useEditing();
  const f = useField();
  const cards = events?.cards ?? [];
  const put = (card: EventDef) =>
    set("scenario.events", {
      ...events,
      cards: [...cards, { ...card, id: freeId(card.id, idsOf(pack)) }],
    });
  return (
    <Section title="探索事件" hint={`${cards.length} 张`} start={!!events}>
      <Tick
        label="只用这里写的，不放官方事件"
        value={events?.only}
        onChange={(v) =>
          set(
            "scenario.events",
            v || cards.length
              ? { ...(v ? { only: v } : {}), cards }
              : undefined,
          )
        }
      />
      {events?.only && <EventNeeds cards={cards} maps={def.scenario!.maps} />}
      {cards.map((c, i) => {
        const base = `scenario.events.cards.${i}`;
        return (
          <details key={c.id} className="mk-section wide">
            <summary>
              <b>{c.name || "没有名字"}</b>
              <small>
                {TIERS.find(([id]) => id === c.tier)?.[1]} · {c.options.length}{" "}
                个选项
              </small>
            </summary>
            <div className="mk-form">
              <Head path={base} name={c.name || "没有名字"} />
              <FaceCard path={base} />
              <Plan base={base} rows={[["name", "名字", "text"]]} />
              <Pick
                path={`${base}.tier`}
                label="放在哪种颜色的资源点"
                options={TIERS}
              />
              <Pick
                path={`${base}.resource`}
                label="资源点产出"
                options={KINDS_OF_ORE}
              />
              <Row label="每次产出几个" path={`${base}.amount`}>
                <Stepper
                  label="每次产出几个"
                  min={1}
                  max={5}
                  value={c.amount}
                  onChange={f.must(`${base}.amount`)}
                />
              </Row>
              <Row label="放几张" path={`${base}.copies`}>
                <Stepper
                  label="放几张"
                  min={1}
                  max={8}
                  value={c.copies ?? 1}
                  onChange={f.must(`${base}.copies`)}
                />
              </Row>
              {def.scenario!.goods?.map((g) => (
                <Row
                  key={g.id}
                  label={`另外产出${g.name}`}
                  path={`${base}.goods.${g.id}`}
                >
                  <Stepper
                    label={`另外产出${g.name}`}
                    min={0}
                    max={20}
                    value={c.goods?.[g.id] ?? 0}
                    onChange={(n) => {
                      const { [g.id]: _, ...rest } = c.goods ?? {};
                      const next = n ? { ...rest, [g.id]: n } : rest;
                      set(
                        `${base}.goods`,
                        Object.keys(next).length ? next : undefined,
                      );
                    }}
                  />
                </Row>
              ))}
              {c.options.map((o, n) => {
                const spot = `${base}.options.${n}`;
                return (
                  <div key={n} className="mk-event-option">
                    <Plan
                      base={spot}
                      rows={[
                        ["label", `选项 ${n + 1}`, "text"],
                        ["when", "什么条件下能选", "cond"],
                        ["cost", "支付", "res"],
                        ["gain", "获得", "res"],
                      ]}
                    />
                    <div className="mk-goto">
                      <EffectButton
                        path={`${spot}.do`}
                        label="然后做"
                        go={go}
                      />
                      {c.options.length > 1 && (
                        <button
                          type="button"
                          className="none"
                          onClick={() => set("", removeAt(def, spot))}
                        >
                          删除这个选项
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {c.options.length < 6 && (
                <button
                  type="button"
                  className="mk-wide"
                  onClick={() =>
                    set(`${base}.options`, [
                      ...c.options,
                      { label: "获得 3 金券", gain: { cash: 3 } },
                    ])
                  }
                >
                  ＋ 加一个选项
                </button>
              )}
            </div>
          </details>
        );
      })}
      <button
        type="button"
        className="mk-wide"
        onClick={() =>
          put({
            id: "event",
            name: "新事件",
            tier: "green",
            resource: "rock",
            amount: 1,
            options: [
              { label: "获得 5 金券", gain: { cash: 5 } },
              { label: "获得 2 源石", gain: { ore: 2 } },
            ],
          })
        }
      >
        ＋ 加一个事件
      </button>
      <Row label="从官方事件抄一份来改" wide>
        <span className="mk-formula-line">
          <select
            aria-label="从官方事件抄一份"
            value=""
            onChange={(e) => {
              const found = officialEvents().find(
                (v) => v.id === e.target.value,
              );
              if (found) put(found);
            }}
          >
            <option value="" disabled hidden>
              选一张…
            </option>
            {TIERS.map(([tier, name]) => (
              <optgroup key={tier} label={name}>
                {officialEvents()
                  .filter((v) => v.tier === tier)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              const taken = idsOf(pack);
              set("scenario.events", {
                only: true,
                cards: [
                  ...cards,
                  ...officialEvents().map((card) => {
                    const id = freeId(card.id, taken);
                    taken.add(id);
                    return { ...card, id };
                  }),
                ].slice(0, 40),
              });
            }}
          >
            22 张全抄过来
          </button>
        </span>
      </Row>
    </Section>
  );
}
function Awards({ go, awards }: { go: Go; awards: ScenarioDef["awards"] }) {
  const { set, pack } = useEditing();
  const f = useField();
  const cards = awards?.cards ?? [];
  return (
    <Section
      title="授勋"
      hint="梅兰德 4 级时选的牌，要开感染者之城"
      start={!!awards}
    >
      <Tick
        label="只用这里写的，不放官方授勋"
        value={awards?.only}
        onChange={(v) =>
          set(
            "scenario.awards",
            v || cards.length
              ? { ...(v ? { only: v } : {}), cards }
              : undefined,
          )
        }
      />
      {cards.map((c, i) => {
        const base = `scenario.awards.cards.${i}`;
        return (
          <div key={c.id} className="mk-action">
            <Head path={base} name={c.name || "没有名字"} />
            <FaceCard path={base} />
            <Plan
              base={base}
              rows={[
                ["name", "名字", "text"],
                ["text", "给玩家看的说明", "long"],
              ]}
            />
            <Tick
              label="留到终局能得分"
              value={c.points !== undefined}
              onChange={(v) => set(`${base}.points`, v ? 1 : undefined)}
            />
            {c.points !== undefined && (
              <Plan base={base} rows={[["points", "得几分", "field"]]} />
            )}
            <Tick
              label="可以作为快速行动弃掉它"
              value={!!c.use}
              onChange={(v) =>
                set(
                  `${base}.use`,
                  v
                    ? {
                        label: "放置 1 个影响力",
                        do: [{ do: "place" }],
                      }
                    : undefined,
                )
              }
            />
            {c.use && (
              <Plan
                base={`${base}.use`}
                rows={[
                  ["label", "弃掉时的按钮文字", "text"],
                  ["when", "什么条件下能弃", "cond"],
                ]}
              />
            )}
            <div className="mk-goto">
              <EffectButton path={`${base}.take`} label="拿到时" go={go} />
              <EffectButton
                path={`${base}.cleanup`}
                label="留着时，每次收尾"
                go={go}
              />
              {c.use && (
                <EffectButton path={`${base}.use.do`} label="弃掉时" go={go} />
              )}
            </div>
          </div>
        );
      })}
      <button
        type="button"
        className="mk-wide"
        onClick={() =>
          f.must("scenario.awards")({
            ...awards,
            cards: add<AwardDef>(cards, {
              id: freeId("award", idsOf(pack)),
              name: "新授勋",
              text: "拿到时获得 5 金券。",
              take: [{ do: "gain", res: { cash: 5 } }],
            }),
          })
        }
      >
        ＋ 加一张授勋
      </button>
    </Section>
  );
}
