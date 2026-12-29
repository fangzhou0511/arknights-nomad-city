/** The skills of one side of a dilemma: their pages, types and settings. */
import { useState, useSyncExternalStore } from "react";
import { ask } from "../components/Ask.tsx";
import type {
  ActionDef,
  ModuleDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import {
  dilemmaPath,
  settledAt,
  sideName,
  SIDES,
  type SideOf,
} from "./dilemma.ts";
import {
  ConditionEditor,
  Num,
  Row,
  SettledProvider,
  Text,
  Tick,
  useEditing,
  Words,
} from "./fields.tsx";
import type { Go } from "./CardPane.tsx";
import { clipboard, clipSkill, placeSkill, type SkillClip } from "./clip.ts";
import { followWords } from "./follow-words.ts";
import { combos } from "./combos.ts";
import { AskWindow, useMenu, type MenuItem, type Question } from "./Menu.tsx";
import { tabAt } from "./hand.ts";
import { at, put, removeAt } from "./model.ts";
import { lostBy, pinOf, sentenceIn } from "./pins.ts";
import { ruleOf } from "./standing.ts";
import {
  conditionWith,
  objectIn,
  objectsOf,
  resultsFor,
  SUBJECTS,
  verbOf,
  verbsFor,
  type Subject,
} from "./sentence.ts";
import {
  addSkill,
  arrangeSkills,
  askedIn,
  allBlocksOf,
  askFor,
  canCount,
  everyFor,
  everyIn,
  blocksOf,
  dropSkill,
  givenTo,
  isShared,
  isStamped,
  looseOf,
  mentionsOf,
  menuType,
  MOMENTS,
  moveSkill,
  pasteSkill,
  resay,
  restamp,
  retype,
  shownSkills,
  sideTab,
  skillName,
  skillsOf,
  startsOf,
  SWAP_NAME,
  takeSkill,
  TIMINGS,
  typeFrom,
  typeName,
  typesFor,
  untouched,
  type Skill,
} from "./skills.ts";
import { plain, sayBlock } from "./words.ts";

function Types({ side }: { side?: SideOf }) {
  return typesFor(side).map((g) => (
    <optgroup key={g.group} label={g.group}>
      {g.types.map(([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </optgroup>
  ));
}
/** One page for each skill, and a way to add another. */
export function SkillPages({
  side,
  tab,
  go,
}: {
  side: SideOf;
  tab: string;
  go: Go;
}) {
  return (
    <div className="mk-skills" role="tablist" aria-label="这一面的技能">
      <SkillTabs side={side} tab={tab} go={go} />
    </div>
  );
}
const useSkillClip = () => {
  const clip = useSyncExternalStore(clipboard.watch, clipboard.get);
  return clip?.kind === "skill" ? clip : null;
};
/** Puts a skill from elsewhere beside the others here. */
export function usePlaceSkill(side: SideOf | undefined, go: Go) {
  const { def, set, pack, addSound, say } = useEditing();
  return (clip: SkillClip) => {
    const placed = placeSkill(pack, def, clip);
    if (placed.problem) return say(placed.problem);
    for (const [name, data] of Object.entries(placed.pack.sounds ?? {}))
      if (pack.sounds?.[name] !== data) addSound(name, data);
    const next = pasteSkill(placed.def, side, placed.skill);
    go(next.tab);
    if (next.def === placed.def)
      return say("这种规则一张企业家牌只能有一个，已经打开原来那个");
    set("", next.def);
    say(
      placed.brought.length
        ? `技能已粘贴，一起带来了：${placed.brought.map((v) => `「${v}」`).join("")}`
        : "技能已粘贴",
    );
  };
}
/** The tabs themselves; without a side, those of the entrepreneur's card. */
export function SkillTabs({
  side,
  tab,
  go,
}: {
  side?: SideOf;
  tab: string;
  go: Go;
}) {
  const { def, set, problems, base, pack, change, say } = useEditing();
  const [menu, openMenu] = useMenu();
  const [naming, setNaming] = useState<Question | null>(null);
  const clip = useSkillClip();
  const [held, setHeld] = useState("");
  const [over, setOver] = useState("");
  const bad = (path: string) =>
    problems.some((p) => `${p.at}.`.startsWith(`${base}.${path}.`));
  const list = shownSkills(def, side, tab);
  const arrange = (moved: string, onto: string) => {
    const next = arrangeSkills(def, side, moved, onto);
    if (next.def === def) return;
    set("", next.def);
    // Its own page stays open wherever it went.
    const open = arrangedTab(def, side, moved, onto, tab);
    if (open !== tab) go(open);
  };
  const copy = (v: Skill) => {
    clipboard.put(clipSkill(pack, def, takeSkill(def, side, v)));
    return `${v.kind}技能`;
  };
  const drop = (v: Skill, why: string, said: string) => {
    const next = dropSkill(def, side, v);
    const rest = shownSkills(next, side);
    // First away from a page that will be gone.
    go(rest[0]?.tab ?? (side ? sideTab(side) : "face"));
    change(put(pack, base, followWords(def, next)), why, said);
  };
  const place = usePlaceSkill(side, go);
  const paste = () => clip && place(clip);
  const actions = (v: Skill, i: number): MenuItem[] => [
    {
      label: "复制",
      hint: "可以贴到别的牌面、别的企业家",
      run: () => say(`已复制${copy(v)}，打开别的牌面点「粘贴技能」`),
    },
    {
      label: "剪切",
      run: () => {
        const said = copy(v);
        drop(v, "剪切技能", `已剪切${said}，打开别的牌面点「粘贴技能」`);
      },
    },
    clip && { label: "粘贴", hint: nameOfClip(clip), run: paste },
    {
      label: "存成组合…",
      hint: "放在「加积木 → 更多组合」里",
      run: () =>
        setNaming({
          title: "存成组合",
          label: "给它起个名字",
          value: v.name.slice(0, 24),
          done: "存起来",
          run: (name) =>
            void combos
              .keep(name, clipSkill(pack, def, takeSkill(def, side, v)))
              .then((fresh) =>
                say(fresh ? `已存成组合「${name}」` : "已经有一样的组合了"),
              ),
        }),
    },
    null,
    {
      label: "上移",
      disabled: !i,
      run: () => arrange(v.tab, list[i - 1].tab),
    },
    {
      label: "下移",
      disabled: i === list.length - 1,
      run: () => arrange(v.tab, list[i + 1].tab),
    },
    null,
    {
      label: "删除",
      danger: true,
      run: () => drop(v, "删除技能", `已删除${v.kind}技能`),
    },
  ];
  return (
    <>
      {list.map((v, i) => (
        <span
          key={v.tab}
          className={`mk-skill ${over === v.tab && held !== v.tab ? "over" : ""} ${
            list.findIndex((x) => x.tab === held) < i ? "below" : ""
          }`}
          draggable
          onDragStart={(e) => {
            setHeld(v.tab);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/x-nomad-skill", v.tab);
          }}
          onDragEnd={() => {
            setHeld("");
            setOver("");
          }}
          onDragOver={(e) => {
            if (!held) return;
            e.preventDefault();
            setOver(v.tab);
          }}
          onDrop={(e) => {
            if (!held) return;
            e.preventDefault();
            arrange(held, v.tab);
            setHeld("");
            setOver("");
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            openMenu(e, actions(v, i));
          }}
        >
          <button
            type="button"
            role="tab"
            title={`${v.name}（拖动可以换位置）`}
            aria-selected={v.tab === tab}
            className={
              v.type !== "now" && bad(v.tab.replace(/\.(do|then)$/, ""))
                ? "bad"
                : ""
            }
            onClick={() => go(v.tab)}
          >
            <i data-kind={v.type.split(".")[0]}>{v.kind}</i>
            <span>{skillName(i)}</span>
          </button>
          <button
            type="button"
            className="mk-dots"
            aria-label={`${skillName(i)}的更多操作`}
            title="复制、剪切、删除"
            onClick={(e) => openMenu(e, actions(v, i))}
          >
            ⋯
          </button>
        </span>
      ))}
      {menu}
      {naming && <AskWindow {...naming} onClose={() => setNaming(null)} />}
      {clip && (
        <button type="button" className="mk-paste" onClick={paste}>
          粘贴技能<small>{nameOfClip(clip)}</small>
        </button>
      )}
      <select
        aria-label="加一个技能"
        value=""
        onChange={(e) => {
          const type = typeFrom(e.target.value);
          const { blocks, asked } = startsOf(type);
          const next = addSkill(def, side, type, blocks, undefined, asked);
          set("", next.def);
          go(next.tab);
        }}
      >
        <option value="" disabled hidden>
          ＋ 加一个技能
        </option>
        <Types side={side} />
      </select>
    </>
  );
}
const nameOfClip = ({ skill }: SkillClip) =>
  `${typeName(skill.type) || "技能"}${skill.action ? ` · ${plain(skill.action.label)}` : ""}`;
/** Where an open page is after a skill has changed places. */
const arrangedTab = (
  def: ModuleDef,
  side: SideOf | undefined,
  moved: string,
  onto: string,
  tab: string,
) => {
  const list = skillsOf(def, side);
  const at = list.findIndex((v) => v.tab === tab);
  if (at < 0) return tab;
  const from = list.findIndex((v) => v.tab === moved);
  const to = list.findIndex((v) => v.tab === onto);
  const now = [...list.keys()];
  now.splice(to, 0, ...now.splice(from, 1));
  const next = arrangeSkills(def, side, moved, onto).def;
  return skillsOf(next, side)[now.indexOf(at)].tab;
};
/** Stands above the blocks: what kind of skill they are. */
export function SkillHead({
  side,
  skill,
  go,
}: {
  side?: SideOf;
  skill: Skill;
  go: Go;
}) {
  const { def, set } = useEditing();
  return (
    <label className="mk-skill-type">
      技能类型
      <select
        aria-label="技能类型"
        value={menuType(skill.type)}
        onChange={async (e) => {
          const type = typeFrom(e.target.value);
          const lost = lostBy(def, side, skill, type);
          if (
            lost.length &&
            !(await ask({
              title: `换成「${typeName(type).replace(/ · .*/, "")}」？`,
              text: `它放不下这些，会拿掉：${lost.map((v) => `「${v}」`).join("")}。可以撤销。`,
              yes: "换",
            }))
          )
            return;
          const next = retype(def, side, skill, type);
          set("", next.def);
          go(next.tab);
        }}
      >
        <Types side={side} />
      </select>
    </label>
  );
}
/** What kind of action it is, and what makes it another kind. */
export function Timing({ base, title }: { base: string; title: string }) {
  const { def, set } = useEditing();
  const a = at(def, base) as ActionDef;
  const kinds = TIMINGS.map(([id, label]) => (
    <option key={id} value={id}>
      {label}
    </option>
  ));
  const turns = a.turns ?? [];
  return (
    <>
      <Row label={title} path={`${base}.timing`}>
        <select
          aria-label={title}
          value={a.timing}
          onChange={(v) => set(`${base}.timing`, v.target.value)}
        >
          {kinds}
        </select>
      </Row>
      {turns.map((turn, i) => (
        <div key={i} className="mk-turn">
          <Row label="满足这个条件时" path={`${base}.turns.${i}.when`}>
            <ConditionEditor
              label="满足这个条件时"
              names={[]}
              value={turn.when}
              onChange={(v) => set(`${base}.turns.${i}.when`, v ?? "")}
            />
          </Row>
          <Row label="改算" path={`${base}.turns.${i}.timing`}>
            <span className="mk-formula-line">
              <select
                aria-label={`第 ${i + 1} 种变化改算`}
                value={turn.timing}
                onChange={(v) =>
                  set(`${base}.turns.${i}.timing`, v.target.value)
                }
              >
                {kinds}
              </select>
              <button
                type="button"
                className="mk-x"
                aria-label={`去掉第 ${i + 1} 种变化`}
                onClick={() =>
                  turns.length > 1
                    ? set("", removeAt(def, `${base}.turns.${i}`))
                    : set(`${base}.turns`, undefined)
                }
              >
                ×
              </button>
            </span>
          </Row>
        </div>
      ))}
      {turns.length < 6 && (
        <button
          type="button"
          className="mk-link"
          onClick={() =>
            set(`${base}.turns`, [
              ...turns,
              {
                when: "me.cash >= 3",
                timing: a.timing === "quick" ? "main" : "quick",
              },
            ])
          }
        >
          {turns.length ? "＋ 再加一种变化" : "＋ 满足条件时改算别的行动"}
        </button>
      )}
    </>
  );
}
/** What the button of a skill says at the table. */
function ButtonText({ base, label }: { base: string; label: string }) {
  const { def, set } = useEditing();
  return (
    <SettledProvider value={settledAt(def, base)}>
      <Row label={label} path={`${base}.label`}>
        <Words
          label={label}
          names={[]}
          value={at(def, `${base}.label`)}
          onChange={(v) => set(`${base}.label`, v)}
        />
      </Row>
    </SettledProvider>
  );
}
/** The buttons of all skills of a side, which stand above its face. */
export function SideButtons({ side, tab }: { side: SideOf; tab: string }) {
  const { def } = useEditing();
  const buttons = shownSkills(def, side, tab)
    .map((v, i) => ({ v, name: skillName(i) }))
    .filter(({ v }) => /^expert\.actions\./.test(v.tab));
  return buttons.map(({ v, name }) => (
    <ButtonText
      key={v.tab}
      base={v.tab.replace(/\.(do|then)$/, "")}
      label={buttons.length > 1 ? `按钮文字 · ${name}` : "按钮文字"}
    />
  ));
}
/** The settings of the chosen page that are not blocks. */
export function SkillForm({
  side,
  skill,
  go,
}: {
  side?: SideOf;
  skill: Skill;
  go: Go;
}) {
  const { def, set } = useEditing();
  if (skill.type === "now") return null;
  const base = skill.tab.replace(/\.(do|then)$/, "");
  const key = (s?: SideOf) => (s ? sideTab(s) : "");
  const type = skill.type;
  // Some moments have nothing to do with a side.
  const stays = !side && type.startsWith("on.") && !(type.slice(3) in MOMENTS);
  const owner = !stays && (
    <Row
      label="什么时候有这个技能"
      hint={side ? undefined : "一直都有的技能，不管抉择选了哪一面都有效。"}
      wide
    >
      <select
        aria-label="什么时候有这个技能"
        value={key(side)}
        onChange={(e) => {
          const to = SIDES.find((s) => key(s) === e.target.value);
          const next = moveSkill(def, side, skill, to);
          set("", next.def);
          go(next.tab);
        }}
      >
        <option value="">一直都有（企业家牌）</option>
        {SIDES.map((s) => (
          <option key={key(s)} value={key(s)}>
            选了{sideName(s)}以后
          </option>
        ))}
      </select>
    </Row>
  );
  const drop = (
    <button
      type="button"
      className="mk-link"
      onClick={async () => {
        if (!(await ask({ title: `删除技能「${skill.name}」？`, yes: "删除" })))
          return;
        const next = dropSkill(def, side, skill);
        go(side ? shownSkills(next, side)[0].tab : "face");
        set("", next);
      }}
    >
      删除这个技能
    </button>
  );
  if (
    skill.type === "score" ||
    skill.type === "swap" ||
    skill.type.startsWith("rule.") ||
    /^expert\.on\.\w+$/.test(skill.tab)
  )
    return (
      <>
        {owner}
        {skill.type === "swap" && (
          <Row
            label="技能名字"
            hint="名字只有自己看得到。"
            path={`${base}.name`}
          >
            <Text
              label="技能名字"
              max={20}
              placeholder={SWAP_NAME}
              value={at(def, `${base}.name`)}
              onChange={(v) => set(`${base}.name`, v || undefined)}
            />
          </Row>
        )}
        {drop}
      </>
    );
  if (skill.type.startsWith("on."))
    return (
      <>
        {owner}
        <Row
          label="技能名字"
          hint={`${side ? "选了这一面以后一直有效" : "一直有效"}，到时候自动做右边的积木。名字只有自己看得到。`}
          path={`${base}.memo`}
        >
          <Text
            label="技能名字"
            max={20}
            placeholder={MOMENTS[skill.type.slice(3)]}
            value={at(def, `${base}.memo`)}
            onChange={(v) => set(`${base}.memo`, v || undefined)}
          />
        </Row>
        {drop}
      </>
    );
  const a = at(def, base) as ActionDef;
  /** The skills of this side with the marker it has anyway. */
  const others = side
    ? shownSkills(def, side).flatMap((v, i) => {
        const other = /^expert\.actions\./.test(v.tab)
          ? (at(def, v.tab.replace(/\.do$/, "")) as ActionDef)
          : undefined;
        return other && other !== a && isShared(other) ? [skillName(i)] : [];
      })
    : [];
  // How often it can be used: with a marker, or counted by itself.
  const uses = (how: "stamp" | "shared" | "own" | "again") => {
    const { own: _o, again: _a, stamp: _s, ...rest } = a;
    const next = {
      ...rest,
      ...(how === "again" ? { again: true } : {}),
      ...(how === "own" ? { own: true } : {}),
      ...(how === "stamp" && others.length ? { own: true, stamp: true } : {}),
    };
    set("", restamp(def, put(def, base, next)));
  };
  const S = side?.half.toUpperCase();
  const stamped =
    !!side &&
    isStamped(a) &&
    (!!a.own || !!at(def, `${dilemmaPath(side.round)}.marked`)?.includes(S));
  return (
    <SettledProvider value={settledAt(def, base)}>
      {owner}
      {!side && <ButtonText base={base} label="按钮文字" />}
      {(skill.type === "varies" || skill.type === "once") && (
        <Timing
          base={base}
          title={skill.type === "varies" ? "平时算" : "用的时候算"}
        />
      )}
      <Row
        label="谁能按这个按钮"
        hint={
          a.who
            ? "别人在自己的回合里按。积木里的「我」还是企业家的主人，按的人是「该玩家」。"
            : undefined
        }
        path={`${base}.who`}
      >
        <select
          aria-label="谁能按这个按钮"
          value={a.who ?? ""}
          onChange={(e) => set(`${base}.who`, e.target.value || undefined)}
        >
          <option value="">我</option>
          <option value="opponent">对手</option>
          <option value="any">任何人（含我）</option>
        </select>
      </Row>
      <Row label="什么时候能用" path={`${base}.when`}>
        <ConditionEditor
          label="什么时候能用"
          names={a.who ? ["actor"] : []}
          value={a.when}
          onChange={(v) => set(`${base}.when`, v)}
        />
      </Row>
      {side && (
        <div className="mk-stamp">
          <Tick
            label="印上「未使用 / 已使用」"
            value={stamped}
            onChange={(v) => uses(v ? "stamp" : "own")}
          />
          {stamped && others.length > 0 && (
            <label className="mk-whose">
              标识
              <select
                aria-label="标识和谁用"
                value={a.own ? "" : "shared"}
                onChange={(e) =>
                  uses(e.target.value === "shared" ? "shared" : "stamp")
                }
              >
                <option value="">自己一个，各算各的</option>
                <option value="shared">和{others.join("、")}合用一个</option>
              </select>
            </label>
          )}
          <small>
            {stamped
              ? `${a.who ? "所有人合起来" : ""}${a.once ? "整局" : "每回合"}只能用一次。选了这一面就拿 1 个自己的影响力放在牌上当标识，用过移到「已使用」${a.once ? "" : "，收尾时移回来"}。`
              : a.again
                ? "不占影响力，次数不限。"
                : a.once
                  ? "不占影响力，整局一次。"
                  : `不占影响力，也是每${a.who ? "人每" : ""}回合一次。`}
            {stamped &&
              !a.own &&
              others.length > 0 &&
              `现在和${others.join("、")}合用一个标识：合起来每回合只能用一次。`}
          </small>
        </div>
      )}
      {!a.once && !stamped && (
        <Tick
          label="一回合可以用很多次"
          // Older cards say nothing where it can be used at will.
          value={a.again || (!side && !a.own && !a.who)}
          onChange={(v) => uses(v ? "again" : "own")}
        />
      )}
      {drop}
    </SettledProvider>
  );
}
/** Points at the end have a formula instead of blocks. */
export function ScoreForm({ tab, side }: { tab: string; side?: SideOf }) {
  const { def, set } = useEditing();
  return (
    <div className="mk-score">
      <Row label="计分项名字" path={`${tab}.name`}>
        <Text
          label="计分项名字"
          max={20}
          value={at(def, `${tab}.name`)}
          onChange={(v) => set(`${tab}.name`, v)}
        />
      </Row>
      <Row
        label="终局得几分"
        hint="可以是固定的数，也可以选「我的设施数量」这类会变的数。"
        path={`${tab}.points`}
      >
        <Num
          label="终局得几分"
          names={[]}
          value={at(def, `${tab}.points`)}
          onChange={(v) => set(`${tab}.points`, v)}
        />
      </Row>
      {!side && (
        <Row label="什么条件下" path={`${tab}.when`}>
          <ConditionEditor
            label="什么条件下"
            names={[]}
            value={at(def, `${tab}.when`)}
            onChange={(v) => set(`${tab}.when`, v)}
          />
        </Row>
      )}
      <Tick
        label="是给其他玩家的分"
        value={at(def, `${tab}.others`)}
        onChange={(v) => set(`${tab}.others`, v || undefined)}
      />
    </div>
  );
}
/**
 * What a lasting skill waits for, as a sentence: who does what to what.
 * Every word is a choice of its own; the blocks below say what comes of it.
 */
export function SentenceForm({
  skill,
  side,
  go,
}: {
  skill: Skill;
  side?: SideOf;
  go: Go;
}) {
  const { def, pack, set, say: tell } = useEditing();
  const said = sentenceIn(def, skill);
  if (!said) return null;
  const { who, verb, result } = said;
  const asked = askedIn(def, side, skill);
  const things = objectsOf(said, def, pack);
  const { object, rest } = objectIn(things, asked);
  const counted = !!ruleOf(skill.type)?.amount;
  const go_ = (next: { def: ModuleDef; tab: string }) => {
    set("", next.def);
    go(next.tab);
  };
  const say = async (by: Subject, id: string) => {
    const some = verbsFor(by, def).map((v) => v.id);
    const next = verbOf(
      some.includes(id) ? id : by === "time" ? "cleanup" : "build",
    );
    const can = resultsFor(by, next).map(([v]) => v);
    const then = can.includes(result) ? result : can[0];
    const blocks = allBlocksOf(def, side, skill);
    const lost =
      then.startsWith("rule.") && !untouched(skill.type, blocks, asked);
    if (
      lost &&
      blocks.length &&
      !(await ask({
        title: `换成「${next.name}」？`,
        text: `它只能改规则，接不了别的积木。现在的 ${blocks.length} 块会清掉，可以撤销。`,
        yes: "换",
      }))
    )
      return;
    const old = pinOf(def, skill);
    go_(resay(def, side, skill, { who: by, verb: next, result: then }));
    if (old && then !== result)
      tell(`「${old.label}」和新的这句话对不上，已经拿掉，可以撤销`);
  };
  const ask_ = (next: string) => go_(askFor(def, side, skill, next));
  const every = everyIn(def, skill);
  const verbs = verbsFor(who, def);
  const own = object && !things.some((g) => g.items.includes(object));
  return (
    <div className="mk-sense">
      <div className="mk-sentence" role="group" aria-label="这个技能的一句话">
        <label>
          <small>谁</small>
          <select
            aria-label="谁"
            value={who}
            onChange={(e) => say(e.target.value as Subject, verb.id)}
          >
            {SUBJECTS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <small>{who === "time" ? "什么时候" : "做了什么"}</small>
          <select
            aria-label="做了什么"
            value={verb.id}
            onChange={(e) => say(who, e.target.value)}
          >
            {[...new Set(verbs.map((v) => v.group))].map((group) => (
              <optgroup key={group} label={group}>
                {verbs
                  .filter((v) => v.group === group)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        {things.length > 0 && (
          <label>
            <small>对什么</small>
            <select
              aria-label="对什么"
              value={object?.text ?? ""}
              onChange={(e) => ask_(conditionWith(e.target.value, rest))}
            >
              <option value="">不限</option>
              {own && <option value={object.text}>{object.label}</option>}
              {things
                .filter((g) => g.items.length)
                .map((g) => (
                  <optgroup key={g.name} label={g.name}>
                    {g.items.map((v) => (
                      <option key={v.text} value={v.text}>
                        {v.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
            </select>
          </label>
        )}
        {result === "do" && canCount(skill.type) && (
          <div className="mk-every">
            <small>累计几次做一次</small>
            <Num
              label="累计几次"
              names={[]}
              min={1}
              value={every}
              onChange={(v) => go_(everyFor(def, side, skill, v))}
            />
            {every !== undefined && (
              <em>
                整局接着数，做完从头数
                {who === "rival" && "；几个对手合起来数"}
                {who === "any" && "；所有人合起来数"}
              </em>
            )}
          </div>
        )}
      </div>
      {!counted && (
        <div className="mk-needs">
          <small>还要满足</small>
          <ConditionEditor
            label="还要满足什么"
            names={givenTo(skill.type)}
            value={rest || undefined}
            onChange={(v) => ask_(conditionWith(object?.text, v ?? ""))}
          />
        </div>
      )}
    </div>
  );
}
/** What a place outside the skills is called. */
function settingName(def: ModuleDef, path: string) {
  const [home, ...rest] = path.split(".");
  const name = rest.join(".");
  if (home === "formulas") return `起了名字的数「${name}」`;
  if (home === "parts") return `共用的积木「${name}」`;
  if (home === "pieces")
    return `特殊影响力「${def.pieces?.[name]?.label ?? name}」`;
  return (
    {
      scoreChange: "得分改成别的",
      onMain: "主要行动后可以多做",
      convert: "牌上标记的兑换",
      sharedLevel: "借用别人的企业等级",
      tracksHarvest: "记下采集到的资源",
      extraSite: "额外的位置",
      patternNote: "城市样式的说明",
      stack: "叠建",
      plans: "自己的图纸",
      counter: "牌上的标记",
    }[name] ?? "企业家牌的设置"
  );
}
/** Lasting effects of this side written by hand among those of a moment. */
export function LooseSkills({ side, go }: { side: SideOf; go: Go }) {
  const { def } = useEditing();
  const loose = looseOf(def, side);
  const more = mentionsOf(def, side);
  if (!loose.length && !more.length) return null;
  return (
    <div className="mk-slot-note mk-also">
      这一面还会影响下面这些设置，点一条去改：
      {loose.map(({ block, key, path }) => (
        <button
          type="button"
          key={path}
          onClick={() => go(`expert.on.${key}`, path)}
        >
          {sayBlock(block)}
        </button>
      ))}
      {more.map((path) => (
        <button
          type="button"
          key={path}
          onClick={() => go(tabAt(def, path), path)}
        >
          {settingName(def, path)}
        </button>
      ))}
    </div>
  );
}
