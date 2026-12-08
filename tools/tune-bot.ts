// Self-play tuning of the bot heuristic weights (packages/rules/src/bot-weights.ts).
//
// A (1+λ) evolution strategy: each generation mutates a few weights of the
// current champion, plays every candidate in one seat against bots using the
// starting weights on a shared batch of fresh seeds, then re-tests the best
// mutant against the champion on a second, independent, larger batch. Only a
// mutant that is clearly better on that batch replaces the champion. Lower score
// is better: 0 means first place every game, 0.5 matches the opponents.
//
//   node tools/tune-bot.ts --generations 20 --workers 18
//   node tools/tune-bot.ts --validate .data/tuning/<run>/champion.json --games 40
//   node tools/tune-bot.ts --persona aggressive --generations 12
//
// With --persona the candidate seat plays that persona (hard, no lookahead)
// against standard bots. A mutant is also refused if it weakens the
// persona's signature, such as deployment for the aggressive persona, by
// more than a tenth, so tuning cannot buy strength by erasing the style.
//
// Results go to .data/tuning/ (ignored by Git). Nothing here runs in CI.
import { fork } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_WEIGHTS,
  PERSONA_WEIGHTS,
  type BotWeights,
  type WeightKey,
} from "../packages/rules/src/bot-weights.ts";

type Mode = "base" | "exp" | "ori";
type Task = {
  weights: BotWeights;
  baseline: BotWeights;
  mode: Mode;
  players: number;
  seed: number;
  seat: number;
  persona?: string;
};
type Result = { rank: number | null; style: number };
/** Main actions that mark each persona's style. */
const SIGNATURE: Record<string, string[]> = {
  aggressive: ["deploy", "shift"],
  builder: ["build"],
  conservative: ["explore", "city"],
};
const MODES: Record<Mode, object> = {
  base: {},
  exp: { expansion: true },
  ori: { expansion: true, oripathy: true, expert: true },
};

