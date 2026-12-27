import { variableOps } from "../../../../packages/rules/src/mods/variable-data.ts";
import { Glyphs, ChildSummary } from "./BlockGlyphs.tsx";
import { studioPulse } from "./StudioFeedback.tsx";
import { ErrorBoundary } from "../components/ErrorBoundary.tsx";
import {
  Caption,
  FieldShortcuts,
  PeerSelect,
  ReferenceStrip,
  family,
  foldedWords,
  references,
  useBlockView,
} from "./BlockDisplay.tsx";
import { QuickTrial } from "./QuickTrial.tsx";
import { SkillBookWindow } from "./SkillBookWindow.tsx";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type MutableRefObject,
  type ReactNode,
} from "react";
import {
  BLOCKS,
  type Block,
  type Choice,
} from "../../../../packages/rules/src/mods/blocks.ts";
import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import {
  BlockField,
  ConditionEditor,
  Formula,
  Num,
  Resources,
  Row,
  Text,
  Tick,
  SettledProvider,
  VoiceProvider,
  useEditing,
  Words,
} from "./fields.tsx";
import {
  asking,
  carry,
  countInside,
  doerIn,
  foldAll,
  holds,
  insertAll,
  inside,
  landing,
  mark,
  paysBlindly,
  paysUnasked,
  range,
  removeAll,
  shift,
  siblings,
  taken,
  unwrap,
  withDoer,
  wrap,
  WRAPS,
} from "./block-edit.ts";
import {
  clipBlocks,
  clipboard,
  placeBlocks,
  type BlockClip,
  type SkillClip,
} from "./clip.ts";
import {
  AskWindow,
  useMenu,
  type MenuItem,
  type OpenMenu,
  type Question,
} from "./Menu.tsx";
import { at, misplaced, namesAt, parent, voiceAt } from "./model.ts";
import { settledAt } from "./dilemma.ts";
import type { Pin } from "./Pins.tsx";
import { combos } from "./combos.ts";
import { GROUPS, Palette } from "./Palette.tsx";
import type { PinId, PinKind } from "./pins.ts";
import {
  describe,
  explainField,
  plain,
  sayBlock,
  speaking,
  voiceOf,
} from "./words.ts";
import { Modal } from "../components/Modal.tsx";
import { BlockNavigator } from "./BlockNavigator.tsx";
import { swapBranches } from "./block-navigation.ts";
import { optionWords, questionWords } from "./say-card.ts";

/** The block the whole skill is, whichever that is at the moment. */
const MAIN = "main";
/** From here on the settings stand beside the blocks (creator.css). */
const BESIDE = "(min-width: 1101px)";
type Press = { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean };
type Tools = {
  size: ReturnType<typeof useBlockView>["view"]["size"];
  peers: Map<string, string>;
  editField: (path: string, field: string) => void;
  choosing: boolean;
  picked: readonly string[];
  select: (path: string, e?: Press) => void;
  menu: (path: string, e: Parameters<OpenMenu>[0]) => void;
  fold: (path: string, value: boolean) => void;
  add: (list: string, index: number) => void;
  drop: (list: string, index: number, copy: boolean) => void;
  dragging: readonly string[];
  drag: (path: string | null) => void;
  /** Carried over a block, an option or a list; tells what would happen. */
  hover: (over: string, e: DragEvent) => void;
  release: (over: string, e: DragEvent) => void;
  /** What the blocks are carried over just now. */
  aim: { over: string; ok: boolean } | null;
};
/** For everything blocks can be dropped on. */
const target = (over: string, tools: Tools) => ({
  onDragOver: (e: DragEvent) => tools.hover(over, e),
  onDrop: (e: DragEvent) => tools.release(over, e),
});
const aimed = (over: string, tools: Tools) =>
  tools.aim?.over === over ? (tools.aim.ok ? "into" : "refused") : "";
const NEST: Record<string, string> = {
  then: "",
  body: "",
  won: "有人拍下时",
  else: "否则",
  none: "没有可选的时候",
};

