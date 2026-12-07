import type {
  LegalAction,
  PlayerView,
} from "../../../packages/rules/src/types.ts";

type Seat = PlayerView["players"][number];

/** What each 感染者 entrepreneur's own counter stands for. */
export const ENTREPRENEUR_MARKER_NAMES: Record<string, string> = {
  thiago: "声望",
  agnes: "指令",
  pioneer: "收集标记",
};
/** Paul's gang influence: four markers, placed ones sit on the map. */
export const GANG_MARKERS = 4;

/** What a counter is for, in a sentence, as the engine applies it. */
export const MARKER_NOTES: Record<string, string> = {
  thiago:
    "蒂亚戈的声望：基金投资时可选择获得；支付 2 声望可再发动一颗点数不同的骰子，收尾时可支付声望换 1 分，第 7 回合抉择也要支付声望。每点声望占用你一个玩家标记。",
  agnes:
    "艾格尼丝的指令：获得时从你的玩家标记中取出放在企业家牌上，没有可用标记就无法获得；支付 2 指令可把一项战术行动当作快速行动执行。",
  pioneer:
    "拓荒企业家的收集标记：开局 2 个；你的玩家标记被移出地图时可改为保存在这里。收尾时支付 3 个，获得 1 至纯源石或放置一个影响力。",
  paul: "保罗专属的 4 个帮派影响力：不占用你的玩家标记，在地图上和影响力一样计入区域；抉择牌会给它们额外效果。",
};
/** Why a dilemma card holds a marker. */
export const DILEMMA_MARKER_NOTE =
  "带使用标记的抉择每回合可发动一次，发动所需的标记占用你一个玩家标记；持续效果的抉择一直生效，无需发动。";

/**
 * The special markers a seat holds, as short counts for the table: the
 * entrepreneur's own counter, and the gang influence still in Paul's hand.
 */
export function specialMarkers(
  p: Seat,
): { label: string; value: string; note: string }[] {
  const e = p.oripathy;
  if (!e?.entrepreneur) return [];
  const out: { label: string; value: string; note: string }[] = [];
  const name = ENTREPRENEUR_MARKER_NAMES[e.entrepreneur];
  if (name)
    out.push({
      label: name,
      value: String(e.markers),
      note: MARKER_NOTES[e.entrepreneur],
    });
  if (e.entrepreneur === "paul")
    out.push({
      label: "帮派影响力",
      value: `剩 ${GANG_MARKERS - e.gangSlots.length}/${GANG_MARKERS}`,
      note: MARKER_NOTES.paul,
    });
  return out;
}

export type DilemmaState = "ready" | "used" | "passive";
export const DILEMMA_STATE_TEXT: Record<DilemmaState, string> = {
  ready: "本回合可使用",
  used: "本回合已使用",
  passive: "持续效果",
};
export function dilemmaState(d: {
  marker: boolean;
  used: boolean;
}): DilemmaState {
  return !d.marker ? "passive" : d.used ? "used" : "ready";
}
/** The legal actions, right now, that use the dilemma card of a round. */
export function dilemmaActions(actions: LegalAction[], round: number) {
  return actions.filter((a) => {
    const [kind, use, at] = a.id.split(":");
    return (
      kind === "expert" &&
      (use === "dilemma" || use === "tactical") &&
      Number(at) === round
    );
  });
}
