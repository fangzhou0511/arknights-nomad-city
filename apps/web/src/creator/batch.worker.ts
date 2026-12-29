import { registerPack } from "../../../../packages/rules/src/mods/register.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { syncPackCards } from "../../../../packages/shared/fan-cards.ts";
import { simulate, type Batch, type Progress } from "./batch.ts";
const control = { pause: false, stop: false };
const emit = (msg: Progress) => self.postMessage(msg);
self.onmessage = async ({
  data,
}: {
  data: { batch: Batch; packs: CardPack[] } | { pause: boolean };
}) => {
  if ("pause" in data) {
    control.pause = data.pause;
    return;
  }
  const { batch, packs } = data;
  try {
    for (const pack of packs) registerPack(pack);
    syncPackCards();
    await simulate(batch, control, emit);
  } catch (e) {
    emit({ setup: batch.jobs[0], index: 0, error: String(e) });
  }
};
