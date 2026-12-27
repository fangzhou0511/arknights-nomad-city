import {
  rulesFor,
  tableRules,
  seatsOf,
} from "../../../../packages/rules/src/scenario.ts";
import { TrialLayout } from "./TrialLayout.tsx";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import {
  applyCommand,
  getLegalActions,
  projectView,
} from "../../../../packages/rules/src/engine.ts";
import type {
  Command,
  GameState,
} from "../../../../packages/rules/src/types.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import {
  observing,
  choiceTrace,
  type Entry,
} from "../../../../packages/rules/src/mods/trace.ts";
import {
  strategyChoice,
  type StrategyBook,
} from "../../../../packages/rules/src/mods/strategy.ts";
import { moduleId } from "../../../../packages/rules/src/mods/register.ts";
import { BLOCKS } from "../../../../packages/rules/src/mods/blocks.ts";
import {
  DebugAction,
  DebugControls,
  MissingTriggers,
  publicCounters,
  debugBlocks,
  type Snapshot,
  type Preview,
} from "./DebugAction.tsx";
import {
  BatchOptions,
  defaultSelection,
  schedule,
  useBatch,
} from "./BatchOptions.tsx";
import { Experiment } from "./Experiment.tsx";
import { Comparison } from "./Comparison.tsx";
import GameRoom from "../GameRoom.tsx";
import type { RoomView } from "../network.ts";
import { Modal } from "../components/Modal.tsx";
import {
  botMove,
  createBench,
  legalSeat,
  listening,
  newReport,
  outcome,
  settled,
  START,
  type Report,
  type SavedTest,
  type Setup,
  trialIds,
  trialValues,
  type TrialScope,
} from "./bench.ts";
import type { LastTry } from "./last-try.ts";

