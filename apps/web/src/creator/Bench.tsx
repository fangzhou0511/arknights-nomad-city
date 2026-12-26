import {
  ALL_SEATS,
  evenTeams,
} from "../../../../packages/rules/src/scenario.ts";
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
import { BLOCKS } from "../../../../packages/rules/src/mods/blocks.ts";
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
  playGame,
  settled,
  START,
  type Report,
  type SavedTest,
  type Setup,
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
/** A real table with only the tested card, set up for its first turn. */
export function Bench({
  def,
  hash,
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
  const [setup, setSetup] = useState<Setup>(before?.setup ?? START);
  const [attempt, setAttempt] = useState(0);
  const [stack, setStack] = useState<Step[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(!phone);
  const [asking, setAsking] = useState(false);
  const [reading, read] = useState(false);
  const [filter, show] = useState("全部");
  const [testing, setTesting] = useState(false);
  const [auto, setAuto] = useState(true);
  const [kept, setKept] = useState(false);
  const troubles = useRef(new Map<string, number>());
  const [found, setFound] = useState<[string, number][]>([]);
  const now = stack.at(-1);
  const start = useRef(0);
  function begin(next: Setup) {
    troubles.current.clear();
    try {
      const trace: Entry[] = [];
      const game = listening(
        () => observing(trace, () => createBench(def, hash, next)),
        troubles.current,
      );
      start.current = game.log.length;
      setStack([
        { trace, game, seat: game.players[game.active].id, trail: null },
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
      const seat = game.players[game.active].id;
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
    if (!from) return false;
    try {
      const trace = choiceTrace(
        from.game.decision?.options.find((v) => v.id === command.optionId),
      );
      const game = listening(
        () => observing(trace, () => applyCommand(from.game, id, command)),
        troubles.current,
      );
      const next = {
        trace,
        game,
        seat: from.seat,
        trail: { before: from.trail, id, command },
      };
      seatRef.current = next;
      setStack((all) => [...all.slice(-299), next]);
      setFound([...troubles.current]);
      setError("");
      setKept(false);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "这一步做不了");
      return false;
    }
  }
  const mine = !!now && getLegalActions(now.game, now.seat).length > 0;
  useEffect(() => {
    if (!auto || !now || mine || now.game.phase === "finished") return;
    const timer = setTimeout(() => {
      const id = legalSeat(now.game);
      const command = id && botMove(now.game, id);
      if (command) act(id, command);
    }, 350);
    return () => clearTimeout(timer);
  }, [auto, now, mine]);
  function step() {
    const at = seatRef.current;
    const id = at && legalSeat(at.game);
    const command = id && botMove(at.game, id);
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
          <button className="secondary-button" onClick={onExit}>
            回创作台
          </button>
        </main>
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
            {stack
              .slice(-50)
              .reverse()
              .map((s, i) => {
                const rows =
                  s.trace?.filter(
                    (v) =>
                      filter === "全部" ||
                      (filter === "本卡"
                        ? v.card === def.name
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
                            disabled={v.card !== def.name}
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
                      ? v.card === def.name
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
          onSeed={(seed) => {
            setTesting(false);
            begin({ ...setup, seed, round: 1, rich: false });
          }}
        />
      )}
    </>
  );
}
function SetupWindow({
  def,
  setup,
  onDone,
  onClose,
}: {
  def: ModuleDef;
  setup: Setup;
  onDone: (s: Setup) => void;
  onClose: () => void;
}) {
  const [next, setNext] = useState(setup);
  const [seed, setSeed] = useState(String(setup.seed));
  const roles = def.roles ?? [];
  const { maps, teams } = def.scenario ?? {};
  const seats = (
    maps
      ? ALL_SEATS.filter((n) => maps.some((m) => m.seats.includes(n)))
      : ALL_SEATS.slice(0, 3)
  ).filter((n) => evenTeams(n, teams?.count));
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
          [1, 2, 3, 4, 5, 6, 7, 8],
          (v) => pick("round", v),
          "",
        )}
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
        <button
          type="button"
          className="mk-red"
          onClick={() =>
            onDone({ ...next, seed: Math.min(1e9, Number(seed) || 1) })
          }
        >
          按这个局面开始
        </button>
      </div>
    </Modal>
  );
}
const GAMES = [5, 20, 50] as const;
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
  onSeed: (seed: number) => void;
  onClose: () => void;
}) {
  const [report, setReport] = useState<Report | null>(null);
  const [comparing, compare] = useState(false);
  const [goal, setGoal] = useState(0);
  const running = useRef(0);
  useEffect(() => () => void running.current++, []);
  async function start(count: number) {
    const turn = ++running.current;
    const all = newReport();
    setGoal(count);
    setReport({ ...all });
    for (let i = 0; i < count; i++) {
      let shown = performance.now();
      for (const _ of playGame(
        def,
        hash,
        { ...setup, seed: setup.seed + i, rich: false },
        all,
      )) {
        // Lets the page breathe between slices of the game.
        if (performance.now() - shown > 40) {
          await new Promise((done) => setTimeout(done));
          shown = performance.now();
          if (running.current !== turn) return;
        }
      }
      if (running.current !== turn) return;
      setReport({ ...all });
    }
    setGoal(0);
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
          打完整局，偶尔随机选一次，用来找出卡住、报错和收益离谱的地方。
        </p>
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
        {comparing ? (
          <Comparison
            draftId={draftId}
            def={def}
            hash={hash}
            setup={setup}
            onSeed={onSeed}
          />
        ) : (
          <>
            <div className="mk-bench-row">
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
                    打完 {report.finished}
                    {busy ? ` / ${goal}` : ` / ${report.games}`} 局
                  </b>
                  ，共 {report.steps} 步。
                  {!busy &&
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
                        onSeed(Number(/种子 (\d+)/.exec(text)?.[1] ?? 1))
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
