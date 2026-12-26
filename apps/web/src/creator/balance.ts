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
      if (v.direct?.[r]) sample.net[r] = (sample.net[r] ?? 0) + v.direct[r];
  }
}
export function* trial(
  { def, hash }: Subject,
  setup: Setup,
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
  };
  const probe: BenchProbe = {
    run(work, id, command) {
      if (id && command) sample.moves.push({ id, command });
      const rows: Entry[] = [];
      const g = observing(rows, work);
      measure(sample, rows, def.name);
      sample.score = g.finalScores.find((v) => v.playerId === ME)?.total ?? 0;
      return g;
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
      { ...setup, rich: false, round: 1 },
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
  return sample;
}
export type Pair = { a: Sample; b: Sample };
export function excluded({ a, b }: Pair) {
  if (a.seed !== b.seed) return "种子不一致";
  if (a.status !== "完成" || b.status !== "完成") return "未正常完成";
  if (a.players !== b.players || a.seat !== b.seat) return "人数或起始座位不同";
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