/** Stands for the pack's number, which every change gives anew. */
const SELF = "@pack@";
/** The table a card was last tried at, to go on there after a change. */
const lastTime = new Map<string, { setup: Setup; moves: SavedTest["moves"] }>();
type Trail = { before: Trail; id: string; command: Command } | null;
type Step = { trace?: Entry[]; game: GameState; seat: string; trail: Trail };
const movesOf = (trail: Trail) => {
  const out: SavedTest["moves"] = [];
  for (let t = trail; t; t = t.before)
    out.unshift({ id: t.id, command: t.command });
  return out;
};
const change = (before: GameState, after: GameState, id: string) => {
  const [a, b] = [before, after].map(
    (g) => g.players.find((p) => p.id === id)!.wallet,
  );
  return RESOURCES.filter((r) => a[r] !== b[r])
    .map((r) => `${RESOURCE_NAMES[r]} ${b[r] > a[r] ? "+" : ""}${b[r] - a[r]}`)
    .join("，");
};
/** A trial table with the main card and its optional linked modules. */
export function Bench({
  def,
  hash,
  scope,
  memory,
  draftId,
  phone,
  onLocate,
  onExit,
  onTest,
  onTried,
  onAi,
}: {
  def: ModuleDef;
  hash: string;
  scope?: TrialScope;
  /** What this card is remembered by between two tries. */
  memory: string;
  draftId: string;
  phone: boolean;
  onTest: (test: SavedTest) => void;
  /** What came of it, told anew after every step. */
  onTried: (what: LastTry) => void;
  /** Leaves the table to tell an AI what to change. */
  onAi?: () => void;
  onLocate: (path: string) => void;
  onExit: () => void;
}) {
  const [before] = useState(() => lastTime.get(memory));
  const [setup, setSetup] = useState<Setup>(
    before?.setup ?? { ...START, scope },
  );
  const [attempt, setAttempt] = useState(0);
  const [stack, setStack] = useState<Step[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(!phone);
  const [asking, setAsking] = useState(false);
  const [reading, read] = useState(false);
  const [each, setEach] = useState(false);
  const [stops, setStops] = useState<string[]>([]);
  const blocks = useMemo(() => debugBlocks(def), [def]);
  const currentModule = moduleId(hash, def.id);
  const localEntry = (v: Entry) =>
    v.module ? v.module === currentModule : v.card === def.name;
  const [preview, showPreview] = useState<Preview>();
  const held = useRef(false);
  function endPreview() {
    held.current = false;
    showPreview(undefined);
  }
  const [filter, show] = useState("全部");
  const [testing, setTesting] = useState(false);
  const [auto, setAuto] = useState(true);
  const [strategyOn, setStrategyOn] = useState(false);
  const [strategyReason, explainChoice] = useState("");
  const strategyBook = useRef<StrategyBook>(new Map());
  function trialCommand(game: GameState, id: string) {
    if (strategyOn && def.strategy) {
      const seat = projectView(game, id);
      const choice = strategyChoice(
        seat,
        def.strategy,
        setup.seed,
        strategyBook.current,
        moduleId(hash, def.id),
      );
      explainChoice(
        seat.decision?.private
          ? "私密选择，已隐藏依据"
          : (choice?.reason ?? "没有匹配项，使用默认人机"),
      );
      if (choice) return choice.command;
    }
    return botMove(game, id);
  }
  const [kept, setKept] = useState(false);
  const troubles = useRef(new Map<string, number>());
  const [found, setFound] = useState<[string, number][]>([]);
  const now = stack.at(-1);
  const start = useRef(0);
  function begin(next: Setup) {
    strategyBook.current.clear();
    explainChoice("");
    troubles.current.clear();
    try {
      const trace: Entry[] = [];
      const game = listening(
        () => observing(trace, () => createBench(def, hash, next)),
        troubles.current,
      );
      start.current = game.log.length;
      if (next.phase && next.phase !== "actions") setAuto(false);
      setStack([
        {
          trace,
          game,
          seat: game.players[next.trialSeat ?? game.active].id,
          trail: null,
        },
      ]);
      setKept(false);
      setError("");
    } catch (e) {
      setStack([]);
      setError(e instanceof Error ? e.message : "场面摆不出来");
    }
    setSetup(next);
    setFound([...troubles.current]);
    setAttempt((n) => n + 1);
  }
  useEffect(() => begin(setup), [def, hash]);
  useEffect(() => {
    const moves = JSON.parse(
      // The next version of the card has another number.
      JSON.stringify(movesOf(now?.trail ?? null)).replaceAll(hash, SELF),
    ) as SavedTest["moves"];
    if (moves.length) lastTime.set(memory, { setup, moves });
  }, [now]);
  useEffect(() => {
    if (!now?.trail) return;
    const names = new Map(now.game.players.map((p) => [p.id, p.name]));
    onTried({
      card: def.name,
      lines: now.game.log
        .slice(start.current)
        .slice(-40)
        .map(
          (v) => `${v.actor ? `${names.get(v.actor) ?? ""}：` : ""}${v.text}`,
        ),
      troubles: found.map(([text]) => text),
    });
  }, [now, found]);
  /** The steps of the last time once more, with the card as it is now. */
  function again() {
    const { setup, moves } = before!;
    begin(setup);
    const all = JSON.parse(
      JSON.stringify(moves).replaceAll(SELF, hash),
    ) as SavedTest["moves"];
    try {
      const steps: Step[] = [];
      const initial: Entry[] = [];
      let game = observing(initial, () => createBench(def, hash, setup));
      let trail: Trail = null;
      const seat = game.players[setup.trialSeat ?? game.active].id;
      steps.push({ game, seat, trail, trace: initial });
      let stopped = "";
      for (const [i, { id, command }] of all.entries()) {
        const trace = choiceTrace(
          game.decision?.options.find((v) => v.id === command.optionId),
        );
        try {
          game = listening(
            () => observing(trace, () => applyCommand(game, id, command)),
            troubles.current,
          );
        } catch (e) {
          stopped = `重走到第 ${i + 1} 步停下：${e instanceof Error ? e.message : "做不了了"}`;
          break;
        }
        trail = { before: trail, id, command };
        steps.push({ game, seat, trail, trace });
      }
      seatRef.current = steps.at(-1);
      setStack(steps.slice(-300));
      setFound([...troubles.current]);
      setError(stopped);
    } catch (e) {
      setError(e instanceof Error ? e.message : "重走不了");
    }
  }
  const seatRef = useRef(now);
  seatRef.current = now;
  function act(id: string, command: Command) {
    const from = seatRef.current;
    if (!from || held.current) return false;
    try {
      const trace = choiceTrace(
        from.game.decision?.options.find((v) => v.id === command.optionId),
      );
      const frames: Snapshot[] = [];
      const debug = each || stops.length > 0;
      const problems = new Map(troubles.current);
      const game = listening(
        () =>
          observing(
            trace,
            () => applyCommand(from.game, id, command),
            debug
              ? (row, state) => {
                  frames.push({
                    row,
                    before: publicCounters(state, def, hash),
                  });
                }
              : undefined,
          ),
        problems,
      );
      const next = {
        trace,
        game,
        seat: from.seat,
        trail: { before: from.trail, id, command },
      };
      const apply = () => {
        if (seatRef.current !== from) return;
        endPreview();
        troubles.current = problems;
        seatRef.current = next;
        setStack((all) => [...all.slice(-299), next]);
        setFound([...problems]);
        setError("");
        setKept(false);
      };
      const cursor = each
        ? 0
        : frames.findIndex(
            ({ row }) => localEntry(row) && stops.includes(row.path),
          );
      if (frames.length && cursor >= 0) {
        held.current = true;
        showPreview({
          frames,
          end: publicCounters(game, def, hash),
          cursor,
          apply,
          // Retry exactly this command on a clone. No experimental state or
          // trial-only mutations enter the real move trail, even on errors.
          fork: (index, patch) => {
            if (seatRef.current !== from)
              throw Error("试玩已改变，请重新选取行动");
            const copies: Snapshot[] = [];
            const trialTrace: Entry[] = [];
            const issues = new Map<string, number>();
            let changed = false;
            const trial = listening(
              () =>
                observing(
                  trialTrace,
                  () =>
                    applyCommand(
                      structuredClone(from.game),
                      id,
                      structuredClone(command),
                    ),
                  (row, state) => {
                    if (copies.length === index) {
                      const original = frames[index]?.row;
                      if (
                        !original ||
                        row.module !== original.module ||
                        row.path !== original.path
                      )
                        throw Error("执行路径已改变，请重新选取断点");
                      patch(state);
                      changed = true;
                    }
                    copies.push({
                      row,
                      before: publicCounters(state, def, hash),
                    });
                  },
                ),
              issues,
            );
            if (!changed) throw Error("未能回到该积木");
            return {
              frames: copies,
              end: publicCounters(trial, def, hash),
              note: [
                ...issues.keys(),
                trial.decision || trial.parallel
                  ? "已到下一次选择，副本停在这里"
                  : "",
              ]
                .filter(Boolean)
                .join(" · "),
            };
          },
        });
        return false;
      }
      apply();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "这一步做不了");
      return false;
    }
  }
  const mine = !!now && getLegalActions(now.game, now.seat).length > 0;
  useEffect(() => {
    if (
      !auto ||
      !now ||
      mine ||
      now.game.phase === "finished" ||
      preview ||
      reading ||
      testing ||
      asking
    )
      return;
    const timer = setTimeout(() => {
      const id = legalSeat(now.game);
      const command = id && trialCommand(now.game, id);
      if (command) act(id, command);
    }, 350);
    return () => clearTimeout(timer);
  }, [
    auto,
    now,
    mine,
    preview,
    reading,
    testing,
    asking,
    each,
    stops,
    strategyOn,
  ]);
  function step() {
    const at = seatRef.current;
    const id = at && legalSeat(at.game);
    const command = id && trialCommand(at.game, id);
    return command ? act(id, command) : false;
  }
  function through() {
    // One step at least, then on until nothing waits any more.
    for (let i = 0; i < 80 && step(); i++)
      if (settled(seatRef.current!.game)) break;
  }
  const room = useMemo<RoomView | null>(
    () =>
      now
        ? {
            id: "BENCH0",
            hostId: now.seat,
            me: now.seat,
            revision: now.game.revision,
            expansion: now.game.expansion,
            oripathy: !!now.game.oripathy,
            expert: !!now.game.oripathy?.expert,
            phase: now.game.phase,
            rulesVersion: now.game.rulesVersion,
            seats: now.game.players.map((p) => ({
              id: p.id,
              name: p.name,
              ready: true,
              connected: true,
              ...(p.id === now.seat ? {} : { bot: true as const }),
            })),
            game: projectView(now.game, now.seat),
          }
        : null,
    [now],
  );
  const last = stack.at(-2);
  const steps = stack
    .slice(-9)
    .slice(1)
    .map((s, i, all) => {
      const before = i ? all[i - 1] : stack.at(-1 - all.length)!;
      const lines = s.game.log
        .slice(before.game.log.length)
        .map((v) => v.text)
        .slice(-3);
      return { lines, gain: change(before.game, s.game, s.seat) };
    })
    .filter((s) => s.lines.length || s.gain)
    .reverse();
  const panel = (
    <aside
      className={`practice-guide mk-bench ${open ? "" : "closed"}`}
      aria-label="试玩台"
    >
      <button
        type="button"
        className="practice-guide-heading"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>试玩台 · 第 {now?.game.round} 回合</span>
        <strong>{def.name}</strong>
        <i aria-hidden="true">{open ? "−" : "＋"}</i>
      </button>
      {open && (
        <div className="practice-guide-body">
          <div className="mk-bench-row">
            <button
              type="button"
              disabled={!last}
              onClick={() => setStack((all) => all.slice(0, -1))}
            >
              ← 退一步
            </button>
            <button type="button" onClick={step}>
              走一步
            </button>
            <button type="button" onClick={through}>
              走完效果
            </button>
          </div>
          <div className="mk-bench-row">
            <button
              type="button"
              onClick={() =>
                begin({ ...setup, seed: Math.floor(Math.random() * 1e6) + 1 })
              }
            >
              换一局
            </button>
            <button type="button" onClick={() => setAsking(true)}>
              摆局面
            </button>
            <button type="button" onClick={() => setTesting(true)}>
              自动试玩
            </button>
          </div>
          <button type="button" className="mk-keep" onClick={() => read(true)}>
            触发记录
          </button>
          {setup.scope && (
            <small>
              联动 · 草稿 {setup.scope.cards.length} 张，外部{" "}
              {setup.scope.outside.length} 项
            </small>
          )}
          {def.strategy && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={strategyOn}
                  onChange={(e) => {
                    strategyBook.current.clear();
                    explainChoice("");
                    setStrategyOn(e.target.checked);
                  }}
                />{" "}
                使用本卡人机行为
              </label>
              {strategyOn && strategyReason && (
                <small aria-live="polite">{strategyReason}</small>
              )}
            </>
          )}
          <DebugControls
            blocks={blocks}
            each={each}
            setEach={setEach}
            stops={stops}
            toggle={(path) =>
              setStops((old) =>
                old.includes(path)
                  ? old.filter((p) => p !== path)
                  : [...old, path],
              )
            }
          />
          {!!before?.moves.length && !now?.trail && (
            <button type="button" className="mk-keep" onClick={again}>
              重走上次的 {before.moves.length} 步
            </button>
          )}
          <button
            type="button"
            className="mk-keep"
            disabled={!now?.trail || kept}
            title="改卡以后可以一键重走这几步，看结果有没有变"
            onClick={() => {
              const moves = movesOf(now!.trail);
              onTest({
                name: `${def.name} · 走 ${moves.length} 步`,
                card: def.id,
                hash,
                setup,
                moves,
                expect: outcome(now!.game),
                more: trialValues(now!.game, def, hash, setup),
              });
              setKept(true);
            }}
          >
            {kept ? "已存成测试" : "把这几步存成测试"}
          </button>
          <label className="mk-tick">
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => setAuto(e.target.checked)}
            />
            对手自动行动
          </label>
          <label className="mk-seat">
            操作谁
            <select
              value={now?.seat}
              onChange={(e) =>
                now &&
                setStack((all) => [
                  ...all.slice(0, -1),
                  { ...now, seat: e.target.value },
                ])
              }
            >
              {now?.game.players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {found.length > 0 && (
            <div className="mk-trouble" role="status">
              <b>效果有问题</b>
              {found.slice(0, 6).map(([text, n]) => (
                <p key={text}>
                  {text}
                  {n > 1 && ` ×${n}`}
                </p>
              ))}
            </div>
          )}
          <ol className="mk-steps">
            {steps.map((s, i) => (
              <li key={stack.length - i}>
                {s.lines.map((t, n) => (
                  <span key={n}>{t}</span>
                ))}
                {s.gain && <b>{s.gain}</b>}
              </li>
            ))}
          </ol>
        </div>
      )}
      {open && onAi && (
        <button
          type="button"
          className="mk-tell"
          title="带着这次试玩的记录，把要改的地方说给自己的 AI"
          onClick={onAi}
        >
          让 AI 改这张卡
        </button>
      )}
      <button type="button" className="mk-leave" onClick={onExit}>
        ← 回创作台
      </button>
    </aside>
  );
  return (
    <>
      {room ? (
        <GameRoom
          key={attempt}
          phone={phone}
          onBack={onExit}
          bench
          training={panel}
          net={{
            room,
            status: "online" as const,
            busy: false,
            error,
            clearError: () => setError(""),
            claims: [],
            chat: [],
            chatUntil: 0,
            sendChat: () => false,
            decideClaim: () => {},
            review: null,
            requestReview: () => {},
            closeReview: () => {},
            send: (type: string, extra: Record<string, unknown> = {}) => {
              if (type === "command") act(now!.seat, extra.command as Command);
            },
          }}
        />
      ) : (
        <main className="connection-screen">
          <h1>{error ? "这张卡摆不上桌" : "正在摆局面…"}</h1>
          <p>{error}</p>
          <button className="secondary-button" onClick={() => setAsking(true)}>
            重新摆局
          </button>
          <button className="secondary-button" onClick={onExit}>
            回创作台
          </button>
        </main>
      )}
      {preview && (
        <DebugAction
          preview={preview}
          hash={hash}
          def={def}
          stops={stops}
          cancel={() => {
            setAuto(false);
            endPreview();
          }}
          onLocate={onLocate}
        />
      )}
      {reading && (
        <Modal
          title="触发记录"
          className="dossier-window mk-window mk-check"
          paged={false}
          onClose={() => read(false)}
        >
          <div className="mk-setup-body">
            <div className="mk-bench-row">
              {["全部", "本卡", "未触发", "异常"].map((v) => (
                <button
                  type="button"
                  key={v}
                  aria-pressed={filter === v}
                  className={filter === v ? "mk-red" : ""}
                  onClick={() => show(v)}
                >
                  {v}
                </button>
              ))}
            </div>
            <p>
              每步最多显示 200 块。点积木回到编辑器。行动净变化包含其他效果。
            </p>
            <MissingTriggers
              def={def}
              rows={stack
                .slice(-50)
                .flatMap((s) => (s.trace ?? []).filter(localEntry))}
              onLocate={onLocate}
            />
            {stack
              .slice(-50)
              .reverse()
              .map((s, i) => {
                const rows =
                  s.trace?.filter(
                    (v) =>
                      filter === "全部" ||
                      (filter === "本卡"
                        ? localEntry(v)
                        : filter === "异常"
                          ? v.failed
                          : v.skipped),
                  ) ?? [];
                const prev = stack[stack.length - i - 2];
                if (!rows.length && filter !== "全部") return null;
                return (
                  <details key={i} open={rows.length > 0 && i < 3}>
                    <summary>
                      第 {s.game.round} 回合 ·{" "}
                      {prev?.game.decision?.options.find(
                        (v) => v.id === s.trail?.command.optionId,
                      )?.label ??
                        (s.trail &&
                          (
                            {
                              role: "使用角色",
                              special: "特殊行动",
                              choose: "选择",
                              ability: "技能",
                              build: "建设",
                              declare: "宣告",
                              pass: "结束行动",
                            } as Record<string, string>
                          )[s.trail.command.type]) ??
                        s.trail?.command.type ??
                        "开局"}{" "}
                      · {rows.length} 条{" "}
                      {prev && change(prev.game, s.game, s.seat)}
                    </summary>
                    {!rows.length && (
                      <p>本步没有进入技能积木，请核对时机和触发对象。</p>
                    )}
                    <ul>
                      {rows.map((v, j) => (
                        <li key={j}>
                          <button
                            type="button"
                            disabled={!localEntry(v)}
                            onClick={() => onLocate(v.path)}
                          >
                            <b>
                              {v.actor} · {v.card} ·{" "}
                              {BLOCKS[v.block]?.label ?? v.block}
                            </b>
                            <span>
                              第 {v.round} 回合 ·{" "}
                              {(
                                {
                                  actions: "行动",
                                  setup: "准备",
                                  select: "选牌",
                                  harvest: "采集",
                                  cleanup: "收尾",
                                  finished: "终局",
                                } as Record<string, string>
                              )[v.phase] ?? v.phase}{" "}
                              · {v.path} · {v.comparisons?.join("，")} {v.note}{" "}
                              {RESOURCES.filter((r) => v.direct?.[r])
                                .map(
                                  (r) =>
                                    RESOURCE_NAMES[r] +
                                    " " +
                                    (v.direct![r] > 0 ? "+" : "") +
                                    v.direct![r],
                                )
                                .join("，")}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </details>
                );
              })}
            {filter !== "全部" &&
              !stack
                .slice(-50)
                .some((s) =>
                  s.trace?.some((v) =>
                    filter === "本卡"
                      ? localEntry(v)
                      : filter === "异常"
                        ? v.failed
                        : v.skipped,
                  ),
                ) && <p>没有符合条件的记录。</p>}
          </div>
        </Modal>
      )}
      {asking && (
        <SetupWindow
          hash={hash}
          memory={memory}
          def={def}
          setup={setup}
          onClose={() => setAsking(false)}
          onDone={(next) => {
            setAsking(false);
            begin(next);
          }}
        />
      )}
      {testing && (
        <AutoWindow
          draftId={draftId}
          def={def}
          hash={hash}
          setup={setup}
          onClose={() => setTesting(false)}
          onSeed={(seed, options, exact) => {
            setTesting(false);
            begin(
              exact
                ? { ...options, seed }
                : { ...options, seed, round: 1, rich: false },
            );
          }}
        />
      )}
    </>
  );
}
function SetupWindow({
  hash,
  memory,
  def,
  setup,
  onDone,
  onClose,
}: {
  def: ModuleDef;
  hash: string;
  memory: string;
  setup: Setup;
  onDone: (s: Setup) => void;
  onClose: () => void;
}) {
  // A new manual table doesn't carry a batch seat that the new player count may not have.
  const [next, setNext] = useState<Setup>({
    ...setup,
    trialSeat: undefined,
    through: undefined,
    difficulty: undefined,
  });
  const [seed, setSeed] = useState(String(setup.seed));
  const roles = def.roles ?? [];
  const ids = trialIds(def, hash, setup.scope);
  const seats = seatsOf(ids);
  const players = seats.includes(next.players) ? next.players : seats[0];
  const rounds = rulesFor(tableRules(undefined, ids), players).rounds;
  const actual = { ...next, players, seed: Math.min(1e9, Number(seed) || 1) };
  const pick = <K extends keyof Setup>(key: K, value: Setup[K]) =>
    setNext({ ...next, [key]: value });
  const row = <T extends number>(
    label: string,
    value: T,
    options: readonly T[],
    set: (v: T) => void,
    unit: string,
  ) => (
    <div className="mk-field">
      <span className="mk-label">{label}</span>
      <div className="mk-seg" role="group" aria-label={label}>
        {options.map((v) => (
          <button
            type="button"
            key={v}
            aria-pressed={v === value}
            onClick={() => set(v)}
          >
            {v}
            {unit}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <Modal
      title="摆局面"
      className="dossier-window mk-window mk-setup"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-setup-body">
        {setup.scope && (
          <small>
            联动试玩 · 草稿 {setup.scope.cards.length} 张，外部{" "}
            {setup.scope.outside.length} 项
          </small>
        )}
        {row(
          "几个人",
          seats.includes(next.players) ? next.players : seats[0],
          seats,
          (v) => pick("players", v),
          " 人",
        )}
        {row(
          "从第几回合开始",
          next.round,
          Array.from({ length: rounds }, (_, i) => i + 1),
          (v) => pick("round", v),
          "",
        )}
        <label className="mk-field">
          <span className="mk-label">从哪个阶段开始</span>
          <select
            value={next.phase ?? "actions"}
            onChange={(e) => pick("phase", e.target.value as Setup["phase"])}
          >
            <option value="select">盖放角色</option>
            <option value="actions">行动</option>
            <option value="harvest">采集</option>
            <option value="cleanup">回合收尾</option>
          </select>
        </label>
        {next.phase && next.phase !== "actions" ? (
          <small>
            停在本阶段第一次需要玩家操作的位置。自动越过的阶段无法停留；指定发牌、资源给够和建图形仅用于行动阶段。
          </small>
        ) : null}
        {def.company &&
          row(
            "我和这家企业的等级",
            next.level,
            [0, 1, 2, 3, 4, 5],
            (v) => pick("level", v),
            " 级",
          )}
        {roles.length > (def.kind === "role" ? 1 : 0) && (
          <label className="mk-field">
            <span className="mk-label">手里拿哪张角色牌</span>
            <select
              value={next.role ?? ""}
              onChange={(e) => pick("role", e.target.value || undefined)}
            >
              <option value="">
                {def.kind === "role" ? roles[0].name : "不特别安排"}
              </option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="mk-tick">
          <input
            type="checkbox"
            checked={next.rich}
            onChange={(e) => pick("rich", e.target.checked)}
          />
          资源给够（方便试花费）
        </label>
        {!!def.patterns?.length && (
          <label className="mk-tick">
            <input
              type="checkbox"
              checked={next.city}
              onChange={(e) => pick("city", e.target.checked)}
            />
            城市里先建好图形要的设施
          </label>
        )}
        <label className="mk-field">
          <span className="mk-label">随机种子（同一个数，开局一样）</span>
          <input
            inputMode="numeric"
            value={seed}
            onChange={(e) => setSeed(e.target.value.replace(/\D/g, ""))}
          />
        </label>
        <TrialLayout
          def={def}
          hash={hash}
          memory={memory}
          setup={actual}
          onChange={(s) => {
            setNext(s);
            setSeed(String(s.seed));
          }}
        />
        <button type="button" className="mk-red" onClick={() => onDone(actual)}>
          按这个局面开始
        </button>
      </div>
    </Modal>
  );
}
const GAMES = [5, 20, 50, 100] as const;
function AutoWindow({
  draftId,
  def,
  hash,
  setup,
  onSeed,
  onClose,
}: {
  def: ModuleDef;
  hash: string;
  setup: Setup;
  draftId: string;
  onSeed: (seed: number, options: Setup, exact?: boolean) => void;
  onClose: () => void;
}) {
  const [report, setReport] = useState<Report | null>(null);
  const [comparing, compare] = useState(false);
  const [experiment, analyze] = useState(false);
  const [goal, setGoal] = useState(0);
  const task = useBatch(),
    [options, configure] = useState(() => defaultSelection(setup)),
    [failure, failed] = useState("");
  const running = useRef(0);
  useEffect(() => () => void running.current++, []);
  async function start(count: number) {
    const turn = ++running.current;
    const current = { def, hash };
    setGoal(count);
    setReport(newReport());
    failed("");
    try {
      await task.run(
        { current, jobs: schedule(current, options, count) },
        ({ report }) => {
          if (report) setReport(report);
        },
      );
    } catch (e) {
      failed(e instanceof Error ? e.message : "试玩未完成");
    } finally {
      if (turn === running.current) setGoal(0);
    }
  }
  const uses = [...(report?.uses.values() ?? [])].sort(
    (a, b) => b.count - a.count,
  );
  const busy = goal > 0;
  return (
    <Modal
      title="自动试玩"
      className="dossier-window mk-window mk-auto"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-setup-body">
        <p>
          人机带着{def.kind === "scenario" ? "这个剧本" : "这张卡"}
          试跑，用来找出卡住、报错和收益异常的地方。
        </p>
        {!comparing && (
          <button
            type="button"
            disabled={busy}
            aria-expanded={experiment}
            onClick={() => analyze(!experiment)}
          >
            {experiment ? "返回普通试玩" : "场景断言与平衡分析"}
          </button>
        )}
        {!experiment && (
          <button
            type="button"
            className="mk-keep"
            style={{ minHeight: 34 }}
            disabled={busy}
            aria-expanded={comparing}
            onClick={() => compare(!comparing)}
          >
            {comparing ? "返回普通试玩" : "对比历史版本"}
          </button>
        )}
        {experiment ? (
          <Experiment
            draftId={draftId}
            setup={setup}
            def={def}
            hash={hash}
            open={(job) => onSeed(job.seed, job, true)}
          />
        ) : comparing ? (
          <Comparison
            draftId={draftId}
            def={def}
            hash={hash}
            setup={setup}
            onSeed={onSeed}
          />
        ) : (
          <>
            <BatchOptions
              value={options}
              subject={{ def, hash }}
              disabled={busy}
              onChange={(v) => {
                configure(v);
                setReport(null);
                failed("");
              }}
            />
            {failure && <p role="alert">{failure}</p>}
            {busy && <small>{task.paused ? "已暂停" : task.mode}</small>}
            <div className="mk-bench-row" style={{ flexWrap: "wrap" }}>
              {busy && (
                <button onClick={task.toggle}>
                  {task.paused ? "继续" : "暂停"}
                </button>
              )}
              {GAMES.map((n) => (
                <button
                  type="button"
                  key={n}
                  className="mk-red"
                  disabled={busy}
                  onClick={() => void start(n)}
                >
                  打 {n} 局
                </button>
              ))}
              {busy && (
                <button
                  type="button"
                  onClick={() => {
                    running.current++;
                    task.cancel();
                    failed("已停止，仅保留跑完的局");
                    setGoal(0);
                  }}
                >
                  停下
                </button>
              )}
            </div>
            {report && (
              <div aria-live="polite">
                <p>
                  <b>
                    {options.setup.through ? "达到测试长度或终局" : "打完"}{" "}
                    {report.finished}
                    {busy ? ` / ${goal}` : ` / ${report.games}`} 局
                  </b>
                  ，共 {report.steps} 步。
                  {!busy &&
                    !failure &&
                    (report.stuck.length || report.troubles.size
                      ? "有问题，见下面。"
                      : "没有卡住，也没有报错。")}
                </p>
                {[...report.troubles].map(([text, n]) => (
                  <p key={text} className="mk-bad">
                    {text} ×{n}
                  </p>
                ))}
                {report.stuck.map((text) => (
                  <p key={text} className="mk-bad">
                    {text}{" "}
                    <button
                      type="button"
                      className="mk-link"
                      onClick={() =>
                        onSeed(
                          Number(/种子 (\d+)/.exec(text)?.[1] ?? 1),
                          schedule({ def, hash }, options, report.games).find(
                            (v) =>
                              v.seed === Number(/种子 (\d+)/.exec(text)?.[1]),
                          ) ?? options.setup,
                        )
                      }
                    >
                      打开这一局
                    </button>
                  </p>
                ))}
                {uses.length > 0 ? (
                  <table>
                    <thead>
                      <tr>
                        <th>用到</th>
                        <th>次数</th>
                        <th>平均每次的变化</th>
                      </tr>
                    </thead>
                    <tbody>
                      {uses.map((u) => (
                        <tr key={u.label}>
                          <td>{u.label}</td>
                          <td>{u.count}</td>
                          <td>
                            {u.measured
                              ? [
                                  ...RESOURCES.map(
                                    (r) =>
                                      [RESOURCE_NAMES[r], u.sum[r]] as const,
                                  ),
                                  ["影响力", u.influence] as const,
                                ]
                                  .map(
                                    ([name, sum]) =>
                                      [name, sum / u.measured] as const,
                                  )
                                  .filter(([, v]) => Math.abs(v) >= 0.05)
                                  .map(
                                    ([name, v]) =>
                                      `${name} ${v > 0 ? "+" : ""}${Number(v.toFixed(1))}`,
                                  )
                                  .join("，") || "没有变化"
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  !busy &&
                  def.kind !== "scenario" && (
                    <p>这几局里没有用到这张卡，多打几局试试。</p>
                  )
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
export default Bench;