function Gap({
  list,
  index,
  tools,
  last,
}: {
  list: string;
  index: number;
  tools: Tools;
  last: boolean;
}) {
  const [over, setOver] = useState(false);
  return (
    <button
      type="button"
      className={`mk-gap ${last ? "last" : ""} ${over ? "over" : ""}`}
      aria-label={last ? "在最后加一块积木" : `在第 ${index + 1} 块前加积木`}
      onClick={() => tools.add(list, index)}
      onDragOver={(e) => {
        if (!tools.dragging.length) return;
        if (tools.dragging.some((p) => list.startsWith(`${p}.`)))
          return tools.hover(list, e);
        tools.hover("", e);
        e.preventDefault();
        e.dataTransfer.dropEffect = e.ctrlKey || e.altKey ? "copy" : "move";
        e.stopPropagation();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        tools.drop(list, index, e.ctrlKey || e.altKey);
      }}
    >
      <span>{last ? "＋ 加积木" : <>＋<small> 在第 {index+1} 块前插入</small></>}</span>
    </button>
  );
}
function List({ path, tools }: { path: string; tools: Tools }) {
  const { def } = useEditing();
  const blocks = (at(def, path) ?? []) as Block[];
  if (!Array.isArray(blocks)) return null;
  return (
    <ol className="mk-blocks">
      {blocks.map((block, i) => (
        <Fragment key={i}>
          <Gap list={path} index={i} tools={tools} last={false} />
          <Item block={block} path={`${path}.${i}`} tools={tools} />
        </Fragment>
      ))}
      <Gap list={path} index={blocks.length} tools={tools} last />
    </ol>
  );
}
function useProblemsIn(path: string) {
  const { problems, base } = useEditing();
  const here = `${base}.${path}`;
  return problems.filter(
    (p) =>
      p.at === here ||
      // Nested blocks carry their own mark.
      (p.at.startsWith(`${here}.`) &&
        !/\.(then|else|body|won|none|options)\./.test(p.at.slice(here.length))),
  );
}
function Item({
  block,
  path,
  tools,
}: {
  block: Block;
  path: string;
  tools: Tools;
}) {
  const def = BLOCKS[block.do];
  const wrong = block.off ? undefined : misplaced(block, path);
  const { def: card, set, problems, base, goTo } = useEditing();
  const issues = useProblemsIn(path);
  const bad = [
    ...issues.filter((p) => p.at === base + "." + path).map((p) => p.text),
    ...(wrong ? [wrong] : []),
  ];
  const chosen = tools.picked.includes(path);
  const hiddenIssue =
    block.fold &&
    problems.find(
      (p) => p.at.startsWith(base + "." + path + ".") && !issues.includes(p),
    );
  const kind = family(block);
  const [list, place] = parent(path);
  const next = at(card, `${list}.${place + 1}`) as Block | undefined;
  const nested = holds(block);
  const voice = voiceAt(card, path);
  const within = nested ? countInside(block) : 0;
  return (
    <li
      className={`mk-block ${nested ? "holds" : ""} g-${GROUPS.indexOf(def?.group ?? "")} ${chosen ? "chosen" : ""} ${block.off ? "off" : ""} ${tools.dragging.includes(path) ? "dragged" : ""} ${aimed(path, tools)}`}
      data-path={path}
      data-category={kind}
      data-problem={issues.length || hiddenIssue || wrong || !def ? "true" : undefined}
      data-linked={!chosen && tools.peers.has(path) ? "true" : undefined}
      {...target(path, tools)}
      draggable
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = "copyMove";
        e.dataTransfer.setData("text/plain", def?.label ?? "");
        tools.drag(path);
      }}
      onDragEnd={() => tools.drag(null)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        tools.menu(path, e);
      }}
    >
      <span className="mk-block-tools">
        {within > 0 && (
          <button
            type="button"
            aria-label={block.fold ? "展开里面的积木" : "收起里面的积木"}
            aria-expanded={!block.fold}
            title={block.fold ? "展开" : "收起"}
            onClick={() => tools.fold(path, !block.fold)}
          >
            {block.fold ? "▸" : "▾"}
          </button>
        )}
        <button
          type="button"
          aria-label="这块积木的更多操作"
          title="更多操作（也可以点右键）"
          onClick={(e) => tools.menu(path, e)}
        >
          ⋯
        </button>
      </span>
      <button
        type="button"
        className="mk-say"
        aria-pressed={chosen}
        onClick={(e) => tools.select(path, e)}
      >
        <Caption kind={kind} label={def?.label ?? block.do} />
        {tools.size!=="紧凑" || chosen ? <Glyphs block={block} path={path} /> : null}
        {!chosen && tools.peers.has(path) && (
          <u className="mk-shared">同一引用</u>
        )}
        {block.off && <u className="off">停用</u>}
        {block.bookRef && <u className="when">公共技能</u>}
        {block.when !== undefined && (
          <u className="when">
            如果 {speaking(voice, () => explainField(block.when))}
          </u>
        )}
        <b>
          {block.do === "choose"
            ? `问「${speaking(voice, () => sayBlock(block))}」`
            : speaking(voice, () => sayBlock(block)) || def?.label}
        </b>
        {block.memo && <small className="mk-memo">✎ {block.memo}</small>}
        {bad.length > 0 && (
          <em className="mk-bad" title={bad[0]}>
            {bad[0]}
          </em>
        )}
      </button>
      {!tools.choosing &&
        (!block.fold || issues.length > 0) &&
        (issues.length > 0 || chosen || tools.size !== "紧凑") && (
          <FieldShortcuts
            block={block}
            path={path}
            size={tools.size}
            selected={chosen}
            issues={issues}
            edit={tools.editField}
          />
        )}
      {tools.choosing && issues.length > 0 && (
        <p className="mk-how">{issues[0].text}</p>
      )}
      {hiddenIssue && goTo && (
        <button
          className="mk-more mk-edit-error"
          type="button"
          onClick={() => goTo(hiddenIssue.at)}
        >
          里面有问题 · {hiddenIssue.text}
        </button>
      )}
      {paysBlindly(card, path) && !block.off && (
        <p className="mk-how">
          直接付，不问玩家。付不起的话，后面的积木也都不做。
        </p>
      )}
      {!block.fold && paysUnasked(block) && (
        <p className="mk-how">
          满足条件就直接付，不问玩家。
          <button
            type="button"
            onClick={() =>
              set(path, asking(block, sayBlock((block.then as Block[])[0])))
            }
          >
            改成让玩家选付不付
          </button>
        </p>
      )}
      {block.fold && within > 0 && (
        <button
          type="button"
          className="mk-more"
          onClick={() => tools.fold(path, false)}
        >
          ▸ 收起了 {within} 块积木{" "}
          <ChildSummary block={block} />
          <span className="mk-fold-words">
            {foldedWords(card, block, path)}
          </span>
        </button>
      )}
      {block.do === "choose" && !block.fold && (
        <Options path={`${path}.options`} tools={tools} />
      )}
      <div className={block.do === "if" ? "mk-branches" : "mk-flow-children"}>
        {Object.entries(block.fold ? {} : NEST).map(([key, usual]) => {
          let label = usual;
          if (BLOCKS[block.do]?.fields[key]?.type !== "blocks") return null;
          const has = Array.isArray(block[key]) && block[key].length;
          const optional = key === "else" || key === "none";
          if (key === "none" && block.do === "auction") label = "没人出价时";
          if (block.do === "letDo")
            label = `由${voiceOf(block.who, voice) ?? "我"}依次做`;
          if (block.do === "if")
            label = key === "then" ? "满足时，依次做" : "不满足时，改做";
          if (block.do === "if" && key === "else" && !has)
            return (
              <div
                key={key}
                className={`mk-how ${aimed(`${path}.${key}`, tools)}`}
                {...target(`${path}.${key}`, tools)}
              >
                不满足时：只跳过这一块，
                {next?.do
                  ? `接着做「${speaking(voice, () => sayBlock(next))}」`
                  : "后面还有积木的话照常做"}
                。
                <button
                  type="button"
                  onClick={() => tools.add(`${path}.${key}`, 0)}
                >
                  ＋ 不满足时改做别的
                </button>
                <button
                  type="button"
                  onClick={() => set(`${path}.${key}`, [{ do: "stop" }])}
                >
                  不满足就结束整个效果
                </button>
              </div>
            );
          if (optional && !has)
            return (
              <button
                key={key}
                type="button"
                className={`mk-more ${aimed(`${path}.${key}`, tools)}`}
                {...target(`${path}.${key}`, tools)}
                onClick={() => tools.add(`${path}.${key}`, 0)}
              >
                ＋ {label}…
              </button>
            );
          return (
            <div
              key={key}
              data-arm={key}
              className={`mk-nest ${aimed(`${path}.${key}`, tools)}`}
              {...target(`${path}.${key}`, tools)}
            >
              {label && <span>{label}{has ? <small className="mk-arm-size"> · {has} 块</small>:null}</span>}
              <List path={`${path}.${key}`} tools={tools} />
            </div>
          );
        })}
      </div>
      {block.exchange && !block.fold && (
        <div className="mk-nest">
          <span>成批兑换以后</span>
          <List path={`${path}.exchange.body`} tools={tools} />
        </div>
      )}
    </li>
  );
}
const BUT_ACTOR = "filter(others, p => p != actor)";
/** Who does the blocks of a list, in the line above them. */
type Doer = {
  /** What it is that comes before: 「建好以后」. */
  lead: string;
  /** Whom the sentence is about, if that is somebody else. */
  actor?: string;
};
function DoerPick({
  list,
  lead,
  actor,
  onPick,
}: Doer & { list: string; onPick: (who: string, among?: string) => void }) {
  const { def } = useEditing();
  const { who = "", among } = doerIn(def, list) ?? {};
  const names = useMemo(() => namesAt(def, `${list}.0`), [def, list]);
  const some: [string, string][] = [
    ["", "我（本角色）"],
    ...(actor ? [["actor", "该玩家"] as [string, string]] : []),
    ["else", "其他玩家"],
    ["players", "每个人"],
  ];
  const kind = !among && some.some(([id]) => id === who) ? who : "else";
  /** Those one of whom is named, then what needs no naming. */
  const which: [string, string][] = [
    ["others", "我指定的 1 名"],
    ...(actor
      ? [[BUT_ACTOR, "我指定的 1 名（该玩家除外）"] as [string, string]]
      : []),
    ["each", "每一名"],
    ["=", "函数指定的"],
  ];
  const now = among ?? (who === "others" ? "each" : "=");
  return (
    <span className="mk-doer">
      {lead}，由
      <select
        aria-label={`${lead}，由谁来做`}
        value={kind}
        title={actor && `「该玩家」就是${actor}`}
        onChange={(e) =>
          e.target.value === "else"
            ? onPick("", "others")
            : onPick(e.target.value)
        }
      >
        {some.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      {kind === "else" && "里"}
      {kind === "else" && (
        <select
          aria-label={`${lead}，哪一名`}
          value={now}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "each") onPick("others");
            else if (v === "=") onPick("startPlayer");
            else onPick("", v);
          }}
        >
          {which.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
          {!which.some(([id]) => id === now) && (
            <option value={now}>{explainField(now)}里我指定的 1 名</option>
          )}
        </select>
      )}
      {kind === "else" && now === "=" && (
        <Formula
          label={`${lead}，用函数指定`}
          kind="who"
          names={names}
          empty="我（本角色）"
          value={who}
          onChange={(v) => onPick(String(v ?? ""))}
        />
      )}
      来做：
    </span>
  );
}
/**
 * A block the game asks for at a time of its own. It looks and is set like
 * any other; only its place is fixed, and what it holds comes after it.
 */
