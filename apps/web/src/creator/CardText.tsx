/** The words on a card, and what became of them in its effect. */
import { useMemo, useRef, useState } from "react";
import { useEditing } from "./fields.tsx";
import { ROUNDS, sideBlocks, type SideOf } from "./dilemma.ts";
import { asksOf, refreshed, unsaid } from "./follow-words.ts";
import {
  chipsWith,
  numberIn,
  SignText,
  withNumber,
  type SignTextHandle,
} from "./SignText.tsx";
import { at, put } from "./model.ts";
import {
  elsewhere,
  expected,
  fill,
  follows,
  insertWords,
  linksOf,
  PHRASES,
  readText,
  sameBlocks,
  TERMS,
  UNWRITTEN,
  write,
} from "./read-text.ts";
import { addSkill, dropSkill, skillsOf } from "./skills.ts";
import { Sign } from "./Sign.tsx";
import { describe, plain } from "./words.ts";

/** A text of the card; an effect that says the same follows it. */
export function CardText({
  path,
  label,
  max,
  go,
}: {
  path: string;
  label: string;
  max: number;
  /** Shows another tab, where the text is beside the effect. */
  go?: (tab: string) => void;
}) {
  const { def, set, say } = useEditing();
  const text = String(at(def, path) ?? "");
  const field = useRef<SignTextHandle>(null);
  const effect = linksOf(def, path, text).length > 0 || path === "company.text";
  // The text of a side follows its skills, never the other way round.
  const side = sideOfText(path);
  const wrote = (v: string, asks = asksOf(def, path)) =>
    set("", side ? put(def, path, v) : write(def, path, v, asks));
  function insert(words: string, term?: boolean) {
    // Where the writer is, or the end for one who has not begun.
    const [from, to] = field.current!.place() ?? [text.length, text.length];
    const asks = asksOf(def, path);
    // The same sign once more is one more of them, not another sentence.
    const last = chipsWith(text, to);
    const said = last && text.slice(last.from, last.to);
    if (
      said &&
      !term &&
      withNumber(said, 1) === words &&
      /影响力$/.test(words)
    ) {
      const more = withNumber(said, numberIn(said)! + 1);
      wrote(text.slice(0, last.from) + more + text.slice(to), asks);
      return requestAnimationFrame(() =>
        field.current?.select(last.from + more.length, last.from + more.length),
      );
    }
    const next = insertWords(def, path, words, from, to, asks, term);
    if (next.text.length > max) return say("文字框写满了，放不下这一句");
    if (side) wrote(next.text);
    else set("", next.def);
    // Its number is selected, ready to be written over.
    const digit = /\d+/.exec(words);
    const start = next.at + (digit ? digit.index : words.length);
    const chip = chipsWith(next.text, next.at + words.length);
    requestAnimationFrame(() =>
      chip && digit && chip.from <= start
        ? field.current?.select(chip.to, chip.to)
        : field.current?.select(start, start + (digit?.[0].length ?? 0)),
    );
  }
  return (
    <div className="mk-cardtext">
      {effect && <Phrases onPick={insert} only={!!side} />}
      <SignText
        handle={field}
        label={label}
        max={max}
        value={text}
        onChange={wrote}
      />
      {side ? (
        <SideOutcome side={side} path={path} text={text} go={go} />
      ) : (
        <Outcome path={path} text={text} />
      )}
    </div>
  );
}
/** Common steps, put into the text and with it into the effect. */
function Phrases({
  onPick,
  only,
}: {
  /** It goes into the text alone. */
  only: boolean;
  onPick: (words: string, term?: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = ([label, words, sign]: (typeof PHRASES)[0]["items"][0]) => (
    <button
      type="button"
      key={label}
      title={`${only ? "写进牌面文字" : "写进文字，也加进效果"}：${words}`}
      aria-label={`加入：${words}`}
      // The place in the text stays marked while the button is pressed.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onPick(words)}
    >
      {sign && <Sign name={sign} n={sign === "分" ? "1" : ""} />}
      {label}
    </button>
  );
  const term = ([word, bold]: (typeof TERMS)[0]) => (
    <button
      type="button"
      key={word}
      className="mk-term"
      title={`写进文字${bold ? "，印在牌上是粗体" : ""}`}
      aria-label={`写入：${word}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onPick(word, true)}
    >
      {bold ? <strong>{word}</strong> : word}
    </button>
  );
  const common = ["放置", "移除", "移动", "替换", "得金券", "得分", "提升企业"];
  return (
    <div className="mk-phrases" role="group" aria-label="常用行动">
      {open ? (
        <>
          {PHRASES.map((g) => (
            <div key={g.group}>
              <b>{g.group}</b>
              {g.items.map(button)}
            </div>
          ))}
          <div>
            <b>词语</b>
            {TERMS.map(term)}
          </div>
        </>
      ) : (
        <div>
          {PHRASES.flatMap((g) => g.items)
            .filter(([label]) => common.includes(label))
            .map(button)}
          {TERMS.slice(0, 2).map(term)}
        </div>
      )}
      <button
        type="button"
        className="mk-link"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(!open)}
      >
        {open ? "收起" : "更多行动…"}
      </button>
    </div>
  );
}
const sideOfText = (path: string): SideOf | undefined => {
  const m = /^expert\.dilemmas\.(\d)\.([ab])$/.exec(path);
  return m
    ? { round: ROUNDS[Number(m[1])], half: m[2] as SideOf["half"] }
    : undefined;
};
/** How the text of a side stands to the skills it speaks of. */
function SideOutcome({
  side,
  path,
  text,
  go,
}: {
  side: SideOf;
  path: string;
  text: string;
  go?: (tab: string) => void;
}) {
  const { pack, def, base, change } = useEditing();
  const { silent, stale, found } = useMemo(() => {
    const silent = unsaid(def, side);
    const all = skillsOf(def, side);
    const own = sideBlocks(def, side);
    const idle = all.length === 1 && !own.length;
    const read = readText(text, { sided: true, asks: asksOf(def, path) });
    return {
      silent,
      stale: !idle && refreshed(def, side).text !== text,
      // Words alone, which could become the first skills.
      found:
        all.length === 1 &&
        !(read.skills.length === 0 && sameBlocks(read.blocks, own)) &&
        !UNWRITTEN.test(text) &&
        (read.blocks.length || read.skills.length)
          ? read
          : undefined,
    };
  }, [def, path, text]);
  return (
    <div
      className="mk-heard"
      role="group"
      aria-live="polite"
      aria-label="牌面文字和技能"
    >
      <span>
        {silent.length
          ? `还有 ${silent.length} 个技能没写进来，点「刷新牌面」补上。`
          : stale
            ? "这里和技能的写法不一样；点「刷新牌面」会按技能重写，一个技能一段。"
            : "改技能时，这里对应的一段会自动更新；在这里改字只改牌面，不动技能。"}
      </span>
      {found && (
        <button
          type="button"
          onClick={() => {
            const bare = dropSkill(def, side, skillsOf(def, side)[0]);
            let next = found.blocks.length
              ? addSkill(bare, side, "now", found.blocks)
              : { def: bare, tab: "" };
            for (const v of found.skills) {
              const more = addSkill(
                next.def,
                side,
                v.type,
                v.blocks,
                undefined,
                v.asked,
                v.every,
              );
              next = { def: more.def, tab: next.tab || more.tab };
            }
            change(
              put(pack, base, next.def),
              "按文字生成技能",
              "技能已按文字生成",
            );
            go?.(next.tab);
          }}
        >
          按这段文字生成技能
        </button>
      )}
    </div>
  );
}
function Outcome({ path, text }: { path: string; text: string }) {
  const { pack, def, base, change } = useEditing();
  const links = useMemo(
    () =>
      linksOf(def, path, text, asksOf(def, path)).filter(
        (l) => at(def, l.path) !== "original",
      ),
    [def, path, text],
  );
  if (!links.length) return null;
  if (!text.trim() || UNWRITTEN.test(text))
    return (
      <small className="mk-heard">
        在这里写效果，或点上面的按钮加进来，积木会自动拼好。
      </small>
    );
  const all = links.map((link) => ({
    link,
    ...readText(link.text, link.opts),
    tied: follows(def, link),
  }));
  const loose = all.filter((v) => !v.tied && v.blocks.length);
  const own = all.some((v) => !v.tied);
  const shared = all.some((v) => elsewhere(def, v.link));
  const unread = all.flatMap((v) => v.unread);
  const names = all.flatMap((v) => v.names);
  const steps = all.reduce((n, v) => n + v.blocks.length, 0);
  const preview = loose
    .flatMap((v) => describe(v.blocks, "").map((l) => plain(l.text)))
    .join("，");
  return (
    <div
      className="mk-heard"
      role="group"
      aria-live="polite"
      aria-label="读出来的效果"
    >
      {shared ? (
        <span>这一面的效果写在几面共用里，所以没有按文字拼。</span>
      ) : own ? (
        <span>效果在积木里改过，不会再跟着文字变。</span>
      ) : steps ? (
        <span className="good">✓ 已按文字拼好 {steps} 块积木</span>
      ) : null}
      {!!names.length && (
        <span>{names.map((v) => `「${v}」`).join("")}当作名字，不算效果。</span>
      )}
      {!!unread.length && (
        <span>
          没读懂：{unread.map((v) => `「${v}」`).join("")}，这部分请用积木拼。
        </span>
      )}
      {!!loose.length && (
        <button
          type="button"
          title={preview}
          onClick={() => {
            let next = def;
            for (const v of loose)
              next = fill(next, v.link, expected(def, v.link, v.blocks, true));
            change(
              put(pack, base, next),
              "按文字重写效果",
              "效果已经按文字重写",
            );
          }}
        >
          {shared ? "按文字另加效果" : "按文字重写效果"}
          <small>{preview}</small>
        </button>
      )}
    </div>
  );
}
