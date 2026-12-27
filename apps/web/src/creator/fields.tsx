import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ENTERPRISE_NAMES,
  FACILITIES,
  BASIC,
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import type {
  Choice,
  FieldDef,
} from "../../../../packages/rules/src/mods/blocks.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type {
  CardPack,
  Problem,
} from "../../../../packages/rules/src/mods/pack.ts";
import {
  FUNCS,
  PROPS,
  VALUES,
} from "../../../../packages/rules/src/mods/library.ts";
import { template } from "../../../../packages/rules/src/mods/formula.ts";
import { assetUrl } from "../resource-media.ts";
import { ResourceToken } from "../components/TablePieces.tsx";
import { Modal } from "../components/Modal.tsx";
import {
  openPicture,
  saveArt,
  SIZES,
  type Shape,
  cutAgain,
  cutAt,
  rememberCut,
} from "./pictures.ts";
import { Framing, FramingSize, type Framed, type Rect } from "./Framing.tsx";
import { goodsIn } from "./model.ts";
import { LogicEditor } from "./LogicEditor.tsx";
import type { Mode } from "./logic-tree.ts";
import { openSound, soundName } from "./sounds.ts";
import { gameAudio } from "../audio.ts";
import {
  companiesIn,
  explain,
  explainField,
  fromBlocks,
  fromCondition,
  GIVEN_WORDS,
  isThing,
  mine,
  plain,
  read,
  speaking,
  toCondition,
  type Clause,
} from "./words.ts";

/** The card being edited; every field reads and writes through it. */
export type Editing = {
  draftId?: string;
  pack: CardPack;
  def: ModuleDef;
  /** Path of the card inside the pack, such as `cards.0`. */
  base: string;
  /** Opens a block, including one on another card. */
  goTo?: (path: string) => void;
  history?: { undo?: () => void; redo?: () => void };
  /** `quiet` changes are not worth a step back. */
  set: (path: string, value: unknown, quiet?: boolean) => void;
  /** Tells the author something in the desk's status line. */
  say: (text: string) => void;
  problems: Problem[];
  addPicture: (name: string, data: string) => string;
  /** Changes more of the pack than this card, as one step. */
  change: (pack: CardPack, why: string, said: string) => void;
  addSound: (name: string, data: string) => string;
  /** Opens the studio at one side of the card. */
  openFace: (path: string, half?: "a" | "b") => void;
  phone: boolean;
};
const EditingContext = createContext<Editing | null>(null);
export function EditingProvider({
  value,
  children,
}: {
  value: Editing;
  children: ReactNode;
}) {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!value.phone || !viewport) return;
    let timer = 0;
    // Only bring a covered field into view. Android may already have panned it.
    const reveal = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const field = document.activeElement;
        if (
          !(field instanceof HTMLElement) ||
          !field.closest(".mk-desk") ||
          !field.matches("input,textarea,[contenteditable=true]")
        )
          return;
        const box = field.getBoundingClientRect();
        if (
          box.top < viewport.offsetTop ||
          box.bottom > viewport.offsetTop + viewport.height
        )
          field.scrollIntoView({ block: "center", inline: "nearest" });
      }, 140);
    };
    document.addEventListener("focusin", reveal);
    viewport.addEventListener("resize", reveal);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusin", reveal);
      viewport.removeEventListener("resize", reveal);
    };
  }, [value.phone]);
  return (
    <EditingContext.Provider value={value}>{children}</EditingContext.Provider>
  );
}
export const useEditing = () => useContext(EditingContext)!;
/** Formulas not worth offering here, as the place already answers them. */
const SettledContext = createContext<Set<string>>(new Set());
export const SettledProvider = SettledContext.Provider;

