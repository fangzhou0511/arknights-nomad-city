import { type Setup, type Report, playGame, newReport } from "./bench.ts";
import { trial, type Pair, type Subject, type Sample } from "./balance.ts";
export type Batch = {
  current: Subject;
  other?: Subject;
  scenario?: { maxSteps: number };
  jobs: Setup[];
};
export type Progress = {
  setup: Setup;
  index: number;
  report?: Report;
  pair?: Pair;
  sample?: Sample;
  error?: string;
  note?: string;
};
export type Control = { pause: boolean; stop: boolean };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export async function simulate(
  { current, other, jobs, scenario }: Batch,
  control: Control,
  emit: (p: Progress) => void,
) {
  const report = newReport();
  const one = async <T>(iterator: Generator<void, T>) => {
    let tick = performance.now();
    while (!control.stop) {
      if (control.pause) {
        await sleep(60);
        continue;
      }
      const result = iterator.next();
      if (result.done) return result.value;
      if (performance.now() - tick > 25) {
        await sleep(0);
        tick = performance.now();
      }
    }
    return undefined;
  };
  for (const [i, setup] of jobs.entries()) {
    if (control.stop) return;
    const index = i + 1;
    if (scenario && !other) {
      const sample = await one(trial(current, setup, scenario));
      if (!sample || control.stop) return;
      emit({ setup, index, sample });
    } else if (other) {
      const samples: Sample[] = [];
      for (const subject of [other, current]) {
        emit({ setup, index, note: samples.length ? "当前" : "对照" });
        const sample = await one(trial(subject, setup, scenario));
        if (!sample || control.stop) return;
        samples.push(sample);
      }
      emit({ setup, index, pair: { a: samples[0], b: samples[1] } });
    } else {
      await one(playGame(current.def, current.hash, setup, report));
      if (control.stop) return;
      emit({ setup, index, report: structuredClone(report) });
    }
    await sleep(0);
  }
}
