import type {
  Decision,
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { INVESTMENT_EFFECTS } from "../../../../packages/rules/src/oripathy-experts.ts";
import { entrepreneurPresentation } from "../entrepreneur.ts";
import { assetUrl } from "../resource-media.ts";
import { EntrepreneurDie } from "./DiceRoll.tsx";

/** The steps of one fund investment, in the order the rules ask them. */
const STEPS = [
  { kind: "o:investment", name: "支付费用" },
  { kind: "o:investment-roll", name: "掷骰 · 声望" },
  { kind: "o:investment-choose", name: "发动点数" },
  { kind: "o:investment-extra", name: "追加骰子" },
];

/** Whether a decision is a step of Thiago's fund investment. */
export function isInvestment(decision?: Pick<Decision, "kind"> | null) {
  return !!decision && STEPS.some((s) => s.kind === decision.kind);
}

/**
 * The dice of the investment in progress: the decision's title names them
 * while the player gains reputation and picks a value; the follow-up die
 * question does not, so read them from the journal then. A fixed-value
 * investment (the dilemma's A side) rolls nothing.
 */
export function investmentDice(game: PlayerView): number[] {
  const d = game.decision!;
  const named = /掷出 ([\d、]+)/.exec(d.title);
  if (named) return named[1].split("、").map(Number);
  if (d.kind !== "o:investment-extra") return [];
  const entry = game.log.findLast(
    (e) => e.actor === game.me && /^基金投资掷出 /.test(e.text),
  );
  return entry
    ? entry.text
        .replace(/^基金投资掷出 /, "")
        .split("、")
        .map(Number)
    : [];
}

function Face({ value }: { value: number }) {
  return <EntrepreneurDie value={value} />;
}

/**
 * Thiago's fund investment in a window of its own: the dice large, what each
 * value does, and the steps so far. When the investment ends the table
 * returns to the question that started it (the cleanup, or an ability).
 */
export function InvestmentDesk({
  game,
  selected,
  disabled,
  onSelect,
  onCommit,
}: {
  game: PlayerView;
  selected: LegalAction | null;
  disabled: boolean;
  onSelect: (choice: LegalAction | null) => void;
  onCommit: () => void;
}) {
  const decision = game.decision!;
  const step = STEPS.findIndex((s) => s.kind === decision.kind);
  const me = game.players.find((p) => p.id === game.me)!;
  const who = entrepreneurPresentation(me);
  const reputation = me.oripathy?.markers ?? 0;
  const dice = step >= 1 ? investmentDice(game) : [];
  const fixed = step === 2 && !dice.length;
  const choices = game.actions.filter((a) => a.command.type === "choose");
  const choice = choices.find((a) => a.id === selected?.id);
  const value = (a: LegalAction) => {
    const m = /点数 (\d)/.exec(a.label);
    return step >= 2 && m ? Number(m[1]) : null;
  };
  const offered = new Set(
    choices.map(value).filter((v): v is number => v !== null),
  );
  // The question's own words, without the "基金投资：" lead-in the window
  // title already says and the roll the dice already show.
  const question = decision.title
    .replace(/^基金投资：/, "")
    .replace(/掷出 [\d、]+，/, "");
  return (
    <section className="investment-desk" aria-label="基金投资">
      <div
        className="investment-scroll"
        role="region"
        aria-label="投资详情与点数"
        tabIndex={0}
      >
        <header className="investment-head">
          <img src={assetUrl(who.bust)} alt="" draggable={false} />
          <div>
            <small>{who.name} · 基金投资</small>
            <h3>{STEPS[step].name}</h3>
          </div>
          <span className="investment-reputation" aria-label="现有声望">
            声望 <b>{reputation}</b>
          </span>
        </header>
        <ol className="investment-steps" aria-label="投资进度">
          {STEPS.map((s, i) => (
            <li
              key={s.kind}
              className={i < step ? "is-done" : i === step ? "is-current" : ""}
              aria-current={i === step ? "step" : undefined}
            >
              {s.name}
            </li>
          ))}
        </ol>
        {dice.length > 0 && (
          <div
            className={`investment-dice${step === 1 ? " is-rolling" : ""}`}
            aria-label={`掷出 ${dice.join("、")}`}
          >
            {dice.map((v, i) => (
              <span
                key={i}
                className={
                  step === 3 && !offered.has(v)
                    ? "investment-die is-spent"
                    : "investment-die"
                }
              >
                <EntrepreneurDie value={v} large />
              </span>
            ))}
          </div>
        )}
        {fixed && (
          <p className="investment-fixed">本次投资不掷骰，任选一个点数发动</p>
        )}
        <p className="investment-question">{question}</p>
        <div
          className={`action-list investment-options${step >= 2 ? " is-values" : ""}`}
          role="group"
          aria-label="投资选项"
        >
          {choices.map((a) => {
            const v = value(a);
            const picked = choice?.id === a.id;
            return (
              <button
                key={a.id}
                className={`action-button investment-option${picked ? " picked" : ""}`}
                aria-label={a.label}
                aria-pressed={picked}
                disabled={disabled}
                onClick={() => onSelect(a)}
              >
                {v !== null ? (
                  <>
                    <Face value={v} />
                    <span>
                      <strong>
                        点数 {v}
                        {/^支付 2 声望/.test(a.label) && <em>支付 2 声望</em>}
                      </strong>
                      {INVESTMENT_EFFECTS[v]}
                    </span>
                  </>
                ) : (
                  <span>
                    <strong>{a.label}</strong>
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {step === 1 && dice.length > 0 && (
          <ul className="investment-table" aria-label="点数效果">
            {[1, 2, 3, 4, 5, 6].map((v) => (
              <li key={v} className={dice.includes(v) ? "is-rolled" : ""}>
                <Face value={v} />
                {INVESTMENT_EFFECTS[v]}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="investment-confirm">
        <p aria-live="polite">
          <span>{choice ? "已选 · 等你确认" : "你的选择"}</span>
          <strong>{choice?.label ?? "点选一项，再确认"}</strong>
        </p>
        <button
          className="secondary-button"
          disabled={!choice || disabled}
          onClick={() => onSelect(null)}
        >
          取消选择
        </button>
        <button
          className="primary-button"
          disabled={!choice || disabled}
          onClick={onCommit}
        >
          确认选择 →
        </button>
      </div>
    </section>
  );
}
