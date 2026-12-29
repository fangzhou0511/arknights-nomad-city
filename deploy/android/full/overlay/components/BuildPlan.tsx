import { useLayoutEffect, useState } from "react";
import { FACILITY_BY_ID } from "../../../../packages/rules/src/data.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { uniqueConflict } from "../../../../packages/rules/src/unique.ts";
import "./build-plan.css";

type Mark = {
  room: string;
  seat: string;
  instance: string;
  revision: number;
  turn?: string;
  entering?: number;
};

/** A private reminder, never a reservation or a queued command. */
export function useBuildPlan(
  game: PlayerView | null | undefined,
  room: string,
  enabled: boolean,
  waiting: boolean,
  busy: boolean,
) {
  const [mark, setMark] = useState<Mark | null>(null);
  const live = enabled && !!game && game.phase !== "finished";
  const turn =
    live &&
    game.phase === "actions" &&
    game.players[game.active]?.id === game.me &&
    !game.parallel
      ? `${game.round}/${game.lap}`
      : undefined;
  const choosing = !!turn && !waiting && !game?.decision;
  const current =
    live &&
    mark &&
    mark.room === room &&
    mark.seat === game.me &&
    game.revision >= mark.revision &&
    (!mark.turn || mark.turn === turn)
      ? mark
      : null;
  const instance = current?.instance;
  const name = instance
    ? FACILITY_BY_ID[instance.split("@")[0]]?.name
    : undefined;
  const inSupply = !!instance && !!game?.market.includes(instance);
  const covered =
    !!instance &&
    !inSupply &&
    Object.values(game?.oripathy?.marketUnder ?? {}).some((stack) =>
      stack.includes(instance),
    );
  const me = instance && game?.players.find((p) => p.id === game.me);
  const lost = !instance || inSupply ? "" : covered ? "已被覆盖" : "已离开供应";
  const blocked = !!(
    instance &&
    me &&
    uniqueConflict(me.built, instance.split("@")[0])
  );
  const build =
    choosing &&
    inSupply &&
    !blocked &&
    game?.actions.find(
      (a) => a.command.type === "main" && a.command.action === "build",
    );

  // The server sends individual placements only after entering 建设. Limit
  // preselection to that reply and to this exact copy, never its name or slot.
  const entered =
    current?.entering !== undefined &&
    !!game &&
    game.revision === current.entering + 1 &&
    game.decision?.kind === "build" &&
    game.decision.playerId === game.me;
  const preferred = entered
    ? inSupply &&
      game.actions.some((a) => a.command.optionId?.startsWith(instance + ":"))
      ? instance
      : ""
    : undefined;
  const issue =
    preferred === ""
      ? `「${name}」${lost || "当前无法建设"}，请另选设施或返回。`
      : "";

  useLayoutEffect(() => {
    if (!mark) return;
    if (
      !current ||
      !game ||
      !name ||
      (current.entering !== undefined &&
        game.revision > current.entering &&
        !entered)
    ) {
      setMark(null);
    } else if (game.revision !== mark.revision || (choosing && !mark.turn)) {
      // Track the newest revision to discard a rewind. Once the player's
      // action turn has started, nothing is carried over to their next turn.
      setMark({
        ...mark,
        revision: game.revision,
        turn: mark.turn ?? (choosing ? turn : undefined),
      });
    }
  }, [mark, current, game, name, choosing, turn, entered]);

  const clear = () => setMark(null);
  const canMark = live && waiting && game.market.length > 0;
  const prompt = canMark || (!!current && (waiting || choosing));
  const status =
    lost ||
    (blocked ? "已建同名唯一设施" : choosing && !build ? "暂无建设行动" : "");
  const toggle = (id: string) => {
    if (!canMark || busy || !game.market.includes(id)) return;
    setMark(
      id === instance
        ? null
        : {
            room,
            seat: game.me,
            instance: id,
            revision: game.revision,
          },
    );
  };
  const start = (onBuild: (action: LegalAction) => void) => {
    if (!game || !build || !current || busy) return;
    setMark({ ...current, entering: game.revision });
    onBuild(build);
  };
  return {
    canMark,
    prompt,
    instance,
    name,
    status,
    ready: !!build,
    preferred,
    issue,
    toggle,
    start,
    clear,
  };
}

export type BuildPlan = ReturnType<typeof useBuildPlan>;

/** Reuse the space above the normal actions, even with five opponents. */
export function BuildPlanPrompt({
  plan,
  disabled,
  onBuild,
  onSupply,
  waitingFor,
}: {
  plan: BuildPlan;
  disabled: boolean;
  onBuild: (a: LegalAction) => void;
  onSupply: () => void;
  waitingFor?: string;
}) {
  if (!plan.prompt) return null;
  const title =
    plan.status ||
    (plan.ready ? "选建设位置" : plan.instance ? "已预选" : "预选建设");
  const hint =
    plan.name ?? (waitingFor ? `等待 ${waitingFor}` : "等待其他玩家");
  return (
    <div className="build-plan-slot">
      <button
        type="button"
        className="build-plan-prompt"
        data-state={
          plan.status
            ? "unavailable"
            : plan.ready
              ? "ready"
              : plan.instance
                ? "marked"
                : "waiting"
        }
        disabled={disabled}
        aria-haspopup="dialog"
        onClick={() => (plan.ready ? plan.start(onBuild) : onSupply())}
      >
        <b>{title} ›</b>
        <small>{hint}</small>
      </button>
    </div>
  );
}
