/** Picking one card of an entry, and what is set beside its effect. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import {
  alsoHere,
  DILEMMA,
  dilemmaPath,
  ROUNDS,
  sideName,
  type SideOf,
} from "./dilemma.ts";
import { CardText } from "./CardText.tsx";
import { RichText } from "./RichText.tsx";
import { FacePicture, Thumb } from "./FaceEditor.tsx";
import { Resources, Row, Text, useEditing } from "./fields.tsx";
import { RoleTexts, useField } from "./Forms.tsx";
import { cardsOf, NOTES } from "./hand.ts";
import { at } from "./model.ts";
import { SideButtons, SkillForm, SkillPages } from "./Skills.tsx";
import { skillsOf, type Skill } from "./skills.ts";
import { sayBlock } from "./words.ts";

export type Go = (tab: string, focus?: string) => void;

const ROOMY = "(min-width: 1001px) and (min-height: 541px)";
/** Whether there is room for a column more. */
export function useRoomy() {
  const [roomy, setRoomy] = useState(() => matchMedia(ROOMY).matches);
  useEffect(() => {
    const query = matchMedia(ROOMY);
    const look = () => setRoomy(query.matches);
    query.addEventListener("change", look);
    return () => query.removeEventListener("change", look);
  }, []);
  return roomy;
}

/** All cards of the entry in a row; the tabs below are about one of them. */
export function Hand({
  card,
  troubled,
  onPick,
}: {
  card: string;
  /** Whether something is wrong on a card. */
  troubled: (id: string) => boolean;
  onPick: (id: string) => void;
}) {
  const { def } = useEditing();
  const roomy = useRoomy();
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    row.current
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [card]);
  const pictures = (id: string) => {
    const round = ROUNDS.find((r) => id === `dilemma.${r}`);
    return round ? (
      (["a", "b"] as const).map((half) => (
        <Thumb key={half} path={dilemmaPath(round)} half={half} scale={0.2} />
      ))
    ) : (
      <Thumb path={id} scale={0.2} />
    );
  };
  return (
    <nav className="mk-hand" aria-label="这一项里的牌" ref={row}>
      {[...cardsOf(def), { id: NOTES, label: "记录和段落" }].map((c) => (
        <button
          type="button"
          key={c.id}
          aria-pressed={c.id === card}
          onClick={() => onPick(c.id)}
        >
          {roomy && c.id !== NOTES && pictures(c.id)}
          <span>
            {c.label}
            {troubled(c.id) && <em className="mk-bad"> !</em>}
          </span>
        </button>
      ))}
    </nav>
  );
}

