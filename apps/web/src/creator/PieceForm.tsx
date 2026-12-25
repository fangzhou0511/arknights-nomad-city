/** Influence pieces of a card's own, and an entrepreneur's private blueprints. */
import { ask } from "../components/Ask.tsx";
import type { PieceDef } from "../../../../packages/rules/src/mods/compile.ts";
import {
  LIMITS,
  PIECE_EVENTS,
} from "../../../../packages/rules/src/mods/pack.ts";
import { TablePiece } from "../components/TablePieces.tsx";
import {
  BOXED,
  ConditionEditor,
  Row,
  Stepper,
  Text,
  Tick,
  useEditing,
} from "./fields.tsx";
import { Plan, Section, useField } from "./Forms.tsx";

const PIECE_COLORS = ["#c8553d", "#2f8f83", "#7a5cc0", "#c9922e", "#4a5560"];
type Rule = [keyof PieceDef, string, string?];
const OWNED: Rule[] = [
  [
    "offered",
    "什么时候放影响力可以改用它",
    "不填就只能靠积木放置；一直可以就选「任何时候」",
  ],
  ["only", "什么时候只能用它，不能放普通影响力"],
  ["free", "什么时候在它所在的资源点采集免路费"],
];
const EVERY: Rule[] = [
  ["safe", "什么时候对手不能移除、移动它"],
  ["fixed", "什么时候它不能被移动"],
];

