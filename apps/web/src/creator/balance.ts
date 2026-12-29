import { moduleId } from "../../../../packages/rules/src/mods/register.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type {
  GameState,
  Resource,
} from "../../../../packages/rules/src/types.ts";
import { RESOURCES } from "../../../../packages/rules/src/data.ts";
import {
  observing,
  type Entry,
} from "../../../../packages/rules/src/mods/trace.ts";
import {
  gameId,
  ME,
  newReport,
  playGame,
  type Setup,
  type BenchProbe,
  type SavedTest,
} from "./bench.ts";

export type Subject = { def: ModuleDef; hash: string };
export type Sample = {
  seed: number;
  hash: string;
  players: number;
  seat: string;
  status: "完成" | "卡住" | "报错";
  reason: string;
  score: number;
  triggers: number;
  available: boolean;
  net: Partial<Record<Resource, number>>;
  moves: SavedTest["moves"];
  clipped: boolean;
  partial?: boolean;
  target?: number;
  targetScore?: number;
  rounds?: number;
  win?: boolean;
  completed?: number;
  quests?: number;
  steps?: number;
  cause?: "规则错误" | "人机无法决策" | "预算用尽";
  received?: Partial<Record<Resource, number>>;
  spent?: Partial<Record<Resource, number>>;
  uses: Record<string, number>;
};
export function measure(sample: Sample, rows: Entry[], name: string) {
  if (rows.length >= 200) sample.clipped = true;
  for (const v of rows) {
    if (v.card !== name || v.failed) continue;
    if (
      !v.skipped &&
      (!v.threshold || v.hit) &&
      /\.0$/.test(v.path) &&
      !v.path.startsWith("parts.") &&
      !/(\.then|\.else|\.body|\.options\.\d+|\.none)\./.test(v.path)
    ) {
      sample.triggers++;
      const key = v.path.slice(0, -2);
      sample.uses[key] = (sample.uses[key] ?? 0) + 1;
    }
    for (const r of RESOURCES)
      if (v.direct?.[r]) {
        const n = v.direct[r];
        sample.net[r] = (sample.net[r] ?? 0) + n;
        const wallet: Partial<Record<Resource, number>> =
          n > 0 ? (sample.received ??= {}) : (sample.spent ??= {});
        wallet[r] = (wallet[r] ?? 0) + Math.abs(n);
      }
  }
}
export function* trial(
  { def, hash }: Subject,
  setup: Setup,
  scenario?: { maxSteps: number },
): Generator<void, Sample> {
  const report = newReport();
  const sample: Sample = {
    hash,
    seed: setup.seed,
    players: 0,
    seat: "",
    score: 0,
    status: "卡住",
    reason: "",
    available: false,
    triggers: 0,
    net: {},
    moves: [],
    clipped: false,
    uses: {},
    target: setup.trialSeat,
  };
  const source = moduleId(hash, def.id);
  const publicTasks = (def.scenario?.quests ?? []).filter((q) => !q.hidden);
  const probe: BenchProbe = {
    scenario,
    run(work, id, command) {
      if (!scenario && id && command) sample.moves.push({ id, command });
      const rows: Entry[] = [];
      const g = observing(rows, work);
      if (rows.length >= 200) sample.clipped = true;
      measure(
        sample,
        rows.filter((r) => !r.module || r.module === source),
        def.name,
      );
      if (scenario) {
        const seat = g.players[setup.trialSeat ?? 0];
        sample.rounds = Math.max(
          0,
          Math.min(g.round, setup.through ?? g.round) - setup.round + 1,
        );
        if (g.phase === "finished") sample.win = g.winners.includes(seat.id);
        sample.quests = publicTasks.length;
        sample.completed = publicTasks.filter((q) => {
          const owner = q.scope === "table" ? g.players[0] : seat;
          return owner.fanState?.[source]?.[".quest." + q.id] === "已完成";
        }).length;
        for (const r of rows) {
          if (
            r.module !== source ||
            r.skipped ||
            r.failed ||
            !/^parts\..+\.0$/.test(r.path) ||
            r.path.split(".").length !== 3
          )
            continue;
          const name = r.path.slice(0, -2);
          sample.triggers++;
          sample.uses[name] = (sample.uses[name] ?? 0) + 1;
        }
      }
      if (setup.trialSeat !== undefined)
        sample.targetScore = g.finalScores.find(
          (v) => v.playerId === g.players[setup.trialSeat!].id,
        )?.total;
      sample.score = g.finalScores.find((v) => v.playerId === ME)?.total ?? 0;
      return g;
    },
    stopped() {
      sample.partial = true;
    },
    dealt(g: GameState) {
      sample.players = g.players.length;
      sample.seat ||= g.players[g.active].id;
      const ids = def.roles?.map((r) => gameId(hash, r.id)) ?? [];
      sample.available ||=
        def.kind !== "role" ||
        g.players.some((p) =>
          ids.some(
            (v) =>
              p.selected === v ||
              p.hand.includes(v) ||
              p.persistent.some((x) => x.roleId === v),
          ),
        );
    },
  };
  try {
    yield* playGame(
      def,
      hash,
      scenario ? setup : { ...setup, rich: false, round: 1 },
      report,
      probe,
    );
    sample.reason = [...report.stuck, ...report.troubles.keys()].join("，");
    sample.status =
      report.troubles.size ||
      (!report.finished && !/没有人能行动|还没有结束/.test(sample.reason))
        ? "报错"
        : report.finished
          ? "完成"
          : "卡住";
  } catch (e) {
    sample.status = "报错";
    sample.reason = String(e);
  }
  sample.steps = report.steps;
  if (sample.status !== "完成") {
    sample.cause = /步预算|还没有结束/.test(sample.reason)
      ? "预算用尽"
      : /没有人能行动|无法决策/.test(sample.reason)
        ? "人机无法决策"
        : "规则错误";
    sample.status = sample.cause === "规则错误" ? "报错" : "卡住";
  }
  return sample;
}
export type Pair = { a: Sample; b: Sample };
export function excluded({ a, b }: Pair) {
  if (a.seed !== b.seed) return "种子不一致";
  if (a.status !== "完成" || b.status !== "完成") return "未正常完成";
  if (a.players !== b.players || a.seat !== b.seat) return "人数或起始座位不同";
  if (a.target !== b.target) return "发牌座位不同";
  if (a.partial !== b.partial) return "一版提前结束";
  if (a.clipped || b.clipped) return "记录超限";
  if (!a.available || !b.available) return "未拿到测试角色";
  return "";
}
export function stats(values: number[]) {
  if (!values.length) return;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return {
    mean,
    low: Math.min(...values),
    high: Math.max(...values),
    sd: Math.sqrt(
      values.reduce((n, x) => n + (x - mean) ** 2, 0) / values.length,
    ),
  };
}
export function divergence({ a, b }: Pair) {
  const key = (v: Sample, i: number) =>
    JSON.stringify(v.moves[i] ?? null).replaceAll(v.hash, "@");
  for (let i = 0; i < Math.max(a.moves.length, b.moves.length); i++)
    if (key(a, i) !== key(b, i)) return i + 1;
  return 0;
}

