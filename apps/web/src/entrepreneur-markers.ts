import {
  FAN_EXPERTS,
  fanExpert,
  fanModule,
  fanNotes,
} from "../../../packages/rules/src/fan/index.ts";
import {
  ENTERPRISE_NAMES,
  FACILITY_BY_ID,
  PATTERN_BY_ID,
  RESOURCE_NAMES,
  ROLE_BY_ID,
} from "../../../packages/rules/src/data.ts";
import {
  piecesLeft,
  pieceKind,
  piecesOf,
} from "../../../packages/rules/src/fan/pieces.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../packages/rules/src/types.ts";

type Seat = PlayerView["players"][number];

/** What each 感染者 entrepreneur's own counter stands for. */
const ENTREPRENEUR_MARKER_NAMES: Record<string, string> = {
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
  martin:
    "马丁的私人图纸：开局红、蓝、黄色城市设施各 3 张，普通建设不能直接使用。第 1、5 回合的抉择可与同色供应设施互换、叠放，第 5 回合选 B 面可支付 2 金券从中建设。这些都是公开信息。",
};
/** The entrepreneur whose private blueprints a seat has. */
export const blueprintOwner = (p: Seat) =>
  p.oripathy?.entrepreneur === "martin"
    ? "马丁·费舍尔"
    : (fanExpert(p.oripathy?.entrepreneur ?? null)?.name ?? "企业家");
/** Whether a seat's entrepreneur goes by private blueprints at all. */
export const hasBlueprints = (p: Seat) =>
  p.oripathy?.entrepreneur === "martin" ||
  !!p.oripathy?.blueprint.length ||
  !!fanExpert(p.oripathy?.entrepreneur ?? null)?.plans;
const PLANS_NOTE =
  "自己的图纸：不在公共供应里，普通建设不能直接拿来建，怎么用看这位企业家的抉择。这些都是公开信息。";
export const blueprintNote = (p: Seat) =>
  p.oripathy?.entrepreneur === "martin" ? MARKER_NOTES.martin : PLANS_NOTE;
/** The special influence of card packs a seat has: what is left and in play. */
export const pieceMarkers = (
  game: PlayerView,
  p: Seat,
): (SpecialMarker & { placed: number; cap: number })[] =>
  (game.pieceKinds ?? []).flatMap((kind) => {
    const piece = pieceKind(kind);
    const placed = piecesOf(game, p.id, kind).length;
    // An entrepreneur's pieces show from the start, others once they are used.
    const expert = fanModule(kind.slice(0, kind.lastIndexOf("/")))?.expert;
    const own = !!expert && expert.id === p.oripathy?.entrepreneur;
    if (!piece || (!placed && !own)) return [];
    return [
      {
        label: piece.label,
        value: `剩 ${piecesLeft(game, p.id, kind)}/${piece.cap}`,
        note: [
          piece.note,
          piece.neutral
            ? "不属于任何玩家，占住格子。"
            : piece.marker
              ? "放在地图上会占用玩家标记。"
              : "有自己的数量，不占用玩家标记。",
        ]
          .filter(Boolean)
          .join("\n"),
        placed,
        cap: piece.cap,
      },
    ];
  });
/** Why a dilemma card holds a marker. */
export const DILEMMA_MARKER_NOTE =
  "带使用标记的抉择每回合可发动一次，发动所需的标记占用你一个玩家标记；持续效果的抉择一直生效，无需发动。";

export type SpecialMarker = {
  color?: string;
  meter?: { low: number; high: number; current: number };
  label: string;
  value: string;
  note: string;
  /** Opens a card of its own in place of the plain tooltip. */
  image?: string;
  pop?: "blueprint";
};
export function entrepreneurCounter(id: string | null) {
  if (!id) return;
  const label = ENTREPRENEUR_MARKER_NAMES[id];
  return label
    ? { label, note: MARKER_NOTES[id] }
    : fanExpert(id)?.presentation?.counter;
}
export const BLUEPRINT_COLORS = [
  ["red", "红"],
  ["blue", "蓝"],
  ["yellow", "黄"],
  ["wild", "彩"],
] as const;
/** Martin's blueprints, by colour, the empty colours left out. */
export function blueprintsByColor(blueprint: string[]) {
  return BLUEPRINT_COLORS.map(([color, name]) => ({
    color,
    name,
    cards: blueprint.filter(
      (v) => FACILITY_BY_ID[v.split("@")[0]]?.color === color,
    ),
  })).filter((v) => v.cards.length);
}

/**
 * The special markers a seat holds, as short counts for the table: the
 * entrepreneur's own counter, the gang influence still in Paul's hand, and
 * the blueprints Martin has left (public: the opening pile and every swap
 * are seen by all).
 */
export const tableMarkers = (p: Seat): SpecialMarker[] => [
  ...FAN_EXPERTS.flatMap((v) => v.presentation?.tableMarkers?.(p) ?? []),
  ...packMarkers(p),
];
const itemName = (item: unknown) => {
  const id = item && typeof item === "object" && "id" in item ? item.id : item;
  if (typeof id !== "string") return;
  return (
    FACILITY_BY_ID[id.split("@")[0]]?.name ??
    ROLE_BY_ID[id]?.name ??
    PATTERN_BY_ID[id]?.name ??
    ENTERPRISE_NAMES[id] ??
    (RESOURCE_NAMES as Record<string, string>)[id]
  );
};
/** What cards from a pack keep on a seat, and what is in there by name. */
function packMarkers(p: Seat): SpecialMarker[] {
  return fanNotes(p).map((entry) => {
    const { label, value, note, items } = entry;
    const meter =
      "meter" in entry ? (entry.meter as SpecialMarker["meter"]) : undefined;
    const names = items.flatMap((item) => itemName(item) ?? []);
    const count = new Map<string, number>();
    for (const name of names) count.set(name, (count.get(name) ?? 0) + 1);
    const list = [...count]
      .map(([name, n]) => (n > 1 ? `${name} × ${n}` : name))
      .join("、");
    return {
      label,
      value,
      ...("color" in entry && typeof entry.color === "string"
        ? { color: entry.color }
        : {}),
      ...(meter ? { meter } : {}),
      note: [note, list].filter(Boolean).join("\n") || label,
    };
  });
}
export function specialMarkers(p: Seat, game?: PlayerView): SpecialMarker[] {
  const e = p.oripathy;
  const pieces = game ? pieceMarkers(game, p) : [];
  if (!e?.entrepreneur) return [...packMarkers(p), ...pieces];
  const out: SpecialMarker[] = [...tableMarkers(p), ...pieces];
  const counter = entrepreneurCounter(e.entrepreneur);
  if (counter) out.push({ ...counter, value: String(e.markers) });
  out.push(...(fanExpert(e.entrepreneur)?.presentation?.markers?.(p) ?? []));
  if (e.entrepreneur === "paul")
    out.push({
      label: "帮派影响力",
      value: `剩 ${GANG_MARKERS - e.gangSlots.length}/${GANG_MARKERS}`,
      note: MARKER_NOTES.paul,
    });
  // Only the count fits beside the score; the chip opens the colours and names.
  if (hasBlueprints(p))
    out.push({
      label: "私人图纸",
      value: String(e.blueprint.length),
      note: blueprintNote(p),
      pop: "blueprint",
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