function Pinned({
  pin,
  head,
  path,
  chosen,
  tools,
  onSelect,
  onMenu,
}: {
  pin: Pin;
  /** Stands above its blocks instead of the usual words. */
  head?: ReactNode;
  path: string;
  chosen: boolean;
  tools: Tools;
  onSelect: () => void;
  onMenu: (e: Parameters<OpenMenu>[0]) => void;
}) {
  const { problems, base } = useEditing();
  const here = `${base}.${pin.at}`;
  const bad =
    problems.find(
      (p) =>
        p.at === here ||
        (p.at.startsWith(`${here}.`) && !p.at.startsWith(`${base}.${path}.`)),
    )?.text ?? pin.wrong;
  return (
    <li
      className={`mk-block pinned ${pin.inside ? "holds" : ""} g-${GROUPS.indexOf(pin.group)} ${chosen ? "chosen" : ""}`}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onMenu(e);
      }}
    >
      <span className="mk-block-tools">
        <button
          type="button"
          aria-label="这块积木的更多操作"
          title="更多操作（也可以点右键）"
          onClick={onMenu}
        >
          ⋯
        </button>
      </span>
      <button
        type="button"
        className="mk-say"
        aria-pressed={chosen}
        onClick={onSelect}
      >
        <Caption kind="timing" label={pin.label} />
        <b>{pin.text}</b>
        {bad && (
          <em className="mk-bad" title={bad}>
            {bad}
          </em>
        )}
      </button>
      {pin.inside && (
        <div
          className={`mk-nest ${aimed(path, tools)}`}
          {...target(path, tools)}
        >
          {head ?? <span>{pin.inside}</span>}
          <List path={path} tools={tools} />
        </div>
      )}
    </li>
  );
}
function Options({ path, tools }: { path: string; tools: Tools }) {
  const { def, set } = useEditing();
  const list = (at(def, path) ?? []) as Choice[];
  return (
    <div className="mk-options">
      {list.map((c, i) => {
        const here = `${path}.${i}`;
        return <OptionRow key={i} choice={c} path={here} tools={tools} />;
      })}
      <button
        type="button"
        className="mk-more"
        onClick={() => {
          set(path, [...list, { label: "新选项", then: [] }]);
          tools.select(`${path}.${list.length}`);
        }}
      >
        ＋ 加选项
      </button>
    </div>
  );
}
function OptionRow({
  choice: c,
  path,
  tools,
}: {
  choice: Choice;
  path: string;
  tools: Tools;
}) {
  const bad = useProblemsIn(path);
  const { def } = useEditing();
  const voice = voiceAt(def, path);
  const chosen = tools.picked.includes(path);
  return (
    <div
      className={`mk-option ${chosen ? "chosen" : ""} ${aimed(path, tools)}`}
      data-path={path}
      {...target(path, tools)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        tools.menu(path, e);
      }}
    >
      <button
        type="button"
        className="mk-say"
        aria-pressed={chosen}
        onClick={() => tools.select(path)}
      >
        <i>{c.each ? "每个一项" : "选项"}</i>
        {c.each !== undefined && (
          <u>{speaking(voice, () => explainField(c.each))}</u>
        )}
        {c.when !== undefined && (
          <u className="when">
            如果 {speaking(voice, () => explainField(c.when))}
          </u>
        )}
        <b>
          {c.options
            ? "分开的几项"
            : `按钮「${speaking(voice, () => plain(c.label))}」`}
        </b>
        {bad.length > 0 && <em className="mk-bad">{bad[0].text}</em>}
      </button>
      {c.options ? (
        <Options path={`${path}.options`} tools={tools} />
      ) : (
        !(c.idle && !c.then?.length) && (
          <List path={`${path}.then`} tools={tools} />
        )
      )}
    </div>
  );
}

