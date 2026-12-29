// 人机线程。时钟要在人机代码之前换好，所以先引它。
import "./bot-clock.ts";
import "@pkg/apps/server/src/bot-worker.ts";
import { checkBots, usePacks } from "./check-bots.ts";
import { answerOn } from "./node-shims.ts";

// 「查人机」也在这种线程里算（page.ts 另开一个），不占对局用的那个。
const think = self.onmessage!;
self.onmessage = (event: MessageEvent) => {
  const { check, line } = event.data;
  if (line) {
    answerOn(line);
    line.onmessage = think;
    return;
  }
  if (!check) return think.call(self, event);
  try {
    usePacks(check.packs ?? []);
    const result = checkBots(check.id, check.room, check.rows, (share) =>
      self.postMessage({ share }),
    );
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: String((error as Error)?.message ?? error) });
  }
};
