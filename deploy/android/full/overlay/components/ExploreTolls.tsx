import { useEffect, useRef, useState, type CSSProperties } from "react";
import { PLAYER_COLORS } from "../../../../packages/rules/src/data.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import "./explore-tolls.css";

type Toll = { road: string; amount: number; recipients: string[] };
type Bill = Toll & { payee: string };
type Plan = {
  room: string;
  seat: string;
  round: number;
  revision: number;
  remaining: Bill[];
};

/** A shortcut must not skip a choice of payee when it sends the site. */
export function choosesPayee(game: PlayerView, action: LegalAction) {
  return game.decision?.options
    .find((o) => o.id === action.command.optionId)
    ?.preview?.tolls?.some((t) => t.amount > 0 && t.recipients.length > 1);
}

/** The very next question must still describe exactly the approved road. */
function authorized(game: PlayerView, plan: Plan, room?: string) {
  const d = game.decision;
  const first = plan.remaining[0];
  if (
    !first ||
    room !== plan.room ||
    game.me !== plan.seat ||
    game.round !== plan.round ||
    game.revision !== plan.revision + 1 ||
    d?.kind !== "toll" ||
    d.playerId !== game.me ||
    d.map?.roads.length !== 1 ||
    d.map.roads[0] !== first.road
  )
    return;
  const choice = d.options.find((o) => o.id === first.payee);
  const toll = choice?.preview?.tolls?.[0];
  if (
    !toll ||
    toll.road !== first.road ||
    toll.amount !== first.amount ||
    toll.recipients.length !== first.recipients.length ||
    d.options.length !== first.recipients.length ||
    !first.recipients.every(
      (id) =>
        toll.recipients.includes(id) && d.options.some((o) => o.id === id),
    )
  )
    return;
  return game.actions.find(
    (a) => a.command.type === "choose" && a.command.optionId === first.payee,
  );
}

export function useExploreTolls(
  game: PlayerView,
  selected: LegalAction | null,
  room: string | undefined,
  disabled: boolean,
  interrupted: boolean,
  onCommit: () => void,
  onSend?: (a: LegalAction) => void,
) {
  const d = game.decision;
  const option =
    room && d?.kind === "explore" && d.playerId === game.me
      ? d.options.find((o) => o.id === selected?.command.optionId)
      : undefined;
  const tolls = option?.preview?.tolls;
  const key = option
    ? JSON.stringify([room, game.me, game.revision, option.id, tolls])
    : "";
  const [draft, setDraft] = useState<{
    key: string;
    choices: Record<string, string>;
  } | null>(null);
  const choices = draft?.key === key ? draft.choices : {};
  useEffect(() => {
    if (draft && draft.key !== key) setDraft(null);
  }, [key, draft]);
  const bills = (tolls ?? []).map((t) => ({
    ...t,
    payee: !t.recipients.length
      ? "bank"
      : t.recipients.length === 1
        ? t.recipients[0]
        : (choices[t.road] ?? ""),
  }));
  const missing = bills.some(
    (b) =>
      b.amount > 0 && b.recipients.length && !b.recipients.includes(b.payee),
  );
  const pending = useRef<Plan | null>(null);
  const plan = pending.current;
  // If the response differs, even a single *different* payee needs an
  // explicit confirmation. Do not fall through to the regular sole-payee path.
  const manual = useRef("");
  const question =
    d?.kind === "toll"
      ? JSON.stringify([game.me, game.revision, d.map?.roads])
      : "";
  const paying = !!question && (!!plan || manual.current === question);
  const next = plan && !interrupted && authorized(game, plan, room);
  useEffect(() => {
    if (manual.current !== question) manual.current = "";
    if (!plan || pending.current !== plan) return;
    if (interrupted || room !== plan.room || game.me !== plan.seat) {
      manual.current = question;
      pending.current = null;
      return;
    }
    if (disabled || game.revision === plan.revision) return;
    if (!next || !onSend) {
      manual.current = question;
      pending.current = null;
      return;
    }
    // Consume before sending. Duplicate renders/acks cannot pay this leg again.
    pending.current = {
      ...plan,
      revision: game.revision,
      remaining: plan.remaining.slice(1),
    };
    onSend(next);
  }, [
    plan,
    room,
    game.revision,
    game.me,
    question,
    disabled,
    interrupted,
    next,
    onSend,
  ]);

  const commit = () => {
    if (!option || !room || !tolls) return onCommit();
    if (
      disabled ||
      missing ||
      pending.current ||
      !game.actions.some(
        (a) =>
          a.id === selected?.id &&
          a.command.type === "choose" &&
          a.command.optionId === option.id &&
          a.target === option.target,
      )
    )
      return;
    // Empty roads pay the bank directly. Only roads with an owner ask a
    // separate question, even when the bank is also among the recipients.
    pending.current = {
      room,
      seat: game.me,
      round: game.round,
      revision: game.revision,
      remaining: bills.filter(
        (b) => b.amount > 0 && b.recipients.some((id) => id !== "bank"),
      ),
    };
    onCommit();
  };
  return {
    commit,
    missing,
    paying,
    sending: !!next,
    preview: option && tolls && (
      <ExploreTolls
        game={game}
        label={option.label}
        bills={bills}
        disabled={disabled}
        pick={(road, id) =>
          setDraft({ key, choices: { ...choices, [road]: id } })
        }
      />
    ),
  };
}

function ExploreTolls({
  game,
  label,
  bills,
  disabled,
  pick,
}: {
  game: PlayerView;
  label: string;
  bills: Bill[];
  disabled: boolean;
  pick: (road: string, id: string) => void;
}) {
  const cash = game.players.find((p) => p.id === game.me)!.wallet.cash;
  const total = bills.reduce((sum, b) => sum + b.amount, 0);
  return (
    <div className="explore-tolls">
      <div className="explore-total">
        <b>{label}</b>
        <span>
          你 {cash} → {cash - total}
        </span>
      </div>
      {bills.map(({ road, amount, recipients, payee }) => {
        if (!amount) return <div key={road}>{road} · 免费通行</div>;
        const choose = recipients.length > 1;
        return (
          <div className="explore-road" key={road} data-explore-road={road}>
            <strong>
              {road} · {amount} 金券{choose ? " · 选择收款人" : ""}
            </strong>
            {(recipients.length ? recipients : ["bank"]).map((id) => {
              const p = game.players.find((v) => v.id === id);
              const before = p?.wallet.cash;
              const received = bills.reduce(
                (sum, b) =>
                  sum + (b.road !== road && b.payee === id ? b.amount : 0),
                amount,
              );
              const content = (
                <>
                  <b
                    style={
                      p
                        ? ({
                            "--payee": PLAYER_COLORS[p.seat],
                          } as CSSProperties)
                        : undefined
                    }
                  >
                    {p?.name ?? "银行"}
                  </b>
                  <span>
                    {before === undefined
                      ? "+" + amount
                      : before + " → " + (before + received)}
                  </span>
                </>
              );
              return choose ? (
                <button
                  key={id}
                  data-payee={id}
                  disabled={disabled}
                  aria-pressed={payee === id}
                  onClick={() => pick(road, id)}
                >
                  {content}
                </button>
              ) : (
                <div key={id} className="explore-sole" data-payee={id}>
                  {content}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
