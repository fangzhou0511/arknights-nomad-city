import { useLayoutEffect, useRef, useState } from "react";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import type { useRoom } from "../network.ts";
import { assetUrl } from "../resource-media.ts";
import { haptic } from "../haptics.ts";
import "./recall-rewards.css";

type Plan = {
  key: string;
  revision: number;
  remaining: number;
  moves: number;
  stage: "cash" | "shift" | "shift-from" | "shift-to";
};

// Keep the allocation local. Only the ordinary legal command for the
// current decision is sent, once, after the preceding acknowledgement.
export function useRecallRewards(
  net: ReturnType<typeof useRoom>,
  enabled: boolean,
) {
  const game = net.room?.game;
  const key =
    enabled &&
    game &&
    !game.parallel &&
    !net.room?.ended &&
    net.room?.vote?.kind !== "load"
      ? JSON.stringify([net.room?.id, game.me, game.round, game.lap])
      : "";
  const decision = game?.decision as
    (PlayerView["decision"] & { recallCount?: number }) | undefined;
  const count =
    key && decision?.playerId === game?.me && decision?.kind === "recall"
      ? (decision.recallCount ?? 0)
      : 0;
  const pending = useRef<Plan | null>(null);
  const [manual, setManual] = useState<string>();
  const here = key + ":" + game?.revision;
  const cancel = () => {
    pending.current = null;
  };
  const send = (moves: number) => {
    if (
      !game ||
      !count ||
      moves < 0 ||
      moves > count ||
      !Number.isInteger(moves) ||
      net.busy ||
      net.status !== "online" ||
      pending.current?.revision === game.revision
    )
      return;
    const stage = count > moves ? "cash" : "shift";
    const next = game.actions.find(
      (a) => a.command.type === "choose" && a.command.optionId === stage,
    );
    if (!next) {
      cancel();
      return;
    }
    pending.current =
      count > 1
        ? {
            key,
            revision: game.revision,
            remaining: count - 1,
            moves: Math.min(moves, count - 1),
            stage,
          }
        : null;
    net.send("command", { command: next.command });
  };
  useLayoutEffect(() => {
    const plan = pending.current;
    if (!plan) return;
    if (
      !game ||
      !key ||
      plan.key !== key ||
      net.status !== "online" ||
      net.error
    )
      return cancel();
    if (net.busy || game.revision === plan.revision) return;
    if (game.revision !== plan.revision + 1 || decision?.playerId !== game.me)
      return cancel();
    // A shift must be played by hand. Only resume after both map choices.
    if (
      (plan.stage === "shift" && decision.kind === "shift-from") ||
      (plan.stage === "shift-from" && decision.kind === "shift-to")
    ) {
      pending.current = {
        ...plan,
        stage: decision.kind,
        revision: game.revision,
      };
      return;
    }
    if (
      (plan.stage !== "cash" && plan.stage !== "shift-to") ||
      count !== plan.remaining
    )
      return cancel();
    send(plan.moves);
  });
  return {
    count: manual === here ? 0 : count,
    cancel,
    single: () => {
      cancel();
      setManual(here);
    },
    commit: (moves: number) => {
      if (!pending.current) {
        haptic("tap");
        send(moves);
      }
    },
  };
}

export function RecallRewards({
  rewards,
  disabled,
}: {
  rewards: ReturnType<typeof useRecallRewards>;
  disabled: boolean;
}) {
  const { count, single, commit } = rewards;
  // No choice is submitted until confirmation. Changing either side of
  // a complete allocation transfers one portion to the other side.
  const [cash, setCash] = useState<number | null>(null);
  const move = cash == null ? null : count - cash;
  const stepper = (
    name: string,
    amount: number | null,
    update: (n: number) => void,
  ) => (
    <div className="recall-step" role="group" aria-label={name}>
      <button
        disabled={disabled || !amount}
        aria-label={"减少" + name}
        onClick={() => update((amount ?? 0) - 1)}
      >
        −
      </button>
      <output>{amount ?? "—"}</output>
      <button
        disabled={disabled || amount === count}
        aria-label={"增加" + name}
        onClick={() => update((amount ?? 0) + 1)}
      >
        ＋
      </button>
    </div>
  );
  return (
    <>
      <div className="recall-rewards">
        <div className="recall-heading">
          <b>
            {cash == null ? "待分配" : "已分配"} {count} 份
          </b>
          <span>调整一项，另一项自动补足</span>
          <button disabled={disabled} onClick={single}>
            逐次选择
          </button>
        </div>
        <div className="recall-row">
          <img src={assetUrl("/assets/resource-cash.webp")} alt="" />
          <b>每份 5 金券</b>
          {stepper("金券份数", cash, setCash)}
          <button disabled={disabled} onClick={() => setCash(count)}>
            全部拿金券
          </button>
        </div>
        <div className="recall-row">
          <svg
            aria-hidden="true"
            width="32"
            height="32"
            viewBox="0 0 32 32"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinejoin="round"
          >
            <path d="M3 15h25m-7-7 7 7-7 7" />
            <path d="m4 10 6-3 6 3v10l-6 3-6-3z" fill="#b65c37" />
            <path
              d="m4 10 6 3 6-3m-6 3v10"
              stroke="#ffe2ad"
              strokeWidth="1.4"
            />
          </svg>
          <b>移动一个影响力</b>
          {stepper("移动次数", move, (n) => setCash(count - n))}
          <button disabled={disabled} onClick={() => setCash(0)}>
            全部移动
          </button>
        </div>
      </div>
      <div className="commit-tray recall-confirm">
        <strong aria-live="polite">
          {cash == null ? (
            "选择金券和移动次数"
          ) : (
            <>
              获得 {cash * 5} 金券　·　移动 {move} 次
            </>
          )}
          {!!move && (
            <small>{cash ? "先领金券，再" : ""}逐次点选起点和终点</small>
          )}
        </strong>
        <div>
          <button
            className="primary-button"
            disabled={disabled || move == null}
            onClick={() => move != null && commit(move)}
          >
            确认分配 →
          </button>
        </div>
      </div>
    </>
  );
}