export type EffectHandle = {
  picked: readonly string[];
  paste: (clip: BlockClip) => void;
};
const useClip = () => {
  const clip = useSyncExternalStore(clipboard.watch, clipboard.get);
  return clip?.kind === "blocks" ? clip : null;
};
/** An effect as a stack of blocks, with the chosen one's settings beside it. */
export function EffectEditor({
  path: whole,
  doer,
  pays = [],
  card,
  starts,
  focus,
  handle,
  settle,
  pin,
  also = [],
  offers = [],
  onPin,
  onSkill,
  more,
}: {
  path: string;
  /** Lets the author say who does the blocks. */
  doer?: Doer;
  /** What happens to a price first, each with blocks of its own. */
  pays?: Pin[];
  /** Adds a whole skill, where there can be one more. */
  onSkill?: (clip: SkillClip) => void;
  /** Stand below the blocks: they hold whatever the blocks do. */
  also?: Pin[];
  /** What else can be added here than the blocks everybody has. */
  offers?: PinKind[];
  /** Stands above the blocks, which then happen because of it. */
  pin?: Pin;
  /** Adds one of those. */
  onPin?: (id: PinId) => string | void;
  /** Settings a block has only in this place. */
  more?: (path: string, block: Block) => ReactNode;
  /** Puts right what belongs around the blocks after each change. */
  settle?: (def: ModuleDef) => ModuleDef;
  card?: string;
  /** What sets the blocks off, shown above them. */
  starts: ReactNode;
  /** A block to show first, such as one found by searching. */
  focus?: { path: string; field?: string };
  handle?: MutableRefObject<EffectHandle | null>;
}) {
  const { pack, def, set, say, addSound, phone, history } = useEditing();
  const [expanded, expand] = useState(false);
  const listOf = (list: string) => {
    const by = doer && doerIn(def, list);
    return by ? `${list}.${by.at}` : list;
  };
  const path = listOf(whole);
  const { view, controls } = useBlockView();
  const effect = at(def, path);
  const [picked, pick] = useState<readonly string[]>([]);
  const [many, setMany] = useState(false);
  const [book, openBook] = useState(false);
  const [navigation, navigate] = useState<"outline" | "batch" | null>(null);
  // Beside the blocks there is room to show at once how it is set.
  const [pinOn, setPinOn] = useState(() =>
    (pin || pays.length) && matchMedia(BESIDE).matches ? MAIN : "",
  );
  type Spot = { list: string; index: number; more?: boolean };
  const [adding, setAdding] = useState<Spot | null>(null);
  /** Blocks are being pointed at to keep them; then the window comes back. */
  const [gather, setGather] = useState<Spot | null>(null);
  const [asking, setAsking] = useState<Question | null>(null);
  const [dragging, setDragging] = useState<readonly string[]>([]);
  /** What is said beside the pointer while blocks are carried. */
  const [aim, setAim] = useState<
    (NonNullable<Tools["aim"]> & { text: string }) | null
  >(null);
  const tip = useRef<HTMLDivElement>(null);
  const spot = useRef({ x: 0, y: 0 });
  const fading = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(fading.current), []);
  const placeTip = () => {
    const box = tip.current;
    if (!box) return;
    const { x, y } = spot.current;
    const left = Math.min(x + 16, innerWidth - box.offsetWidth - 8);
    const under = y + 20 + box.offsetHeight < innerHeight;
    box.style.left = `${Math.max(8, left)}px`;
    box.style.top = `${under ? y + 20 : y - box.offsetHeight - 12}px`;
  };
  useLayoutEffect(placeTip, [aim]);
  const [menu, openMenu] = useMenu();
  const clip = useClip();
  const holder = useRef<HTMLDivElement>(null);
  /** Set by the keyboard: the chosen block takes the focus along. */
  const follow = useRef(false);
  const change = (next: typeof def, quiet?: boolean) => {
    // The whole card changes at once: lists may move into one another.
    set("", settle ? settle(next) : next, quiet);
  };
  const after = (done: { root: typeof def; paths: string[] }) => {
    change(done.root);
    pick(done.paths);
    if (done.paths.length) studioPulse("block");
    setPinOn("");
  };
  const insert = (
    root: typeof def,
    list: string,
    index: number,
    blocks: Block[],
  ) =>
    pays[0]?.fill
      ? pays[0].fill(root, blocks, list === path)
      : after(insertAll(root, list, index, blocks));
  const isBlock = (p: string) => !!at(def, p)?.do;
  const selectedPath = picked.length === 1 ? picked[0] : "";
  const indexing = !!selectedPath;
  const links = useMemo(
    () =>
      indexing ? references(def, effect, path) : new Map<string, Set<string>>(),
    [def, effect, path, indexing],
  );
  const refs = links.get(selectedPath);
  const peers = useMemo(() => {
    const results = new Map<string, string>();
    if (refs?.size)
      for (const [other, names] of links) {
        if (
          other === selectedPath ||
          !Array.from(names).some((v) => refs.has(v))
        )
          continue;
        const block = at(def, other);
        if (block)
          results.set(
            other,
            speaking(voiceAt(def, other), () => sayBlock(block)) || block.do,
          );
      }
    return results;
  }, [def, links, selectedPath, refs]);
  const tools: Tools = {
    size: view.size,
    choosing: !!gather || many || picked.length > 1,
    peers,
    editField: (p, key) => jump(p, key),
    picked,
    select: (p, e) => {
      setPinOn("");
      const last = picked.at(-1);
      if (last && isBlock(p) && isBlock(last)) {
        if (e?.shiftKey) return pick(range(last, p));
        if (many || gather || e?.ctrlKey || e?.metaKey) {
          const same = siblings([last, p])[1].length > 1 || last === p;
          return pick(
            picked.includes(p)
              ? picked.filter((v) => v !== p)
              : same
                ? [...picked, p]
                : [p],
          );
        }
      }
      pick(picked.length === 1 && picked[0] === p ? [] : [p]);
    },
    menu: (p, e) => {
      const all = picked.includes(p) ? picked : [p];
      if (all !== picked) pick(all);
      openMenu(e, actions(all));
    },
    fold: (p, value) => change(mark(def, [p], "fold", value), true),
    add: (list, index) => setAdding({ list, index }),
    drop: (list, index, copy) => {
      if (dragging.length) change(carry(def, dragging, list, index, copy).root);
      setDragging([]);
      pick([]);
    },
    dragging,
    aim,
    hover: (over, e) => {
      if (!dragging.length) return;
      e.stopPropagation();
      const found = over ? landing(def, dragging, over) : null;
      if (found && found.why === undefined) {
        e.preventDefault();
        e.dataTransfer.dropEffect = e.ctrlKey || e.altKey ? "copy" : "move";
      } else if (over) e.dataTransfer.dropEffect = "none";
      spot.current = { x: e.clientX, y: e.clientY };
      placeTip();
      const next = found && {
        over,
        ok: found.why === undefined,
        text: found.why ?? found.text,
      };
      if (next?.over !== aim?.over || next?.text !== aim?.text) setAim(next);
    },
    release: (over, e) => {
      if (!dragging.length) return;
      e.stopPropagation();
      const found = landing(def, dragging, over);
      if (!found || found.why !== undefined) return;
      e.preventDefault();
      // Folded away, the blocks would seem to be gone.
      const open = at(def, over)?.fold ? mark(def, [over], "fold", false) : def;
      const copy = e.ctrlKey || e.altKey;
      change(carry(open, dragging, found.list, found.index, copy).root);
      setDragging([]);
      setAim(null);
      pick([]);
    },
    drag: (p) => {
      setDragging(p === null ? [] : picked.includes(p) ? picked : [p]);
      clearTimeout(fading.current);
      // Let go where it is not possible: time enough to read why.
      if (p === null && aim && !aim.ok)
        fading.current = setTimeout(() => setAim(null), 2600);
      else setAim(null);
    },
  };
  // After an undo a chosen place may be gone.
  const alive = picked.filter((p) => at(def, p) !== undefined);
  useEffect(() => {
    if (alive.length !== picked.length) pick(alive);
  });
  const fieldFocus = useRef<string | undefined>(undefined);
  const jump = (path: string, field?: string) => {
    fieldFocus.current = field;
    const parts = path.split(".");
    const closed = parts
      .map((_, i) => parts.slice(0, i + 1).join("."))
      .filter((p) => at(def, p)?.fold);
    if (closed.length) change(mark(def, closed, "fold", false), true);
    pick([path]);
    setPinOn("");
    follow.current = true;
  };
  useEffect(() => {
    if (focus) jump(focus.path, focus.field);
  }, [focus]);
  useEffect(() => {
    if (!follow.current || !picked.length) return;
    follow.current = false;
    const el = Array.from(
      holder.current?.querySelectorAll<HTMLElement>(".mk-stack [data-path]") ??
        [],
    )
      .find((v) => v.dataset.path === picked.at(-1))
      ?.querySelector<HTMLElement>(":scope > .mk-say");
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
    const request = fieldFocus.current;
    fieldFocus.current = undefined;
    if (request && request !== picked.at(-1)) {
      const rows = Array.from(
        holder.current?.querySelectorAll<HTMLElement>(
          ".mk-side .mk-field[data-path]",
        ) ?? [],
      );
      const row = rows
        .filter(
          (v) =>
            v.dataset.path &&
            (request === v.dataset.path ||
              request.startsWith(v.dataset.path + ".")),
        )
        .sort((a, b) => b.dataset.path!.length - a.dataset.path!.length)[0];
      if (!row) return;
      const key = request.slice(row.dataset.path!.length + 1);
      const resource = RESOURCES.find((r) => r === key);
      const data =
        resource &&
        Array.from(row.querySelectorAll<HTMLElement>(".mk-res > span")).find(
          (v) => v.querySelector("b")?.textContent === RESOURCE_NAMES[resource],
        );
      const parent = data || row;
      const control =
        parent.querySelector<HTMLElement>(
          "input:not([type=hidden]):enabled,textarea:enabled,select:enabled",
        ) ?? parent.querySelector<HTMLElement>("button:enabled");
      control?.focus({ preventScroll: true });
      if (control instanceof HTMLInputElement && control.type === "text")
        control.select();
      parent.scrollIntoView({ block: "nearest" });
    }
  }, [picked]);
  const selected = alive.length === 1 ? alive[0] : "";
  const target = selected ? at(def, selected) : undefined;
  const single = !!target?.do;
  // The one of the skill itself may turn into another while it is open.
  const main = pin ?? pays[0];
  const pinKey = (one: Pin) =>
    one === main ? MAIN : one.list ? one.at : one.id;
  const pinOpen = alive.length
    ? undefined
    : [...(pin ? [pin] : []), ...pays, ...also].find(
        (v) => pinKey(v) === pinOn,
      );
  const hand = (list: string, who: string, among?: string) => {
    const next = withDoer(def, list, who || undefined, among);
    pick([]);
    const [old] = pays;
    if (old?.fill) old.fill(def, at(next, list), list === whole);
    else change(next);
  };
  const pinned = (one: Pin) => (
    <Pinned
      key={one.list ?? one.id}
      pin={one}
      head={
        one.list &&
        doer && (
          <DoerPick
            list={one.list}
            lead={one.inside!}
            actor={doer.actor}
            onPick={(...who) => hand(one.list!, ...who)}
          />
        )
      }
      path={one.list ? listOf(one.list) : path}
      chosen={pinOpen === one}
      tools={tools}
      onSelect={() => {
        pick([]);
        setPinOn(pinOpen === one ? "" : pinKey(one));
      }}
      onMenu={(e) => {
        pick([]);
        setPinOn(pinKey(one));
        openMenu(e, [
          !!one.inside &&
            !!(at(def, one.list ?? path) as unknown[] | undefined)?.length && {
              label: "拆开，只留里面的",
              run: () => one.drop(true),
            },
          !!one.clip && {
            label: "存成组合…",
            run: () => keep([], one),
          },
          {
            label: "删除",
            keys: "Del",
            danger: true,
            run: () => one.drop(false),
          },
        ]);
      }}
    />
  );

  const copy = (paths: readonly string[]) => {
    const blocks = taken(def, paths) as Block[];
    clipboard.put(clipBlocks(pack, def, blocks));
    say(
      `已复制${blocks.length > 1 ? ` ${blocks.length} 块积木` : "积木"}，可以贴到别的卡、别的草稿里`,
    );
  };
  const paste = (what: BlockClip, list?: string, index?: number) => {
    if (pin && !pin.inside)
      return say("规则一直管用，后面不用接积木。要做别的，请另加一个技能");
    const placed = placeBlocks(pack, def, what);
    if (placed.problem) return say(placed.problem);
    for (const [name, data] of Object.entries(placed.pack.sounds ?? {}))
      if (pack.sounds?.[name] !== data) addSound(name, data);
    let [home, place] = [list ?? path, index ?? 0];
    if (list === undefined) {
      const last = alive.at(-1);
      if (!last) place = (at(def, path) as unknown[] | undefined)?.length ?? 0;
      else if (isBlock(last)) {
        [home, place] = parent(last);
        place++;
      } else {
        // On an option they go in at its end.
        home = `${last}.then`;
        place = (at(def, home) as unknown[] | undefined)?.length ?? 0;
      }
    }
    insert(placed.def, home, place, placed.blocks);
    if (placed.brought.length)
      say(`一起带来了：${placed.brought.map((v) => `「${v}」`).join("")}`);
  };
  useEffect(() => {
    if (!handle) return;
    handle.current = { paste, picked: alive };
    return () => void (handle.current = null);
  });
  const remove = (paths: readonly string[]) => {
    change(removeAll(def, paths));
    pick([]);
  };
  const twice = (paths: readonly string[]) => {
    const [list, places] = siblings(paths);
    after(insertAll(def, list, places.at(-1)! + 1, taken(def, paths)));
  };
  const move = (paths: readonly string[], by: -1 | 1) =>
    after(shift(def, paths, by));
  const off = (paths: readonly string[]) =>
    change(
      mark(
        def,
        paths,
        "off",
        taken(def, paths).some((b: any) => !b.off),
      ),
    );
  /** Blocks, or the block the whole skill is, for 「更多组合」. */
  const keep = (paths: readonly string[], whole?: Pin, back?: Spot) => {
    const blocks = taken(def, paths) as Block[];
    setAsking({
      title: "存成组合",
      label: "给它起个名字",
      value: (whole?.label || sayBlock(blocks[0]) || "我的组合").slice(0, 24),
      hint: "放在「加积木 → 更多组合」里，任何草稿都能用，以后可以改名。",
      done: "存起来",
      run: (name) =>
        void combos
          .keep(name, whole?.clip?.() ?? clipBlocks(pack, def, blocks))
          .then((fresh) => {
            say(fresh ? `已存成组合「${name}」` : "已经有一样的组合了");
            if (!back) return;
            setGather(null);
            pick([]);
            setAdding({ ...back, more: true });
          }),
    });
  };
  function actions(paths: readonly string[]): MenuItem[] {
    const [list, places] = siblings(paths);
    const size = (at(def, list) as unknown[])?.length ?? 0;
    const [first, last] = [places[0], places.at(-1)!];
    const blocks = taken(def, paths) as Block[];
    const real = blocks.every((b) => b?.do);
    const one = blocks.length === 1 && real ? blocks[0] : undefined;
    const sure = real || undefined;
    return [
      sure && { label: "复制", keys: "Ctrl+C", run: () => copy(paths) },
      sure && {
        label: "剪切",
        keys: "Ctrl+X",
        run: () => {
          copy(paths);
          remove(paths);
        },
      },
      !!clip && {
        label: real ? "粘贴到后面" : "粘贴到这个选项里",
        keys: "Ctrl+V",
        run: () =>
          real
            ? paste(clip, list, last + 1)
            : paste(
                clip,
                `${paths[0]}.then`,
                (at(def, `${paths[0]}.then`) as unknown[] | undefined)
                  ?.length ?? 0,
              ),
      },
      { label: "复制一份", keys: "Ctrl+D", run: () => twice(paths) },
      null,
      {
        label: "上移",
        keys: "Alt+↑",
        disabled: first <= 0 && paths.length === 1,
        run: () => move(paths, -1),
      },
      {
        label: "下移",
        keys: "Alt+↓",
        disabled: last >= size - 1 && paths.length === 1,
        run: () => move(paths, 1),
      },
      ...(real
        ? [
            null,
            {
              label: "批改数量…",
              run: () => {
                pick(paths);
                navigate("batch");
              },
            },
            one?.do === "if" && {
              label: "交换满足与不满足的效果",
              hint: "只交换两条分支，条件和累计次数保持原样",
              run: () => set(paths[0], swapBranches(one)),
            },
            ...WRAPS.map(([kind, label]) => ({
              label,
              run: () => after(wrap(def, paths, kind)),
            })),
            one &&
              inside(one).length > 0 && {
                label: "拆开，只留里面的",
                run: () => after(unwrap(def, paths[0])),
              },
            null,
            {
              label: blocks.some((b) => !b.off) ? "停用" : "重新启用",
              keys: "Ctrl+/",
              hint: "停用的不执行，也不会导出",
              run: () => off(paths),
            },
            { label: "存成组合…", run: () => keep(paths) },
            !many && {
              label: "多选",
              hint: "接着点别的，一起移动或复制",
              run: () => {
                setMany(true);
                pick(paths);
              },
            },
          ]
        : []),
      null,
      {
        label: "删除",
        keys: "Del",
        danger: true,
        run: () => remove(paths),
      },
    ];
  }

  /** The chosen place after an arrow key, along what is on the screen. */
  function walk(key: string): string | undefined {
    const shown = [
      ...(holder.current?.querySelectorAll<HTMLElement>("[data-path]") ?? []),
    ]
      .filter((el) => el.querySelector(":scope > .mk-say"))
      .map((el) => el.dataset.path!);
    const now = alive.at(-1);
    if (!now) return key === "ArrowDown" ? shown[0] : undefined;
    const i = shown.indexOf(now);
    if (key === "ArrowUp") return shown[i - 1];
    if (key === "ArrowDown") return shown[i + 1];
    if (key === "ArrowRight")
      return shown[i + 1]?.startsWith(`${now}.`) ? shown[i + 1] : undefined;
    return shown
      .slice(0, i)
      .reverse()
      .find((p) => now.startsWith(`${p}.`));
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const from = e.target as HTMLElement;
      if (
        document.querySelector("dialog[open], .mk-menu") ||
        from.matches?.("input, textarea, select, [contenteditable]") ||
        from.closest?.(".mk-quick-trial,.mk-block-view,.mk-block-fields") ||
        // Another part of the desk, such as the list of cards, has the focus.
        (from !== document.body && !holder.current?.contains(from))
      )
        return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const some = alive.length > 0;
      const blocks = some && alive.every(isBlock);
      if (!mod && !e.altKey && key.startsWith("arrow")) {
        const next = walk(e.key);
        if (!next) return;
        follow.current = true;
        const last = alive.at(-1);
        const beside =
          last && e.shiftKey && blocks && siblings([last, next])[1].length > 1;
        pick(beside ? [...new Set([...alive, next])] : [next]);
      } else if (key === "escape" && (some || many || gather)) {
        pick([]);
        setMany(false);
        setGather(null);
      } else if (mod && key === "a") {
        const list = some ? siblings(alive)[0] : path;
        const all = at(def, list) as unknown[] | undefined;
        if (!all?.length || (some && !blocks)) return;
        pick(all.map((_, i) => `${list}.${i}`));
      } else if (pinOpen && ["delete", "backspace"].includes(key))
        pinOpen.drop(false);
      else if (!some) return;
      else if (key === "delete" || key === "backspace") remove(alive);
      else if (e.altKey && key === "arrowup") move(alive, -1);
      else if (e.altKey && key === "arrowdown") move(alive, 1);
      else if (mod && key === "d") twice(alive);
      else if (!blocks || !mod) return;
      else if (key === "c" && getSelection()?.isCollapsed !== false)
        copy(alive);
      else if (key === "x") {
        copy(alive);
        remove(alive);
      } else if (key === "/") off(alive);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  const lines = useMemo(
    () =>
      Array.isArray(effect)
        ? speaking(voiceAt(def, path), () => describe(effect, path))
        : [],
    [effect, path, def],
  );
  const deep =
    Array.isArray(effect) && effect.some((b: Block) => countInside(b) > 0);
  const folded =
    deep && effect.some((b: Block) => b.fold && countInside(b) > 0);
  const chosenPin = pinOpen?.clip ? pinOpen : undefined;
  const bar = (text: ReactNode) => (
    <div className="mk-starts">
      <span>{text}</span>
      {controls}
      {(!pin || pin.inside) && (
        <button type="button" onClick={() => openBook(true)}>
          技能库
        </button>
      )}
      {phone && !expanded && (
        <button
          type="button"
          onClick={() => expand(true)}
          aria-label="全屏编辑积木"
        >
          全屏
        </button>
      )}
      {!!lines.length && (
        <button
          type="button"
          title="查看嵌套积木、引用或批改资源数量"
          aria-label="积木导航"
          onClick={() => navigate("outline")}
        >
          导航
        </button>
      )}
      {deep && (
        <button
          type="button"
          onClick={() => change(foldAll(def, path, !folded), true)}
        >
          {folded ? "全部展开" : "全部收起"}
        </button>
      )}
      {lines.length > 1 && (
        <button
          type="button"
          aria-pressed={many}
          onClick={() => {
            setMany(!many);
            if (many) pick(alive.slice(-1));
          }}
        >
          多选
        </button>
      )}
      {clip && (!pin || pin.inside) && (
        <button type="button" onClick={() => paste(clip)}>
          粘贴
        </button>
      )}
    </div>
  );
  const addPin = (id: PinId) => {
    pick([]);
    setPinOn(id.startsWith("role.") ? id : MAIN);
    const part = onPin?.(id);
    if (part) setPinOn(part);
  };
  const editor = (
    <div
      className="mk-effect mk-flow"
      ref={holder}
      data-density={view.size}
      data-across={view.across}
    >
      <div
        className="mk-stack"
        onClick={(e) => e.target === e.currentTarget && pick([])}
      >
        {gather && (
          <div className="mk-gather" role="group" aria-label="存成组合">
            <b>
              {alive.length
                ? `选了 ${alive.length} 块`
                : chosenPin
                  ? `选了「${chosenPin.label}」和里面的积木`
                  : "点下面要存的积木，同一层的可以点好几块"}
            </b>
            <button
              type="button"
              className="mk-red"
              disabled={!(alive.length ? alive.every(isBlock) : chosenPin)}
              onClick={() =>
                keep(alive, alive.length ? undefined : chosenPin, gather)
              }
            >
              存成组合
            </button>
            <button
              type="button"
              onClick={() => {
                setGather(null);
                setAdding({ ...gather, more: true });
              }}
            >
              取消
            </button>
          </div>
        )}
        {pays.length > 0 && (
          <>
            <div className="mk-starts">
              <span>{starts}</span>
            </div>
            <ol className="mk-blocks mk-pays">{pays.map(pinned)}</ol>
            <div className="mk-pay-more">
              {(["cut", "swap"] as const).map((id) => (
                <button type="button" key={id} onClick={() => addPin(id)}>
                  ＋ {id === "cut" ? "造价减少" : "资源转换"}
                </button>
              ))}
            </div>
          </>
        )}
        {bar(
          doer ? (
            <DoerPick
              list={whole}
              {...doer}
              onPick={(...who) => hand(whole, ...who)}
            />
          ) : (
            starts
          ),
        )}
        {!pin && Array.isArray(effect) && !effect.length && !gather && !many && !pays.length && (
          <div className="mk-empty-effect">
            <span>先加一个效果，再按需要设置条件。</span>
            <button type="button" onClick={()=>insert(def,path,0,[{do:"gain",res:{cash:1}}])}>示例 · 获得 1 金券</button>
            <button type="button" onClick={()=>tools.add(path,0)}>浏览推荐</button>
          </div>
        )}
        {(!pin || pin.inside) && Array.isArray(effect) && (
          <QuickTrial path={path} />
        )}
        {pin ? (
          <ol className="mk-blocks">{pinned(pin)}</ol>
        ) : (
          <List path={path} tools={tools} />
        )}
        {also.length > 0 && (
          <div className="mk-also-on">
            <span>留场期间一直有效</span>
            <ol className="mk-blocks">{also.map(pinned)}</ol>
          </div>
        )}
      </div>
      <aside
        className={`mk-side ${!gather && (alive.length || pinOpen) ? "open" : ""}`}
      >
        {alive.length > 1 ? (
          <div className="mk-bulk">
            <header>
              <b>选了 {alive.length} 块积木</b>
              <button
                type="button"
                className="mk-x"
                aria-label="取消选择"
                onClick={() => {
                  pick([]);
                  setMany(false);
                }}
              >
                ×
              </button>
            </header>
            {actions(alive).map(
              (item, i) =>
                item && (
                  <button
                    type="button"
                    key={i}
                    className={item.danger ? "mk-del" : ""}
                    onClick={item.run}
                  >
                    {item.label}
                    {item.keys && <kbd>{item.keys}</kbd>}
                  </button>
                ),
            )}
          </div>
        ) : target ? (
          <>
            <header>
              <b>{single ? BLOCKS[target.do]?.label : "选项"}</b>
              <button
                type="button"
                className="mk-x"
                aria-label="收起设置"
                onClick={() => pick([])}
              >
                ×
              </button>
            </header>
            <div className="mk-tools">
              <button
                type="button"
                title="Alt+↑"
                disabled={parent(selected)[1] <= 0}
                onClick={() => move(alive, -1)}
              >
                ↑ 上移
              </button>
              <button
                type="button"
                title="Alt+↓"
                disabled={
                  parent(selected)[1] >=
                  (at(def, parent(selected)[0]) as unknown[]).length - 1
                }
                onClick={() => move(alive, 1)}
              >
                ↓ 下移
              </button>
              {single ? (
                <button
                  type="button"
                  title="Ctrl+C"
                  onClick={() => copy(alive)}
                >
                  复制
                </button>
              ) : (
                <button type="button" onClick={() => twice(alive)}>
                  复制一份
                </button>
              )}
              <button
                type="button"
                className="mk-del"
                title="Del"
                onClick={() => remove(alive)}
              >
                删除
              </button>
              <button
                type="button"
                aria-haspopup="menu"
                onClick={(e) => openMenu(e, actions(alive))}
              >
                更多 ▾
              </button>
            </div>
            <ReferenceStrip refs={refs} onOpen={() => navigate("outline")} />
            {peers.size > 0 && <PeerSelect items={peers} jump={jump} />}
            {single ? (
              <BlockSettings path={selected} block={target} more={more} />
            ) : (
              <OptionSettings key={selected} path={selected} choice={target} />
            )}
          </>
        ) : pinOpen ? (
          <>
            <header>
              <b>{pinOpen.label}</b>
              <button
                type="button"
                className="mk-x"
                aria-label="收起设置"
                onClick={() => setPinOn("")}
              >
                ×
              </button>
            </header>
            <div className="mk-tools">
              <button
                type="button"
                className="mk-del"
                title="Del"
                onClick={() => pinOpen.drop(false)}
              >
                删除
              </button>
            </div>
            {pinOpen.settings}
          </>
        ) : (
          <div className="mk-told">
            <h4>自动生成的说明</h4>
            {[...(pin ? [pin] : []), ...pays, ...also].map((v) => (
              <button
                type="button"
                key={v.list ?? v.id}
                onClick={() => setPinOn(pinKey(v))}
              >
                {v.text}
              </button>
            ))}
            {main && !lines.length ? null : lines.length ? (
              lines.map((l, i) => (
                <button
                  type="button"
                  key={i}
                  style={{ paddingLeft: 8 + l.depth * 14 }}
                  onClick={() => {
                    follow.current = true;
                    pick([l.path]);
                  }}
                >
                  {l.text}
                </button>
              ))
            ) : (
              <p>还没有积木。点「＋ 加积木」开始。</p>
            )}
            {card && (
              <>
                <h4>牌面文字</h4>
                <p className="mk-card-text">{card}</p>
                <small>两边对照着看，写错了容易发现。</small>
              </>
            )}
          </div>
        )}
      </aside>
      {aim && (
        <div
          ref={tip}
          className={`mk-tip ${aim.ok ? "" : "no"}`}
          role={aim.ok ? undefined : "status"}
        >
          {aim.text}
        </div>
      )}
      {menu}
      {asking && <AskWindow {...asking} onClose={() => setAsking(null)} />}
      {book && (
        <ErrorBoundary label="公共技能库" onClose={() => openBook(false)}>
          <SkillBookWindow
            path={path}
            picked={alive}
            close={() => openBook(false)}
          />
        </ErrorBoundary>
      )}
      {navigation && (
        <BlockNavigator
          path={path}
          selection={alive}
          batch={navigation === "batch"}
          jump={jump}
          apply={(next) => {
            change(next);
            navigate(null);
          }}
          close={() => navigate(null)}
        />
      )}
      {adding && (
        <Palette
          clip={clip}
          more={adding.more}
          onSkill={
            onSkill &&
            ((what) => {
              setAdding(null);
              onSkill(what);
            })
          }
          onGather={
            main?.clip || (Array.isArray(effect) && effect.length)
              ? () => {
                  setGather(adding);
                  setAdding(null);
                  pick([]);
                  setPinOn("");
                }
              : undefined
          }
          path={adding.list}
          index={adding.index}
          offers={offers.filter((v) => !v.old)}
          onPin={(id) => {
            setAdding(null);
            addPin(id);
          }}
          onClose={() => setAdding(null)}
          onClip={(what) => {
            paste(what, adding.list, adding.index);
            setAdding(null);
          }}
          onPick={(blocks) => {
            insert(def, adding.list, adding.index, blocks);
            if (blocks.length > 1) pick([`${adding.list}.${adding.index}`]);
            setAdding(null);
          }}
        />
      )}
    </div>
  );
  if (!expanded) return editor;
  return (
    <Modal
      className="dossier-window mk-expanded"
      title="编辑积木"
      paged={false}
      onClose={() => expand(false)}
      aside={
        <div className="mk-hand-tools">
          <button
            type="button"
            disabled={!history?.undo}
            onClick={history?.undo}
            aria-label="撤销"
          >
            ↶
          </button>
          <button
            type="button"
            disabled={!history?.redo}
            onClick={history?.redo}
            aria-label="重做"
          >
            ↷
          </button>
          <button
            type="button"
            disabled={!alive.length || !alive.every(isBlock)}
            onClick={() => copy(alive)}
          >
            复制
          </button>
          <button
            type="button"
            disabled={!clip || !!(pin && !pin.inside)}
            onClick={() => clip && paste(clip)}
          >
            粘贴
          </button>
        </div>
      }
    >
      {editor}
    </Modal>
  );
}

