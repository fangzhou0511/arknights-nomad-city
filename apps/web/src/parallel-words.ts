import type { PlayerView } from "../../../packages/rules/src/types.ts";

type Phase = NonNullable<PlayerView["parallel"]>;
/** What everybody is doing at once, in the words each place needs. */
export function parallelWords(phase: Phase) {
  switch (phase.kind) {
    case "select-role":
      return {
        heading: "角色盖放",
        call: "同时盖放角色",
        prompt: "同时安排角色",
        done: "角色已盖放",
        busy: "选牌中…",
      };
    case "harvest":
      return {
        heading: "采集规划",
        call: "同时规划采集",
        prompt: "同时规划采集",
        done: "采集方案已确认",
        busy: "规划路线与路费…",
      };
    default:
      return {
        heading: phase.title ?? "同时选择",
        call: phase.title ?? "同时选择",
        prompt: "同时选择",
        done: "已经选好",
        busy: "选择中…",
      };
  }
}