export function anomaly(pair: Pair, valid: Pair[], step = divergence(pair)) {
  const why = excluded(pair);
  if (why) return why;
  if (
    pair.a.hash === pair.b.hash &&
    (step ||
      pair.a.score !== pair.b.score ||
      pair.a.triggers !== pair.b.triggers)
  )
    return "同版出现分歧";
  if (!pair.b.triggers && pair.a.triggers) return "当前版未触发";
  const peers = valid.filter(
    (p) =>
      p.a.players === pair.a.players &&
      p.a.target === pair.a.target &&
      p.b.partial === pair.b.partial,
  );
  if (peers.length < 5) return "";
  const metrics = [
    (p: Pair) => p.b.triggers - p.a.triggers,
    ...RESOURCES.map((r) => (p: Pair) => (p.b.net[r] ?? 0) - (p.a.net[r] ?? 0)),
  ];
  if (!pair.b.partial) metrics.push((p) => p.b.score - p.a.score);
  for (const get of metrics) {
    const d = stats(peers.map(get))!;
    if (d.sd && Math.abs(get(pair) - d.mean) > 2 * d.sd)
      return "差值偏离同组均值";
  }
  return "";
}

// Session only, no raw commands, handles or other cards in an AI request.
const latest = new Map<string, string>();
const summaryKey = (draft: string, card: string) =>
  JSON.stringify([draft, card]);
export const lastBalance = (draftId: string, cardId: string) =>
  latest.get(summaryKey(draftId, cardId));
export function rememberBalance(
  draftId: string,
  def: ModuleDef,
  pairs: Pair[],
) {
  const valid = pairs.filter((p) => !excluded(p));
  const summary = (side: "a" | "b") => {
    const list = valid.map((p) => p[side]);
    if (!list.length) return "无有效样本";
    const avg = (values: number[]) => Number(stats(values)!.mean.toFixed(2));
    const net = RESOURCES.map(
      (r) => r + " " + avg(list.map((v) => v.net[r] ?? 0)),
    ).join("，");
    const scores = list.filter((v) => !v.partial).map((v) => v.score);
    return (
      "平均触发 " +
      avg(list.map((v) => v.triggers)) +
      " 次，未触发 " +
      list.filter((v) => !v.triggers).length +
      " 局，整桌直接净变化 " +
      net +
      (scores.length
        ? "，首座终局分均值 " + avg(scores) + "（" + scores.length + " 局）"
        : "")
    );
  };
  const key = summaryKey(draftId, def.id);
  latest.delete(key);
  latest.set(
    key,
    [
      def.name +
        " · " +
        new Date().toLocaleString() +
        " · 有效 " +
        valid.length +
        "/" +
        pairs.length +
        " 组",
      "对照 " + pairs[0].a.hash + " · " + summary("a"),
      "当前 " + pairs[0].b.hash + " · " + summary("b"),
      "仅作排查，可能来自不同座位与人数，不能用来推断胜率。",
    ].join("\n"),
  );
  if (latest.size > 32) latest.delete([...latest.keys()][0]);
}
