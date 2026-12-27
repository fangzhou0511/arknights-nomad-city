import { useState, type ReactNode } from "react";
import { Commands } from "./Commands.tsx";
import { Entities } from "./Entities.tsx";
import { StrategyEditor } from "./StrategyEditor.tsx";
import { Overrides } from "./Overrides.tsx";
import { Statuses } from "./Statuses.tsx";
import { ComponentEditor } from "./ComponentEditor.tsx";
import { SignalEditor } from "./SignalEditor.tsx";
import { Reactions } from "./Reactions.tsx";
import { Decks } from "./Decks.tsx";
import { PanelEditor } from "./PanelEditor.tsx";
import { EconomyEditor } from "./Economy.tsx";
import { Variables } from "./Variables.tsx";
import { ask } from "../components/Ask.tsx";
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import type {
  FacilityDef,
  PatternDef,
  RoleDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import {
  ConditionEditor,
  Num,
  Picture,
  Resources,
  Row,
  Stepper,
  Text,
  Tick,
  useEditing,
  Words,
} from "./fields.tsx";
import {
  at,
  fitsCity,
  freeId,
  idsOf,
  newOwnFacility,
  newRole,
  removeAt,
  renamed,
  slotsOf,
} from "./model.ts";
import {
  alsoHere,
  dilemmaPath,
  ROUNDS,
  sharedBlocks,
  sideBlocks,
  sideName,
  sidePath,
  type SideOf,
} from "./dilemma.ts";
import { CardText } from "./CardText.tsx";
import { FaceCard, Thumb } from "./FaceEditor.tsx";
import { templatesOf } from "./templates.ts";
import { TemplateButton } from "./TemplateWindow.tsx";
import { SkillTabs } from "./Skills.tsx";
import { openTab, skillsOf } from "./skills.ts";
import { PiecesForm, PlansForm } from "./PieceForm.tsx";
import { ScenarioForm } from "./ScenarioForm.tsx";
import { explainField } from "./words.ts";

const COLORS = [
  ["red", "红"],
  ["yellow", "黄"],
  ["blue", "蓝"],
  ["wild", "彩色"],
] as const;
export function Section({
  anchor,
  title,
  hint,
  children,
  extra,
  start = true,
}: {
  anchor?: string;
  title: string;
  hint?: string;
  children: ReactNode;
  extra?: ReactNode;
  start?: boolean;
}) {
  return (
    <details className="mk-section" data-project={anchor} open={start}>
      <summary>
        <b>{title}</b>
        {hint && <small>{hint}</small>}
        {extra}
      </summary>
      <div className="mk-form">{children}</div>
    </details>
  );
}
/** Reads and writes one field of the card by its path. */
export function useField() {
  const { def, set } = useEditing();
  return {
    get: (path: string) => at(def, path),
    put: (path: string) => (v: unknown) => set(path, v === "" ? undefined : v),
    must: (path: string) => (v: unknown) => set(path, v),
  };
}
type Kind =
  "text" | "long" | "words" | "num" | "field" | "cond" | "flag" | "res";
/** A plain list of settings, for the parts that need nothing special. */
export function Plan({
  base,
  rows,
  names = [],
}: {
  base: string;
  rows: [key: string, label: string, kind: Kind, hint?: string][];
  names?: string[];
}) {
  const f = useField();
  return rows.map(([key, label, kind, hint]) => {
    const path = `${base}.${key}`;
    const value = f.get(path);
    const props = { label, names, value };
    const editor =
      kind === "text" || kind === "long" ? (
        <Text {...props} long={kind === "long"} onChange={f.put(path)} />
      ) : kind === "words" ? (
        <Words {...props} onChange={f.put(path)} />
      ) : kind === "num" ? (
        <Stepper
          {...props}
          value={Number(value) || 0}
          onChange={f.must(path)}
        />
      ) : kind === "flag" ? (
        <Tick {...props} onChange={(v) => f.must(path)(v || undefined)} />
      ) : kind === "res" ? (
        <Resources {...props} onChange={f.must(path)} />
      ) : kind === "cond" ? (
        <ConditionEditor {...props} onChange={f.put(path)} />
      ) : (
        <Num {...props} onChange={f.must(path)} />
      );
    return (
      <Row
        key={key}
        label={kind === "flag" ? "" : label}
        hint={hint}
        path={path}
        wide={kind === "long" || kind === "cond" || kind === "words"}
      >
        {editor}
      </Row>
    );
  });
}

/** The settings of one card, or of the whole entry if it is one card. */
export function Face({
  go,
  card,
}: {
  go: (slot: string) => void;
  card?: string;
}) {
  const { def, set } = useEditing();
  const f = useField();
  const show = (id: string) => !card || card === id;
  // Cards that come with a board have the common settings there.
  const main = card ? show("expert") || show("company") : true;
  const alone = !def.expert && !def.company;
  if (!main && !alone)
    return (
      <>
        {def.roles?.map(
          (r, i) =>
            show(`roles.${i}`) && (
              <RoleForm key={r.id} role={r} index={i} go={go} />
            ),
        )}
        {def.facilities?.map(
          (v, i) =>
            show(`facilities.${i}`) && (
              <FacilityForm key={v.id} card={v} index={i} go={go} />
            ),
        )}
        {def.patterns?.map(
          (p, i) =>
            show(`patterns.${i}`) && (
              <PatternForm key={p.id} card={p} index={i} go={go} />
            ),
        )}
      </>
    );
  return (
    <>
      <Section title="这一项">
        <Row label="名字" path="name">
          <Text
            label="名字"
            max={24}
            value={def.name}
            onChange={(v) => set("", renamed(def, v))}
          />
        </Row>
        <Row
          label={
            def.scenario
              ? "副标题（跟在名字下面，直说改了什么）"
              : "一句说明（选卡时看到）"
          }
          path="note"
        >
          <Text
            label="说明"
            max={200}
            value={def.note}
            onChange={f.put("note")}
          />
        </Row>
      </Section>
      {def.scenario && <ScenarioForm go={go} />}
      {def.expert && <ExpertForm go={go} />}
      {def.company && <CompanyForm go={go} />}
      {alone &&
        def.roles?.map(
          (r, i) =>
            show(`roles.${i}`) && (
              <RoleForm key={r.id} role={r} index={i} go={go} />
            ),
        )}
      {(def.kind === "company" || def.kind === "entrepreneur") && (
        <AddRole go={go} />
      )}
      {alone &&
        def.facilities?.map(
          (v, i) =>
            show(`facilities.${i}`) && (
              <FacilityForm key={v.id} card={v} index={i} go={go} />
            ),
        )}
      {(def.kind === "facility" && !def.replaces) ||
      def.kind === "entrepreneur" ||
      def.kind === "company" ? (
        <AddFacility go={go} />
      ) : null}
      {alone &&
        def.patterns?.map(
          (p, i) =>
            show(`patterns.${i}`) && (
              <PatternForm key={p.id} card={p} index={i} go={go} />
            ),
        )}
      {!def.expert && <PiecesForm go={go} />}
    </>
  );
}
function Effects({
  prefix,
  go,
}: {
  prefix: string;
  go: (slot: string) => void;
}) {
  const { def } = useEditing();
  const slots = slotsOf(def).filter(
    (s) =>
      s.path.startsWith(`${prefix}.`) &&
      (!s.optional || at(def, s.path) !== undefined),
  );
  return (
    <Row label="效果" wide>
      <div className="mk-goto">
        {slots.map((s) => {
          const v = at(def, s.path);
          return (
            <button type="button" key={s.path} onClick={() => go(s.path)}>
              {s.label}
              <small>
                {v === "original" ? "沿用官方" : `${v?.length ?? 0} 块积木`}
              </small>
            </button>
          );
        })}
      </div>
    </Row>
  );
}
const endsStaying = (blocks: unknown): boolean =>
  JSON.stringify(blocks ?? "").includes('"do":"stay"');
const once = (blocks: unknown): boolean =>
  JSON.stringify(blocks ?? "").includes('"do":"retire"');

/** Texts and conditions of a role; `part` leaves only those of one effect. */
export function RoleTexts({
  index,
  part,
}: {
  index: number;
  part?: "strategy" | "tactic" | "lasting";
}) {
  const { def, set } = useEditing();
  const f = useField();
  const base = `roles.${index}`;
  const r = def.roles![index];
  const type =
    r.tactic === "original"
      ? "original"
      : endsStaying(r.tactic)
        ? "stay"
        : once(r.tactic)
          ? "once"
          : "use";
  function setType(next: string) {
    const rest = (r.tactic as Block[]).filter(
      (b) => b.do !== "stay" && b.do !== "retire",
    );
    set(`${base}.tactic`, [
      ...rest,
      ...(next === "stay"
        ? [{ do: "stay", marks: 3 }]
        : next === "once"
          ? [{ do: "retire" }]
          : []),
    ]);
  }
  const strategy = !part || part === "strategy";
  const tactic = !part || part === "tactic";
  return (
    <>
      {strategy && (
        <Row label="策略文字" path={`${base}.strategyText`} wide>
          <CardText path={`${base}.strategyText`} label="策略文字" max={300} />
        </Row>
      )}
      {(tactic || part === "lasting") && (
        <Row label="计谋文字" path={`${base}.tacticText`} wide>
          <CardText path={`${base}.tacticText`} label="计谋文字" max={300} />
        </Row>
      )}
      {tactic && (
        <Row label="计谋用完以后">
          {type === "original" ? (
            <span>和官方卡一样</span>
          ) : (
            <select
              aria-label="计谋用完以后"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="use">进弃牌区</option>
              <option value="stay">持续留场</option>
              <option value="once">移出游戏（一次性）</option>
            </select>
          )}
        </Row>
      )}
      {(part ? part === "lasting" : type === "stay") && (
        <>
          <Row
            label="留场时显示什么"
            hint="例如 影响力 {marks}"
            path={`${base}.lasting.status`}
          >
            <Words
              label="留场时显示什么"
              names={["marks"]}
              value={r.lasting?.status}
              onChange={f.put(`${base}.lasting.status`)}
            />
          </Row>
          <Row label="标记最多几个" path={`${base}.lasting.cap`}>
            <span className="mk-formula-line">
              <Tick
                label="有上限"
                value={r.lasting?.cap !== undefined}
                onChange={(v) =>
                  f.must(`${base}.lasting.cap`)(v ? 3 : undefined)
                }
              />
              {typeof r.lasting?.cap === "number" && (
                <Stepper
                  label="标记上限"
                  min={1}
                  value={r.lasting.cap}
                  onChange={f.must(`${base}.lasting.cap`)}
                />
              )}
            </span>
          </Row>
          <Row label="">
            <Tick
              label="标记用光就进弃牌区"
              value={r.lasting?.discardAtZero}
              onChange={(v) =>
                f.must(`${base}.lasting.discardAtZero`)(v || undefined)
              }
            />
          </Row>
        </>
      )}

      {strategy && (
        <Row label="什么时候能用策略" path={`${base}.canStrategy`} wide>
          <ConditionEditor
            label="什么时候能用策略"
            names={[]}
            value={r.canStrategy}
            onChange={f.put(`${base}.canStrategy`)}
          />
        </Row>
      )}
      {tactic && (
        <Row label="什么时候能用计谋" path={`${base}.canTactic`} wide>
          <ConditionEditor
            label="什么时候能用计谋"
            names={[]}
            value={r.canTactic}
            onChange={f.put(`${base}.canTactic`)}
          />
        </Row>
      )}
    </>
  );
}
function RoleForm({
  role: r,
  index,
  go,
}: {
  role: RoleDef;
  index: number;
  go: (slot: string) => void;
}) {
  const { def } = useEditing();
  const f = useField();
  const base = `roles.${index}`;
  const alone = def.kind === "role" && !index;
  return (
    <Section
      title={alone ? "角色牌" : `角色牌 · ${r.name}`}
      hint={alone ? undefined : "附带的牌"}
      extra={!alone && <Remove path={base} name={r.name} />}
    >
      <FaceCard path={base}>
        <TemplateButton path={alone ? undefined : base} />
      </FaceCard>
      {!alone && (
        <Row label="牌名" path={`${base}.name`}>
          <Text
            label="牌名"
            max={24}
            value={r.name}
            onChange={f.must(`${base}.name`)}
          />
        </Row>
      )}
      {def.kind === "role" && index > 0 && (
        <Row label="" hint="和流形一样，每回合可以在角色牌之外多盖放一张">
          <Tick
            label="开局不在牌库里，由效果发到手上"
            value={r.extra}
            onChange={(v) => f.must(`${base}.extra`)(v || undefined)}
          />
        </Row>
      )}
      <RoleTexts index={index} />
      <Effects prefix={base} go={go} />
    </Section>
  );
}
function Remove({ path, name }: { path: string; name: string }) {
  const { def, set } = useEditing();
  return (
    <button
      type="button"
      className="mk-x"
      aria-label={`删除${name}`}
      onClick={async (e) => {
        e.preventDefault();
        if (!(await ask({ title: `删除「${name}」？`, yes: "删除" }))) return;
        const id = at(def, path).id;
        const next = structuredClone(removeAt(def, path));
        // Lists that named the card let go of it as well.
        if (next.expert?.attached)
          next.expert.attached = next.expert.attached.filter((v) => v !== id);
        for (const deck of Object.values(next.company?.decks ?? {}))
          deck.roles = deck.roles.filter((v) => v !== id);
        for (const key of ["roles", "facilities"] as const)
          if (next[key] && !next[key].length) delete next[key];
        set("", next);
      }}
    >
      ×
    </button>
  );
}
function AddRole({ go }: { go: (slot: string) => void }) {
  const { def, set, pack } = useEditing();
  return (
    <button
      type="button"
      className="mk-wide"
      onClick={() => {
        const id = freeId(`${def.id}-role`.slice(0, 26), idsOf(pack));
        const role = newRole(id, `专属角色 ${(def.roles?.length ?? 0) + 1}`);
        const next = { ...def, roles: [...(def.roles ?? []), role] };
        if (next.expert)
          next.expert = {
            ...next.expert,
            attached: [...(next.expert.attached ?? []), id],
          };
        set("", next);
        go(`card.roles.${next.roles.length - 1}`);
      }}
    >
      ＋ 附带一张专属角色牌
    </button>
  );
}
function AddFacility({ go }: { go: (slot: string) => void }) {
  const { def, set, pack } = useEditing();
  const alone = def.kind === "facility";
  function add(card: Omit<FacilityDef, "id">) {
    const id = freeId(`${def.id}-b`.slice(0, 26), idsOf(pack));
    set("facilities", [...(def.facilities ?? []), { ...card, id }]);
    go(`card.facilities.${def.facilities?.length ?? 0}`);
  }
  const own = (
    <button
      type="button"
      className="mk-wide"
      onClick={() => {
        const last = def.facilities?.at(-1);
        add(alone && last ? structuredClone(last) : newOwnFacility());
      }}
    >
      {alone ? "＋ 再加一种颜色或版本" : "＋ 附带一种专属设施"}
    </button>
  );
  if (alone) return own;
  return (
    <>
      {own}
      <Row
        label="照官方设施附带一种"
        hint="连效果一起搬来再改，不进牌堆。怎么建到城市里：放进「开局就有的图纸」，或用「建设设施」的「指定建哪张」"
        wide
      >
        <select
          aria-label="照官方设施附带一种"
          value=""
          onChange={(e) => {
            const from = templatesOf("facility").find(
              (t) => t.id === e.target.value,
            )!;
            add({
              ...structuredClone(from.card.facilities![0]),
              copies: 0,
              special: true,
            });
          }}
        >
          <option value="" disabled hidden>
            （挑一张官方设施）
          </option>
          {templatesOf("facility").map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}（{t.shows}）
            </option>
          ))}
        </select>
      </Row>
    </>
  );
}
function FacilityForm({
  card: c,
  index,
  go,
}: {
  card: FacilityDef;
  index: number;
  go: (slot: string) => void;
}) {
  const { def, set } = useEditing();
  const f = useField();
  const base = `facilities.${index}`;
  const several = def.facilities!.length > 1 || def.kind !== "facility";
  return (
    <Section
      title={several ? `设施 · ${c.name}` : "设施牌"}
      extra={several && <Remove path={base} name={c.name} />}
    >
      <FaceCard path={base}>
        <TemplateButton
          path={def.kind === "facility" && !index ? undefined : base}
        />
      </FaceCard>
      {several && (
        <Row label="牌名" path={`${base}.name`}>
          <Text
            label="牌名"
            max={24}
            value={c.name}
            onChange={f.must(`${base}.name`)}
          />
        </Row>
      )}
      <Row label="颜色" path={`${base}.color`}>
        <div className="mk-seg" role="group" aria-label="颜色">
          {COLORS.map(([id, name]) => (
            <button
              type="button"
              key={id}
              className={`c-${id}`}
              aria-pressed={c.color === id}
              onClick={() => set(`${base}.color`, id)}
            >
              {name}
            </button>
          ))}
        </div>
      </Row>
      <Row label="资源造价" path={`${base}.cost`} wide>
        <Resources
          fixed
          names={[]}
          label="资源造价"
          value={c.cost}
          onChange={f.must(`${base}.cost`)}
        />
      </Row>
      <Row label="金券造价" path={`${base}.cashCost`}>
        <Stepper
          label="金券造价"
          max={99}
          value={c.cashCost}
          onChange={f.must(`${base}.cashCost`)}
        />
      </Row>
      <Row label="分数" path={`${base}.points`}>
        <Stepper
          label="分数"
          min={-5}
          max={20}
          value={c.points}
          onChange={f.must(`${base}.points`)}
        />
      </Row>
      <Row
        label="张数"
        hint={
          c.copies ? undefined : "0 张：不进牌堆，要由效果或企业家的图纸来建"
        }
        path={`${base}.copies`}
      >
        <Stepper
          label="张数"
          min={c.special ? 0 : 1}
          max={8}
          value={c.copies}
          onChange={f.must(`${base}.copies`)}
        />
      </Row>
      <Row label="" path={`${base}.unique`}>
        <Tick
          label="每座城市只能有一张"
          value={c.unique}
          onChange={(v) => f.must(`${base}.unique`)(v || undefined)}
        />
      </Row>
      <Row label="牌面文字" path={`${base}.text`} wide>
        <CardText path={`${base}.text`} label="牌面文字" max={600} />
      </Row>
      <Row
        label="会变的造价"
        hint="不填就用上面的固定价格"
        path={`${base}.price`}
        wide
      >
        <Resources
          names={["rock", "ore", "iron", "cash"]}
          label="会变的造价"
          value={c.price}
          onChange={(v) =>
            f.must(`${base}.price`)(
              v && typeof v === "object" && Object.keys(v).length
                ? v
                : undefined,
            )
          }
        />
      </Row>
      <Effects prefix={base} go={go} />
      {c.entry === undefined && (
        <button
          type="button"
          className="mk-link"
          onClick={() => {
            set(`${base}.entry`, []);
            go(`${base}.entry`);
          }}
        >
          ＋ 加入场效果
        </button>
      )}
    </Section>
  );
}
function PatternForm({
  card: p,
  index,
  go,
}: {
  card: PatternDef;
  index: number;
  go: (slot: string) => void;
}) {
  const { def, set } = useEditing();
  const f = useField();
  const base = `patterns.${index}`;
  const [brush, setBrush] = useState<string>("red");
  const cell = (row: number, col: number) =>
    p.shape.find(([r, c]) => r === row && c === col)?.[2] as string | undefined;
  function paint(row: number, col: number) {
    const now = cell(row, col);
    const rest = p.shape.filter(([r, c]) => r !== row || c !== col);
    set(`${base}.shape`, now === brush ? rest : [...rest, [row, col, brush]]);
  }
  const brushes: [string, string][] = [
    ["red", "红"],
    ["yellow", "黄"],
    ["blue", "蓝"],
    ["red|yellow", "红/黄"],
    ["red|blue", "红/蓝"],
    ["yellow|blue", "黄/蓝"],
    ["red|yellow|blue", "任意"],
    ["wild", "只能彩色"],
  ];
  return (
    <Section title="样式牌">
      <FaceCard path={base}>
        {def.kind === "pattern" && !index && <TemplateButton />}
      </FaceCard>
      <Row label="图形" path={`${base}.shape`} wide>
        <div className="mk-shape">
          <div className="mk-seg" role="group" aria-label="画笔颜色">
            {brushes.map(([id, name]) => (
              <button
                type="button"
                key={id}
                aria-pressed={brush === id}
                onClick={() => setBrush(id)}
              >
                <i style={{ background: swatch(id) }} />
                {name}
              </button>
            ))}
          </div>
          <div className="mk-grid4">
            {Array.from({ length: 16 }, (_, i) => {
              const [row, col] = [Math.floor(i / 4), i % 4];
              const v = cell(row, col);
              return (
                <button
                  type="button"
                  key={i}
                  aria-label={`第 ${row + 1} 行第 ${col + 1} 列${v ? "，已填" : ""}`}
                  style={v ? { background: swatch(v) } : undefined}
                  onClick={() => paint(row, col)}
                />
              );
            })}
          </div>
          <small>选颜色后点格子，再点一次擦掉。城市宽 3 格、高 4 格。</small>
          {p.shape.length > 0 && !fitsCity(p.shape) && (
            <em className="mk-bad">
              这个图形怎么转都放不进城市（中间还有核心指挥塔），没人能宣告它。
            </em>
          )}
        </div>
      </Row>
      <Row label="等级" path={`${base}.level`}>
        <div className="mk-seg" role="group" aria-label="等级">
          {([1, 2] as const).map((v) => (
            <button
              type="button"
              key={v}
              disabled={!!def.replaces}
              aria-pressed={p.level === v}
              onClick={() => set(`${base}.level`, v)}
            >
              {v} 级
            </button>
          ))}
        </div>
      </Row>
      <Row label="宣告得分" path={`${base}.score`}>
        <Stepper
          label="宣告得分"
          max={30}
          value={p.score}
          onChange={f.must(`${base}.score`)}
        />
      </Row>
      <Row label="牌面文字" path={`${base}.description`} wide>
        <Text
          long
          label="牌面文字"
          max={300}
          value={p.description}
          onChange={f.must(`${base}.description`)}
        />
      </Row>
      {p.special !== undefined && (
        <Row label="发动特殊行动要付" path={`${base}.cost`} wide>
          <Resources
            fixed
            names={[]}
            label="发动特殊行动要付"
            value={p.cost}
            onChange={(v) =>
              f.must(`${base}.cost`)(v && Object.keys(v).length ? v : undefined)
            }
          />
        </Row>
      )}
      <Effects prefix={base} go={go} />
      {p.special === undefined && (
        <button
          type="button"
          className="mk-link"
          onClick={() => {
            set(`${base}.special`, []);
            go(`${base}.special`);
          }}
        >
          ＋ 加特殊行动
        </button>
      )}
    </Section>
  );
}
const HEX: Record<string, string> = {
  red: "#a7402f",
  yellow: "#cfa135",
  blue: "#3b6f97",
};
/** The same looks as on the card; see cell() in face/draw.ts. */
function swatch(v: string) {
  if (v === "wild")
    return "linear-gradient(135deg, #d98273, #e2c172, #9ec07a, #79b5c3, #988dbc)";
  const all = v.split("|");
  const part = 100 / all.length;
  return `linear-gradient(135deg, ${all
    .map((c, i) => `${HEX[c]} ${i * part}% ${(i + 1) * part}%`)
    .join(", ")})`;
}
function CompanyForm({ go }: { go: (slot: string) => void }) {
  const { def, set } = useEditing();
  const f = useField();
  const c = def.company!;
  const slots = slotsOf(def).filter((s) => s.path.startsWith("company."));
  return (
    <Section title="合作企业">
      <FaceCard path="company">
        <TemplateButton />
      </FaceCard>
      <Row
        label="各级说明"
        hint="一行一条，写成「1 级：……」或「2 级升级奖励：……」，牌桌会按级显示。"
        path="company.text"
        wide
      >
        <CardText path="company.text" label="各级说明" max={600} />
      </Row>
      <Row label="每一级" wide>
        <div className="mk-levels">
          {["1", "2", "3", "4", "5"].map((level) => (
            <div key={level}>
              <b>{level}</b>
              {(["effects", "rewards"] as const).map((part) => {
                const path = `company.${part}.${level}`;
                const v = at(def, path);
                if (part === "rewards" && level === "1")
                  return <span key={part} />;
                if (part === "rewards" && c.decks?.[level])
                  return <span key={part}>奖励：抽一张专属角色</span>;
                return (
                  <button
                    type="button"
                    key={part}
                    className={v === undefined ? "none" : ""}
                    onClick={() => {
                      if (v === undefined) set(path, []);
                      go(path);
                    }}
                  >
                    {part === "effects" ? "特效" : "奖励"}
                    <small>
                      {v === undefined
                        ? "没有，点击添加"
                        : v === "original"
                          ? "沿用官方"
                          : `${v.length} 块积木`}
                    </small>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </Row>
      <Row
        label="最高能到几级"
        hint="可以写式子，例如 min(round, 5)"
        path="company.limit"
      >
        <Num
          label="最高能到几级"
          names={["round"]}
          start={5}
          value={c.limit}
          onChange={(v) => f.must("company.limit")(v === 5 ? undefined : v)}
        />
      </Row>
      {!!def.roles?.length && (
        <Row label="升级奖励抽专属角色" wide>
          <div className="mk-decks">
            {["2", "3", "4", "5"].map((level) => {
              const deck = c.decks?.[level];
              return (
                <div key={level}>
                  <Tick
                    label={`升到 ${level} 级时从牌堆抽一张`}
                    value={!!deck}
                    onChange={(v) => {
                      const decks = { ...c.decks };
                      if (v)
                        decks[level] = { label: "专属干员特派", roles: [] };
                      else delete decks[level];
                      const rewards = { ...c.rewards };
                      if (v) delete rewards[level];
                      set("company", {
                        ...c,
                        rewards,
                        decks: Object.keys(decks).length ? decks : undefined,
                      });
                    }}
                  />
                  {deck && (
                    <>
                      <Text
                        label="牌堆名字"
                        max={24}
                        value={deck.label}
                        onChange={f.must(`company.decks.${level}.label`)}
                      />
                      {def.roles!.map((r) => (
                        <Tick
                          key={r.id}
                          label={r.name}
                          value={deck.roles.includes(r.id)}
                          onChange={(v) =>
                            set(
                              `company.decks.${level}.roles`,
                              v
                                ? [...deck.roles, r.id]
                                : deck.roles.filter((x) => x !== r.id),
                            )
                          }
                        />
                      ))}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </Row>
      )}
      {!slots.length && null}
    </Section>
  );
}
/** One more action; `side` for one that comes with a side of a dilemma. */
/** One side of a dilemma at a glance, and the way to it. */
function SideTile({ side, go }: { side: SideOf; go: (slot: string) => void }) {
  const { def, base, problems } = useEditing();
  const path = dilemmaPath(side.round);
  const own = sideBlocks(def, side).length;
  const skills = skillsOf(def, side).filter((v) => v.type !== "now" || own);
  const also = alsoHere(def, side).length;
  const home = sidePath(def, side);
  const bad = problems.some((p) =>
    [`${path}.${side.half}`, home].some(
      (v) => p.at === `${base}.${v}` || p.at.startsWith(`${base}.${v}.`),
    ),
  );
  return (
    <button
      type="button"
      className="mk-tile"
      aria-label={`设置${sideName(side)}`}
      onClick={() => go(openTab(def, side))}
    >
      <Thumb path={path} half={side.half} scale={0.3} />
      <span>
        <b>
          {side.half.toUpperCase()} 面{bad && <em className="mk-bad"> !</em>}
        </b>
        <span>{at(def, `${path}.${side.half}`) || "还没有写文字"}</span>
        <small>
          {skills.length
            ? `${skills.length} 个技能：${skills.map((v) => v.kind).join("、")}`
            : also
              ? "效果写在几面共用里"
              : "还没有效果"}
          {skills.length > 0 && also > 0 && `，另有共用 ${also} 块`}
        </small>
      </span>
    </button>
  );
}
const COUNTER: [string, string, Kind, string?][] = [
  ["label", "标记叫什么", "text"],
  ["note", "说明", "long"],
  ["start", "开局有几个", "num", "占用自己的玩家标记"],
  [
    "keepsRemoved",
    "被移除的影响力可以存上来",
    "flag",
    "自己的影响力被移除或替换时，问要不要存到这张牌上",
  ],
];
function ExpertForm({ go }: { go: (slot: string) => void }) {
  const { def, set } = useEditing();
  const e = def.expert!;
  return (
    <>
      <Section title="企业家">
        <FaceCard path="expert">
          <TemplateButton />
        </FaceCard>
        <Picture
          optional
          label="头像"
          name={`${e.id}-avatar`}
          shape="square"
          value={e.avatar}
          onChange={(v) => set("expert.avatar", v)}
        />
        <Picture
          optional
          label="半身像"
          name={`${e.id}-bust`}
          shape="bust"
          value={e.bust}
          onChange={(v) => set("expert.bust", v)}
        />
      </Section>
      <Section title="四张抉择牌" hint="点一面，写它的文字和效果">
        {ROUNDS.map((round) => (
          <div key={round} className="mk-dilemma">
            <h4>第 {round} 回合</h4>
            {(["a", "b"] as const).map((half) => (
              <SideTile key={half} side={{ round, half }} go={go} />
            ))}
          </div>
        ))}
      </Section>
      <Section
        title="一直都有的技能"
        hint="不管抉择选了哪一面都有效。点进去改效果，类型在积木上面那条红色里换"
      >
        <div className="mk-skills" role="group" aria-label="一直都有的技能">
          <SkillTabs tab="" go={go} />
        </div>
        <Row label="四张抉择牌一起用的" wide>
          <div className="mk-goto">
            <button
              type="button"
              className={sharedBlocks(def).length ? "" : "none"}
              onClick={() => {
                if (!e.on?.dilemma) set("expert.on.dilemma", []);
                go("expert.on.dilemma");
              }}
            >
              几面共用的抉择效果
              <small>
                {sharedBlocks(def).length
                  ? `${sharedBlocks(def).length} 块积木`
                  : "＋ 添加"}
              </small>
            </button>
          </div>
        </Row>
      </Section>
      <PlansForm />
      <PiecesForm go={go} />
      <Section
        title="牌上的标记"
        hint="改规则、换造价这些，都在上面「一直都有的技能」里加积木"
        start={!!e.counter || !!e.attached?.length}
      >
        <Tick
          label="牌上可以放标记"
          value={!!e.counter}
          onChange={(v) =>
            set("expert.counter", v ? { label: "标记", note: "" } : undefined)
          }
        />
        <small>用「增减企业家牌上的标记」改数量</small>
        {!!e.counter && <Plan base="expert.counter" rows={COUNTER} />}
        {!!e.attached?.length && (
          <Plan
            base="expert"
            rows={[
              ["handLabel", "专属角色牌怎么称呼", "text"],
              [
                "attachedReturn",
                "专属牌都弃了就收回时的记录",
                "words",
                "填了才会收回；{count} 是张数",
              ],
            ]}
            names={["count"]}
          />
        )}
      </Section>
    </>
  );
}

const ZONE_START: [string, string, unknown][] = [
  ["num", "一个数", 0],
  ["flag", "是或否", false],
  ["list", "一组东西", []],
  ["text", "一个名字", ""],
];
const startType = (v: unknown) =>
  Array.isArray(v)
    ? "list"
    : typeof v === "boolean"
      ? "flag"
      : typeof v === "string"
        ? "text"
        : v === null
          ? "text"
          : typeof v === "object"
            ? "keep"
            : "num";
/** Things a card remembers, formulas with a name, and pieces to use again. */
export function Notes({
  go,
  onLocate,
}: {
  go: (slot: string) => void;
  onLocate: (path: string) => void;
}) {
  const { def, set, say } = useEditing();
  const f = useField();
  const [zone, setZone] = useState("");
  const [formula, setFormula] = useState("");
  const [part, setPart] = useState("");
  const zones = Object.entries(def.zones ?? {}).filter(([, z]) => !z?.variable);
  const free = (name: string, table?: object) =>
    /^[^.\s'"]{1,24}$/.test(name) && !Object.hasOwn(table ?? {}, name);
  const drop = async (table: "zones" | "formulas" | "parts", name: string) => {
    if (
      !(await ask({
        title: `删除「${name}」？`,
        text: "用到它的地方会提示出错。",
        yes: "删除",
      }))
    )
      return;
    if (table === "parts" && def.components?.[name])
      return say("请先移除本段落的组件定义");
    if (table === "parts" && def.triggers?.some((v) => v.part === name))
      return say("请先在事件与触发器里改用其他段落");
    if (table === "parts" && def.listen?.includes(name))
      return say("请先在变量的跨卡联动里取消监听");
    const next = { ...(def[table] as Record<string, unknown>) };
    delete next[name];
    set(table, Object.keys(next).length ? next : undefined);
  };
  return (
    <>
      <div className="project-systems">
        <div data-project="commands">
          <Commands />
        </div>
        <div data-project="entities">
          <Entities />
        </div>
        <div data-project="strategy">
          <StrategyEditor />
        </div>
        <div data-project="overrides">
          <Overrides />
        </div>
        <div data-project="statuses">
          <Statuses />
        </div>
        <div data-project="signals">
          <SignalEditor />
        </div>
        <div data-project="reactions">
          <Reactions />
        </div>
        <div data-project="decks">
          <Decks />
        </div>
        <div data-project="panel">
          <PanelEditor />
        </div>
        <div data-project="economy">
          <EconomyEditor />
        </div>
      </div>
      <Section
        anchor="variables"
        title="变量"
        hint="有上下限的整数、开关，可按玩家或全桌记录"
      >
        <Variables onLocate={onLocate} />
      </Section>
      <Section
        anchor="zones"
        title="记录"
        hint="这张卡自己记住的数或东西，每名玩家各有一份"
      >
        {zones.map(([name, z]) => {
          const base = `zones.${name}`;
          const type = startType(z.start);
          return (
            <div key={name} className="mk-action">
              <h4>
                {name}
                <button
                  type="button"
                  className="mk-x"
                  aria-label={`删除记录${name}`}
                  onClick={() => drop("zones", name)}
                >
                  ×
                </button>
              </h4>
              <Row label="记什么" path={`${base}.start`}>
                <span className="mk-formula-line">
                  <select
                    aria-label="记什么"
                    value={type}
                    onChange={(e) =>
                      set(
                        `${base}.start`,
                        ZONE_START.find(([id]) => id === e.target.value)![2],
                      )
                    }
                  >
                    {ZONE_START.map(([id, text]) => (
                      <option key={id} value={id}>
                        {text}
                      </option>
                    ))}
                    {type === "keep" && (
                      <option value="keep">特别的内容</option>
                    )}
                  </select>
                  {type === "num" && (
                    <Stepper
                      label="开始是几"
                      value={Number(z.start) || 0}
                      onChange={f.must(`${base}.start`)}
                    />
                  )}
                </span>
              </Row>
              <Row
                label="显示在牌桌上叫什么"
                hint="不填就只记着，不显示"
                path={`${base}.label`}
              >
                <Text
                  label="显示名"
                  max={16}
                  value={z.label}
                  onChange={f.put(`${base}.label`)}
                />
              </Row>
              <Row label="谁能看到">
                <select
                  aria-label="谁能看到"
                  value={z.see ?? "all"}
                  onChange={(e) =>
                    set(
                      `${base}.see`,
                      e.target.value === "all" ? undefined : e.target.value,
                    )
                  }
                >
                  <option value="all">所有人</option>
                  <option value="self">只有自己（别人只看到数量）</option>
                </select>
              </Row>
              <Tick
                label="每回合结束时清空"
                value={z.round}
                onChange={(v) => f.must(`${base}.round`)(v || undefined)}
              />
              {type === "list" && (
                <>
                  <Tick
                    label="放的是玩家标记（算作用掉）"
                    value={z.markers}
                    onChange={(v) => f.must(`${base}.markers`)(v || undefined)}
                  />
                  <Tick
                    label="放的是设施（算作自己的）"
                    value={z.facilities}
                    onChange={(v) =>
                      f.must(`${base}.facilities`)(v || undefined)
                    }
                  />
                </>
              )}
            </div>
          );
        })}
        <Adder
          label="新记录的名字"
          value={zone}
          onValue={setZone}
          good={free(zone, def.zones)}
          onAdd={() => {
            set("zones", { ...def.zones, [zone]: { label: zone, start: 0 } });
            setZone("");
          }}
        />
      </Section>
      <Section
        anchor="parts"
        title="写好的段落"
        hint="几个地方都要用的积木，写一次，用「执行写好的一段」调用"
      >
        <div className="mk-goto">
          {Object.entries(def.parts ?? {}).map(([name, blocks]) => (
            <span key={name}>
              <button type="button" onClick={() => go(`parts.${name}`)}>
                {name}
                <small>{blocks.length} 块积木</small>
              </button>
              <button
                type="button"
                className="mk-x"
                aria-label={`删除段落${name}`}
                onClick={() => drop("parts", name)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <ComponentEditor go={go} />
        <Adder
          label="新段落的名字"
          value={part}
          onValue={setPart}
          good={free(part, def.parts)}
          onAdd={() => {
            set("parts", { ...def.parts, [part]: [] });
            setPart("");
            go(`parts.${part}`);
          }}
        />
      </Section>
      <Section
        anchor="formulas"
        title="起了名字的式子"
        hint="例如 富有 = me.cash >= 20，之后直接写「富有」"
        start={!!def.formulas}
      >
        {Object.entries(def.formulas ?? {}).map(([name, text]) => (
          <Row key={name} label={name} path={`formulas.${name}`} wide>
            <span className="mk-formula-line">
              <input
                className="mk-code"
                aria-label={`式子${name}`}
                spellCheck={false}
                value={text}
                onChange={(e) => set(`formulas.${name}`, e.target.value)}
              />
              <button
                type="button"
                className="mk-x"
                aria-label={`删除式子${name}`}
                onClick={() => drop("formulas", name)}
              >
                ×
              </button>
            </span>
            <small>{explainField(text)}</small>
          </Row>
        ))}
        <Adder
          label="新式子的名字"
          value={formula}
          onValue={setFormula}
          good={
            /^[\p{L}_][\p{L}\p{N}_]{0,23}$/u.test(formula) &&
            free(formula, def.formulas)
          }
          onAdd={() => {
            set("formulas", { ...def.formulas, [formula]: "me.cash" });
            setFormula("");
          }}
        />
      </Section>
    </>
  );
}
function Adder({
  label,
  value,
  onValue,
  good,
  onAdd,
}: {
  label: string;
  value: string;
  onValue: (v: string) => void;
  good: boolean;
  onAdd: () => void;
}) {
  return (
    <form
      className="mk-adder"
      onSubmit={(e) => {
        e.preventDefault();
        if (good) onAdd();
      }}
    >
      <input
        aria-label={label}
        placeholder={label}
        value={value}
        maxLength={24}
        onChange={(e) => onValue(e.target.value)}
      />
      <button disabled={!good}>＋ 添加</button>
    </form>
  );
}
