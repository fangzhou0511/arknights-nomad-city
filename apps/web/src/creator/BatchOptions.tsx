import { useRef, useState, useEffect } from "react";
import {
  BOT_DIFFICULTIES,
  DIFFICULTY_INFO,
} from "../../../../packages/rules/src/bot-personas.ts";
import {
  loadedPack,
  packsOf,
} from "../../../../packages/rules/src/mods/register.ts";
import { seatsOf } from "../../../../packages/rules/src/scenario.ts";
import { simulate, type Batch, type Progress } from "./batch.ts";
import { trialIds, type Setup } from "./bench.ts";
import type { Subject } from "./balance.ts";

type Selection = { setup: Setup; allPlayers: boolean; cycleSeat: boolean };
export function defaultSelection(setup: Setup): Selection {
  return {
    setup: {
      ...setup,
      phase: undefined,
      layout: undefined,
      rich: false,
      round: 1,
    },
    allPlayers: false,
    cycleSeat: false,
  };
}
const allowed = ({ def, hash }: Subject, s: Setup) =>
  seatsOf(trialIds(def, hash, s.scope));
export function schedule(subject: Subject, options: Selection, count: number) {
  const { setup, allPlayers, cycleSeat } = options;
  const allowedCounts = allowed(subject, options.setup);
  const counts = allPlayers
    ? allowedCounts
    : [
        allowedCounts.includes(setup.players)
          ? setup.players
          : allowedCounts[0],
      ];
  return Array.from({ length: count }, (_, i) => {
    const players = counts[i % counts.length];
    const trialSeat = cycleSeat
      ? Math.floor(i / counts.length) % players
      : setup.trialSeat;
    return { ...setup, players, seed: setup.seed + i, trialSeat };
  });
}
export function BatchOptions({
  value,
  subject,
  disabled,
  onChange,
}: {
  value: Selection;
  subject: Subject;
  disabled: boolean;
  onChange: (value: Selection) => void;
}) {
  const counts = allowed(subject, value.setup);
  const { setup } = value;
  const players = counts.includes(setup.players) ? setup.players : counts[0];
  const merge = (patch: Partial<Setup>) =>
    onChange({ ...value, setup: { ...setup, ...patch } });
  return (
    <details style={{ marginBottom: 10 }}>
      <summary style={{ cursor: "pointer" }}>
        试玩设置 · {value.allPlayers ? "轮换人数" : players + " 人"} ·{" "}
        {setup.difficulty ? DIFFICULTY_INFO[setup.difficulty].name : "探索"} ·{" "}
        {setup.through ? "前 " + setup.through + " 回合" : "整局"}
      </summary>
      <fieldset
        disabled={disabled}
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 10,
          padding: 10,
          minWidth: 0,
          border: 0,
        }}
      >
        <label>
          人机难度{" "}
          <select
            value={setup.difficulty ?? ""}
            onChange={(e) =>
              merge({
                difficulty: (e.target.value ||
                  undefined) as Setup["difficulty"],
              })
            }
          >
            <option value="">探索（含随机行动）</option>
            {BOT_DIFFICULTIES.map((v) => (
              <option key={v} value={v}>
                {DIFFICULTY_INFO[v].name}
              </option>
            ))}
          </select>
        </label>
        <label>
          人数{" "}
          <select
            value={value.allPlayers ? "" : players}
            onChange={(e) =>
              onChange({
                ...value,
                allPlayers: !e.target.value,
                setup: {
                  ...setup,
                  players: (Number(e.target.value) ||
                    players) as Setup["players"],
                  trialSeat: undefined,
                },
              })
            }
          >
            {counts.map((n) => (
              <option key={n} value={n}>
                {n} 人
              </option>
            ))}
            {counts.length > 1 && <option value="">按局轮换人数</option>}
          </select>
        </label>
        <label>
          发牌座位{" "}
          <select
            value={value.cycleSeat ? "cycle" : (setup.trialSeat ?? "")}
            onChange={(e) =>
              onChange({
                ...value,
                cycleSeat: e.target.value === "cycle",
                setup: {
                  ...setup,
                  trialSeat: /^\d+$/.test(e.target.value)
                    ? Number(e.target.value)
                    : undefined,
                },
              })
            }
          >
            <option value="">默认安排</option>
            <option value="cycle">按局轮换座位</option>
            {Array.from(
              { length: value.allPlayers ? Math.min(...counts) : players },
              (_, i) => (
                <option value={i} key={i}>
                  固定第 {i + 1} 座
                </option>
              ),
            )}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={!!setup.strategy}
            onChange={(e) => merge({ strategy: e.target.checked })}
          />
          使用本卡的自定义人机策略
        </label>
        <label>
          测试长度{" "}
          <select
            value={setup.through ?? 0}
            onChange={(e) =>
              merge({ through: Number(e.target.value) || undefined })
            }
          >
            <option value={0}>到终局</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option value={i + 1} key={i}>
                前 {i + 1} 回合
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      <small>
        按局轮换时，每组只取一个人数和座位。发牌设置作用于测试卡，公共牌仍由整桌共用。指定难度使用均衡型人机和座位视图，不开限时推演。短局在进入下一回合时停止。
      </small>
    </details>
  );
}

type Job = { toggle: (v: boolean) => void; cancel: () => void };
export function useBatch() {
  const ref = useRef<Job | null>(null);
  const [paused, set] = useState(false);
  const [mode, show] = useState("");
  useEffect(() => () => ref.current?.cancel(), []);
  function cancel() {
    ref.current?.cancel();
    set(false);
  }
  function toggle() {
    const next = !paused;
    ref.current?.toggle(next);
    set(next);
  }
  function run(batch: Batch, onProgress: (p: Progress) => void) {
    cancel();
    return new Promise<void>((resolve, reject) => {
      const control = { pause: false, stop: false };
      let worker: Worker | undefined;
      let started = false;
      const close = () => {
        control.stop = true;
        worker?.terminate();
        if (ref.current === job) ref.current = null;
      };
      const fail = (error: unknown) => {
        if (!control.stop) {
          close();
          reject(error);
        }
      };
      const job: Job = {
        toggle(pause) {
          control.pause = pause;
          worker?.postMessage({ pause });
        },
        cancel() {
          close();
          resolve();
        },
      };
      ref.current = job;
      function emit(p: Progress) {
        if (control.stop) return;
        if (p.error) return fail(Error(p.error));
        started = true;
        onProgress(p);
        if (!p.note && p.index === batch.jobs.length) {
          close();
          resolve();
        }
      }
      function fallback() {
        if (control.stop) return;
        worker?.terminate();
        worker = undefined;
        show("当前环境无法启用后台线程，已改用分段计算");
        void simulate(batch, control, emit).catch(fail);
      }
      try {
        worker = new Worker(new URL("./batch.worker.ts", import.meta.url), {
          type: "module",
        });
        worker.onmessage = (e) => emit(e.data);
        worker.onerror = (e) => {
          e.preventDefault();
          if (!started) fallback();
          else fail(Error("后台任务中断，已完成的组仍可导出"));
        };
        const hashes = new Set([
          ...packsOf(batch.jobs[0]?.scope?.outside ?? []),
          batch.current.hash,
          batch.other?.hash ?? batch.current.hash,
        ]);
        const packs = [...hashes].map((hash) => loadedPack(hash));
        if (packs.some((p) => !p)) return fallback();
        show("后台线程计算中，关闭窗口会结束任务");
        worker.postMessage({ batch, packs });
      } catch {
        fallback();
      }
    });
  }
  return { run, cancel, paused, toggle, mode };
}