function BlockSettings({
  path,
  block,
  more: extra,
}: {
  path: string;
  block: Block;
  more?: (path: string, block: Block) => ReactNode;
}) {
  const { def, set, base } = useEditing();
  const names = useMemo(() => namesAt(def, path), [def, path]);
  const settled = useMemo(() => settledAt(def, path), [def, path]);
  const known = BLOCKS[block.do];
  const issues = useProblemsIn(path);
  const [more, setMore] = useState(false);
  if (!known) return <p className="mk-bad">这块积木不认识，请删掉。</p>;
  const zone = block.do === "variable" ? def.zones?.[block.name] : undefined;
  const variable = zone?.variable;
  const fields = Object.entries(known.fields).filter(
    ([key, f]) =>
      f.type !== "blocks" &&
      f.type !== "choices" &&
      !(
        block.do === "variable" &&
        key === "to" &&
        ["reset", "remove"].includes(block.op)
      ) &&
      !(
        block.do === "variable" &&
        key === "key" &&
        !["put", "remove"].includes(block.op)
      ) &&
      !(
        variable &&
        key === "who" &&
        !block.who &&
        (variable.scope === "table" || zone.see === "self")
      ),
  );
  // With somebody else taking part, whose doing it is comes first.
  const plainly = ([key, f]: (typeof fields)[number]) =>
    !f.optional ||
    issues.some(
      (p) =>
        p.at === base + "." + path + "." + key ||
        p.at.startsWith(base + "." + path + "." + key + "."),
    ) ||
    block[key] !== undefined ||
    key === "count" ||
    (block.do === "variable" && (key === "to" || key === "key")) ||
    (key === "who" && f.type === "who" && names.includes("actor"));
  const [shown, hidden] = [
    fields.filter(plainly),
    fields.filter((v) => !plainly(v)),
  ];
  const row = ([key, f]: (typeof fields)[number]) => (
    <Row
      key={key}
      label={f.type === "flag" ? "" : f.label}
      hint={f.hint}
      path={`${path}.${key}`}
    >
      {variable?.type === "enum" &&
        key === "to" &&
        Array.isArray(variable.options) && (
          <div className="mk-goto">
            {variable.options.map((s: string, i: number) => {
              if (typeof s !== "string") return null;
              const quote = s.includes("'") ? '"' : "'";
              const literal = quote + s + quote;
              return (
                <button
                  type="button"
                  key={i}
                  aria-pressed={block.to === literal}
                  disabled={s.includes(quote)}
                  onClick={() => set(path + ".to", literal)}
                >
                  {s}
                </button>
              );
            })}
          </div>
        )}
      {variable?.type === "object" &&
        key === "key" &&
        Array.isArray(variable.fields) && (
          <div className="mk-goto">
            {variable.fields.map((f: { name: string }, i: number) => (
              <button
                key={i}
                type="button"
                aria-pressed={block.key === "'" + f?.name + "'"}
                onClick={() => set(path + ".key", "'" + f?.name + "'")}
              >
                {String(f?.name)}
              </button>
            ))}
          </div>
        )}
      {variable?.type === "bool" && key === "to" && (
        <div className="mk-goto">
          {[true, false].map((value) => (
            <button
              type="button"
              key={String(value)}
              aria-pressed={block.to === value}
              onClick={() => set(path + ".to", value)}
            >
              {value ? "设为是" : "设为否"}
            </button>
          ))}
        </div>
      )}
      <BlockField
        def={
          variable && key === "op"
            ? {
                ...f,
                options: f.options?.filter(([op]) =>
                  variableOps(variable).includes(op),
                ),
              }
            : f
        }
        name={key}
        names={names}
        value={block[key]}
        suggest={
          block.do === "choose" && key === "title"
            ? speaking(voiceAt(def, path), () => questionWords(def, block))
            : undefined
        }
        onChange={(v) => {
          if (block.do === "variable" && (key === "op" || key === "name")) {
            const next: Block = { ...block, [key]: v };
            const chosen = def.zones?.[next.name]?.variable;
            if (chosen && !variableOps(chosen).includes(next.op))
              next.op = "set";
            if (next.op === "reset" || next.op === "remove") delete next.to;
            if (next.op !== "put" && next.op !== "remove") delete next.key;
            if (
              chosen?.scope === "table" ||
              def.zones?.[next.name]?.see === "self"
            )
              delete next.who;
            set(path, next);
            return;
          }
          set(`${path}.${key}`, v);
        }}
      />
      {issues
        .filter((p) => p.at.startsWith(base + "." + path + "." + key + "."))
        .map((p, i) => (
          <em className="mk-bad" key={i}>
            {p.text}
          </em>
        ))}
    </Row>
  );
  return (
    <SettledProvider value={settled}>
      <VoiceProvider value={voiceAt(def, path)}>
        <div className="mk-settings">
          {shown.map(row)}
          {extra?.(path, block)}
          {(more ? hidden : []).map(row)}
          {hidden.length > 0 && (
            <button
              type="button"
              className="mk-link"
              onClick={() => setMore(!more)}
            >
              {more ? "收起" : `更多设置（${hidden.length} 项）`}
            </button>
          )}
          <Row
            label="什么条件下才做"
            hint={
              settled.has("side")
                ? "选了这一面才会做，不用再加回合和哪一面的条件。不满足时只跳过这一块。"
                : "不满足时只跳过这一块，后面的照做。"
            }
            path={`${path}.when`}
          >
            <ConditionEditor
              label="什么条件下才做"
              names={names}
              value={block.when}
              onChange={(v) => set(`${path}.when`, v)}
            />
          </Row>
          <Row label="备注（只有自己看得到）">
            <Text
              label="备注"
              max={80}
              value={block.memo}
              placeholder="例如：数值还要再试"
              onChange={(v) => set(`${path}.memo`, v || undefined)}
            />
          </Row>
          {/* 「资源转换」 does the same; older cards still have it in here. */}
          {!!block.exchange && (
            <Exchange path={path} block={block} names={names} />
          )}
        </div>
      </VoiceProvider>
    </SettledProvider>
  );
}
/** Swaps many resources in one go instead of asking again and again. */
function Exchange({
  path,
  block,
  names,
}: {
  path: string;
  block: Block;
  names: string[];
}) {
  const { set } = useEditing();
  const e = block.exchange;
  const here = `${path}.exchange`;
  return (
    <>
      <Tick
        label="可以一次兑换好几个"
        value={!!e}
        onChange={(v) =>
          set(
            here,
            v
              ? {
                  label: "成批兑换",
                  unit: "1 金券",
                  count: "me.cash",
                  rates: { rock: 1, ore: 1, iron: 1 },
                  body: [
                    { do: "pay", res: { cash: "spent" } },
                    { do: "gain", res: "gained" },
                  ],
                }
              : undefined,
          )
        }
      />
      {e && (
        <>
          <Row label="窗口标题" path={`${here}.label`}>
            <Words
              label="窗口标题"
              names={names}
              value={e.label}
              onChange={(v) => set(`${here}.label`, v)}
            />
          </Row>
          <Row label="每一份付什么（只是文字）" path={`${here}.unit`}>
            <Words
              label="每一份付什么"
              names={names}
              value={e.unit}
              onChange={(v) => set(`${here}.unit`, v)}
            />
          </Row>
          <Row label="最多几份" path={`${here}.count`}>
            <Num
              label="最多几份"
              names={names}
              value={e.count}
              onChange={(v) => set(`${here}.count`, v)}
            />
          </Row>
          <Row
            label="每一份换到"
            hint="兑换后，「spent」是份数，「gained」是换到的资源。"
            path={`${here}.rates`}
          >
            <Resources
              label="每一份换到"
              names={names}
              value={e.rates}
              onChange={(v) => set(`${here}.rates`, v)}
            />
          </Row>
        </>
      )}
    </>
  );
}
function OptionSettings({ path, choice: c }: { path: string; choice: Choice }) {
  const { def, set } = useEditing();
  const outer = useMemo(() => namesAt(def, path), [def, path]);
  const settled = useMemo(() => settledAt(def, path), [def, path]);
  const names = c.each ? [...outer, c.as || "x"] : outer;
  const [more, setMore] = useState(!!(c.image || c.target || c.id));
  return (
    <SettledProvider value={settled}>
      <VoiceProvider value={voiceAt(def, path)}>
        <div className="mk-settings">
          {!c.options && (
            <Row
              label="按钮文字（给玩家看）"
              hint="只是按钮上的字。按下以后做什么，看它里面的积木。"
              path={`${path}.label`}
            >
              <Words
                label="选项文字"
                suggest={speaking(voiceAt(def, path), () =>
                  optionWords(def, c),
                )}
                names={names}
                value={c.label}
                onChange={(v) => set(`${path}.label`, v)}
              />
            </Row>
          )}
          <Row label="什么条件下出现" path={`${path}.when`}>
            <ConditionEditor
              label="什么条件下出现"
              names={names}
              value={c.when}
              onChange={(v) => set(`${path}.when`, v)}
            />
          </Row>
          <Tick
            label="这一项什么也不做（跳过）"
            value={c.idle}
            onChange={(v) => set(`${path}.idle`, v || undefined)}
          />
          <Row
            label="给一组里的每个都出一项"
            hint={
              c.each
                ? `选中的那个叫「${c.as || "x"}」，下面的积木可以用它。`
                : undefined
            }
            path={`${path}.each`}
          >
            <Formula
              kind="list"
              label="给一组里的每个都出一项"
              empty="不用，只有这一项"
              names={outer}
              value={c.each}
              onChange={(v) => set(`${path}.each`, v)}
            />
          </Row>
          {c.each !== undefined && (
            <Row label="选中的叫什么" path={`${path}.as`}>
              <Text
                label="选中的叫什么"
                max={16}
                value={c.as}
                placeholder="x"
                onChange={(v) => set(`${path}.as`, v || undefined)}
              />
            </Row>
          )}
          <button
            type="button"
            className="mk-link"
            onClick={() => setMore(!more)}
          >
            {more ? "收起" : "图片和地图位置"}
          </button>
          {more && (
            <>
              <Row
                label="配图"
                hint="例如 role.roleImage、company.companyImage"
                path={`${path}.image`}
              >
                <Formula
                  label="配图"
                  empty="没有"
                  names={names}
                  value={c.image}
                  onChange={(v) => set(`${path}.image`, v)}
                />
              </Row>
              <Row
                label="在地图上点哪里也算选它"
                hint="填影响力格子、资源点或航道"
                path={`${path}.target`}
              >
                <Formula
                  kind="id"
                  label="在地图上点哪里也算选它"
                  empty="没有"
                  names={names}
                  value={c.target}
                  onChange={(v) => set(`${path}.target`, v)}
                />
              </Row>
            </>
          )}
        </div>
      </VoiceProvider>
    </SettledProvider>
  );
}