/** The kinds of special influence this card brings to the map. */
export function PiecesForm({ go }: { go: (slot: string) => void }) {
  const { def, set } = useEditing();
  const f = useField();
  const pieces = Object.entries(def.pieces ?? {});
  return (
    <Section
      title="特殊影响力"
      hint="这张卡自己的棋子，和普通影响力分得开"
      start={pieces.length > 0}
    >
      {pieces.map(([name, v]) => {
        const base = `pieces.${name}`;
        const rules = (rows: Rule[]) =>
          rows.map(([key, label, hint]) => (
            <Row
              key={key}
              label={label}
              hint={hint}
              path={`${base}.${key}`}
              wide
            >
              <ConditionEditor
                label={label}
                names={[]}
                value={v[key]}
                onChange={f.put(`${base}.${key}`)}
              />
            </Row>
          ));
        return (
          <div key={name} className="mk-action mk-piece" data-piece={name}>
            <h4>
              <svg viewBox="-16 -26 32 36" aria-hidden="true">
                <TablePiece
                  kind="influence"
                  seat={0}
                  variant="special"
                  mark={{ ...v, sign: v.sign || Array.from(v.label)[0] }}
                />
              </svg>
              {v.label || "没有名字"}
              <button
                type="button"
                className="mk-x"
                aria-label={`删除特殊影响力${v.label}`}
                onClick={async () => {
                  if (
                    !(await ask({
                      title: `删除「${v.label}」？`,
                      text: "用到它的地方会提示出错。",
                      yes: "删除",
                    }))
                  )
                    return;
                  const { [name]: _, ...rest } = def.pieces!;
                  set("pieces", Object.keys(rest).length ? rest : undefined);
                }}
              >
                ×
              </button>
            </h4>
            <Row label="名字" path={`${base}.label`}>
              <Text
                label="棋子名字"
                max={8}
                value={v.label}
                onChange={f.must(`${base}.label`)}
              />
            </Row>
            <Row
              label="棋子上的字"
              hint="一个字，不填用名字的第一个字"
              path={`${base}.sign`}
            >
              <Text
                label="棋子上的字"
                max={1}
                value={v.sign}
                onChange={f.put(`${base}.sign`)}
              />
            </Row>
            <Row label="颜色" path={`${base}.color`}>
              <input
                type="color"
                aria-label="棋子颜色"
                value={v.color}
                onChange={(e) => set(`${base}.color`, e.target.value)}
              />
            </Row>
            <Row label="每名玩家最多几个在场上" path={`${base}.cap`}>
              <Stepper
                label="最多几个"
                min={1}
                max={12}
                value={v.cap}
                onChange={f.must(`${base}.cap`)}
              />
            </Row>
            <Row
              label="算几个影响力"
              hint="算区块里谁多时用；0 就是只占位置"
              path={`${base}.weight`}
            >
              <Stepper
                label="算几个影响力"
                min={0}
                max={9}
                value={v.weight ?? 1}
                onChange={(n) =>
                  f.must(`${base}.weight`)(n === 1 ? undefined : n)
                }
              />
            </Row>
            <Row label="说明（点开玩家标记时看到）" path={`${base}.note`} wide>
              <Text
                long
                label="棋子说明"
                max={200}
                value={v.note}
                onChange={f.put(`${base}.note`)}
              />
            </Row>
            <Tick
              label="放它要用掉一个玩家标记"
              value={v.marker}
              onChange={(on) => f.must(`${base}.marker`)(on || undefined)}
            />
            <Tick
              label="不属于任何玩家，只是占住格子（像安保）"
              value={v.neutral}
              onChange={(on) => set(base, on ? ownerless(v) : owned(v))}
            />
            {!v.neutral && rules(OWNED)}
            {rules(EVERY)}
            {!v.neutral && (
              <Plan
                base={base}
                rows={[
                  [
                    "regionBonus",
                    "有它的区块，自己的影响力多算几",
                    "field",
                    "一个区块只加一次",
                  ],
                  [
                    "regionPoints",
                    "拿下有它的区块时，多得几分",
                    "field",
                    "一个区块只加一次",
                  ],
                ]}
              />
            )}
            <div className="mk-goto">
              {Object.entries(PIECE_EVENTS).map(([key, label]) => {
                const blocks = v.on?.[key as keyof typeof PIECE_EVENTS];
                return (
                  <button
                    type="button"
                    key={key}
                    className={blocks ? "" : "none"}
                    onClick={() => {
                      if (!blocks) set(`${base}.on.${key}`, []);
                      go(`${base}.on.${key}`);
                    }}
                  >
                    {label}
                    <small>
                      {blocks ? `${blocks.length} 块积木` : "＋ 添加"}
                    </small>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {pieces.length < LIMITS.pieces && (
        <button
          type="button"
          className="mk-wide"
          onClick={() => {
            let n = pieces.length + 1;
            while (def.pieces?.[`piece-${n}`]) n++;
            set("pieces", {
              ...def.pieces,
              [`piece-${n}`]: {
                label: "专属影响力",
                color: PIECE_COLORS[pieces.length % PIECE_COLORS.length],
                cap: 4,
                ...(def.kind === "entrepreneur" ? { offered: "true" } : {}),
              } satisfies PieceDef,
            });
          }}
        >
          ＋ 加一种特殊影响力
        </button>
      )}
    </Section>
  );
}
const owned = ({ neutral, ...rest }: PieceDef): PieceDef => rest;
/** What only an owner can profit from goes with the owner. */
const ownerless = ({
  marker,
  offered,
  only,
  free,
  regionBonus,
  regionPoints,
  ...rest
}: PieceDef): PieceDef => ({ ...rest, neutral: true });

const COLOURS = { red: "红", yellow: "黄", blue: "蓝", wild: "彩" };
/** Private facilities at the start. */
export function PlansForm() {
  const { def, set } = useEditing();
  const f = useField();
  const e = def.expert!;
  const plans = e.plans ?? [];
  return (
    <Section
      title="图纸"
      hint="自己的一份设施，不在供应区"
      start={!!plans.length}
    >
      <Row
        label="开局就有的图纸"
        hint="图纸不在供应区，用「建设设施」里的「自己的图纸」来建，或用「图纸」类积木和供应区交换"
        path="expert.plans"
        wide
      >
        <div className="mk-plans">
          {plans.map((v, i) => (
            <span key={i} className="mk-formula-line">
              <select
                aria-label={`第 ${i + 1} 种图纸`}
                value={v.card}
                onChange={(x) => set(`expert.plans.${i}.card`, x.target.value)}
              >
                {!!def.facilities?.length && (
                  <optgroup label="这个卡包里自己做的">
                    {def.facilities.map((x) => (
                      <option key={x.id} value={x.id}>
                        {COLOURS[x.color]}色{x.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="官方设施">
                  {BOXED.map((x) => (
                    <option key={x.id} value={x.id}>
                      {COLOURS[x.color]}色{x.name}
                    </option>
                  ))}
                </optgroup>
              </select>
              <Stepper
                label={`第 ${i + 1} 种图纸几张`}
                min={1}
                max={9}
                value={v.copies}
                onChange={f.must(`expert.plans.${i}.copies`)}
              />
              <button
                type="button"
                className="mk-x"
                aria-label={`删除第 ${i + 1} 种图纸`}
                onClick={() =>
                  set(
                    "expert.plans",
                    plans.length > 1
                      ? plans.filter((_, n) => n !== i)
                      : undefined,
                  )
                }
              >
                ×
              </button>
            </span>
          ))}
          {plans.length < 12 && (
            <button
              type="button"
              className="mk-wide"
              onClick={() =>
                set("expert.plans", [
                  ...plans,
                  { card: def.facilities?.[0]?.id ?? "o-urban-red", copies: 1 },
                ])
              }
            >
              ＋ 加一种图纸
            </button>
          )}
        </div>
      </Row>
    </Section>
  );
}