/** What is wrong at exactly this place. */
export function useTrouble(path: string) {
  const { problems, base } = useEditing();
  return problems.find((p) => p.at === `${base}.${path}`)?.text;
}
const fieldTips: Record<string,string> = {
 strategyText:"角色作为策略使用时显示的说明。数值与条件请在策略积木中设置。",
 tacticText:"计谋说明供玩家阅读。执行条件和结算顺序由计谋积木决定。",
 canStrategy:"这里填写是否允许使用策略的条件。例如 round >= 2 表示从第二回合开始。",
 canTactic:"这里填写是否允许使用计谋的条件。例如 round == 1 表示仅第一回合可用。",
 when:"条件成立才执行。留空时沿用当前积木或时机的默认规则。",
 who:"选择效果对象。me 表示当前执行者，others 表示其他玩家。",
 count:"可以填固定数量，也可以用式子按对局状态变化。先看右侧允许范围。",
 cost:"这里设置需要支付的资源。添加多种时，确认玩家能同时支付。",
 cashCost:"这里单独填写金券造价，资源造价在上一项设置。",
 name:"名称供人阅读，引用通常按编号定位。改编号前先查看全局检索中的使用位置。",
 id:"编号供其他卡牌和积木引用。已有引用时请从全局检索预览重命名。",
 image:"只添加有权使用的素材。没有整张卡图时，可使用自动绘制的牌面。",
 points:"牌面分数与额外的计分积木会分别生效，请避免重复计分。",
};
export function Row({
  label,
  hint,
  path,
  wide,
  children,
}: {
  label: string;
  hint?: string;
  path?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const trouble = useTrouble(path ?? "?");
  const tip = path && label && !hint ? fieldTips[path.split(".").at(-1)!] : undefined;
  const [expanded,show] = useState(false);
  return (
    <div className={`mk-field ${wide ? "wide" : ""}`} data-path={path}>
      <span className="mk-label">{label}{typeof tip === "string"&&<button type="button" className="mk-field-note" aria-label={"说明 · "+label} aria-expanded={expanded} onClick={()=>show(!expanded)}>?</button>}</span>
      {children}
      {trouble && <em className="mk-bad">{trouble}</em>}
      {hint && <small>{hint}</small>}
      {expanded && typeof tip === "string"&&<small className="mk-field-tip">{tip}</small>}
    </div>
  );
}
export function Text({
  value,
  onChange,
  label,
  long,
  max,
  placeholder,
}: {
  value: string | undefined;
  onChange: (v: string) => void;
  label: string;
  long?: boolean;
  max?: number;
  placeholder?: string;
}) {
  const props = {
    "aria-label": label,
    value: value ?? "",
    maxLength: max,
    placeholder,
  };
  return long ? (
    <textarea {...props} rows={3} onChange={(e) => onChange(e.target.value)} />
  ) : (
    <input {...props} onChange={(e) => onChange(e.target.value)} />
  );
}
export function Stepper({
  value,
  onChange,
  label,
  min = 0,
  max = 999,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  min?: number;
  max?: number;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const step = (e: { shiftKey: boolean }, by: 1 | -1) =>
    onChange(Math.min(max, Math.max(min, value + by * (e.shiftKey ? 5 : 1))));
  return (
    <span className="mk-step">
      <button
        type="button"
        aria-label={`${label}减一`}
        title="按住 Shift 点，每次减 5"
        disabled={value <= min}
        onClick={(e) => step(e, -1)}
      >
        −
      </button>
      <input
        aria-label={label}
        inputMode="numeric"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (
            e.target.value.trim() &&
            Number.isInteger(n) &&
            n >= min &&
            n <= max
          )
            onChange(n);
        }}
        onBlur={() => setText(String(value))}
      />
      <button
        type="button"
        aria-label={`${label}加一`}
        title="按住 Shift 点，每次加 5"
        disabled={value >= max}
        onClick={(e) => step(e, 1)}
      >
        ＋
      </button>
    </span>
  );
}
export function Tick({
  value,
  onChange,
  label,
}: {
  value: boolean | undefined;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="mk-tick">
      <input
        type="checkbox"
        checked={!!value}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

/** What 「我」 is called where a field stands, inside 「让别人来做」. */
const VoiceContext = createContext<string | undefined>(undefined);
export const VoiceProvider = VoiceContext.Provider;
const useVoice = () => {
  const voice = useContext(VoiceContext);
  return { voice, say: <T,>(run: () => T) => speaking(voice, run) };
};

type Suggestion = { text: string; label: string };
type Group = { name: string; items: Suggestion[] };

function VisualButton({
  mode,
  start,
  names,
  title,
  onDone,
}: {
  mode: Mode;
  start: string;
  names: string[];
  title: string;
  onDone: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const { def, pack } = useEditing();
  const settled = useContext(SettledContext);
  const { say } = useVoice();
  const label =
    mode === "condition" ? "条件组" : mode === "number" ? "计算" : "筛选";
  return (
    <>
      <button
        className="mk-visual-button"
        aria-label={title + "：" + label}
        type="button"
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
      {open && (
        <LogicEditor
          mode={mode}
          start={start}
          title={title}
          def={def}
          names={names}
          menu={say(() => ({
            numbers: without(numberGroups(def, names, pack), settled),
            answers: without(answerGroups(def, names), settled),
          }))}
          onClose={() => setOpen(false)}
          onDone={(v) => {
            onDone(v);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
const s = (text: string, label = explainField(text)): Suggestion => ({
  text,
  label,
});
/** Names in the words an author knows; only their own stay as they are. */
const named = (names: string[]): Group[] => {
  const items = (list: string[]) =>
    list.map((v) => s(v, GIVEN_WORDS[v] ?? `记下的「${v}」`));
  return [
    {
      name: "这次触发的情况",
      items: items(names.filter((v) => !fromBlocks(v))),
    },
    {
      name: "前面积木得出的结果",
      items: items(names.filter(fromBlocks)),
    },
  ].filter((g) => g.items.length);
};
/** Leaves out what is settled, but never what is in use. */
const without = (groups: Group[], gone: Set<string>, used: string[] = []) =>
  groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => !gone.has(i.text) || used.includes(i.text)),
    }))
    .filter((g) => g.items.length);
/** The official companies, and before them those made in this pack. */
const companyRefs = (pack: CardPack) => [
  ...companiesIn(pack.cards).map((v) => `card('${v.id}')`),
  ...Object.keys(ENTERPRISE_NAMES)
    .filter((id) => !id.startsWith("fan-"))
    .map((id) => `'${id}'`),
];
/** Numbers a condition or an amount can be made from. */
export function numberGroups(
  def: ModuleDef,
  names: string[],
  pack: CardPack,
): Group[] {
  const zones = Object.entries(def.zones ?? {});
  return [
    // The round is among those of the game below.
    ...(names.includes("reward")
      ? [
          {
            name: "这次得到或付出的",
            items: [...RESOURCES]
              .sort((a, b) => +(b === "score") - +(a === "score"))
              .map((r) => s(`reward.${r}`)),
          },
        ]
      : []),
    ...named(names.filter((v) => !isThing(v) && v !== "round")),
    ...(!names.includes("param") && Object.keys(def.parts ?? {}).length
      ? [{ name: "段落", items: [s("param", "传入的整数（段落中）")] }]
      : []),
    {
      name: mine("我的资源"),
      items: [
        ...RESOURCES.map((r) => s(`me.${r}`)),
        s("me.basicTotal"),
        s("me.stock"),
      ],
    },
    {
      name: "数量",
      items: [
        ...(Array.isArray(def.statuses) ? def.statuses : [])
          .filter((d) => d?.name && (!d.host || d.host === "player"))
          .map((d) =>
            s("stacks('" + d.name + "')", "我的「" + d.name + "」层数"),
          ),
        ...(Array.isArray(def.entities) ? def.entities : [])
          .filter((d) => d?.id)
          .flatMap((d) => [
            s("entityCount('" + d.id + "')", "在场「" + d.name + "」数量"),
            s("entityIds('" + d.id + "')", "在场「" + d.name + "」编号列表"),
          ]),
        ...(Array.isArray(def.decks) ? def.decks : [])
          .filter((d) => d?.id)
          .flatMap((d) => [
            s("deckCount('" + d.id + "')", "持有「" + d.name + "」的张数"),
            ...(Array.isArray(d.cards) ? d.cards : [])
              .filter((c) => c?.id)
              .map((c) =>
                s(
                  "deckHeld('" + d.id + "', '" + c.id + "')",
                  "可见的「" + c.name + "」张数",
                ),
              ),
          ]),
        ...(def.roles?.length ? [s("marks(self)")] : []),
        s("count(influence('self'))"),
        s("count(influence('opponent'))"),
        s("count(me.hand)"),
        s("count(me.discard)"),
        s("count(me.facilities)"),
        s("count(me.claims)"),
        ...(def.kind === "entrepreneur"
          ? [
              s("me.expertMarks"),
              s("count(me.plans)", mine("我的图纸数量")),
              s("count(me.stacks)", mine("我叠建过的城市格数量")),
              s(
                "max(0, map(me.cells, c => height(c)))",
                mine("我叠得最高有几层"),
              ),
            ]
          : []),
        ...Object.keys(def.pieces ?? {}).flatMap((k) => [
          s(`count(pieces('${k}'))`),
          s(`piecesLeft('${k}')`),
        ]),
      ],
    },
    {
      name: "对局",
      items: [
        s("round"),
        s("playerCount"),
        ...goodsIn(pack).map((g) =>
          s(`goods('${g.id}')`, `${mine("我的")}${g.name}`),
        ),
        ...(def.kind === "scenario"
          ? [
              s("max(map(players, p => p.score))", "最高的分数"),
              ...(def.scenario?.teams
                ? [
                    s("sum(players, p => p.score)", "全员分数合计"),
                    s("me.team", mine("我是第几队")),
                  ]
                : []),
              s("round % 2", "逢双数回合是 0，单数是 1"),
              s(
                "sum(regions, r => influence(me, r.regionSites).count >= 3 ? 1 : 0)",
                mine("我有 3 个以上影响力的区块数"),
              ),
            ]
          : []),
      ],
    },
    {
      name: "自己定的记录",
      items: zones.map(([k, z]) =>
        Array.isArray(z.start) ? s(`count(note('${k}'))`) : s(`note('${k}')`),
      ),
    },
    {
      name: "企业合作等级",
      items: companyRefs(pack).map((v) => s(`level(${v})`)),
    },
  ].filter((g) => g.items.length);
}
/** Yes-or-no questions a condition can ask. */
export function answerGroups(def: ModuleDef, names: string[] = []): Group[] {
  return [
    {
      name: "这次触发的情况",
      items: [
        ...(names.includes("side")
          ? [s("side == 'A'", "选的是 A 面"), s("side == 'B'", "选的是 B 面")]
          : []),
        ...(names.includes("stacked") ? [s("stacked", "是叠建的")] : []),
        ...(names.includes("facility")
          ? [
              ...(["red", "yellow", "blue", "wild"] as const).map((c) =>
                s(`facility.color == '${c}'`, `是${COLOUR_NAMES[c]}设施`),
              ),
              s("facility.points >= 5", "设施分数至少 5"),
            ]
          : []),
      ],
    },
    {
      name: "地图",
      items: [
        s("any(influence('self'))", "场上有自己的影响力"),
        s("any(influence('opponent'))", "场上有对手的影响力"),
        s("any(emptySlots())", "有空的影响力格子"),
        ...Object.keys(def.pieces ?? {}).map((k) => s(`any(pieces('${k}'))`)),
        s("canMove()"),
        s("me.city != null", "城市在地图上"),
      ],
    },
    {
      name: "企业和建设",
      items: [
        s("any(canUpgrade())", "有企业还能提升"),
        s("any(canTrigger())", "有企业特效可以触发"),
        s("canBuild()"),
      ],
    },
    {
      name: "角色牌",
      items: [
        s("any(me.hand)", "手里有牌"),
        s("any(me.recallable)", "弃牌区有能收回的牌"),
        ...(def.roles?.length
          ? [s("inPlay(self)"), s("usedThisRound(self)")]
          : []),
        s("me.roleUsed"),
      ],
    },
    ...(def.expert
      ? [
          {
            name: "抉择",
            items: [1, 3, 5, 7].flatMap((r) =>
              ["A", "B"].map((side) =>
                s(`side(${r}) == '${side}'`, `第 ${r} 回合选了 ${side} 面`),
              ),
            ),
          },
        ]
      : []),
    {
      name: "自己定的记录",
      items: Object.entries(def.zones ?? {}).map(([k, z]) =>
        Array.isArray(z.start)
          ? s(`any(note('${k}'))`)
          : s(`note('${k}')`, `「${k}」不是 0 或否`),
      ),
    },
  ].filter((g) => g.items.length);
}
const COLOUR_NAMES = {
  red: "红色",
  yellow: "黄色",
  blue: "蓝色",
  wild: "彩色",
};
/** Official facilities that can be built like any other. */
export const BOXED = FACILITIES.filter(
  (f) => !/^(fan-|extension-|core$)/.test(f.id),
).sort((a, b) => a.name.localeCompare(b.name, "zh"));
function subjects(
  key: string,
  type: string,
  def: ModuleDef,
  names: string[],
  pack: CardPack,
) {
  // A round or a side is nobody and no place.
  const vars = named(
    type === "who" || type === "id" || type === "list"
      ? names.filter((v) => v !== "round" && v !== "side" && v !== "die")
      : names,
  );
  const who = {
    name: "玩家",
    items: [
      ...(type === "who" ? [] : [s("me")]),
      s("others"),
      ...(def.scenario?.teams?.count! > 1
        ? [s("teammates"), s("otherTeams")]
        : []),
      s("players"),
      s("fromMe"),
      s("turnOrder"),
      s("activePlayer"),
      s("startPlayer"),
    ],
  };
  const company = {
    name: "企业",
    items: companyRefs(pack).map((v) => s(v)),
  };
  const region = {
    name: "区块",
    items: ["A", "B", "C", "D", "E", "F", "G"].map((v) =>
      s(`'${v}'`, `${v} 区`),
    ),
  };
  const role = {
    name: "角色牌",
    items: [
      ...(def.roles?.length ? [s("self")] : []),
      ...(def.roles ?? []).map((r) => s(`card('${r.id}')`, r.name)),
    ],
  };
  const lists = {
    name: "一组",
    items: [
      s("me.hand"),
      s("me.recallable"),
      s("me.field"),
      s("me.facilities"),
      s("influence('self')"),
      s("influence('opponent')"),
      s("influence('any')"),
      ...Object.keys(def.pieces ?? {}).flatMap((k) => [
        s(`pieces('${k}')`),
        s(`pieces('${k}', 'any')`),
      ]),
      ...(def.expert ? [s("me.plans"), s("me.stacks")] : []),
      s("emptySlots()"),
      s("companies"),
      s("canUpgrade()"),
      s("canTrigger()"),
      s("patterns"),
      s("market"),
      s("nodes"),
      s("roads"),
      s("regions"),
      s("basics"),
      s("range(1, 3)", "从 1 到 3"),
    ],
  };
  if (type === "who") return [...vars, who];
  if (type === "list")
    return key === "at" || key === "sites"
      ? [
          ...vars,
          {
            name: "位置",
            items: [
              s("nodes"),
              s("roads"),
              s("sites"),
              ...region.items.map((r) =>
                s(`${r.text}.regionSites`, `${r.label}里的位置`),
              ),
            ],
          },
        ]
      : [...vars, { ...who, name: "玩家" }, lists];
  if (type === "id") {
    if (/company/i.test(key)) return [...vars, company];
    if (key === "region") {
      const custom = new Set(
        pack.cards.flatMap((c) =>
          (c.scenario?.maps ?? []).flatMap((map) =>
            [...map.nodes, ...map.roads].map((item) => item.id.split("-")[0]),
          ),
        ),
      );
      return [
        ...vars,
        region,
        ...(custom.size
          ? [
              {
                name: "自制地图区块",
                items: [...custom].map((id) => s("'" + id + "'", "区块 " + id)),
              },
            ]
          : []),
      ];
    }
    if (key === "road" || key === "place") {
      const maps = pack.cards.flatMap((c) => c.scenario?.maps ?? []);
      return [
        ...vars,
        ...maps.map((map) => ({
          name: map.name || "地图 · " + map.seats.join("/") + " 人",
          items: (key === "road" ? map.roads : map.nodes).map((item) =>
            s("'" + item.id + "'", item.id),
          ),
        })),
      ];
    }
    if (key === "role") return [...vars, role];
    if (key === "only")
      return [
        ...vars,
        {
          name: "这张卡附带的",
          items: (def.facilities ?? []).map((v) =>
            s(`card('${v.id}')`, `${COLOUR_NAMES[v.color]}${v.name}`),
          ),
        },
        {
          name: "官方设施",
          items: BOXED.map((v) =>
            s(`'${v.id}'`, `${COLOUR_NAMES[v.color]}${v.name}`),
          ),
        },
      ];
    return vars;
  }
  return [...vars, ...numberGroups(def, [], pack), lists, who];
}

/** A formula with its meaning below it and things to pick from beside it. */
export function Formula({
  value,
  onChange,
  label,
  kind = "value",
  field = "",
  names,
  empty,
}: {
  value: unknown;
  onChange: (v: string | number | boolean | undefined) => void;
  label: string;
  kind?: string;
  field?: string;
  names: string[];
  empty?: string;
}) {
  const { def, pack } = useEditing();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const text = value === undefined || value === null ? "" : String(value);
  const known = read(text);
  const { voice, say } = useVoice();
  const groups = useMemo(() => {
    const all = speaking(voice, () => subjects(field, kind, def, names, pack));
    // Nobody is offered twice under one name.
    const twice = (i: Suggestion) =>
      i.text !== text && !!voice && i.label === voice;
    return all
      .map((g) => ({ ...g, items: g.items.filter((i) => !twice(i)) }))
      .filter((g) => g.items.length);
  }, [field, kind, def, names, pack, voice, text]);
  const listed = groups.some((g) => g.items.some((i) => i.text === text));
  const send = (v: string) => {
    const n = Number(v);
    onChange(!v.trim() ? undefined : /^-?\d+$/.test(v.trim()) ? n : v);
  };
  return (
    <span className="mk-formula">
      <span className="mk-formula-line">
        {groups.length > 0 && (
          <select
            aria-label={`${label}：挑一个`}
            value={listed ? text : text ? "=" : ""}
            onChange={(e) => {
              if (e.target.value === "=") setOpen(true);
              else send(e.target.value);
            }}
          >
            <option value="">{empty ?? "（没有选）"}</option>
            {groups.map((g) => (
              <optgroup key={g.name} label={g.name}>
                {g.items.map((i) => (
                  <option key={i.text} value={i.text}>
                    {i.label}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value="=">{listed || !text ? "写式子…" : "式子 ↓"}</option>
          </select>
        )}
        {(!groups.length || (text && !listed)) && (
          <input
            ref={box}
            aria-label={label}
            className="mk-code"
            spellCheck={false}
            value={text}
            onChange={(e) => send(e.target.value)}
          />
        )}
        <button
          type="button"
          className="mk-fx"
          aria-label={`${label}：式子助手`}
          title="式子助手"
          onClick={() => setOpen(true)}
        >
          ƒ
        </button>
      </span>
      {(kind === "list" ||
        (kind === "who" && ["谁来做", "谁来换"].includes(label))) && (
        <VisualButton
          mode={
            field === "at" || field === "sites"
              ? "sites"
              : kind === "who" || field === "who" || field === "only"
                ? "who"
                : "list"
          }
          title={label}
          names={names}
          start={text}
          onDone={send}
        />
      )}
      {text && !listed && (
        <small className={known ? "" : "mk-bad"}>
          {known ? say(() => explainField(text)) : "式子还没有写对"}
        </small>
      )}
      {open && (
        <Helper
          title={label}
          start={text}
          names={names}
          onDone={(v) => {
            send(v);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}
/** Number first; a formula only when the author asks for one. */
export function Num({
  value,
  onChange,
  label,
  names,
  start = 1,
  min = 0,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
  label: string;
  names: string[];
  start?: number;
  min?: number;
}) {
  const { def, pack } = useEditing();
  const plainNumber =
    value === undefined || value === "" || typeof value === "number";
  const [helper, setHelper] = useState(false);
  const settled = useContext(SettledContext);
  const { voice, say } = useVoice();
  const groups = useMemo(
    () =>
      without(
        speaking(voice, () => numberGroups(def, names, pack)),
        settled,
        [String(value)],
      ),
    [def, names, settled, value, pack, voice],
  );
  const listed = groups.some((g) => g.items.some((i) => i.text === value));
  return (
    <span className="mk-formula">
      <span className="mk-formula-line">
        {plainNumber && (
          <Stepper
            label={label}
            min={min}
            value={typeof value === "number" ? value : start}
            onChange={onChange}
          />
        )}
        <select
          aria-label={`${label}：用别的数`}
          value={plainNumber ? "" : listed ? String(value) : "="}
          onChange={(e) => {
            if (e.target.value === "=") setHelper(true);
            else onChange(e.target.value || start);
          }}
        >
          <option value="">固定的数</option>
          {groups.map((g) => (
            <optgroup key={g.name} label={g.name}>
              {g.items.map((i) => (
                <option key={i.text} value={i.text}>
                  {i.label}
                </option>
              ))}
            </optgroup>
          ))}
          <option value="=">
            {plainNumber || listed ? "写式子…" : say(() => explainField(value))}
          </option>
        </select>
        <VisualButton
          mode="number"
          title={label}
          start={String(value ?? start)}
          names={names}
          onDone={(v) => onChange(/^-?\d+$/.test(v) ? Number(v) : v)}
        />
        {!plainNumber && !listed && (
          <button
            type="button"
            className="mk-fx"
            aria-label={`${label}：式子助手`}
            onClick={() => setHelper(true)}
          >
            ƒ
          </button>
        )}
      </span>
      {helper && (
        <Helper
          title={label}
          start={plainNumber ? "" : String(value)}
          names={names}
          onDone={(v) => {
            onChange(/^-?\d+$/.test(v.trim()) ? Number(v) : v || start);
            setHelper(false);
          }}
          onClose={() => setHelper(false)}
        />
      )}
    </span>
  );
}
export function Resources({
  value,
  onChange,
  label,
  names,
  fixed,
  basic,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
  label: string;
  names: string[];
  /** Printed prices are plain numbers. */
  fixed?: boolean;
  /** Any of the three basic resources is a choice too. */
  basic?: boolean;
}) {
  if (typeof value === "string")
    return (
      <Formula
        label={label}
        value={value}
        names={names}
        onChange={(v) => onChange(v ?? {})}
      />
    );
  const amounts = (value ?? {}) as Record<string, unknown>;
  const change = (key: string, n: unknown) => {
    const next = { ...amounts, [key]: n };
    if (n === 0 || n === undefined) delete next[key];
    onChange(next);
  };
  const kinds: string[] = [...(basic ? ["basic"] : []), ...RESOURCES];
  const nameOf = (r: string) =>
    r === "basic" ? "任意基础资源" : RESOURCE_NAMES[r as "rock"];
  const used = kinds.filter((r) => amounts[r] !== undefined);
  return (
    <div className="mk-res">
      {used.map((r) => (
        <span key={r}>
          {(r === "basic" ? BASIC : [r]).map((k) => (
            <ResourceToken key={k} type={k as "rock"} />
          ))}
          <b>{nameOf(r)}</b>
          {fixed ? (
            <Stepper
              label={`${label} ${nameOf(r)}`}
              value={Number(amounts[r]) || 0}
              onChange={(n) => change(r, n)}
            />
          ) : (
            <Num
              label={`${label} ${nameOf(r)}`}
              value={amounts[r]}
              names={names}
              onChange={(n) => change(r, n)}
            />
          )}
          <button
            type="button"
            className="mk-x"
            aria-label={`去掉${nameOf(r)}`}
            onClick={() => change(r, undefined)}
          >
            ×
          </button>
        </span>
      ))}
      <select
        aria-label={`${label}：加一种`}
        value=""
        onChange={(e) =>
          e.target.value === "="
            ? onChange("{cash: 3}")
            : change(e.target.value, 1)
        }
      >
        <option value="" disabled hidden>
          ＋ 加一种
        </option>
        {kinds
          .filter((r) => amounts[r] === undefined)
          .map((r) => (
            <option key={r} value={r}>
              {nameOf(r)}
            </option>
          ))}
        {!fixed && <option value="=">用式子算</option>}
      </select>
    </div>
  );
}

const OPERATORS: [string, string][] = [
  [">=", "至少（≥）"],
  ["<=", "至多（≤）"],
  ["==", "正好（=）"],
  ["!=", "不是（≠）"],
  [">", "多于（>）"],
  ["<", "少于（<）"],
];
export function ConditionEditor({
  value,
  onChange,
  label,
  names,
  optional = true,
}: {
  value: unknown;
  onChange: (v: string | undefined) => void;
  label: string;
  names: string[];
  optional?: boolean;
}) {
  const { def, pack } = useEditing();
  const [helper, setHelper] = useState<number | null>(null);
  const { voice, say } = useVoice();
  const numbers = useMemo(
    () => speaking(voice, () => numberGroups(def, names, pack)),
    [def, names, pack, voice],
  );
  const answers = useMemo(
    () => speaking(voice, () => answerGroups(def, names)),
    [def, names, voice],
  );
  const settled = useContext(SettledContext);
  const texts = (list: Group[]) =>
    new Set(list.flatMap((g) => g.items.map((i) => i.text)));
  const now = toCondition(value, texts(numbers), texts(answers));
  const change = (clauses: Clause[], join = now.join) =>
    onChange(clauses.length ? fromCondition({ join, clauses }) : undefined);
  const replace = (i: number, c: Clause) =>
    change(now.clauses.map((v, n) => (n === i ? c : v)));
  const pick = (text: string): Clause =>
    texts(answers).has(text)
      ? { type: "yes", of: text, not: false }
      : { type: "number", of: text, op: ">=", to: "1" };
  const used = now.clauses.flatMap((c) => (c.type === "raw" ? [] : [c.of]));
  const options = (
    <>
      {without(numbers, settled, used).map((g) => (
        <optgroup key={g.name} label={`${g.name} · 比大小`}>
          {g.items.map((i) => (
            <option key={i.text} value={i.text}>
              {i.label}
            </option>
          ))}
        </optgroup>
      ))}
      {without(answers, settled, used).map((g) => (
        <optgroup key={g.name} label={`${g.name} · 是不是`}>
          {g.items.map((i) => (
            <option key={i.text} value={i.text}>
              {i.label}
            </option>
          ))}
        </optgroup>
      ))}
      <option value="=">写式子…</option>
    </>
  );
  return (
    <div className="mk-cond" aria-label={label} role="group">
      <VisualButton
        mode="condition"
        title={label}
        start={String(value ?? "")}
        names={names}
        onDone={onChange}
      />
      {now.clauses.map((c, i) => (
        <div key={i} className="mk-clause">
          {i > 0 && (
            <select
              className="mk-join"
              aria-label="条件之间的关系"
              value={now.join}
              onChange={(e) =>
                change(now.clauses, e.target.value as "&&" | "||")
              }
            >
              <option value="&&">并且</option>
              <option value="||">或者</option>
            </select>
          )}
          {c.type === "raw" ? (
            <button
              type="button"
              className="mk-raw"
              onClick={() => setHelper(i)}
            >
              {read(c.text) ? say(() => explainField(c.text)) : c.text}
              <code>{c.text}</code>
            </button>
          ) : (
            <select
              aria-label="看什么"
              value={c.of}
              onChange={(e) =>
                e.target.value === "="
                  ? setHelper(i)
                  : replace(i, pick(e.target.value))
              }
            >
              {options}
            </select>
          )}
          {c.type === "number" && (
            <>
              <select
                aria-label="怎么比"
                value={c.op}
                onChange={(e) => replace(i, { ...c, op: e.target.value })}
              >
                {OPERATORS.map(([id, text]) => (
                  <option key={id} value={id}>
                    {text}
                  </option>
                ))}
              </select>
              {/^-?\d+$/.test(c.to) ? (
                <Stepper
                  label="比较的数"
                  value={Number(c.to)}
                  onChange={(n) => replace(i, { ...c, to: String(n) })}
                />
              ) : (
                <button
                  type="button"
                  className="mk-raw"
                  onClick={() => setHelper(i)}
                >
                  {say(() => explainField(c.to))}
                </button>
              )}
            </>
          )}
          {c.type === "yes" && (
            <select
              aria-label="是不是"
              value={c.not ? "no" : "yes"}
              onChange={(e) =>
                replace(i, { ...c, not: e.target.value === "no" })
              }
            >
              <option value="yes">是</option>
              <option value="no">不是</option>
            </select>
          )}
          {(optional || now.clauses.length > 1) && (
            <button
              type="button"
              className="mk-x"
              aria-label="去掉这个条件"
              onClick={() => change(now.clauses.filter((_, n) => n !== i))}
            >
              ×
            </button>
          )}
        </div>
      ))}
      <select
        className="mk-add-clause"
        aria-label={`${label}：加一个条件`}
        value=""
        onChange={(e) => {
          if (e.target.value === "=") setHelper(now.clauses.length);
          else if (e.target.value)
            change([...now.clauses, pick(e.target.value)]);
        }}
      >
        <option value="" disabled hidden>
          {now.clauses.length ? "＋ 再加一个条件" : "＋ 加条件"}
        </option>
        {options}
      </select>
      {helper !== null && (
        <Helper
          title={label}
          start={
            now.clauses[helper]
              ? fromCondition({ join: "&&", clauses: [now.clauses[helper]] })
              : ""
          }
          names={names}
          onDone={(text) => {
            const next = [...now.clauses];
            if (text.trim()) next[helper] = { type: "raw", text };
            else next.splice(helper, 1);
            change(next);
            setHelper(null);
          }}
          onClose={() => setHelper(null)}
        />
      )}
    </div>
  );
}

const PARTS = (def: ModuleDef, names: string[], pack: CardPack): Group[] => {
  const props = new Map<string, Suggestion[]>();
  for (const [key, p] of Object.entries(PROPS)) {
    if (!props.has(p.of)) props.set(p.of, []);
    props.get(p.of)!.push({ text: `.${key}`, label: mine(p.label) });
  }
  return [
    ...named(names),
    {
      name: "自己定的",
      items: [
        ...Object.keys(def.zones ?? {}).map((k) => s(`note('${k}')`)),
        ...goodsIn(pack).map((g) =>
          s(`goods('${g.id}')`, mine("我的") + g.name),
        ),
        ...(Object.keys(def.parts ?? {}).length && !names.includes("param")
          ? [s("param", "段落传入的整数")]
          : []),
        ...Object.keys(def.formulas ?? {}).map((k) => s(k, k)),
        ...(def.roles ?? []).map((r) => s(`card('${r.id}')`, r.name)),
        ...companiesIn(pack.cards).map((c) => s(`card('${c.id}')`, c.name)),
      ],
    },
    {
      name: "对局里的东西",
      items: Object.entries(VALUES).map(([k, v]) => s(k, mine(v.label))),
    },
    {
      name: "算法",
      items: Object.entries(FUNCS).map(([, v]) => ({
        text: v.use.replace(/一组/g, "me.hand").replace(/，.*$/, ""),
        label: mine(v.label),
        use: v.use,
      })),
    },
    ...[...props].map(([of, items]) => ({ name: `${of}的…`, items })),
  ].filter((g) => g.items.length);
};
/** The words that can be put in, by what they are about. */
function WordList({
  groups,
  query,
  onPick,
}: {
  groups: Group[];
  query: string;
  onPick: (text: string) => void;
}) {
  const wanted = query.trim().toLowerCase();
  return groups.map((g) => {
    const items = g.items.filter(
      (i) =>
        !wanted ||
        `${g.name}${i.label}${i.text}`.toLowerCase().includes(wanted),
    );
    return (
      items.length > 0 && (
        <section key={g.name}>
          <h4>{g.name}</h4>
          {items.map((i) => (
            <button
              type="button"
              key={i.text + i.label}
              onClick={() => onPick(i.text)}
            >
              {i.label}
              <code>{(i as { use?: string }).use ?? i.text}</code>
            </button>
          ))}
        </section>
      )
    );
  });
}
/** Writes a formula with everything it may use listed by meaning. */
export function Helper({
  title,
  start,
  names,
  onDone,
  onClose,
}: {
  title: string;
  start: string;
  names: string[];
  onDone: (v: string) => void;
  onClose: () => void;
}) {
  const { def, pack } = useEditing();
  const [text, setText] = useState(start);
  const [query, setQuery] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const settled = useContext(SettledContext);
  const { voice, say } = useVoice();
  const groups = useMemo(
    () =>
      without(
        speaking(voice, () => PARTS(def, names, pack)),
        settled,
      ),
    [def, names, settled, pack, voice],
  );
  const good = !text.trim() || !!read(text);
  const add = (piece: string) => {
    const el = area.current!;
    const [a, b] = [el.selectionStart, el.selectionEnd];
    setText(text.slice(0, a) + piece + text.slice(b));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + piece.length, a + piece.length);
    });
  };
  return (
    <Modal
      title={`式子助手 · ${title}`}
      className="dossier-window mk-window mk-helper"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-helper-body">
        <textarea
          ref={area}
          autoFocus
          className="mk-code"
          aria-label="式子"
          rows={3}
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <p className={good ? "" : "mk-bad"} aria-live="polite">
          {!text.trim()
            ? "点下面的词拼出式子，例如 me.cash >= 3"
            : good
              ? `意思：${say(() => explainField(text))}`
              : "式子还没有写对"}
        </p>
        <input
          type="search"
          aria-label="搜索能用的词"
          placeholder="搜索，例如 弃牌、影响力、等级"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <div className="mk-words">
          <WordList groups={groups} query={query} onPick={add} />
        </div>
        <footer>
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="mk-red"
            disabled={!good}
            onClick={() => onDone(text.trim())}
          >
            用这个式子
          </button>
        </footer>
      </div>
    </Modal>
  );
}
/**
 * Writes what the players read. It is shown as it stands and does nothing;
 * only a part in braces is worked out, to show a number or a name.
 */
function TextWindow({
  title,
  start,
  names,
  onDone,
  onClose,
}: {
  title: string;
  start: string;
  names: string[];
  onDone: (v: string) => void;
  onClose: () => void;
}) {
  const { def, pack } = useEditing();
  const [text, setText] = useState(start);
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const settled = useContext(SettledContext);
  const { voice, say } = useVoice();
  const groups = useMemo(
    () =>
      without(
        speaking(voice, () => [
          {
            name: "名字",
            items: [
              ...(names.includes("actor") ? [s("actor.name")] : []),
              s("me.name"),
            ],
          },
          ...(all ? PARTS(def, names, pack) : numberGroups(def, names, pack)),
        ]),
        settled,
      ),
    [def, names, settled, pack, voice, all],
  );
  const parts = useMemo(() => {
    try {
      return template(text);
    } catch {
      return null;
    }
  }, [text]);
  const add = (piece: string) => {
    const el = area.current!;
    const [a, b] = [el.selectionStart, el.selectionEnd];
    const inside = text.lastIndexOf("{", a - 1) > text.lastIndexOf("}", a - 1);
    const insert = inside ? piece : `{${piece}}`;
    setText(text.slice(0, a) + insert + text.slice(b));
    requestAnimationFrame(() => {
      const spot = a + insert.length;
      el.focus();
      el.setSelectionRange(spot, spot);
    });
  };
  return (
    <Modal
      title={`给玩家看的文字 · ${title.replace(/（.*$/, "")}`}
      className="dossier-window mk-window mk-helper"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-helper-body mk-text-body">
        <p>
          这里写的字会照原样显示给玩家，不会执行，也不会当成条件。
          <b>要做什么，写在积木里。</b>
        </p>
        <textarea
          ref={area}
          autoFocus
          aria-label="给玩家看的文字"
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <p className={parts ? "mk-shown" : "mk-bad"} aria-live="polite">
          {parts ? (
            <>
              玩家看到：
              {parts.map((v, i) =>
                typeof v === "string" ? (
                  v
                ) : (
                  <mark key={i}>{say(() => explain(v))}</mark>
                ),
              )}
            </>
          ) : (
            "{ } 里面还没有写对"
          )}
        </p>
        <input
          type="search"
          aria-label="搜索会变的数字"
          placeholder="要显示会变的数字，点下面的词。可以搜索，例如 金券、影响力"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <div className="mk-words">
          <WordList groups={groups} query={query} onPick={add} />
          <button
            type="button"
            className="mk-link"
            onClick={() => setAll(!all)}
          >
            {all ? "只列常用的" : "列出全部的词"}
          </button>
        </div>
        <footer>
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="mk-red"
            disabled={!parts}
            onClick={() => onDone(text.trim())}
          >
            用这段文字
          </button>
        </footer>
      </div>
    </Modal>
  );
}
/** Text that may show numbers and names from the game in braces. */
export function Words({
  value,
  onChange,
  label,
  names,
  suggest,
}: {
  value: string | undefined;
  onChange: (v: string) => void;
  label: string;
  names: string[];
  /** What it could say, going by the blocks it stands for. */
  suggest?: string;
}) {
  const [helper, setHelper] = useState(false);
  return (
    <span className="mk-formula">
      <span className="mk-formula-line">
        <input
          aria-label={label}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="mk-fx"
          title="在文字里插入会变的数字或名字"
          aria-label={`${label}：插入数字或名字`}
          onClick={() => setHelper(true)}
        >
          ＋数字
        </button>
      </span>
      {suggest && suggest !== value && (
        <button
          type="button"
          className="mk-link mk-suggest"
          onClick={() => onChange(suggest)}
        >
          照积木写成「{suggest}」
        </button>
      )}
      {value?.includes("{") && <small>{plain(value)}</small>}
      {helper && (
        <TextWindow
          title={label}
          start={value ?? ""}
          names={names}
          onDone={(v) => {
            onChange(v);
            setHelper(false);
          }}
          onClose={() => setHelper(false)}
        />
      )}
    </span>
  );
}
export function BlockField({
  def: field,
  name,
  value,
  onChange,
  names,
  suggest,
}: {
  def: FieldDef;
  name: string;
  value: unknown;
  onChange: (v: unknown) => void;
  names: string[];
  suggest?: string;
}) {
  const { def, pack } = useEditing();
  const { voice } = useVoice();
  const common = { label: field.label, names };
  switch (field.type) {
    case "sound":
      return (
        <SoundPick
          label={field.label}
          value={String(value ?? "")}
          onChange={onChange}
        />
      );
    case "answers":
      return (
        <Answers
          names={names}
          value={Array.isArray(value) ? value : []}
          onChange={onChange}
        />
      );
    case "piece": {
      const pieces = Object.entries(def.pieces ?? {});
      return pieces.length ? (
        <select
          aria-label={field.label}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value || undefined)}
        >
          <option value="">
            {field.optional ? "普通影响力" : "（没有选）"}
          </option>
          {pieces.map(([id, v]) => (
            <option key={id} value={id}>
              {v.label}
            </option>
          ))}
        </select>
      ) : (
        <small>先在这张卡的「特殊影响力」里加一种</small>
      );
    }
    case "good":
    case "coin": {
      const goods = ["经济资源", "换入资源"].includes(field.label)
        ? pack.cards.flatMap((c) => c.economy?.goods ?? [])
        : goodsIn(pack);
      return field.type === "good" && !goods.length ? (
        <small>先添加经济资源或剧本自定资源</small>
      ) : (
        <select
          aria-label={field.label}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">（没有选）</option>
          {field.type === "coin" &&
            RESOURCES.filter((r) => r !== "score").map((r) => (
              <option key={r} value={r}>
                {RESOURCE_NAMES[r]}
              </option>
            ))}
          {goods.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      );
    }
    case "num":
      return (
        <Num
          {...common}
          value={value}
          start={field.start ?? 1}
          min={/负/.test(field.label) ? -99 : 0}
          onChange={onChange}
        />
      );
    case "cond":
      return (
        <ConditionEditor
          {...common}
          value={value}
          onChange={onChange}
          optional={field.optional}
        />
      );
    case "res":
      return <Resources {...common} value={value} onChange={onChange} />;
    case "flag":
      return (
        <Tick
          label={field.label}
          value={!!value}
          onChange={(v) => onChange(v || undefined)}
        />
      );
    case "text":
      return (
        <Words
          {...common}
          suggest={suggest}
          value={value as string}
          onChange={(v) => onChange(v || (field.optional ? undefined : ""))}
        />
      );
    case "enum":
      return (
        <select
          aria-label={field.label}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value || undefined)}
        >
          {(field.optional || value === undefined) && (
            <option value="">
              {field.label === "谁的影响力" ? "任何人" : "不限定"}
            </option>
          )}
          {field
            .options!.filter(([id]) => !(field.optional && id === "any"))
            .map(([id, text]) => (
              <option key={id} value={id}>
                {text}
              </option>
            ))}
          {value !== undefined &&
            !field.options!.some(([id]) => id === value) && (
              <option value={String(value)}>{explainField(value)}</option>
            )}
        </select>
      );
    case "name": {
      if (
        field.label === "状态名" ||
        field.label === "哪个牌堆" ||
        field.label === "实体模板编号"
      ) {
        const entries =
          field.label === "状态名"
            ? (def.statuses ?? []).map((v) => ({ id: v.name, name: v.name }))
            : field.label === "实体模板编号"
              ? (def.entities ?? [])
              : (def.decks ?? []);
        return (
          <select
            aria-label={field.label}
            value={String(value ?? "")}
            onChange={(e) => onChange(e.target.value || undefined)}
          >
            <option value="">
              {entries.length
                ? "请选择"
                : field.label === "实体模板编号"
                  ? "先在实体与属性中新建"
                  : "先到记录和段落里添加"}
            </option>
            {entries.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        );
      }
      if (field.label === "事件名") {
        const options = [
          ...new Set(
            pack.cards.flatMap((card) => [
              ...(Array.isArray(card.listen) ? card.listen : []),
              ...(card.signals ?? []).filter((d) => !d.private || card === def).map((d) => d.name),
            ]),
          ),
        ];
        return (
          <div>
            <Text
              label={field.label}
              max={24}
              value={value as string}
              onChange={(v) => onChange(v || undefined)}
            />
            {options.length > 0 && (
              <select
                aria-label="从本包监听的事件中选"
                value={options.includes(String(value)) ? String(value) : ""}
                onChange={(e) => {
                  if (e.target.value) onChange(e.target.value);
                }}
              >
                <option value="">从本包监听的事件中选</option>
                {options.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            {!!value && !options.includes(String(value)) && (
              <small>本包暂无同名监听段落</small>
            )}
          </div>
        );
      }
      if (field.label === "组合费用") {
        const choices = def.economy?.baskets ?? [];
        if (!choices.length)
          return (
            <small>请在本卡的「经济资源与组合费用」里添加一组费用。</small>
          );
        return (
          <select
            aria-label={field.label}
            value={String(value ?? "")}
            onChange={(e) => onChange(e.target.value)}
          >
            <option value="">请选择一组费用</option>
            {choices.map((b, i) => (
              <option key={i} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>
        );
      }
      const known =
        field.label === "哪个组件"
          ? Object.keys(def.components ?? {})
          : field.label === "哪一段"
          ? Object.keys(def.parts ?? {})
          : field.label === "哪个记录" || field.label === "哪个变量"
            ? Object.keys(def.zones ?? {}).filter(
                (name) =>
                  !!def.zones?.[name]?.variable ===
                  (field.label === "哪个变量"),
              )
            : null;
      if (!known)
        return (
          <Text
            label={field.label}
            max={24}
            value={value as string}
            onChange={(v) => onChange(v || undefined)}
          />
        );
      return known.length ? (
        <select
          aria-label={field.label}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">（没有选）</option>
          {known.map((v) => (
            <option key={v} value={v}>
              {field.label === "哪个变量" && def.zones?.[v]?.label
                ? def.zones[v].label + " · " + v
                : v}
            </option>
          ))}
        </select>
      ) : (
        <small>
          先到「记录和段落」里
          {field.label === "哪个组件"
            ? "将段落设为组件"
            : field.label === "哪一段"
            ? "写一段"
            : field.label === "哪个变量"
              ? "加一个变量"
              : "加一个记录"}
        </small>
      );
    }
    default:
      return (
        <Formula
          {...common}
          kind={field.type}
          field={name}
          value={value}
          empty={
            field.type === "who"
              ? (voice ?? "我")
              : name === "role"
                ? "这张角色牌"
                : field.optional
                  ? "不限定"
                  : undefined
          }
          onChange={onChange}
        />
      );
  }
}

/** One of the pack's sounds, with a way to hear it and to bring another. */
function SoundPick({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const { pack, addSound } = useEditing();
  const sounds = pack.sounds ?? {};
  const [bad, setBad] = useState("");
  const file = useRef<HTMLInputElement>(null);
  return (
    <span className="mk-formula">
      <span className="mk-formula-line">
        <select
          aria-label={label}
          value={Object.hasOwn(sounds, value) ? value : ""}
          onChange={(e) =>
            e.target.value === "+"
              ? file.current?.click()
              : onChange(e.target.value)
          }
        >
          <option value="">（没有选）</option>
          {Object.keys(sounds).map((v) => (
            <option key={v}>{v}</option>
          ))}
          <option value="+">＋ 加一个音效文件…</option>
        </select>
        {Object.hasOwn(sounds, value) && (
          <button
            type="button"
            className="mk-fx"
            data-sound="none"
            aria-label={`试听${value}`}
            title="试听"
            onClick={() => void gameAudio.playData(sounds[value], true)}
          >
            ▶
          </button>
        )}
      </span>
      {bad ? (
        <small className="mk-bad">{bad}</small>
      ) : (
        <small>MP3、WAV 等，太长的只留前 8 秒</small>
      )}
      <input
        hidden
        ref={file}
        type="file"
        accept="audio/*"
        aria-label="选音效文件"
        onChange={async (e) => {
          const picked = e.target.files?.[0];
          e.target.value = "";
          if (!picked) return;
          try {
            setBad("");
            const data = await openSound(picked);
            onChange(addSound(soundName(picked.name, sounds), data));
          } catch (error) {
            setBad(error instanceof Error ? error.message : "音效打不开");
          }
        }}
      />
    </span>
  );
}
/** The answers of a question everybody gets at once. */
function Answers({
  value,
  onChange,
  names,
}: {
  value: Choice[];
  onChange: (v: Choice[]) => void;
  names: string[];
}) {
  const [open, setOpen] = useState<number | null>(null);
  const change = (i: number, patch: Partial<Choice>) =>
    onChange(
      value.map((c, n) =>
        n === i
          ? (Object.fromEntries(
              Object.entries({ ...c, ...patch }).filter(
                ([, v]) => v !== undefined,
              ),
            ) as Choice)
          : c,
      ),
    );
  return (
    <div className="mk-answers">
      {value.map((c, i) => {
        const own = c.each ? [...names, c.as || "x"] : names;
        return (
          <div key={i}>
            <Words
              label={`选项 ${i + 1}`}
              names={own}
              value={c.label}
              onChange={(v) => change(i, { label: v })}
            />
            <span>
              <button
                type="button"
                className="mk-link"
                aria-expanded={open === i}
                onClick={() => setOpen(open === i ? null : i)}
              >
                {open === i ? "收起" : c.each || c.when ? "已有设置" : "更多"}
              </button>
              {value.length > 1 && (
                <button
                  type="button"
                  className="mk-x"
                  aria-label={`删除选项 ${i + 1}`}
                  onClick={() => onChange(value.filter((_, n) => n !== i))}
                >
                  ×
                </button>
              )}
            </span>
            {open === i && (
              <div className="mk-answer-more">
                <span className="mk-label">什么条件下出现（“我”是选的人）</span>
                <ConditionEditor
                  label="什么条件下出现"
                  names={own}
                  value={c.when}
                  onChange={(v) => change(i, { when: v })}
                />
                <span className="mk-label">给一组里的每个都出一项</span>
                <Formula
                  kind="list"
                  label="给一组里的每个都出一项"
                  empty="不用，只有这一项"
                  names={names}
                  value={c.each}
                  onChange={(v) => change(i, { each: v })}
                />
                <span className="mk-label">记下的回答</span>
                <Formula
                  label="记下的回答"
                  empty={c.each ? "选中的那个" : "选项的文字"}
                  names={own}
                  value={c.value}
                  onChange={(v) => change(i, { value: v })}
                />
              </div>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className="mk-more"
        onClick={() => onChange([...value, { label: "新选项" }])}
      >
        ＋ 加选项
      </button>
    </div>
  );
}
/** A picture with its frame; a click or a dropped file changes it. */
export function Picture({
  value,
  onChange,
  shape,
  label,
  name,
  optional,
  size,
}: {
  /** Other pixels than usual for the shape. */
  size?: [number, number];
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  shape: Shape;
  label: string;
  name: string;
  optional?: boolean;
}) {
  const { pack, addPicture } = useEditing();
  const file = useRef<HTMLInputElement>(null);
  const [cutting, setCutting] = useState<Cut | null>(null);
  const [bad, setBad] = useState("");
  const src = value
    ? value.startsWith("/")
      ? assetUrl(value)
      : pack.images[value]
    : "";
  const [w, h] = size ?? SIZES[shape];
  async function take(picked: File | undefined) {
    if (!picked) return;
    try {
      setBad("");
      setCutting({ picture: await openPicture(picked) });
    } catch (e) {
      setBad(e instanceof Error ? e.message : "图片打不开");
    }
  }
  return (
    <div className="mk-picture">
      <button
        type="button"
        style={{ aspectRatio: `${w} / ${h}` }}
        aria-label={`${label}：${src ? "换图片" : "选图片"}`}
        onClick={() => file.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void take(e.dataTransfer.files[0]);
        }}
      >
        {src ? (
          <img src={src} alt="" draggable={false} />
        ) : (
          <span>＋ 图片</span>
        )}
      </button>
      <span>
        <b>{label}</b>
        <small>
          {src
            ? value!.startsWith("/")
              ? "用游戏自带的图"
              : `${Math.round((src.length * 0.75) / 1024)} KB`
            : optional
              ? "可以不放"
              : "不放图时按文字自动画一张"}
        </small>
        {src && !value!.startsWith("/") && (
          <button
            type="button"
            className="mk-link"
            onClick={() => void cutAgain(src).then(setCutting)}
          >
            重新选区域
          </button>
        )}
        {src && (
          <button
            type="button"
            className="mk-link"
            onClick={() => onChange(optional ? undefined : "")}
          >
            去掉图片
          </button>
        )}
        {bad && <em className="mk-bad">{bad}</em>}
      </span>
      <input
        hidden
        ref={file}
        type="file"
        accept="image/*"
        onChange={(e) => {
          void take(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {cutting && (
        <Cutter
          cut={cutting}
          shape={shape}
          size={size}
          onClose={() => setCutting(null)}
          onDone={(data) => {
            onChange(addPicture(name, data));
            setCutting(null);
          }}
        />
      )}
    </div>
  );
}
export type Cut = {
  picture: ImageBitmap;
  /** Where it lay when it was cut before. */
  at?: Rect;
};
/** Shows the whole picture and asks for the part to keep. */
export function Cutter({
  cut,
  shape,
  size,
  onDone,
  onClose,
}: {
  cut: Cut;
  shape: Shape;
  size?: [number, number];
  onDone: (data: string) => void;
  onClose: () => void;
}) {
  const { picture } = cut;
  const frame = size ?? SIZES[shape];
  const [bad, setBad] = useState("");
  const wide = (fit: (...n: number[]) => number) =>
    picture.width * fit(frame[0] / picture.width, frame[1] / picture.height);
  const on: Framed = {
    image: picture,
    part: [0, 0, picture.width, picture.height],
    frame,
    least: wide(Math.min),
    most: wide(Math.max) * 5,
  };
  const middle = (w: number): Rect => {
    const h = (w * picture.height) / picture.width;
    return { x: (frame[0] - w) / 2, y: (frame[1] - h) / 2, w, h };
  };
  const [at, setAt] = useState<Rect>(() => cut.at ?? middle(wide(Math.max)));
  return (
    <Modal
      title="选区域"
      className="dossier-window mk-window mk-cutter"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-cut">
        <Framing on={on} rect={at} onRect={setAt} />
        <div>
          <p>亮框里的就是留下的部分。拖动图片换位置，滚轮或双指放大缩小。</p>
          <FramingSize on={on} rect={at} onRect={setAt} />
          <button type="button" onClick={() => setAt(middle(wide(Math.min)))}>
            整张放进去
          </button>
          <button type="button" onClick={() => setAt(middle(wide(Math.max)))}>
            铺满
          </button>
          {bad && <em className="mk-bad">{bad}</em>}
          <button
            type="button"
            className="mk-red"
            onClick={() => {
              try {
                const data = saveArt(cutAt(picture, shape, at, frame), shape);
                rememberCut(data, { picture, at });
                onDone(data);
              } catch (e) {
                setBad(e instanceof Error ? e.message : "图片存不下来");
              }
            }}
          >
            用这个区域
          </button>
        </div>
      </div>
    </Modal>
  );
}