/** What to set next to the effect in a tab, or nothing if it has no card. */
export function cardPane(
  def: ModuleDef,
  tab: string,
  go: Go,
  side?: SideOf,
  skill?: Skill,
): { title: string; body: ReactNode } | null {
  if (side)
    return {
      title: `${sideName(side)}：${at(def, `${dilemmaPath(side.round)}.${side.half}`) || "还没有写文字"}`,
      body: <SidePane side={side} tab={tab} go={go} />,
    };
  if (skill)
    return {
      title: `${skill.kind} · ${skill.name}`,
      body: (
        <>
          <SkillForm skill={skill} go={go} />
          <FacePicture path="expert" />
          <Wording path="note" max={200} label="一句说明" />
        </>
      ),
    };
  const [part, i, key] = tab.split(".");
  const base = `${part}.${i}`;
  const card = at(def, base);
  if (part === "roles" && card)
    return {
      title: `${card.name}的文字和条件`,
      body: (
        <>
          <FacePicture path={base} />
          <RoleTexts
            index={Number(i)}
            part={key as "strategy" | "tactic" | "lasting"}
          />
        </>
      ),
    };
  if (part === "facilities" && card)
    return {
      title: `${card.name}的牌面文字`,
      body: (
        <>
          <FacePicture path={base} />
          <Wording path={`${base}.text`} max={600} label="牌面文字" />
        </>
      ),
    };
  if (part === "patterns" && card)
    return {
      title: `${card.name}的牌面文字`,
      body: (
        <>
          <FacePicture path={base} />
          <Wording path={`${base}.description`} max={300} label="牌面文字" />
          {key === "special" && <SpecialCost base={base} />}
        </>
      ),
    };
  if (part === "company")
    return {
      title: "企业板上的各级说明",
      body: (
        <>
          <FacePicture path="company" />
          <Wording
            path="company.text"
            max={600}
            label="各级说明"
            hint="一行一条，写成「1 级：……」或「2 级升级奖励：……」"
          />
        </>
      ),
    };
  if (part !== "expert") return null;
  return {
    title: "企业家牌上的说明",
    body: (
      <>
        <FacePicture path="expert" />
        <Wording path="note" max={200} label="一句说明" />
      </>
    ),
  };
}
function Wording({
  path,
  max,
  label,
  hint,
}: {
  path: string;
  max: number;
  label: string;
  hint?: string;
}) {
  const f = useField();
  return (
    <Row label={label} hint={hint} path={path} wide>
      {/^facilities|^company/.test(path) ? (
        <CardText path={path} label={label} max={max} />
      ) : (
        <Text
          long
          label={label}
          max={max}
          value={f.get(path)}
          onChange={f.put(path)}
        />
      )}
    </Row>
  );
}
function SpecialCost({ base }: { base: string }) {
  const f = useField();
  return (
    <Row label="发动特殊行动要付" path={`${base}.cost`} wide>
      <Resources
        fixed
        names={[]}
        label="发动特殊行动要付"
        value={f.get(`${base}.cost`)}
        onChange={(v) =>
          f.must(`${base}.cost`)(v && Object.keys(v).length ? v : undefined)
        }
      />
    </Row>
  );
}
/** Everything about one side of a dilemma but the blocks themselves. */
function SidePane({ side, tab, go }: { side: SideOf; tab: string; go: Go }) {
  const roomy = useRoomy();
  const { def, set } = useEditing();
  const base = dilemmaPath(side.round);
  const S = side.half.toUpperCase() as "A" | "B";
  const skills = skillsOf(def, side);
  const skill = skills.find((v) => v.tab === tab);
  const story = `${base}.face.print.story${S}`;
  return (
    <>
      <SideButtons side={side} tab={tab} />
      <Row label="故事框文字" path={story} wide>
        <RichText
          slim
          label={`${sideName(side)}故事框文字`}
          value={at(def, story) ?? ""}
          onChange={(v) => set(story, v || undefined)}
        />
        <small>印在头像旁边的故事，没有效果，可以不写。</small>
      </Row>
      <FacePicture path={base} half={side.half} />
      {(roomy || (skill && skill.type !== "now")) && (
        <h3 className="mk-part">技能</h3>
      )}
      {roomy && <SkillPages side={side} tab={tab} go={go} />}
      {skill && <SkillForm side={side} skill={skill} go={go} />}
      <h3 className="mk-part">牌面</h3>
      <Row label="牌面文字" path={`${base}.${side.half}`} wide>
        <CardText
          path={`${base}.${side.half}`}
          label={`${sideName(side)}文字`}
          max={600}
          go={go}
        />
      </Row>
    </>
  );
}
/** What several sides have in common, above the blocks of this one. */
export function AlsoHere({ side, go }: { side: SideOf; go: Go }) {
  const { def } = useEditing();
  const also = alsoHere(def, side);
  if (!also.length) return null;
  return (
    <div className="mk-slot-note mk-also">
      选这一面还会做几面共用的效果，点一条去改：
      {also.map(({ block, path, sure }) => (
        <button type="button" key={path} onClick={() => go(DILEMMA, path)}>
          {sayBlock(block)}
          {!sure && "（看情况）"}
        </button>
      ))}
    </div>
  );
}
