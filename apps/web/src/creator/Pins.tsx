/** Settings of the blocks that change a price or bend a rule. */
import type { ReactNode } from "react";
import { ask } from "../components/Ask.tsx";
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import type {
  ModuleDef,
  PaySwapDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import type { Go } from "./CardPane.tsx";
import type { SideOf } from "./dilemma.ts";
import { extraOf } from "./extras.ts";
import {
  Formula,
  Num,
  Resources,
  Row,
  Stepper,
  Tick,
  useEditing,
} from "./fields.tsx";
import { Plan } from "./Forms.tsx";
import { ScoreForm, usePlaceSkill } from "./Skills.tsx";
import { clipSkill, type SkillClip } from "./clip.ts";
import { at, put } from "./model.ts";
import {
  addPin,
  addRolePin,
  dropPin,
  isCut,
  onceBuilt,
  partPath,
  partsIn,
  pinOf,
  PINS,
  pinWords,
  ROLE_PINS,
  rolePins,
  rolePinWords,
  staysOut,
  stayingRole,
  sentenceIn,
  settable,
  swapIn,
  whilePaying,
  type PinId,
  type PinKind,
} from "./pins.ts";
import { resultsFor, type Result } from "./sentence.ts";
import {
  dropSkill,
  resay,
  shownSkills,
  skillName,
  takeSkill,
  type Skill,
} from "./skills.ts";
import { putTerm, termAt } from "./standing.ts";

/** A block the game asks for at a time of its own, above all others. */
export type Pin = PinKind & {
  text: string;
  /** Where the pack keeps it, for problems found there. */
  at: string;
  /** Why it does nothing as things stand. */
  wrong?: string;
  settings: ReactNode;
  drop: (keep: boolean) => void;
  /** Where its own blocks are, if there are several such blocks. */
  list?: string;
  /** Older cards need another place before blocks can go in. */
  fill?: (def: ModuleDef, blocks: Block[], after: boolean) => void;
  /** The whole skill it stands for, to be kept for later. */
  clip?: () => SkillClip;
};
/** What the canvas of one skill needs to know about such blocks. */
export function usePins(skill: Skill, side: SideOf | undefined, go: Go) {
  const { def, set, say, pack } = useEditing();
  const place = usePlaceSkill(side, go);
  const kind = pinOf(def, skill);
  const done = (next: { def: ModuleDef; tab: string }) => {
    set("", next.def);
    go(next.tab);
  };
  const told = (
    next: { def: ModuleDef; tab: string; made: boolean; had?: boolean },
    what: string,
  ) => {
    if (next.had) {
      go(next.tab);
      return say(`「${what}」一张企业家牌只能有一个，已经打开原来那个`);
    }
    done(next);
    if (!next.made) return;
    const n = shownSkills(next.def, side, next.tab).findIndex(
      (v) => v.tab === next.tab,
    );
    say(
      n < 0
        ? `「${what}」不分哪一面，放在「企业家牌」里了`
        : `「${what}」自成一个技能，放在${skillName(n)}里了`,
    );
  };
  /** Tells which of several blocks it has become. */
  const add = (id: PinId): string | undefined => {
    const next = addPin(def, side, skill, id);
    told(next, PINS.find((v) => v.id === id)!.label);
    return next.part
      ? `${next.tab.replace(/\.do$/, "")}.also.${next.part - 1}`
      : undefined;
  };
  const said = sentenceIn(def, skill);
  /** Whom the sentence is about, if that is not me. */
  const actor =
    said?.who === "rival"
      ? "那名对手"
      : said?.who === "any"
        ? "那名玩家"
        : undefined;
  /** One more setting for 资源转换 after something was built. */
  const more = (path: string, block: Block): ReactNode =>
    block.do === "exchange" &&
    said?.verb.id === "build" &&
    (said.result === "do"
      ? /^\d+$/.test(path.slice(skill.tab.length + 1))
      : /^expert\.swaps\.\d+\.after\.\d+$/.test(path)) ? (
      <When
        value="after"
        onChange={() =>
          told(whilePaying(def, side, skill, path), "资源转换（付造价时）")
        }
      />
    ) : null;
  const own = { add, more, place, actor, pays: undefined, pin: undefined };
  if (!kind) return own;
  if (kind.id === "swap" || kind.id === "cut")
    return {
      ...own,
      pays: partsIn(def, skill).map((v, part): Pin => {
        const kind = PINS.find((x) => x.id === (isCut(v) ? "cut" : "swap"))!;
        const place = partPath(skill, part);
        return {
          ...kind,
          text: pinWords(def, side ?? { round: 1, half: "a" }, skill, part),
          at: place,
          list: `${place}.do`,
          clip: () => clipSkill(pack, def, takeSkill(def, side, skill)),
          settings: (
            <SwapSettings skill={skill} side={side} go={go} part={part} />
          ),
          drop: (keep) => done(dropPin(def, side, skill, keep, part)!),
          ...(skill.type === "rule.subsidy"
            ? {
                fill: (from, blocks, after) => {
                  const next = settable(from, side, skill);
                  const list = after
                    ? next.tab.replace(/do$/, "after")
                    : next.tab;
                  done({ ...next, def: put(next.def, list, blocks) });
                },
              }
            : {}),
        };
      }),
    };
  const pin: Pin = {
    ...kind,
    text: pinWords(def, side ?? { round: 1, half: "a" }, skill),
    clip: () => clipSkill(pack, def, takeSkill(def, side, skill)),
    at: kind.id.startsWith("rule.")
      ? `expert.${kind.id.slice(5)}`
      : skill.tab.replace(/\.do$/, ""),
    settings:
      kind.id === "score" ? (
        <div className="mk-settings">
          <ScoreForm tab={skill.tab} side={side} />
        </div>
      ) : (
        <RuleSettings skill={skill} side={side} go={go} />
      ),
    drop: async (keep) => {
      const next = dropPin(def, side, skill, keep);
      if (next) return done(next);
      if (!(await ask({ title: `删除技能「${kind.label}」？`, yes: "删除" })))
        return;
      const left = dropSkill(def, side, skill);
      set("", left);
      go(side ? shownSkills(left, side)[0].tab : "face");
    },
  };
  return { ...own, pin };
}
function When({
  value,
  onChange,
}: {
  value: "paying" | "after";
  onChange: () => void;
}) {
  return (
    <Row
      label="什么时候换"
      hint={
        value === "paying"
          ? "付钱那一刻就换，换来的直接抵掉造价。"
          : "设施建好、造价付完以后再换，换来的进自己的资源。"
      }
    >
      <select aria-label="什么时候换" value={value} onChange={onChange}>
        <option value="paying">付造价时</option>
        <option value="after">建好以后</option>
      </select>
    </Row>
  );
}
type Of = { skill: Skill; side?: SideOf; go: Go };
/** Asks the same as 「资源转换」 does, in the same words. */
function SwapSettings({ skill, side, go, part }: Of & { part: number }) {
  const { def, set, say } = useEditing();
  const { who } = swapIn(def, skill);
  const v = partsIn(def, skill)[part];
  const place = partPath(skill, part);
  const change = (key: keyof PaySwapDef, value: unknown) => {
    if (skill.type === "swap") return set(`${place}.${key}`, value);
    const next = settable(def, side, skill);
    set("", put(next.def, next.tab.replace(/do$/, key), value));
    go(next.tab);
  };
  const cut = isCut(v);
  return (
    <div className="mk-settings">
      <Row
        label="付出"
        hint={cut ? "什么都不付，就是造价减少。" : undefined}
        path={`${place}.pay`}
      >
        <Resources
          fixed
          names={[]}
          label="付出"
          value={v.pay}
          onChange={(x) => change("pay", x ?? {})}
        />
      </Row>
      <Row
        label={cut ? "少付造价里的" : "换来（抵掉造价里的）"}
        path={`${place}.for`}
      >
        <Resources
          fixed
          basic
          names={[]}
          label={cut ? "少付" : "换来"}
          value={v.for}
          onChange={(x) => change("for", x ?? {})}
        />
      </Row>
      {(!cut || (v.most ?? 1) > 1) && (
        <Row
          label="最多换几次"
          hint="一次建设里。写 1 就是换或不换；写多了，玩家自己选换几次。"
          path={`${place}.most`}
        >
          <Stepper
            label="最多换几次"
            value={v.most ?? 1}
            min={1}
            max={20}
            onChange={(n) => change("most", n === 1 ? undefined : n)}
          />
        </Row>
      )}
      {!cut && who !== "self" && (
        <Row label="付给谁" path={`${place}.toOwner`}>
          <select
            aria-label="付给谁"
            value={v.toOwner ? "me" : "bank"}
            onChange={(e) =>
              change("toOwner", e.target.value === "me" || undefined)
            }
          >
            <option value="bank">银行</option>
            <option value="me">我</option>
          </select>
        </Row>
      )}
      {!cut && (
        <When
          value="paying"
          onChange={() => {
            const next = onceBuilt(def, side, skill, part);
            set("", next.def);
            go(next.tab);
            if (v.for.basic)
              say("建好以后换，要写明换来哪一种，先写成了源岩，可以改");
          }}
        />
      )}
    </div>
  );
}
/** What a rule means, which one it is, and whatever it lets one set. */
function RuleSettings({ skill, side, go }: Of) {
  const { def, set } = useEditing();
  const found = termAt(def, skill.tab);
  const extra = extraOf(skill.type);
  const said = sentenceIn(def, skill);
  if (!said || !(found || extra)) return null;
  const others = resultsFor(said.who, said.verb).filter(([id]) => {
    const pin = PINS.find((v) => v.id === id);
    const one = extraOf(id);
    return (
      id === said.result ||
      (pin?.group === "规则" &&
        !pin.inside === !extra?.inside &&
        !(one && at(def, `expert.${one.key}`)))
    );
  });
  return (
    <div className="mk-settings">
      {others.length > 1 && (
        <Row label="哪一条规则">
          <select
            aria-label="哪一条规则"
            value={said.result}
            onChange={(e) => {
              const next = resay(def, side, skill, {
                ...said,
                result: e.target.value as Result,
              });
              set("", next.def);
              go(next.tab);
            }}
          >
            {others.map(([id]) => (
              <option key={id} value={id}>
                {PINS.find((v) => v.id === id)!.label}
              </option>
            ))}
          </select>
        </Row>
      )}
      <p className="mk-rule">{found?.rule.hint ?? extra!.hint}</p>
      {found?.rule.amount && (
        <Row label={found.rule.amount} path={`expert.${found.rule.key}`}>
          <Num
            label={found.rule.amount}
            names={[]}
            value={
              /^\d+$/.test(found.term.rest)
                ? Number(found.term.rest)
                : found.term.rest
            }
            onChange={(v) =>
              set("", putTerm(def, skill.tab, { rest: String(v ?? "") }))
            }
          />
        </Row>
      )}
      {extra?.rows && (
        <Plan
          base={`expert.${extra.key}`}
          rows={extra.rows}
          names={extra.names}
        />
      )}
      {extra?.key === "stack" && <StackSettings />}
      {extra?.key === "extraSite" && <SiteSettings />}
      {extra?.key === "sharedLevel" && (
        <Row
          label="算作几级"
          hint="actor 是看等级的那名玩家，company 是哪家企业。"
          path="expert.sharedLevel"
        >
          <Formula
            label="算作几级"
            names={["actor", "company"]}
            value={def.expert!.sharedLevel}
            onChange={(v) => set("expert.sharedLevel", v ?? 0)}
          />
        </Row>
      )}
    </div>
  );
}
/** Building over one's own facilities. */
function StackSettings() {
  const { def, set } = useEditing();
  const v = def.expert!.stack!;
  return (
    <>
      <Row
        label="叠建的要求"
        hint="上面「还要满足」里：above 是新设施，below 是下面那张。"
        path="expert.stack.points"
      >
        <select
          aria-label="叠建的要求"
          value={v.points}
          onChange={(e) => set("expert.stack.points", e.target.value)}
        >
          <option value="more">新设施的分数要更高</option>
          <option value="same">新设施的分数要一样或更高</option>
          <option value="any">分数不限</option>
        </select>
      </Row>
      <Tick
        label="另外移除自己的一个影响力"
        value={v.influence}
        onChange={(x) => set("expert.stack.influence", x || undefined)}
      />
    </>
  );
}
function SiteSettings() {
  const { def, set } = useEditing();
  const zones = Object.entries(def.zones ?? {}).filter(([, z]) =>
    Array.isArray(z.start),
  );
  return (
    <Row
      label="设施记在哪里"
      hint="加这块时已经自动建好一个记录；也可以换成「记录和段落」里别的一组。"
      path="expert.extraSite.zone"
    >
      <select
        aria-label="设施记在哪里"
        value={def.expert!.extraSite!.zone}
        onChange={(e) => set("expert.extraSite.zone", e.target.value)}
      >
        <option value="">（没有选）</option>
        {zones.map(([id, z]) => (
          <option key={id} value={id}>
            {z.label || id}
          </option>
        ))}
      </select>
    </Row>
  );
}
/** The same for a role card: they hold for as long as it stays. */
export function useRolePins(path: string) {
  const { def, set } = useEditing();
  const role = stayingRole(path);
  if (!role) return {};
  const wrong = staysOut(def, role)
    ? undefined
    : "这张牌留场时才有效：在计谋里加一块「这张角色牌留场」";
  return {
    offers: ROLE_PINS,
    add: (id: PinId) => set("", addRolePin(def, role, id)),
    also: rolePins(def, role).map((kind): Pin => {
      const place = `${role}.lasting.${kind.id.slice(5)}`;
      return {
        ...kind,
        wrong,
        text: rolePinWords(def, role, kind.id),
        at: place,
        settings: <RoleSettings id={kind.id} hint={kind.hint} place={place} />,
        drop: () => set(place, undefined),
      };
    }),
  };
}
function RoleSettings({
  id,
  hint,
  place,
}: {
  id: PinId;
  hint: string;
  place: string;
}) {
  const { def, set } = useEditing();
  const v = at(def, place);
  return (
    <div className="mk-settings">
      <p className="mk-rule">{hint}。</p>
      {id === "role.paysBasics" && (
        <Row label="最多换几次" hint="一次付款里。" path={place}>
          <Stepper
            label="最多换几次"
            min={1}
            max={20}
            value={v}
            onChange={(n) => set(place, n)}
          />
        </Row>
      )}
      {id === "role.cityMove" && (
        <>
          <Row label="少付几个源石" path={`${place}.oreDiscount`}>
            <Stepper
              label="少付几个源石"
              max={9}
              value={v.oreDiscount}
              onChange={(n) => set(`${place}.oreDiscount`, n)}
            />
          </Row>
          <Tick
            label="走过的航道也放 1 个影响力"
            value={v.placeRoad}
            onChange={(x) => set(`${place}.placeRoad`, x)}
          />
        </>
      )}
    </div>
  );
}