function flag(name: string, fallback: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

/** A pool of long-lived game workers; resolves each game's normalised rank. */
function pool(size: number) {
  const script = fileURLToPath(import.meta.url);
  const pending = new Map<number, (result: Result) => void>();
  const queue: (Task & { id: number })[] = [];
  const idle: ReturnType<typeof fork>[] = [];
  let next = 0;
  const pump = () => {
    while (idle.length && queue.length) idle.pop()!.send(queue.shift()!);
  };
  const workers = Array.from({ length: size }, () => {
    const child = fork(script, ["--worker"], {
      execArgv: ["--disable-warning=ExperimentalWarning"],
    });
    child.on("message", (m: Result & { id: number }) => {
      pending.get(m.id)!(m);
      pending.delete(m.id);
      idle.push(child);
      pump();
    });
    idle.push(child);
    return child;
  });
  return {
    play(task: Task) {
      return new Promise<Result>((resolve) => {
        const id = next++;
        pending.set(id, resolve);
        queue.push({ ...task, id });
        pump();
      });
    },
    close() {
      for (const w of workers) w.kill();
    },
  };
}

/** Mean normalised rank over a batch: every mode, 2–4 players, rotating seats. */
async function evaluate(
  run: ReturnType<typeof pool>,
  weights: BotWeights,
  baseline: BotWeights,
  seeds: number[],
  persona?: string,
) {
  const games: Promise<Result>[] = [];
  for (const mode of Object.keys(MODES) as Mode[])
    for (const players of [2, 3, 4])
      seeds.forEach((seed, i) =>
        games.push(
          run.play({
            weights,
            baseline,
            mode,
            players,
            seed: seed * 7 + players,
            seat: i % players,
            persona,
          }),
        ),
      );
  const results = (await Promise.all(games)).filter((r) => r.rank !== null);
  return {
    score: results.reduce((a, r) => a + r.rank!, 0) / results.length,
    style: results.reduce((a, r) => a + r.style, 0) / results.length,
    games: results.length,
    failed: games.length - results.length,
  };
}

/** Thresholds stay whole numbers; other weights move by a few percent to a quarter. */
const INTEGER_KEYS = new Set<WeightKey>([
  "main_explore_until",
  "main_deploy_markers",
  "main_city_ore",
]);
function gaussian(random: () => number) {
  const u = 1 - random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}
function mutate(
  weights: BotWeights,
  random: () => number,
  count: number,
): { weights: BotWeights; changed: WeightKey[] } {
  const keys = Object.keys(weights) as WeightKey[];
  const next = { ...weights };
  const changed: WeightKey[] = [];
  while (changed.length < count) {
    const key = keys[Math.floor(random() * keys.length)];
    if (changed.includes(key)) continue;
    const old = next[key];
    if (INTEGER_KEYS.has(key))
      next[key] = Math.max(0, old + (random() < 0.5 ? -1 : 1));
    else {
      const step = Math.max(Math.abs(old) * 0.25, 0.5) * gaussian(random);
      next[key] = Math.round((old + step) * 100) / 100;
    }
    changed.push(key);
  }
  return { weights: next, changed };
}

function seeded(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

async function main() {
  const workers = Number(flag("workers", String(availableParallelism() - 2)));
  const run = pool(workers);
  const baseline = { ...DEFAULT_WEIGHTS };
  const persona = flag("persona", "") || undefined;
  const start = { ...baseline, ...(persona ? PERSONA_WEIGHTS[persona] : {}) };
  const validate = flag("validate", "");
  if (validate) {
    // Older runs may predate newer weights; those keep their defaults.
    const weights = {
      ...baseline,
      ...JSON.parse(readFileSync(validate, "utf8")).weights,
    };
    const games = Number(flag("games", "40"));
    const seeds = Array.from({ length: games }, (_, i) => 900000 + i);
    const result = await evaluate(run, weights, baseline, seeds, persona);
    const before = persona
      ? await evaluate(run, start, baseline, seeds, persona)
      : null;
    console.log(
      `held-out${persona ? ` (${persona})` : ""}: score ${result.score.toFixed(3)}, signature ${result.style.toFixed(3)} over ${result.games} games (failed ${result.failed})${before ? `; before tuning ${before.score.toFixed(3)}, signature ${before.style.toFixed(3)}` : "; 0.5 equals the starting weights"}`,
    );
    run.close();
    return;
  }
  const generations = Number(flag("generations", "20"));
  const lambda = Number(flag("lambda", "6"));
  const batch = Number(flag("games", "6"));
  const random = seeded(Number(flag("seed", "20261206")));
  const dir = `.data/tuning/${persona ? `${persona}-` : ""}${new Date().toISOString().replace(/[:.]/g, "-")}`;
  mkdirSync(dir, { recursive: true });
  let champion = { ...start };
  let signature: number | null = null;
  let seedCursor = 1000;
  const fresh = (n: number) =>
    Array.from({ length: n }, () => (seedCursor += 1));
  const history: object[] = [];
  for (let g = 1; g <= generations; g++) {
    const a = fresh(batch);
    const mutants = Array.from({ length: lambda }, () =>
      mutate(champion, random, 1 + Math.floor(random() * 3)),
    );
    const [championA, ...scoresA] = await Promise.all([
      evaluate(run, champion, baseline, a, persona),
      ...mutants.map((m) => evaluate(run, m.weights, baseline, a, persona)),
    ]);
    signature ??= championA.style;
    const best = scoresA
      .map((s, i) => ({ ...s, mutant: mutants[i] }))
      .sort((x, y) => x.score - y.score)[0];
    let accepted = false;
    let confirm = null;
    if (best.score < championA.score) {
      const b = fresh(batch * 3);
      const [championB, mutantB] = await Promise.all([
        evaluate(run, champion, baseline, b, persona),
        evaluate(run, best.mutant.weights, baseline, b, persona),
      ]);
      // Decide on the second batch alone: the first one picked the mutant,
      // so its score there is biased in the mutant's favour.
      confirm = {
        champion: championB.score,
        mutant: mutantB.score,
        style: mutantB.style,
      };
      const keepsStyle =
        !persona || !SIGNATURE[persona] || mutantB.style >= signature * 0.9;
      if (confirm.mutant < confirm.champion - 0.015 && keepsStyle) {
        champion = best.mutant.weights;
        accepted = true;
      }
    }
    const line = {
      generation: g,
      champion: championA.score,
      best: best.score,
      changed: Object.fromEntries(
        best.mutant.changed.map((k) => [k, best.mutant.weights[k]]),
      ),
      confirm,
      accepted,
    };
    history.push(line);
    console.log(JSON.stringify(line));
    writeFileSync(
      `${dir}/champion.json`,
      JSON.stringify(
        {
          generation: g,
          persona,
          weights: champion,
          // Only what differs from the shared defaults, ready for PERSONA_WEIGHTS.
          overrides: Object.fromEntries(
            Object.entries(champion).filter(
              ([k, v]) => v !== baseline[k as WeightKey],
            ),
          ),
          history,
        },
        null,
        2,
      ),
    );
  }
  console.log(`champion saved to ${dir}/champion.json`);
  run.close();
}

async function worker() {
  const { applyCommand, createGame, projectView } =
    await import("../packages/rules/src/engine.ts");
  const { chooseBotAction, planBotTurn } =
    await import("../packages/rules/src/bot.ts");
  process.on("message", (task: Task & { id: number }) => {
    const ids = Array.from({ length: task.players }, (_, i) => `p${i}`);
    let game = createGame(
      ids.map((id) => ({ id, name: id })),
      { ...MODES[task.mode], seed: task.seed },
    );
    const me = `p${task.seat}`;
    let steps = 0;
    let memory: Parameters<typeof planBotTurn>[2];
    let mains = 0;
    let marked = 0;
    while (game.phase !== "finished") {
      if (++steps > 20000) {
        process.send!({ id: task.id, rank: null, style: 0 });
        return;
      }
      const view = ids
        .map((id) => projectView(game, id))
        .find((v) => v.actions.length)!;
      let action;
      if (view.me === me && task.persona) {
        const plan = planBotTurn(
          view,
          { persona: task.persona as "balanced", difficulty: "hard" },
          memory,
          `tune-${task.seed}`,
          undefined,
          task.weights,
        );
        memory = plan.memory;
        action = plan.action;
      } else
        action = chooseBotAction(view, {
          persona: "balanced",
          insight: true,
          weights: view.me === me ? task.weights : task.baseline,
        });
      if (view.me === me && action!.command.type === "main") {
        mains++;
        if (SIGNATURE[task.persona ?? ""]?.includes(action!.command.action!))
          marked++;
      }
      game = applyCommand(game, view.me, action!.command);
    }
    const totals = game.finalScores.map((s) => ({
      id: s.playerId,
      total: s.total,
    }));
    const mine = totals.find((s) => s.id === me)!.total;
    const better = totals.filter((s) => s.total > mine).length;
    const ties = totals.filter((s) => s.total === mine).length - 1;
    process.send!({
      id: task.id,
      rank: (better + ties / 2) / (task.players - 1),
      style: mains ? marked / mains : 0,
    });
  });
}

if (process.argv.includes("--worker")) await worker();
else await main();
