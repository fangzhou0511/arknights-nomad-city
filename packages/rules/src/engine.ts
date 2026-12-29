import { buildingBonus } from "./mods/terrain.ts";
import { orderRules, override, substitute } from "./mods/overrides.ts";
import {
  commandOptions,
  useCommand,
  resumeCommand,
  commandIssues,
} from "./mods/commands.ts";
import { entityView, entityRound } from "./mods/entities.ts";
import { statusRound } from "./mods/status.ts";
import {
  economyRound,
  economyStart,
  economyBuild,
  commitEconomy,
} from "./mods/economy.ts";
import { intercept } from "./mods/reactions.ts";
import { track, tag, actual } from "./mods/trace.ts";
import {
  AWARD_TEXT,
  ORIPATHY_ENTERPRISE_TEXT,
  oripathyArt,
  oripathyEnterpriseImage,
} from "./oripathy-data.ts";
import {
  executeFan,
  fanCanPlay,
  fanContent,
  fanCompany,
  companyLimit,
  companyEffect,
  companyReward,
  fanStateView,
  setFanApi,
  guestActions,
  mainActionSteps,
  attachedExpert,
  blocksCity,
  canRetire,
  context,
  FAN_MODULES,
  recallable,
  expertStep,
  flowSteps,
  watchSteps,
  fanExpert,
  fanCost,
  fanEntry,
  facilityEffects,
  fanHasReactions,
  fanMainCityMove,
  fanAfterCityMove,
  fanRoleCleanup,
  fanRoleLasting,
  fanRoleReactions,
  fanRoleSteps,
  fanSpecial,
  fanDeclared,
  fanFacilityUsed,
  fanKeepsRoles,
  isExtraRole,
  isFanId,
} from "./fan/index.ts";
import { payWays, wayText, type PaySwap, type PayWay } from "./fan/swaps.ts";
import type { FanApi, FanContext, FanEvent } from "./fan/types.ts";
import {
  freePieces,
  neutralAt,
  neutralsOn,
  offeredPieces,
  pieceAt,
  pieceFixed,
  pieceKind,
  pieceRegion,
  pieceSafe,
  pieceSteps,
  piecesLeft,
  piecesOf,
  tollFreeNodes,
} from "./fan/pieces.ts";
import {
  awardPool,
  changeGood,
  eventPool,
  goodsOf,
  goodsText,
  isScriptAction,
  reachedGoal,
  scenarioIds,
  scriptAct,
  scriptActions,
  scriptAward,
  scriptAwardCleanup,
  scriptEnds,
  scriptEvent,
  scriptEventOptions,
  scriptMoment,
  scriptOver,
  scriptHarvests,
  scriptScores,
  scriptTakeAward,
  sharesRoads,
  spares,
  teamName,
  teamOf,
  teamsOf,
  teamStandings,
} from "./fan/script.ts";
import { batchChoice } from "./batch-choices.ts";
import {
  barred,
  companiesShown,
  inspectRules,
  RULE_NUMBERS,
  ruleDifferences,
  ruleName,
  rulesFor,
  boardOf,
  ownMaps,
  shortages,
  tableRules,
} from "./scenario.ts";
import { ownedSlotText, slotText } from "./slot-label.ts";
import { uniqueConflict } from "./unique.ts";
import { specialLabel } from "./special-label.ts";
import { noteRoleHits, roleHitMarks } from "./role-hits.ts";
import { rollbackAfter, rolledBack } from "./rollback.ts";
import {
  allBuilt,
  dilemmaDescription,
  discountCosts,
  expertActions,
  hasDilemma,
  obsoleteDilemmaMarker,
  paulBlocksCityMove,
  takeMarket,
  withoutStaleDilemmaMarkers,
} from "./oripathy-experts.ts";
import {
  AMIYA,
  FLOW_ROLES,
  ORIPATHY_OPERATIVES,
  ORIPATHY_RULES_VERSION,
  ENTREPRENEURS,
  ALL_ENTREPRENEURS,
} from "./oripathy-data.ts";
import { executeOripathy, oripathyRoleSteps } from "./oripathy-effects.ts";
import type { OripathyRuntime } from "./oripathy-effects.ts";
import {
  BASIC,
  BASE_ROLES,
  DEFAULT_REGION_POINTS,
  ENTERPRISES,
  ENTERPRISE_NAMES,
  ENTERPRISE_TEXT,
  ENTERPRISE_IMAGES,
  EVENT_BY_ID,
  FACILITIES,
  FACILITY_BY_ID,
  FACILITY_EFFECT_TEXT,
  OPERATIVES,
  PATTERNS,
  PATTERN_BY_ID,
  RESOURCE_NAMES,
  RESOURCES,
  ROLE_BY_ID,
  RULES_VERSION,
  VERIFIED_ENTERPRISES,
  dilemmaIn,
  dilemmaRoundOf,
  dilemmaRounds,
  lastRound,
  OFFICIAL_NUMBERS,
  redZoneOpensAt,
  startAt,
  specialReady,
} from "./data.ts";
import { COMPLETE_RHINE_RULES, RHINE_DEPARTMENTS } from "./original-labs.ts";
import type { OriginalLabReward } from "./original-labs.ts";
import type {
  CardBack,
  Command,
  Decision,
  GameState,
  ActionSource,
  LegalAction,
  Option,
  ParallelPhase,
  Player,
  PlayerView,
  Resource,
  Reward,
  RegionStanding,
  ScoreLine,
  Step,
  TableRules,
  TieBreak,
  Wallet,
} from "./types.ts";

export class RuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuleError";
  }
}
function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new RuleError(message);
}
function ordinaryCredits(s: GameState): number {
  return Math.min(
    s.mainRemaining,
    s.ordinaryMainRemaining ?? (s.extraOnly ? s.mainRemaining : 0),
  );
}
function grantMain(s: GameState, special: boolean) {
  s.ordinaryMainRemaining = ordinaryCredits(s) + (special ? 0 : 1);
  s.mainRemaining++;
  s.mainDone = false;
  s.extraOnly = s.ordinaryMainRemaining === s.mainRemaining;
}
function consumeMain(s: GameState, special: boolean) {
  const ordinary = ordinaryCredits(s);
  ensure(
    s.mainRemaining > 0 && (!special || ordinary < s.mainRemaining),
    "没有可用的主要行动次数",
  );
  // Spend restricted credits first, preserving credits that allow specials.
  s.ordinaryMainRemaining = ordinary - (!special && ordinary > 0 ? 1 : 0);
  s.mainRemaining--;
  s.mainDone = s.mainRemaining <= 0;
  s.extraOnly = !s.mainDone && s.ordinaryMainRemaining === s.mainRemaining;
}
const task = (
  kind: string,
  actor: string,
  data: Record<string, unknown> = {},
): Step => ({ kind, actor, data });
const gain = (actor: string, reward: Reward): Step =>
  task("gain", actor, { reward });
const pay = (actor: string, cost: Reward): Step => task("pay", actor, { cost });
const option = (
  id: string,
  label: string,
  steps: Step[],
  target?: string,
  image?: string,
): Option => ({ id, label, steps, target, image });
const wallet = (): Wallet => ({
  rock: 0,
  ore: 0,
  iron: 0,
  prime: 0,
  cash: 0,
  score: 0,
});
function player(s: GameState, id: string): Player {
  const p = s.players.find((p) => p.id === id);
  ensure(p, "玩家席位不存在");
  return p;
}
function random(s: GameState): number {
  let x = s.randomState;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  s.randomState = x >>> 0;
  return s.randomState / 4294967296;
}
function shuffle<T>(s: GameState, list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random(s) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
function log(
  s: GameState,
  actor: string | null,
  text: string,
  visibility?: string[],
  answer?: number,
) {
  // A public entry carries the balances that changed since the last one, so
  // the journal can show what each payment or gain left behind. A private
  // entry leaves them for the next public one.
  const wallets: Record<string, Wallet> = {};
  if (!visibility) {
    const marks = (s.logWallets ??= {});
    for (const p of s.players) {
      const last = marks[p.id];
      if (last && RESOURCES.every((r) => last[r] === p.wallet[r])) continue;
      wallets[p.id] = { ...p.wallet };
      marks[p.id] = { ...p.wallet };
    }
  }
  s.log.push({
    seq: s.log.length + 1,
    round: s.round,
    actor,
    text,
    visibility,
    phase: s.phase,
    ...(s.stage ? { stage: s.stage.name } : {}),
    ...(s.phase === "actions" ? { lap: s.lap } : {}),
    ...(Object.keys(wallets).length ? { wallets } : {}),
    ...(answer ? { answer } : {}),
  });
}
function prepend(s: GameState, steps: Step[]) {
  s.queue.unshift(...steps);
}
/** The lasting role whose markers may stand in for basic resources. */
const payingRole = (p: Player) =>
  p.persistent.find(
    (v) => v.roleId === "passenger" || !!fanRoleLasting(v.roleId)?.paysBasics,
  );
/** How many of those markers one payment may use now. */
function payingMarkers(p: Player) {
  const role = payingRole(p);
  if (!role) return 0;
  return Math.min(fanRoleLasting(role.roleId)?.paysBasics ?? 2, role.markers);
}
/** The lasting role that lets its owner use both sides of the next one. */
const dualRole = (p: Player) =>
  p.persistent.find(
    (v) => v.roleId === "o-amiya" || !!fanRoleLasting(v.roleId)?.dual,
  )?.roleId;
function canPay(p: Player, cost: Reward) {
  if (
    !["cash", "prime"].every(
      (r) => p.wallet[r as Resource] >= (cost[r as Resource] ?? 0),
    )
  )
    return false;
  return (
    BASIC.reduce((n, r) => n + Math.max(0, (cost[r] ?? 0) - p.wallet[r]), 0) <=
    payingMarkers(p)
  );
}
function removeInfluence(
  s: GameState,
  siteId: string,
  index: number,
  actor?: string,
): Step[] {
  const slot = `${siteId}:${index}`;
  if (s.oripathy?.security.includes(slot)) {
    s.oripathy.security = s.oripathy.security.filter((v) => v !== slot);
    return actor ? fanReactions(s, actor, { kind: "removed" }) : [];
  }
  const special = s.pieces?.[slot] && pieceAt(s, slot);
  const leaves = () => {
    delete s.pieces![slot];
    return pieceSteps(
      s,
      special!,
      "removed",
      { slot, actor: actor ?? null },
      fanRuntime(s),
    );
  };
  if (special?.piece.neutral)
    return [
      ...leaves(),
      ...(actor ? fanReactions(s, actor, { kind: "removed" }) : []),
    ];
  const owner = s.sites[siteId].slots[index];
  if (!owner) return [];
  if (s.companyDecks && actor && owner !== actor) {
    const history = (player(s, owner).removedBy ??= []);
    if (!history.includes(actor)) history.push(actor);
  }
  s.sites[siteId].slots[index] = null;
  const p = player(s, owner),
    steps: Step[] = [];
  const gang = !!p.oripathy?.gangSlots.includes(slot);
  if (gang) {
    p.oripathy!.gangSlots = p.oripathy!.gangSlots.filter((v) => v !== slot);
    if (hasDilemma(p, 1) && p.city)
      steps.push(
        task("o:normal-place", owner, { targets: [p.city], city: true }),
      );
  }
  if (special) steps.push(...leaves());
  /** Goes back to a supply of its own: no player marker to put elsewhere. */
  const apart = gang || (!!special && !special.piece.marker);
  const dorothy = p.persistent.find((v) => v.roleId === "dorothy");
  const removed = { slot, by: s.cause?.actor, how: s.cause?.text };
  const lost = {
    kind: "lost",
    slot,
    actor: actor ?? null,
    marker: !apart && p.oripathy?.entrepreneur !== "pioneer",
    how: removalText(s, owner, removed),
  } as const;
  const keeps = !apart && !!fanExpert(p.oripathy?.entrepreneur)?.keepsRemoved;
  if (!apart && p.oripathy?.entrepreneur === "pioneer")
    steps.push(task("o:removed-marker", owner, removed));
  // Where it goes is settled first; a card may only take what went back.
  else if (keeps)
    steps.push(task("removed-marker", owner, { ...removed, event: lost }));
  else if (!apart && dorothy && dorothy.markers < 4)
    steps.push(task("capture-marker", owner, removed));
  if (!keeps) steps.push(...fanReactions(s, owner, lost));
  if (p.oripathy?.entrepreneur === "agnes" && hasDilemma(p, 3, "A"))
    steps.push(task("o:commands", owner, { count: 1 }));
  steps.push(...expertStep(p, "lost", { slot, ...(actor ? { actor } : {}) }));
  if (actor) steps.push(...fanReactions(s, actor, { kind: "removed" }));
  // Gang pieces still go home; the hook decides whether to take a normal one.
  if (actor)
    steps.push(
      ...expertStep(player(s, actor), "removed", { owner, gang: apart }),
      ...watchSteps(s.players, actor, "removed", { owner }),
    );
  return steps;
}
function paymentOptions(
  p: Player,
  cost: Reward,
): { id: string; cost: Reward; markers: number }[] {
  const available = payingMarkers(p);
  const options: { id: string; cost: Reward; markers: number }[] = [];
  for (let rock = 0; rock <= Math.min(available, cost.rock ?? 0); rock++)
    for (let ore = 0; ore <= Math.min(available - rock, cost.ore ?? 0); ore++)
      for (
        let iron = 0;
        iron <= Math.min(available - rock - ore, cost.iron ?? 0);
        iron++
      ) {
        const reduced = { ...cost };
        if (cost.rock) reduced.rock = (reduced.rock ?? 0) - rock;
        if (cost.ore) reduced.ore = (reduced.ore ?? 0) - ore;
        if (cost.iron) reduced.iron = (reduced.iron ?? 0) - iron;
        if (
          RESOURCES.every(
            (r) => r === "score" || p.wallet[r] >= (reduced[r] ?? 0),
          )
        )
          options.push({
            id: `${rock}:${ore}:${iron}`,
            cost: reduced,
            markers: rock + ore + iron,
          });
      }
  return options;
}
function moneyText(reward: Reward) {
  return (
    RESOURCES.filter((r) => reward[r])
      .map((r) => `${reward[r]} ${RESOURCE_NAMES[r]}`)
      .join("、") || "免费"
  );
}
// Both the printed event and its block-built example use the original option
// IDs in replays. Only change presentation for the matching expansion face.
function orderEventFace(s: GameState, name: string) {
  const base = EVENT_BY_ID["red-2"];
  const choices = s.decision?.options;
  if (
    !s.legacyPhoneEffects &&
    s.expansion &&
    name === base.name &&
    choices?.length === 3 &&
    choices[0].label === "失去 1 分，选择一家企业提升一级并触发其企业特效" &&
    choices[1].label === base.options[0].label &&
    choices[2].label === base.options[1].label
  ) {
    [choices[1], choices[2]] = [choices[2], choices[1]];
  }
}

function decide(
  s: GameState,
  p: string,
  title: string,
  options: Option[],
  kind: string,
  privateInfo = false,
) {
  if (options.length)
    s.decision = { playerId: p, title, options, kind, private: privateInfo };
}
function scoreOverride(s: GameState, p: Player) {
  return fanExpert(p.oripathy?.entrepreneur)?.scoreOverride?.(p, s.round, s);
}
function changeScore(s: GameState, p: Player, n: number) {
  if (!n) return;
  const convert = scoreOverride(s, p);
  if (convert) log(s, p.id, convert(n, stock(s, p.id)));
  else p.wallet.score += n;
}
function stock(s: GameState, id: string): number {
  const p = player(s, id);
  return (
    p.tokenLimit -
    Object.values(s.sites).reduce(
      (n, site) => n + site.slots.filter((v) => v === id).length,
      0,
    ) -
    p.claims.length -
    s.players.reduce(
      (total, seat) =>
        total +
        (fanExpert(seat.oripathy?.entrepreneur)?.storedMarkers?.(seat, id) ??
          0),
      0,
    ) -
    Object.keys(p.enterprise).length -
    p.persistent.reduce((n, v) => n + v.markers, 0) -
    s.players.reduce(
      (n, other) =>
        n +
        other.persistent.reduce(
          (m, e) => m + (e.owners ?? []).filter((owner) => owner === id).length,
          0,
        ),
      0,
    ) -
    (p.oripathy?.markers ?? 0) -
    (p.oripathy?.dilemmas.filter((v) => v.marker).length ?? 0) +
    (p.oripathy?.gangSlots.length ?? 0) +
    (s.pieces ? freePieces(s, id) : 0)
  );
}
/** `kind` asks about one kind of special influence alone. */
function placementShortage(
  s: GameState,
  id: string,
  normal = false,
  kind?: string,
) {
  const p = player(s, id);
  if (kind) {
    const piece = pieceKind(kind);
    return !piece || !piecesLeft(s, id, kind)
      ? `${piece?.label ?? "特殊影响力"}已用完`
      : piece.marker && stock(s, id) <= 0
        ? "可用玩家标记不足"
        : null;
  }
  if (!normal && p.oripathy?.entrepreneur === "paul") {
    if (p.oripathy.gangSlots.length < 4) return null;
    if (hasDilemma(p, 3)) return "帮派标记已用完";
  }
  if (!normal && s.pieceKinds) {
    const { kinds, only } = offeredPieces(s, p, stock(s, id));
    if (kinds.length) return null;
    if (only.length) return `${pieceKind(only[0])!.label}已用完`;
  }
  return stock(s, id) > 0 ? null : "可用玩家标记不足";
}
/** Public site restrictions shared by placement and replacement previews.
 * Slot occupancy and the supply of pieces are checked separately. */
export function permitsInfluenceSite(
  s: GameState | PlayerView,
  id: string,
  siteId: string,
  moving = false,
): boolean {
  const site = s.sites[siteId];
  if (!site || site.publicRoad || site.modClosed || site.modLocked)
    return false;
  const node = s.board.nodes.find((n) => n.id === siteId);
  if (s.oripathy?.lock && !moving) {
    const at = node ?? s.board.roads.find((n) => n.id === siteId);
    if (at?.region === s.oripathy.lock.region) return false;
  }
  return (
    !node ||
    (!!site.resource &&
      !s.players.some((p) => p.id !== id && p.city === siteId))
  );
}

function emptySlots(
  s: GameState,
  id: string,
  targets?: string[],
  mode: { normal?: boolean; moving?: boolean; piece?: string } = {},
): string[] {
  if (!mode.moving && placementShortage(s, id, mode.normal, mode.piece))
    return [];
  return Object.entries(s.sites).flatMap(([siteId, site]) => {
    if (targets && !targets.includes(siteId)) return [];
    if (!permitsInfluenceSite(s, id, siteId, mode.moving)) return [];
    return site.slots.flatMap((owner, i) =>
      owner === null &&
      !s.oripathy?.security.includes(`${siteId}:${i}`) &&
      !(s.pieces && neutralAt(s, `${siteId}:${i}`))
        ? [`${siteId}:${i}`]
        : [],
    );
  });
}
/** Use the same public legal slots for skill previews as for a real prompt. */
export function influenceTargets(
  s: GameState,
  actor: string,
  kind: "place" | "remove",
) {
  return kind === "place" ? emptySlots(s, actor) : occupied(s, "any", actor);
}
function occupied(
  s: GameState,
  who: string,
  actor: string,
  targets?: string[],
): string[] {
  const safe = who === "any" || who === "opponent" ? spares(s, actor) : [];
  return Object.entries(s.sites).flatMap(([id, site]) =>
    targets && !targets.includes(id)
      ? []
      : site.slots.flatMap((owner, i) =>
          (owner ||
            ((who === "any" || who === "opponent") &&
              (s.oripathy?.security.includes(`${id}:${i}`) ||
                (s.pieces && neutralAt(s, `${id}:${i}`))))) &&
          !(owner && safe.includes(owner)) &&
          !(s.pieces && pieceSafe(s, `${id}:${i}`, actor)) &&
          (who === "any" ||
            (who === "self"
              ? owner === actor
              : who === "opponent"
                ? owner !== actor
                : owner === who))
            ? [`${id}:${i}`]
            : [],
        ),
  );
}
/**
 * A choice as the journal records it: the question, then the answer, so
 * "E-02" reads 「嘉维尔：免费移至任意已探索的空闲资源点 → E-02」. Counters
 * such as 「· 剩 2 次」 are dropped; the next entry shows what is left.
 */
/**
 * Who removed a player's influence, with what, and where, so a prompt that
 * follows the removal can say so: 「在 A-02 的影响力被拓荒朋友 1（W · 策略）移除 · 」.
 * Worded without 你, so the log, which puts the deciding player's name in
 * front, reads 「人机 3 在 A-02 的影响力被拓荒朋友 1（W · 策略）移除」.
 */
export function removalText(
  s: GameState,
  id: string,
  data: { slot?: string; by?: string; how?: string },
): string {
  if (!data.slot) return "";
  const site = data.slot.slice(0, data.slot.lastIndexOf(":"));
  const by =
    data.by === id
      ? "自己"
      : (s.players.find((v) => v.id === data.by)?.name ?? "");
  const how = data.how ? `（${data.how}）` : "";
  return `在 ${site} 的影响力被${by && ` ${by}`}${how}移除 · `;
}
/** A choice as the log reads it, and where the chosen option starts. */
function choiceText(title: string, label: string) {
  const question = title.replace(/ · 剩 \d+ 次$/, "");
  return label.includes(question)
    ? { text: label, answer: undefined }
    : { text: `${question} → ${label}`, answer: question.length + 3 };
}
/**
 * Three Oripathy role readings the rulebook leaves open, kept behind one
 * switch until the co-authors settle them (off keeps the earlier readings):
 * - 阿米娅's 合作协议 waits for a turn its owner picks: a role may still be
 *   used on one side, and only using both sides in a row spends the card
 *   (the earlier reading spends it on the very next role, both sides forced);
 * - 缪尔赛思 goes to the discard once its last flow has left the game (the
 *   earlier reading keeps it lasting);
 * - 百炼嘉维尔's strategy moves the city one road, like a city move (the
 *   earlier reading moves it to any explored site).
 *
 * 2026-12-10: the co-authors settled 阿米娅 (forced on the next role) and
 * 百炼嘉维尔 (no distance limit) on the earlier readings, and keep the
 * earlier 缪尔赛思 for now. The lobby's switch is hidden (ExpeditionPermit),
 * so new rooms play the earlier readings; the trial code stays here, tested,
 * for old saves and in case a reading is tried again.
 */
export function pendingRulings(s: GameState) {
  return !!s.oripathy?.pendingRulings;
}
/**
 * 缪尔赛思's ongoing tactic only lets its owner cover flows. Once the last
 * flow has left the game (its own tactic, or 阿米娅's 干员特派 retiring it,
 * rulebook p. 8) nothing is left for the card to do, so it ends like any
 * spent lasting role and goes to its owner's discard.
 */
function endSpentMuelsyse(s: GameState, p: Player) {
  if (
    !pendingRulings(s) ||
    !p.persistent.some((v) => v.roleId === "o-muelsyse") ||
    s.oripathy?.flows.length ||
    [...p.hand, ...p.discard, ...(p.coveredFlows ?? []), p.selected].some((r) =>
      r?.startsWith("o-flow-"),
    )
  )
    return;
  p.persistent = p.persistent.filter((v) => v.roleId !== "o-muelsyse");
  p.discard.push("o-muelsyse");
  log(s, p.id, "缪尔赛思 的持续效果结束，三张流形均已移出游戏，进入弃牌区");
}
/**
 * One enterprise level as its board reads, 「莱茵生命 · 1 级：切换为另一科室…」,
 * so a trigger choice and the journal say what the effect does.
 */
function enterpriseLevelText(s: GameState, company: string, level: number) {
  const table =
    (s.oripathy && ORIPATHY_ENTERPRISE_TEXT[company]) ||
    ENTERPRISE_TEXT[company] ||
    "";
  const line = table.split("\n").find((v) => {
    const head = /^([\d、–]+) 级/.exec(v)?.[1] ?? "";
    const [from, to] = head.split("–").map(Number);
    return to
      ? level >= from && level <= to
      : head.split("、").map(Number).includes(level);
  });
  const effect = line?.replace(/^[\d、–]+ 级(解锁特效)?[：:]/, "");
  return `${ENTERPRISE_NAMES[company]} · ${level} 级${effect ? `：${effect}` : ""}`;
}
/**
 * What an optional payment buys, so 「可选：支付 2 源石」 also says
 * 「执行一次建设（照常付费）」. A step may name itself with `what`;
 * otherwise the text is read from its steps, leaving out ones it cannot name.
 */
function optionalText(data: Record<string, any>): string {
  if (data.what) return data.what;
  return ((data.steps ?? []) as Step[])
    .map((step) => {
      const d = (step.data ?? {}) as Record<string, any>;
      const n = d.count ?? 1;
      switch (step.kind) {
        case "gain":
          return `获得 ${moneyText(d.reward)}`;
        case "replace":
          return "替换一个影响力";
        case "place":
          return `放置 ${n} 次影响力`;
        case "remove":
          return `移除 ${n} 个影响力`;
        case "shift":
          return `移动 ${n} 次影响力`;
        case "city":
          return d.requiredOwn
            ? "免费移动城市到相邻且有自己影响力的资源点"
            : "免费移动城市";
        case "build":
          return d.free ? "免费建设一张设施" : "执行一次建设（照常付费）";
        case "refresh-market":
          return "洗回并重抽设施供应";
        case "upgrade":
          return "提升一家企业的合作等级";
        case "upgrade-trigger":
          return "提升一家企业并触发其特效";
        case "trigger":
          return "触发一个已解锁的企业特效";
        case "different-opponents":
          return `替换 ${n} 个不同对手的影响力`;
        case "retire-role":
          return "随后本牌移出游戏";
        default:
          return "";
      }
    })
    .filter(Boolean)
    .join("，");
}
/** What a Rhine department reward does, past any cost, in card words. */
function labRewardText(reward: OriginalLabReward) {
  const parts: string[] = [];
  if (reward.gain) parts.push(`获得 ${moneyText(reward.gain)}`);
  if (reward.effect === "build")
    parts.push(
      reward.free
        ? `从供应区免费建设一张设施${reward.maximumCashPrice === undefined ? "" : `（牌面金券价格不超过 ${reward.maximumCashPrice}）`}`
        : "按正常费用建设一张设施",
    );
  if (reward.chooseOne)
    parts.push(
      reward.chooseOne
        .map(
          (c) =>
            `${c.effect === "replace" ? "替换" : "移动"} ${c.count} 次影响力`,
        )
        .join("，或"),
    );
  if (reward.effect === "choose-place-or-remove")
    parts.push(`执行 ${reward.count} 次，每次选择放置或移除影响力`);
  if (reward.effect === "downgrade-and-reward")
    parts.push("降低 1 级莱茵生命合作等级，再获得降低后等级的奖励");
  return parts.join("；");
}
function slotParts(slot: string): [string, number] {
  const i = slot.lastIndexOf(":");
  return [slot.slice(0, i), Number(slot.slice(i + 1))];
}
function nodeOpen(s: GameState, id: string) {
  const n = s.board.nodes.find((n) => n.id === id);
  return (
    !!n &&
    !s.sites[id]?.modLocked &&
    (n.tier !== "red" || s.round >= redZoneOpensAt(s.players.length, s.rules))
  );
}
function roadsFor(s: GameState, node: string) {
  return s.board.roads.filter(
    (r) => !s.sites[r.id]?.modClosed && r.nodes.includes(node),
  );
}
function roadCost(s: GameState, id: string, road: string) {
  const site = s.sites[road];
  return site.publicRoad ||
    site.slots.includes(id) ||
    sharesRoads(s, id).some((v) => site.slots.includes(v))
    ? 0
    : (s.rules?.toll ?? OFFICIAL_NUMBERS.toll);
}
export function routeTo(
  s: GameState,
  id: string,
  target: string,
  paidRoads: string[] = [],
): { roads: string[]; cost: number } {
  return shortestRoute(s, id, target, paidRoads, routeIndex(s));
}

// One stationary board per query. Keep board order for equal-cost paths and
// discard the index whenever a road could close or change hands.
function routeIndex(s: GameState) {
  const byNode = new Map<string, GameState["board"]["roads"]>();
  for (const road of s.board.roads) {
    if (s.sites[road.id]?.modClosed) continue;
    for (const node of road.nodes) {
      const links = byNode.get(node);
      if (!links) byNode.set(node, [road]);
      else if (links.at(-1) !== road) links.push(road);
    }
  }
  return byNode;
}

function shortestRoute(
  s: GameState,
  id: string,
  target: string,
  paidRoads: string[],
  links: ReturnType<typeof routeIndex>,
) {
  const start = player(s, id).city;
  ensure(start, "城市尚未入场");
  const dist = new Map<string, { cost: number; roads: string[] }>([
    [start, { cost: 0, roads: [] }],
  ]);
  const done = new Set<string>();
  while (true) {
    const entry = [...dist]
      .filter(([key]) => !done.has(key))
      .sort(
        (a, b) =>
          a[1].cost - b[1].cost ||
          a[1].roads.length - b[1].roads.length ||
          a[0].localeCompare(b[0]),
      )[0];
    if (!entry) break;
    const [key, path] = entry;
    if (key === target) return path;
    done.add(key);
    for (const road of links.get(key) ?? [])
      for (const next of road.nodes) {
        if (done.has(next)) continue;
        const candidate = {
          cost:
            path.cost +
            (paidRoads.includes(road.id) ? 0 : roadCost(s, id, road.id)),
          roads: [...path.roads, road.id],
        };
        const old = dist.get(next);
        if (
          !old ||
          candidate.cost < old.cost ||
          (candidate.cost === old.cost &&
            candidate.roads.length < old.roads.length)
        )
          dist.set(next, candidate);
      }
  }
  throw new RuleError("资源点无法连接");
}
/**
 * Every cheapest way to a site that pays its tolls on a different set of
 * roads, so the player picks whom they pay: an opponent's road or one whose
 * toll goes to the bank. The first is the route routeTo picks; a few at most.
 */
export function cheapestRoutes(
  s: GameState,
  id: string,
  target: string,
  paidRoads: string[] = [],
): { roads: string[]; cost: number }[] {
  const links = routeIndex(s);
  const best = shortestRoute(s, id, target, paidRoads, links);
  // With no toll every cheapest path has the same empty set of payees.
  if (best.cost === 0 && (s.rules?.toll ?? OFFICIAL_NUMBERS.toll) >= 0)
    return [best];
  const cost = (road: string) =>
    paidRoads.includes(road) ? 0 : roadCost(s, id, road);
  const tolled = (roads: string[]) =>
    [...new Set(roads.filter((r) => cost(r) > 0))].sort().join("|");
  const found = new Map([[tolled(best.roads), best]]);
  const longest = best.roads.length + 3;
  let budget = 20000;
  const walk = (
    node: string,
    roads: string[],
    spent: number,
    seen: string[],
  ) => {
    if (spent > best.cost || roads.length > longest || found.size >= 4) return;
    if (--budget < 0) return;
    if (node === target) {
      const key = tolled(roads);
      const old = found.get(key);
      if (!old || roads.length < old.roads.length)
        found.set(key, { roads, cost: spent });
      return;
    }
    for (const road of links.get(node) ?? [])
      for (const next of road.nodes)
        if (!seen.includes(next))
          walk(next, [...roads, road.id], spent + cost(road.id), [
            ...seen,
            next,
          ]);
  };
  walk(player(s, id).city!, [], 0, [player(s, id).city!]);
  // Keep routeTo's choice first and its exact roads.
  found.set(tolled(best.roads), best);
  return [
    best,
    ...[...found.values()].filter(
      (r) => tolled(r.roads) !== tolled(best.roads),
    ),
  ];
}
/** Who a route's new tolls go to, e.g. 「经 F-2 付人机企业家 2」. */
function routeNote(
  s: GameState,
  id: string,
  roads: string[],
  paidRoads: string[] = [],
) {
  const tolls = [...new Set(roads)].filter(
    (r) => !paidRoads.includes(r) && roadCost(s, id, r) > 0,
  );
  if (!tolls.length) return "不付新路费";
  return tolls
    .map((r) => {
      const owners = [
        ...new Set(
          s.sites[r].slots.filter((v): v is string => !!v && v !== id),
        ),
      ].map((v) => player(s, v).name);
      if (
        !owners.length ||
        s.oripathy?.security.some((slot) => slot.startsWith(`${r}:`)) ||
        neutralsOn(s, r).length
      )
        owners.push("银行");
      return `经 ${r} 付${owners.join("或")}`;
    })
    .join("，");
}
function tollSteps(
  s: GameState,
  id: string,
  roads: string[],
  free = false,
): Step[] {
  if (free) return [];
  return [...new Set(roads)]
    .filter((r) => roadCost(s, id, r) > 0)
    .map((r) => task("toll", id, { road: r }));
}
function pruneHarvestRoads(
  s: GameState,
  id: string,
  selected: string[],
  roads: string[],
): string[] {
  if (!selected.length) return [];
  const city = player(s, id).city;
  ensure(city, "城市尚未入场");
  // The same small set of paid links is tested repeatedly. Index it once,
  // preserving reverse removal order, multi-node links and the original IDs.
  const kept = new Set(roads);
  const links = s.board.roads.filter((link) => kept.has(link.id));
  for (let i = roads.length - 1; i >= 0; i--) {
    const road = roads[i];
    if (!kept.delete(road)) continue;
    const reachable = new Set<string>([city]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const link of links) {
        if (!kept.has(link.id) || !link.nodes.some((n) => reachable.has(n)))
          continue;
        for (const node of link.nodes)
          if (!reachable.has(node)) {
            reachable.add(node);
            changed = true;
          }
      }
    }
    if (!selected.every((node) => reachable.has(node))) kept.add(road);
  }
  return roads.filter((road) => kept.has(road));
}

function tollExemptFor(s: GameState, id: string): string[] | undefined {
  const p = player(s, id);
  const own = s.pieces ? tollFreeNodes(s, id) : [];
  if (p.oripathy?.entrepreneur !== "paul" || !hasDilemma(p, 3, "B"))
    return own.length ? own : undefined;
  return [
    ...new Set([
      ...p.oripathy.gangSlots.flatMap((slot) => {
        const [node, index] = slotParts(slot);
        const site = s.sites[node];
        return site?.resource && site.slots[index] === id ? [node] : [];
      }),
      ...own,
    ]),
  ];
}

function planHarvest(
  s: GameState,
  id: string,
  {
    selected = [],
    roads = [],
    free = false,
    region,
  }: Partial<NonNullable<Decision["map"]>> & { region?: string },
  tollExemptNodes = tollExemptFor(s, id),
): Decision {
  const p = player(s, id);
  const payable = selected.filter((n) => !tollExemptNodes?.includes(n));
  // A site added later can reach one chosen earlier over its own roads (G-04
  // over F-1 also reaches F-03): drop each road the plan no longer needs.
  if (!free) roads = pruneHarvestRoads(s, id, payable, roads);
  const total = free ? 0 : roads.reduce((n, r) => n + roadCost(s, id, r), 0);
  const options = [
    option(
      "done",
      `${s.parallel?.kind === "harvest" ? "采集方案" : "完成采集"} · ${selected.length} 个资源点 · ${total} 金券`,
      [
        ...tollSteps(s, id, roads, free),
        ...selected.flatMap((n) =>
          s.sites[n].goods
            ? [task("gain-goods", id, { goods: s.sites[n].goods })]
            : [],
        ),
        ...selected.flatMap((n) => buildingBonus(s, id, n)),
        ...selected.map((n) =>
          fanExpert(p.oripathy?.entrepreneur)?.tracksHarvest?.(p, s)
            ? task("gain", id, {
                reward: { [s.sites[n].resource!]: s.sites[n].amount },
                harvest: true,
              })
            : watchSteps(s.players, id, "harvested").length
              ? task("gain", id, {
                  reward: { [s.sites[n].resource!]: s.sites[n].amount },
                  harvest: "watched",
                })
              : gain(id, { [s.sites[n].resource!]: s.sites[n].amount }),
        ),
      ],
    ),
  ];
  for (const node of selected) {
    const remaining = selected.filter((n) => n !== node);
    options.push(
      option(
        `unselect:${node}`,
        `撤回 ${node} 的采集选择`,
        [
          task("harvest", id, {
            ...(region ? { region } : {}),
            free,
            selected: remaining,
            roads: pruneHarvestRoads(
              s,
              id,
              remaining.filter((n) => !tollExemptNodes?.includes(n)),
              roads,
            ),
          }),
        ],
        node,
      ),
    );
  }
  if (selected.length) {
    options.push(
      option("reset", "清空本次采集选择", [
        task("harvest", id, { ...(region ? { region } : {}), free }),
      ]),
    );
  }
  // The same toll can often be paid on another road: offer each other way to
  // a chosen site that costs no more, so the player picks whom they pay.
  if (!free) {
    const tolled = (rs: string[]) =>
      [...new Set(rs)]
        .filter((r) => roadCost(s, id, r) > 0)
        .sort()
        .join("|");
    const seen = new Set([tolled(roads)]);
    for (const node of payable) {
      const others = payable.filter((n) => n !== node);
      const base = pruneHarvestRoads(s, id, others, roads);
      for (const alt of cheapestRoutes(s, id, node, base)) {
        const next = pruneHarvestRoads(s, id, payable, [
          ...base,
          ...alt.roads.filter((r) => !base.includes(r)),
        ]);
        const cost = next.reduce((sum, r) => sum + roadCost(s, id, r), 0);
        const key = tolled(next);
        if (cost > total || seen.has(key)) continue;
        seen.add(key);
        options.push(
          option(
            `route:${seen.size - 1}`,
            `改走另一条航道 · ${routeNote(s, id, next)} · 总路费 ${cost}`,
            [
              task("harvest", id, {
                ...(region ? { region } : {}),
                free,
                selected,
                roads: next,
              }),
            ],
          ),
        );
      }
    }
  }
  for (const { id: node, region: area } of s.board.nodes) {
    if (region && region !== area) continue;
    const site = s.sites[node];
    if (!site.resource || site.modLocked || selected.includes(node)) continue;
    const byContract =
      s.phase === "harvest" &&
      s.oripathy?.contracts.includes(id) &&
      s.oripathy.security.some((slot) => slotParts(slot)[0] === node);
    if (!site.slots.includes(id) && p.city !== node && !byContract) continue;
    // A free gang target does not pay for shared legs of another target's route.
    const exempt = tollExemptNodes?.includes(node);
    const nextRoads = exempt
      ? roads
      : pruneHarvestRoads(
          s,
          id,
          [...payable, node],
          [...new Set([...roads, ...routeTo(s, id, node, roads).roads])],
        );
    const cost = free
      ? 0
      : nextRoads.reduce((sum, r) => sum + roadCost(s, id, r), 0);
    if (cost > p.wallet.cash) continue;
    options.push(
      option(
        node,
        `${node} · ${site.amount} ${RESOURCE_NAMES[site.resource]}${site.goods ? `、${goodsText(s, site.goods)}` : ""} · 总路费 ${cost}${exempt ? (p.oripathy?.entrepreneur === "paul" ? "（帮派免路费）" : "（免路费）") : ""}`,
        [
          task("harvest", id, {
            ...(region ? { region } : {}),
            free,
            selected: [...selected, node],
            roads: nextRoads,
          }),
        ],
        node,
      ),
    );
  }
  return {
    playerId: id,
    kind: "harvest",
    title:
      (s.parallel?.kind === "harvest" && s.parallel.title
        ? `${s.parallel.title} · `
        : "") +
      (region ? region + " 区 · " : "") +
      "选择采集资源点，共用航道只付一次路费",
    options,
    map: { roads, selected, free, tollExemptNodes },
  };
}

function savedHarvestMap(s: GameState, decision: Decision) {
  if (decision.map) return decision.map;
  const selected = decision.options
    .filter((o) => o.id.startsWith("unselect:"))
    .map((o) => o.target!);
  const done = decision.options.find((o) => o.id === "done");
  const roads = [
    ...new Set(
      (done?.steps ?? [])
        .filter((v) => v.kind === "toll")
        .map((v) => String(v.data!.road)),
    ),
  ];
  const free = decision.options.some((o) =>
    o.steps.some((v) => v.kind === "harvest" && v.data?.free),
  );
  for (const node of selected)
    for (const road of routeTo(s, decision.playerId, node, roads).roads)
      if (!roads.includes(road)) roads.push(road);
  return { selected, roads, free };
}

function currentDecision(s: GameState, decision: Decision | null) {
  if (decision?.kind !== "harvest" || decision.map?.tollExemptNodes)
    return decision;
  const id = decision.playerId;
  const exempt = tollExemptFor(s, id);
  if (!exempt) return decision;
  // Reprice a legacy plan still being edited. Committed plans and toll choices
  // continue through their saved effects.
  const { selected, roads, free } = savedHarvestMap(s, decision);
  const payable = selected.filter((n) => !exempt.includes(n));
  return {
    ...planHarvest(
      s,
      id,
      { selected, roads: pruneHarvestRoads(s, id, payable, roads), free },
      exempt,
    ),
    private: decision.private,
  };
}
function refill(s: GameState) {
  const { supply } = rulesFor(s.rules, s.players.length);
  while (s.market.length < supply && s.facilityDeck.length)
    s.market.push(s.facilityDeck.shift()!);
}
function cellCoords(cell: string): [number, number] {
  const index = Number(cell);
  return [Math.floor(index / 3), index % 3];
}
function freeCells(p: Player) {
  return Array.from({ length: 12 }, (_, i) => String(i)).filter(
    (i) => !p.built[i],
  );
}
function buildCost(p: Player, cardId: string): Reward {
  const card = FACILITY_BY_ID[cardId];
  const cost = { ...card.cost };
  if (cardId === "industrial") {
    const types = new Set(
      allBuilt(p)
        .filter((b) => FACILITY_BY_ID[b.cardId].color !== "wild")
        .map((b) => FACILITY_BY_ID[b.cardId].color),
    );
    cost.rock = Math.max(0, (cost.rock ?? 0) - types.size);
  }
  return cost;
}
export function patternMatches(p: Player, id: string): string[][] {
  const pattern = PATTERN_BY_ID[id];
  if (!pattern) return [];
  // Index once per panel. Keep the first matching key, including for
  // non-canonical cell numbers in saved games.
  const byRow = new Map<number, Map<number, string>>();
  for (const key of Object.keys(p.built)) {
    const [r, c] = cellCoords(key);
    if (!Number.isFinite(r) || !Number.isFinite(c)) continue;
    let row = byRow.get(r);
    if (!row) byRow.set(r, (row = new Map()));
    if (!row.has(c)) row.set(c, key);
  }
  const matches: string[][] = [];
  for (let rotation = 0; rotation < 4; rotation++) {
    const transformed = pattern.shape.map(([r, c, color]) => {
      for (let i = 0; i < rotation; i++) {
        [r, c] = [c, -r];
      }
      return [r, c, color] as [number, number, string];
    });
    for (let row = -3; row <= 3; row++)
      for (let col = -3; col <= 3; col++) {
        const cells: string[] = [];
        let valid = true;
        for (const [r, c, color] of transformed) {
          const found = byRow.get(r + row)?.get(c + col);
          if (!found || p.built[found].used) {
            valid = false;
            break;
          }
          const card = FACILITY_BY_ID[p.built[found].cardId];
          if (
            card.special ||
            (card.color !== "wild" && !color.split("|").includes(card.color))
          ) {
            valid = false;
            break;
          }
          cells.push(found);
        }
        if (
          valid &&
          !matches.some(
            (m) => [...m].sort().join(",") === [...cells].sort().join(","),
          )
        )
          matches.push(cells);
      }
  }
  return matches;
}
export function createGame(
  players: { id: string; name: string }[],
  config: {
    expansion?: boolean;
    oripathy?: boolean;
    expert?: boolean;
    /** Trial rulings for three Oripathy roles; see pendingRulings. */
    pendingRulings?: boolean;
    /** Chosen fan cards; the ones with rules are shuffled into the pools. */
    fanCards?: string[];
    /** What this table plays differently; see scenario.ts. */
    rules?: TableRules;
    seed?: number;
    /**
     * Seat index of the first round's starting player (大总统). Defaults to
     * seat 0 so fixtures and tools stay reproducible; the server draws it at
     * random. Setup order, starting funds and the two-player second-seat
     * compensation all count from this seat, as at the physical table.
     */
    first?: number;
  } = {},
  /** Local campaign inheritance after dealing, before any opening decisions. */
  beforeOpening?: (state: GameState) => void,
): GameState {
  ensure(
    players.length >= 2 && players.length <= (ownMaps(config.fanCards) ? 6 : 4),
    "需要 2–4 位玩家",
  );
  ensure(
    new Set(players.map((p) => p.id)).size === players.length,
    "玩家席位重复",
  );
  const first = config.first ?? 0;
  ensure(
    Number.isInteger(first) && first >= 0 && first < players.length,
    "起始玩家席位无效",
  );
  // Seats in turn order from the starting player.
  const order = players.map((_, i) => players[(first + i) % players.length]);
  const expansion = !!config.expansion || !!config.oripathy;
  const fan = fanContent(config.fanCards);
  const [script] = scenarioIds(config.fanCards);
  if (config.rules) {
    const [wrong] = inspectRules(config.rules);
    ensure(
      !wrong,
      `规则设置有误，${ruleName(wrong?.at ?? "")}：${wrong?.text}`,
    );
  }
  const changed = tableRules(config.rules, config.fanCards);
  const [short] = shortages(config.rules, config, players.length);
  ensure(!short, short);
  const rules = rulesFor(changed, players.length);
  const out = barred(changed, fan.replaced);
  const board = boardOf(players.length, config.fanCards)!;
  const s: GameState = {
    rulesVersion: config.oripathy ? ORIPATHY_RULES_VERSION : RULES_VERSION,
    expansion,
    ...(changed ? { rules: structuredClone(changed) } : {}),
    ...(script ? { script } : {}),
    ...(fan.modRules.length ? { modRules: orderRules(fan.modRules) } : {}),
    ...(fan.commandSources.length
      ? { commandSources: fan.commandSources }
      : {}),
    ...(fan.entitySources.length ? { entitySources: fan.entitySources } : {}),
    ...(fan.statusSources.length ? { statusSources: fan.statusSources } : {}),
    ...(fan.economies.length ? { economies: fan.economies } : {}),
    ...(fan.modReactions.length ? { modReactions: fan.modReactions } : {}),
    ...(fan.modLinks.length ? { modLinks: fan.modLinks } : {}),
    ...(fan.replaced.length ? { replacedCards: fan.replaced } : {}),
    ...(fan.pieces.length ? { pieceKinds: fan.pieces, pieces: {} } : {}),
    ...(fan.allRoles.some((id) => fanRoleLasting(id)?.cityMove)
      ? { trackFanCityRemovals: true }
      : {}),
    ...(config.oripathy
      ? {
          oripathy: {
            expert: !!config.expert,
            entrepreneurs: [
              ...ENTREPRENEURS.map((v) => v.id)
                .filter((v) => !isFanId(v) && !out(v))
                .flatMap((v) => fan.swap(v, "expert")),
              ...fan.entrepreneurs,
            ],
            security: [],
            contracts: [],
            awards: awardPool({ script }),
            flows: FLOW_ROLES.map((v) => v.id),
            lock: null,
            gavial: null,
            ...(config.pendingRulings ? { pendingRulings: true } : {}),
            turn: 0,
            marketUnder: {},
          },
        }
      : {}),
    revision: 0,
    phase: "setup",
    round: 1,
    lap: 1,
    first,
    active: first,
    mainDone: false,
    mainRemaining: 1,
    extraOnly: false,
    roleBlocked: false,
    roleDualThisTurn: false,
    players: players.map((p, i) => ({
      id: p.id,
      name: p.name,
      seat: i,
      wallet: wallet(),
      city: null,
      ...(config.oripathy
        ? {
            coveredFlows: [],
            oripathy: {
              entrepreneur: null,
              dilemmas: [],
              markers: 0,
              gangSlots: [],
              awards: [],
              blueprint: [],
            },
          }
        : {}),
      hand: [...BASE_ROLES, ...(config.oripathy ? [AMIYA] : [])]
        .filter(
          (r) => !isFanId(r.id) && !out(r.id) && (expansion || !r.expansion),
        )
        .flatMap((r) => fan.swap(r.id, "roles")),
      discard: [],
      selected: null,
      revealed: false,
      built: { "7": { cardId: "core", used: false } },
      claims: [],
      enterprise: {},
      lab: 0,
      persistent: [],
      removed: [],
      privateRemoved: [],
      tokenLimit: rules.tokens,
      roleUsedThisTurn: false,
    })),
    board,
    sites: Object.fromEntries(
      [...board.nodes, ...board.roads].map((n) => [
        n.id,
        { resource: null, amount: 0, slots: Array(n.slots).fill(null) },
      ]),
    ),
    market: [],
    facilityDeck: [],
    extensions: ["extension-blue", "extension-yellow", "extension-red"],
    eventDecks: {},
    activeEnterprises: [],
    activeLab: null,
    enterpriseDeck: [],
    operativeDeck: [],
    patterns: [],
    randomState: (config.seed ?? 0x12345678) >>> 0 || 1,
    queue: [],
    scheduled: [],
    decision: null,
    log: [],
    firstOverride: null,
    finalScores: [],
    winners: [],
  };
  const goods = goodsOf(s);
  if (goods.length)
    for (const p of s.players)
      p.goods = Object.fromEntries(goods.map((v) => [v.id, v.start]));
  if (s.economies) economyStart(s);
  // Fan cards join the official ones, and as many as before stay in the game.
  // The rest go back to the box: nothing records or announces which.
  const blend = (official: string[], added: string[]) =>
    shuffle(s, [...official, ...added]).slice(0, official.length);
  s.facilityDeck = blend(
    FACILITIES.filter(
      (f) =>
        !isFanId(f.id) &&
        !out(f.id) &&
        f.id !== "core" &&
        !f.id.startsWith("extension-") &&
        (s.expansion || !f.expansion) &&
        (s.oripathy || !f.oripathy) &&
        !f.id.startsWith("o-urban-"),
    ).flatMap((f) =>
      fan
        .swap(f.id, "facilities")
        .flatMap((id) =>
          Array.from(
            { length: FACILITY_BY_ID[id].copies },
            (_, i) => `${id}@${i}`,
          ),
        ),
    ),
    fan.facilities,
  );
  refill(s);
  for (const tier of ["green", "yellow", "red"])
    s.eventDecks[tier] = shuffle(
      s,
      eventPool(
        s,
        tier,
        players.length,
        board.nodes.filter((n) => n.tier === tier).length,
      ),
    );
  const patternPool = (level: 1 | 2) =>
    PATTERNS.filter(
      (p) =>
        p.level === level &&
        !isFanId(p.id) &&
        !out(p.id) &&
        (s.oripathy || !p.oripathy),
    )
      .flatMap((p) => fan.swap(p.id, "patterns"))
      .concat(fan.patterns.filter((v) => PATTERN_BY_ID[v].level === level));
  s.patterns = s.expansion
    ? [
        ...shuffle(s, patternPool(1)).slice(0, rules.patterns[0]),
        ...shuffle(s, patternPool(2)).slice(0, rules.patterns[1]),
      ]
    : PATTERNS.filter(
        (p) => !p.expansion && !isFanId(p.id) && !out(p.id),
      ).flatMap((p) => fan.swap(p.id, "patterns"));
  if (s.expansion) {
    if (fan.allCompanies.length)
      s.companyDecks = Object.fromEntries(
        fan.allCompanies.map((c) => [
          c,
          Object.fromEntries(
            Object.entries(fanCompany(c)!.decks).map(([l, d]) => [
              l,
              shuffle(
                s,
                d.roles.map((r) => r.card.id),
              ),
            ]),
          ),
        ]),
      );
    s.enterpriseDeck = shuffle(s, [
      ...fan.companies,
      ...[
        ...VERIFIED_ENTERPRISES,
        ...(s.oripathy ? ["stonehoove", "maylander"] : []),
      ]
        .filter((c) => !out(c))
        .flatMap((c) => fan.swap(c, "company")),
    ]);
    s.operativeDeck = blend(
      [...OPERATIVES, ...(s.oripathy ? ORIPATHY_OPERATIVES : [])]
        .filter((r) => !out(r.id))
        .flatMap((r) => fan.swap(r.id, "roles")),
      fan.roles,
    );
    if (s.oripathy?.expert)
      s.queue.push(
        ...[...order].reverse().map((p) => task("o:entrepreneur-draft", p.id)),
      );
    const shown = companiesShown(players.length, s.enterpriseDeck.length);
    s.queue.push(
      ...order.map((p) =>
        task("draft-company", p.id, {
          count: players.length === 2 ? 2 : 1,
          // With too few left in the game, everybody sees fewer.
          ...(shown < (players.length === 2 ? 4 : 2) ? { shown } : {}),
        }),
      ),
      task("finalize-companies", order[0].id),
    );
  }
  // Starting roles that are out already count as put back.
  const trim = Math.max(
    0,
    (s.oripathy ? 3 : 2) - BASE_ROLES.filter((r) => out(r.id)).length,
  );
  for (const p of order) {
    s.queue.push(task("initial-node", p.id));
    // Founders p.23 §2: the second player may place after their opening event.
    if (players.length === 2 && p === order[1])
      s.queue.push(task("place", p.id, { count: 1, secondSeat: true }));
    if (s.expansion && trim)
      s.queue.push(task("trim-hand", p.id, { count: trim }));
  }
  s.queue.push(task("start-round", order[0].id));
  log(s, null, "企业家们抵达第 105 号拓荒区。");
  const differences = ruleDifferences(changed, players.length);
  if (differences.length)
    log(
      s,
      null,
      `本局改了规则：${differences.map((v) => `${v.label} ${v.to}`).join("；")}`,
    );
  beforeOpening?.(s);
  advance(s);
  return s;
}

function entrySteps(
  s: GameState,
  id: string,
  cardId: string,
  cell: string,
): Step[] {
  const p = player(s, id);
  const card = FACILITY_BY_ID[cardId];
  if (card.effect === "o-rhodes-office") return [task("o:rhodes-office", id)];
  if (card.effect.startsWith("o-urban-"))
    return [task("o:urban-entry", id, { cardId })];
  switch (card.effect) {
    case "none":
    case "o-settlement":
      return [];
    case "rock7":
      return [gain(id, { rock: 7 })];
    case "ore6":
      return [gain(id, { ore: 6 })];
    case "iron4":
      return [gain(id, { iron: 4 })];
    case "basic5":
      return [task("allocate", id, { count: 5, resources: BASIC })];
    case "place2":
      return [task("place", id, { count: 2 })];
    case "replace-or-place":
      return [task("mercenary-choice", id)];
    case "first-player":
      return [task("override-first", id)];
    case "build":
      return [task("build", id)];
    case "extend":
      return [task("extend", id)];
    case "adjacent-cash": {
      // The reference point is the core tower, not the entering facility.
      // Only visible facilities participate in adjacency (Infected p.6).
      const cores = Object.keys(p.built).filter(
        (k) => p.built[k].cardId === "core",
      );
      const n = Object.keys(p.built).filter((k) => {
        const [a, b] = cellCoords(k);
        return cores.some((core) => {
          const [r, c] = cellCoords(core);
          return Math.abs(a - r) + Math.abs(b - c) === 1;
        });
      }).length;
      return [gain(id, { cash: n * 4 })];
    }
    case "copy-entry":
      return [task("copy-entry", id, { cell })];
    case "trade":
      return [
        task("sell", id, { prices: { rock: 3, ore: 3, iron: 4, prime: 15 } }),
      ];
    case "free-move":
      return [task("city", id, { free: true, placeRoad: true })];
    case "remove-move-explore":
      return [task("garage", id)];
    case "enterprise":
      return [task("trigger", id)];
    default: {
      const fan = fanEntry(s, id, cardId, cell, fanRuntime(s));
      if (!fan) throw new RuleError("设施效果未注册");
      return fan;
    }
  }
}
function roleSteps(
  s: GameState,
  id: string,
  roleId: string,
  mode: string,
): Step[] {
  const strategy = mode === "strategy";
  const p = player(s, id);
  const addition = oripathyRoleSteps(roleId, strategy, id, { task, gain });
  if (addition) return addition;
  switch (roleId) {
    case "liskarm":
      return strategy
        ? [
            task("place", id, { count: 2 }),
            task("schedule", id, {
              at: "cleanup",
              step: task("remove", id, {
                count: 1,
                who: "self",
                source: `${ROLE_BY_ID.liskarm.name} · 策略`,
              }),
            }),
          ]
        : [
            task("conditional", id, {
              cost: { cash: 3 },
              steps: [task("replace", id)],
            }),
          ];
    case "elysium":
      return strategy
        ? [task("least-resource", id)]
        : [
            task("conditional", id, {
              cost: { ore: 3 },
              steps: [task("city", id, { free: true, requiredOwn: true })],
            }),
          ];
    case "texas":
      return strategy
        ? [
            gain(id, { cash: 12 }),
            task("market-remove", id, { count: 1, bottom: true }),
          ]
        : [
            task("conditional", id, {
              cost: { cash: 3 },
              steps: [
                task("remove", id, { count: 1, who: "any" }),
                task("shift", id, { count: 2 }),
              ],
            }),
          ];
    case "cannott":
      return strategy
        ? [
            task("sell", id, {
              prices: { rock: 3, ore: 3, iron: 4, prime: 15 },
            }),
          ]
        : [
            task("forced-sale", id, { all: true, price: 2 }),
            gain(id, { score: 1 }),
          ];
    case "tinman":
      return strategy
        ? [
            gain(id, { score: 1 }),
            task("conditional", id, {
              cost: { cash: 12 },
              steps: [gain(id, { prime: 1 })],
            }),
            task("conditional", id, {
              cost: { cash: 15 },
              steps: [gain(id, { prime: 1 })],
            }),
          ]
        : [task("recall", id)];
    case "mountain":
      return strategy
        ? [task("public-road", id), gain(id, { score: 1 })]
        : [
            task("conditional", id, {
              cost: { cash: 2 },
              steps: [task("upgrade-trigger", id)],
            }),
          ];
    case "mlynar":
      return strategy
        ? [task("upgrade", id, { all: true }), task("trigger", id)]
        : [task("upgrade", id), gain(id, { rock: 1, ore: 1, iron: 1 })];
    case "w":
      return strategy
        ? [
            task("place", id, { count: 3 }),
            task("schedule", id, {
              at: "cleanup",
              step: task("remove", id, {
                count: 2,
                who: "self",
                source: `${ROLE_BY_ID.w.name} · 策略`,
              }),
            }),
          ]
        : [
            task("conditional", id, {
              cost: { cash: 4 },
              steps: [
                task("different-opponents", id, { count: 2 }),
                task("retire-role", id, { role: roleId }),
              ],
            }),
          ];
    case "kaltsit":
      return strategy
        ? [task("upgrade", id, { count: 2 }), gain(id, { score: 1 })]
        : [
            task("trigger-all-company", id),
            task("retire-role", id, { role: roleId }),
          ];
    case "closure":
      // Card face: 获得 1/1/1；选择 1 家企业，触发企业特效（△ icon）.
      return strategy
        ? [gain(id, { rock: 1, ore: 1, iron: 1 }), task("trigger", id)]
        : [
            task("persistent", id, { role: roleId, markers: 0 }),
            task("market-remove", id, {
              count: 2,
              stash: roleId,
              different: true,
              upTo: true,
            }),
          ];
    case "dorothy":
      return strategy
        ? [
            task("remove", id, { count: 2, who: "self" }),
            task("place", id, { count: 3 }),
          ]
        : [task("persistent", id, { role: roleId, markers: 4 })];
    case "silverash":
      return strategy
        ? [task("forced-sale", id, { price: 4 }), gain(id, { score: 1 })]
        : [
            ...s.players.map((other) =>
              task("remove", id, { count: 1, who: other.id }),
            ),
            ...(s.legacyCards032 && s.settled032 !== "silverash"
              ? []
              : [task("place", id, { count: 2 })]),
            task("retire-role", id, { role: roleId }),
          ];
    case "mudrock":
      return strategy
        ? [
            task("conditional", id, {
              cost: { rock: 1 },
              steps: [task("build", id)],
            }),
          ]
        : [task("persistent", id, { role: roleId, markers: 0 })];
    case "passenger":
      return strategy
        ? [task("forced-take", id)]
        : [task("persistent", id, { role: roleId, markers: 5 })];
    case "eunectes":
      return strategy
        ? [task("city", id, { free: true, eunectes: true })]
        : [
            task("market-remove", id, {
              count: 2,
              different: true,
              upTo: true,
            }),
            gain(id, { iron: 3 }),
          ];
    default: {
      const fan = fanRoleSteps(s, id, roleId, strategy, fanRuntime(s));
      if (!fan) throw new RuleError("角色效果未注册");
      return fan;
    }
  }
}
function sharedLevel(s: GameState, p: Player, c: string) {
  return s.players.reduce(
    (level, owner) =>
      Math.max(
        level,
        fanExpert(owner.oripathy?.entrepreneur)?.sharedLevel?.(
          s,
          owner,
          p,
          c,
        ) ?? 0,
      ),
    p.enterprise[c] ?? 0,
  );
}
function enterpriseSteps(
  s: GameState,
  id: string,
  company: string,
  level: number,
): Step[] {
  return [
    ...enterpriseEffectSteps(s, id, company, level),
    ...s.players.flatMap((v) =>
      expertStep(v, "triggered", { actor: id, company, level }),
    ),
    ...watchSteps(s.players, id, "triggered", { company, level }),
    ...(fanHasReactions(player(s, id))
      ? [task("fan-role-event", id, { event: { kind: "triggered" } })]
      : []),
  ];
}
function enterpriseEffectSteps(
  s: GameState,
  id: string,
  company: string,
  level: number,
): Step[] {
  const p = player(s, id);
  if (fanCompany(company))
    return companyEffect(s, id, company, level, fanRuntime(s));
  if (s.oripathy) {
    if (company === "rhodes" && level === 3) return [task("rhodes-recall", id)];
    if (company === "rhodes" && level === 4) return [];
    if (company === "stonehoove")
      return level === 1
        ? [task("remove", id), task("o:security-first", id)]
        : level === 2
          ? [
              task("o:security-place", id, { count: 2 }),
              task("o:security-upgrade", id),
            ]
          : level === 4
            ? [task("o:security-fourth", id)]
            : [];
    if (company === "maylander")
      return level === 1
        ? [
            gain(id, { cash: 4 }),
            task("allocate", id, { count: 2, resources: BASIC }),
          ]
        : level === 2
          ? [task("explore", id), task("remove", id, { who: "self" })]
          : level === 3
            ? [
                task("conditional", id, {
                  cost: { iron: 4 },
                  steps: [gain(id, { score: 2 })],
                }),
              ]
            : [];
  }
  if (company === "rhodes") {
    if (level === 1) return [task("upgrade", id, { exclude: company })];
    if (level === 2)
      return [
        task("place", id, {
          count: 1,
          targets: s.board.roads.map((r) => r.id),
        }),
        task("rhodes-road-income", id),
      ];
    if (level === 4) return [task("rhodes-recall", id)];
  }
  if (company === "heide") {
    if (level === 1) return [gain(id, { rock: 4 })];
    if (level === 2)
      return [
        task("conditional", id, {
          cost: { rock: 2 },
          steps: [gain(id, { cash: 15 })],
        }),
      ];
    if (level === 4)
      return [
        task("conditional", id, {
          cost: { rock: 6 },
          steps: [
            task("refresh-market", id),
            task("build", id, { free: true, marketOnly: true }),
          ],
        }),
      ];
  }
  if (company === "rhine") return [task("switch-lab", id)];
  if (company === "bank") {
    if (level === 1) return [gain(id, { cash: 8 })];
    if (level === 3)
      return [
        gain(id, { cash: 20 }),
        ...s.players
          .filter((v) => v.id !== id)
          .map((v) => gain(v.id, { cash: 4 })),
      ];
    if (level === 4)
      return [
        gain(id, { score: 1 }),
        task("opponent-loss", id, { reward: { score: 1 } }),
      ];
  }
  if (company === "raythean") {
    if (level === 1) return [gain(id, { ore: 3 })];
    if (level === 3)
      return [
        task("conditional", id, {
          cost: { ore: 2 },
          steps: [task("build", id)],
        }),
      ];
    if (level === 5)
      return [
        task("build", id, { source: "deck" }),
        task("shuffle-facilities", id),
      ];
  }
  if (company === "mama") {
    if (level === 2)
      return [
        task("conditional", id, {
          cost: { score: 1 },
          steps: [gain(id, { cash: 20 })],
        }),
      ];
    if (level === 3) return [gain(id, { score: 1 })];
    if (level === 4)
      return [
        task("conditional", id, {
          cost: { cash: 25 },
          steps: [gain(id, { score: 3 })],
        }),
      ];
  }
  if (company === "blacksteel") {
    if (level === 1) return [task("blacksteel-action", id, { count: 1 })];
    if (level === 2) return [task("shift", id, { count: 2 })];
    if (level === 4) return [task("blacksteel-action", id, { count: 2 })];
  }
  if (company === "rim") {
    if (level === 1) return [gain(id, { rock: 1, ore: 1, iron: 1 })];
    if (level === 2)
      return [
        task("conditional", id, {
          cost: { cash: 4 },
          steps: [task("replace", id, { resourceOnly: true })],
        }),
      ];
    if (level === 4)
      return [
        task("conditional", id, {
          cost: { score: 1 },
          steps: [task("harvest", id)],
        }),
      ];
  }
  return [];
}
function unlocked(company: string, level: number, oripathy = false): boolean {
  if (fanCompany(company)) return !!fanCompany(company)?.effects[level];
  if (oripathy && company === "rhodes") return [1, 2, 3].includes(level);
  if (oripathy && company === "stonehoove") return [1, 2, 4].includes(level);
  if (oripathy && company === "maylander") return [1, 2, 3].includes(level);
  return (
    (
      {
        rhodes: [1, 2, 4],
        heide: [1, 2, 4],
        rhine: [1],
        bank: [1, 3, 4],
        raythean: [1, 3, 5],
        mama: [2, 3, 4],
        blacksteel: [1, 2, 4],
        rim: [1, 2, 4],
      } as Record<string, number[]>
    )[company]?.includes(level) ?? false
  );
}
function originalLabSteps(
  id: string,
  name: string,
  reward: OriginalLabReward,
): Step[] {
  const effects: Step[] = [];
  if (reward.gain) effects.push(gain(id, reward.gain));
  if (reward.effect === "build")
    effects.push(
      task("build", id, {
        free: reward.free,
        maximumCashPrice: reward.maximumCashPrice,
        marketOnly: reward.free === true,
      }),
    );
  else if (reward.effect === "choose-place-or-remove")
    effects.push(
      task("blacksteel-action", id, {
        count: reward.count,
        sourceName: `莱茵生命 · ${name}`,
      }),
    );
  else if (reward.chooseOne) effects.push(task("rhine-defense-choice", id));
  else if (reward.effect === "downgrade-and-reward")
    effects.push(task("rhine-structural-downgrade", id));
  else ensure(!reward.effect, "科室效果尚无对应处理器");
  return effects;
}
function upgradeReward(
  s: GameState,
  id: string,
  company: string,
  level: number,
): Step[] {
  if (fanCompany(company)?.decks[level])
    return [task("company-draw", id, { company, level })];
  if (fanCompany(company))
    return companyReward(s, id, company, level, fanRuntime(s));
  if (s.oripathy && company === "rhodes")
    return level === 4
      ? [task("operative-draw", id, { select: true })]
      : level === 5
        ? [gain(id, { score: 2 })]
        : [];
  if (s.oripathy && company === "stonehoove")
    return level === 3
      ? [gain(id, { score: 1 })]
      : level === 5
        ? [
            gain(id, { prime: 1 }),
            task("o:security-place", id),
            task("o:security-contract", id),
          ]
        : [];
  if (s.oripathy && company === "maylander")
    return level === 4
      ? [task(s.script ? "award-select" : "o:award-select", id)]
      : level === 5
        ? [gain(id, { score: 2 })]
        : [];
  if (company === "rhodes" && [3, 5].includes(level))
    return [task("operative-draw", id)];
  if (company === "rhine")
    return [task("rhine-reward", id, { lab: s.activeLab, level })];
  const scores: Record<string, Record<number, number>> = {
    rhodes: {},
    heide: { 3: 1, 5: 2 },
    bank: { 5: 3 },
    raythean: { 2: 1, 4: 1 },
    mama: { 5: 3 },
    blacksteel: { 3: 1, 5: 1 },
    rim: { 3: 1, 5: 2 },
  };
  return scores[company]?.[level]
    ? [gain(id, { score: scores[company][level] })]
    : [];
}

function reducedBuildCosts(cost: Reward, count: number): Reward[] {
  const rock = cost.rock ?? 0;
  const ore = cost.ore ?? 0;
  const iron = cost.iron ?? 0;
  const total = Math.min(count, rock + ore + iron);
  const costs: Reward[] = [];
  for (let r = 0; r <= Math.min(rock, total); r++)
    for (let o = 0; o <= Math.min(ore, total - r); o++) {
      const i = total - r - o;
      if (i <= iron)
        costs.push({ ...cost, rock: rock - r, ore: ore - o, iron: iron - i });
    }
  return costs;
}
/** Other ways to pay for a facility the entrepreneurs at the table offer. */
const paySwaps = (s: GameState, id: string, facility: string): PaySwap[] =>
  s.players.flatMap(
    (v) =>
      fanExpert(v.oripathy?.entrepreneur)?.swaps?.(v, s, id, facility) ?? [],
  );
/** 马丁's 第 5 回合 rule in the same form, for when others offer some too. */
const subsidyOf = (owner: Player, source: string): PaySwap => ({
  index: -1,
  owner: owner.id,
  source,
  pay: { cash: 1 },
  for: { basic: 1 },
  most: 1,
});
/** What a fan entrepreneur's own rules get to work with. */
const expertContext = (s: GameState, p: Player): FanContext =>
  context(
    FAN_MODULES.find((m) => m.expert?.id === p.oripathy?.entrepreneur)!,
    s,
    p.id,
    fanRuntime(s),
  );
function extraBuildSiteName(p: Player) {
  return (
    fanExpert(p.oripathy?.entrepreneur)?.presentation?.buildSite?.name ??
    "额外建设位置"
  );
}
/** Public choices for the actor's ordinary build, without executing the action. */
export function buildChoices(s: GameState, id: string): LegalAction[] {
  return buildOptions(s, id, {}).map((o) => ({
    id: o.id,
    label: o.label,
    group: "choice",
    command: { type: "choose", optionId: o.id },
  }));
}
function buildOptions(
  s: GameState,
  id: string,
  data: Record<string, any>,
): Option[] {
  const p = player(s, id);
  const cards: string[] =
    data.source === "special"
      ? data.cards
      : data.source === "deck"
        ? s.facilityDeck
        : data.source === "blueprint"
          ? (p.oripathy?.blueprint ?? [])
          : s.market;
  const stash = data.marketOnly ? [] : p.persistent.flatMap((v) => v.stash);
  const pool = [
    ...cards,
    ...(data.source === "deck" || data.source === "blueprint" ? [] : stash),
    // 马丁's blueprints are not supply: only his 第 5 回合 B 面 (source
    // "blueprint") builds from them.
    ...(s.oripathy?.openBlueprints && !data.marketOnly && !data.source
      ? (p.oripathy?.blueprint ?? [])
      : []),
  ];
  const options: Option[] = [];
  const city = allBuilt(p).map((v) => FACILITY_BY_ID[v.cardId]);
  const priceLimit = override(s, "price", Infinity, id);
  const capacity = override(s, "capacity", 12, id);
  const availableCells = freeCells(p).filter((cell) => Number(cell) < capacity);
  const cashCut = override(s, "cut", 0, id);
  const cashDiscount =
    (Number(data.cashDiscount) > 0 ? Number(data.cashDiscount) : 0) + cashCut;
  const substitutes = !data.free && s.modRules ? substitute(s, id) : [];
  for (const instance of [...new Set(pool)]) {
    const cardId = instance.split("@")[0];
    const card = FACILITY_BY_ID[cardId];
    if (!card || card.id === "core" || card.id.startsWith("extension-"))
      continue;
    if (
      typeof data.maximumCashPrice === "number" &&
      card.cashCost > data.maximumCashPrice
    )
      continue;
    if (
      uniqueConflict(p.built, card.id) ||
      (card.unique &&
        fanExpert(p.oripathy?.entrepreneur)
          ?.storedFacilities?.(p)
          .some((id) => FACILITY_BY_ID[id].name === card.name))
    )
      continue;
    if (card.cashCost > priceLimit) continue;
    if ((data.nonWild || data.colouredOnly) && card.color === "wild") continue;
    const charge = data.free ? undefined : economyBuild(s, p, cardId);
    if (charge && !charge.open) continue;
    const stack = fanExpert(p.oripathy?.entrepreneur)?.stack;
    const stackable =
      p.oripathy?.entrepreneur === "martin" &&
      !data.nonWild &&
      occupied(s, "self", id).length
        ? Object.keys(p.built).filter(
            (cell) => card.points > FACILITY_BY_ID[p.built[cell].cardId].points,
          )
        : stack && !data.nonWild
          ? Object.keys(p.built).filter((cell) =>
              stack.allowed(s, p, card, FACILITY_BY_ID[p.built[cell].cardId]),
            )
          : [];
    const slot = fanExpert(p.oripathy?.entrepreneur)?.buildingSlot?.(p, s);
    const swaps = data.free ? [] : paySwaps(s, id, cardId);
    if (substitutes.length) swaps.push(...substitutes);
    for (const cell of [
      ...availableCells,
      ...stackable,
      ...(slot && !card.special && (!data.nonWild || s.legacyPhonePlacement)
        ? ["instruction"]
        : []),
    ])
      for (const mode of data.free ? ["free"] : ["resources", "cash"]) {
        const cost: Reward =
          mode === "free"
            ? {}
            : fanCost(
                cardId,
                mode === "cash"
                  ? { cash: card.cashCost }
                  : buildCost(p, cardId),
                city,
              );
        const discount =
          s.players.some(
            (v) =>
              v.id !== id &&
              v.oripathy?.entrepreneur === "martin" &&
              hasDilemma(v, 5),
          ) && mode === "resources";
        const subsidy =
          mode === "resources" && !discount
            ? s.players.find(
                (v) =>
                  v.id !== id &&
                  fanExpert(v.oripathy?.entrepreneur)?.subsidy?.(v, s),
              )
            : undefined;
        const altered =
          mode === "cash" && cashDiscount > 0
            ? {
                ...cost,
                cash: Math.max(0, (cost.cash ?? 0) - cashDiscount),
              }
            : cost;
        const reduced =
          mode === "resources" && Number(data.basicDiscount) > 0
            ? reducedBuildCosts(altered, Number(data.basicDiscount)).flatMap(
                (cost) =>
                  discount || subsidy
                    ? discountCosts(p, cost, canPay)
                    : canPay(p, cost)
                      ? [cost]
                      : [],
              )
            : null;
        const discounted =
          (discount || subsidy) && !reduced
            ? discountCosts(p, altered, canPay)
            : [];
        const ways = swaps.length
          ? (mode === "resources" && Number(data.basicDiscount) > 0
              ? reducedBuildCosts(altered, Number(data.basicDiscount))
              : [altered]
            )
              .flatMap((v) =>
                payWays(v, [
                  ...swaps,
                  ...(discount
                    ? [
                        subsidyOf(
                          s.players.find(
                            (o) =>
                              o.id !== id &&
                              o.oripathy?.entrepreneur === "martin",
                          )!,
                          "马丁",
                        ),
                      ]
                    : subsidy
                      ? [
                          subsidyOf(
                            subsidy,
                            fanExpert(subsidy.oripathy!.entrepreneur)!.name,
                          ),
                        ]
                      : []),
                ]),
              )
              .map((way) =>
                mode === "resources" && cashCut && way.swap?.index === -2
                  ? {
                      ...way,
                      cost: {
                        ...way.cost,
                        cash: Math.max(0, (way.cost.cash ?? 0) - cashCut),
                      },
                    }
                  : way,
              )
              .filter((v) => canPay(p, v.cost))
          : null;
        if (
          ways
            ? !ways.length
            : reduced
              ? !reduced.length
              : !canPay(p, altered) && !discounted.length
        )
          continue;
        const paymentLabel =
          s.modRules && ways
            ? ways.length === 1
              ? moneyText(ways[0].cost)
              : "选择付款 · " +
                ways
                  .slice(0, 3)
                  .map((v) => moneyText(v.cost))
                  .join(" / ") +
                (ways.length > 3 ? " 等" : "")
            : reduced && reduced.length > 1
              ? "选择减免后的付款"
              : moneyText(reduced?.[0] ?? altered);
        const construct = task("construct", id, {
          instance,
          cell,
          source: p.oripathy?.blueprint.includes(instance)
            ? "blueprint"
            : (data.source ?? "market"),
          stack: !!p.built[cell],
          mortgage: data.mortgage || false,
        });
        const finish = p.built[cell]
          ? stack
            ? stack.steps(expertContext(s, p), construct)
            : [task("o:stack-payment", id, { construct })]
          : [construct];
        options.push(
          option(
            `${instance}:${cell}:${mode}`,
            `${card.name} → ${cell === "instruction" ? extraBuildSiteName(p) : "城市 " + (Number(cell) + 1)} · ${paymentLabel}${charge ? " + " + charge.text : ""}${p.built[cell] ? (stack ? (stack.note ? `（叠建另${stack.note}）` : "（叠建）") : "（叠建另移除自己的一个影响力）") : ""}`,
            [
              ...(charge ? [task("economy-payment", id, charge.charge)] : []),
              ...(ways
                ? ways.length > 1 || ways[0].swap
                  ? [
                      task("swap-payment", id, {
                        ways,
                        facility: cardId,
                        steps: finish,
                      }),
                    ]
                  : [pay(id, ways[0].cost), ...finish]
                : reduced && reduced.length > 1
                  ? [
                      task("reduced-build-payment", id, {
                        costs: reduced,
                        steps: finish,
                        source:
                          data.note ??
                          (subsidy
                            ? `${fanExpert(subsidy.oripathy!.entrepreneur)!.name}的补贴`
                            : undefined),
                      }),
                    ]
                  : reduced
                    ? [pay(id, reduced[0]), ...finish]
                    : discount
                      ? [
                          task("o:build-payment", id, {
                            cost: altered,
                            steps: finish,
                          }),
                        ]
                      : subsidy
                        ? [
                            task("subsidy-payment", id, {
                              cost: altered,
                              source: fanExpert(subsidy.oripathy!.entrepreneur)!
                                .name,
                              steps: finish,
                            }),
                          ]
                        : [pay(id, altered), ...finish]),
            ],
            undefined,
            card.image,
          ),
        );
      }
  }
  return options;
}
function cityOptions(
  s: GameState,
  id: string,
  data: Record<string, any>,
): Option[] {
  const p = player(s, id);
  if (!p.city) return [];
  const oreCost = Number(
    data.oreCost ?? rulesFor(s.rules, s.players.length).cityCost,
  );
  if (!data.free && !canPay(p, { ore: oreCost })) return [];
  return roadsFor(s, p.city).flatMap((r) =>
    r.nodes
      .filter(
        (n) =>
          n !== p.city &&
          nodeOpen(s, n) &&
          !s.players.some((v) => v.id !== id && v.city === n) &&
          !paulBlocksCityMove(s, n) &&
          !blocksCity(s, n) &&
          (!data.requiredOwn || s.sites[n].slots.includes(id)),
      )
      .map((n) =>
        option(
          `${r.id}:${n}`,
          `${n} · ${data.free ? "免费" : `${oreCost} 源石`}`,
          [
            ...(data.free ? [] : [pay(id, { ore: oreCost })]),
            task("relocate", id, {
              to: n,
              road: r.id,
              placeRoad: !!data.placeRoad,
              eunectes: !!data.eunectes,
            }),
          ],
          n,
        ),
      ),
  );
}
/** 复合动力系统: 1 源石 and 3 源岩/异铁 in any mix, named by its 源岩. */
function compositeCost(rock: number): Reward {
  return { ore: 1, rock, iron: 3 - rock };
}
function compositePayments(p: Player) {
  return [0, 1, 2, 3].filter((rock) => canPay(p, compositeCost(rock)));
}
function exploreOptions(s: GameState, id: string): Option[] {
  const p = player(s, id);
  if (!p.city) return [];
  return s.board.nodes
    .filter((n) => !s.sites[n.id].resource && nodeOpen(s, n.id))
    .flatMap((n) => {
      const route = routeTo(s, id, n.id);
      return route.cost <= p.wallet.cash
        ? [
            option(
              n.id,
              `${n.id} · 路费 ${route.cost} 金券`,
              [
                ...tollSteps(s, id, route.roads),
                task("discover", id, { node: n.id, place: true }),
              ],
              n.id,
            ),
          ]
        : [];
    });
}

function playerOrder(s: GameState) {
  return s.players.map(
    (_, i) => s.players[(s.first + i) % s.players.length].id,
  );
}

const COVERING = [
  "select-role",
  "select-role-at",
  "o:cover-flow",
  "o:cover-flow-at",
];
/** Drain only this seat's planning steps. Payments and rewards wait at the barrier. */
function advanceParallelChoice(s: GameState, id: string) {
  const phase = s.parallel!;
  const entry = phase.players[id];
  const continuation = s.queue;
  s.queue = entry.queue;
  s.decision = entry.decision;
  let iterations = 0;
  while (!s.decision && s.queue.length) {
    ensure(++iterations < 10000, "选择步骤超过上限");
    const step = s.queue.shift()!;
    if (
      phase.kind === "harvest" &&
      ["pay", "gain", "gain-goods"].includes(step.kind)
    ) {
      entry.effects.push(step);
      continue;
    }
    if (
      phase.kind !== "harvest" &&
      phase.kind !== "together" &&
      !COVERING.includes(step.kind) &&
      (!step.kind.startsWith("fan:") || step.data?.deferCovered === true)
    ) {
      // A lasting card may do something when a role is covered. What reaches
      // beyond one's own cards waits until everybody has covered theirs.
      entry.effects.push(step);
      continue;
    }
    ensure(
      (phase.kind === "harvest"
        ? ["harvest", "toll"]
        : phase.kind === "together"
          ? ["together-ask", "together-answer"]
          : COVERING
      ).includes(step.kind) ||
        (phase.kind !== "harvest" &&
          phase.kind !== "together" &&
          step.kind.startsWith("fan:")),
      "并行阶段出现了不适用的效果",
    );
    execute(s, step);
  }
  entry.queue = s.queue;
  entry.decision = s.decision;
  if (entry.decision) entry.decision.private = true;
  entry.ready = !entry.decision && !entry.queue.length;
  s.queue = continuation;
  s.decision = null;
  if (entry.ready && phase.kind === "harvest")
    log(s, id, "已确认采集与路费方案");
}

function syncParallel(s: GameState) {
  const phase = s.parallel!;
  // Keep a representative decision for saved-game tooling and serial simulations.
  // Player views and commands always use the requesting seat's own decision.
  s.decision =
    phase.order.map((id) => phase.players[id].decision).find(Boolean) ?? null;
  if (phase.order.some((id) => !phase.players[id].ready)) return;
  s.parallel = null;
  s.decision = null;
  if (phase.kind === "harvest") {
    log(s, null, "所有玩家已确认采集方案，按大总统起始顺序结算路费与资源");
    prepend(
      s,
      phase.order.flatMap((id) => phase.players[id].effects),
    );
  }
  if (phase.kind !== "harvest" && phase.kind !== "together")
    prepend(
      s,
      phase.order.flatMap((id) => phase.players[id].effects),
    );
  if (phase.kind === "together" && phase.then) {
    const { then } = phase;
    const answers = Object.fromEntries(
      phase.order
        .filter((id) => phase.players[id].answer !== undefined)
        .map((id) => [id, phase.players[id].answer]),
    );
    prepend(s, [
      {
        ...then,
        data: {
          ...then.data,
          v: { ...(then.data?.v as object), [phase.as!]: answers },
        },
      },
    ]);
  }
}

function beginParallel(
  s: GameState,
  kind: ParallelPhase["kind"],
  steps = playerOrder(s).map((id) => task(kind, id)),
  current?: Decision,
  more?: Pick<ParallelPhase, "title" | "then" | "as">,
) {
  const order = playerOrder(s);
  s.parallel = {
    id: `${s.round}:${kind}:${s.revision}`,
    kind,
    ...more,
    order,
    players: Object.fromEntries(
      order.map((id) => [
        id,
        {
          revision: 0,
          ready:
            !steps.some((step) => step.actor === id) &&
            current?.playerId !== id,
          decision: current?.playerId === id ? current : null,
          queue: steps.filter((step) => step.actor === id),
          effects: [],
        },
      ]),
    ),
  };
  for (const id of order)
    if (!s.parallel.players[id].ready) advanceParallelChoice(s, id);
  syncParallel(s);
}

/** Skip an obsolete on-map payment still pending in a saved decision. */
function restoreDilemmaMarkers(saved: GameState): GameState {
  const current = withoutStaleDilemmaMarkers(saved);
  const decision = current.decision;
  if (decision?.kind !== "o:dilemma-marker" || !decision.options.length)
    return current;
  const p = player(current, decision.playerId);
  if (
    !decision.options.every(
      ({ steps }) =>
        steps.length === 1 &&
        steps[0].kind === "o:dilemma-marker-at" &&
        obsoleteDilemmaMarker(p, Number(steps[0].data?.round)),
    )
  )
    return current;
  const s = current === saved ? structuredClone(saved) : current;
  s.decision = null;
  advance(s);
  return s;
}

// Older saves materialized private plans alongside supply in the pending menu.
// Filter those entries before both projection and validation. Once a construction
// has been selected (e.g. stack payment), its saved steps must stay intact.
function restoreBuildChoice(saved: GameState): GameState {
  const d = saved.decision;
  if (
    !d ||
    (d.kind !== "build" && d.kind !== "o:mortgage-build") ||
    d.blueprintOnly ||
    saved.oripathy?.openBlueprints
  )
    return saved;
  const plans = player(saved, d.playerId).oripathy?.blueprint;
  if (!plans?.length) return saved;
  const options = d.options.filter((o) => !plans.includes(o.id.split(":")[0]));
  if (options.length === d.options.length) return saved;
  if (options.length) return { ...saved, decision: { ...d, options } };
  // Pre-flag 5B menus only contain plans. A nested ability can retain the
  // enclosing cause, so also recognize the activation just before its fee.
  const fee = saved.log.at(-1);
  const activation = saved.log.at(-2);
  if (
    d.kind === "build" &&
    (saved.cause?.text === "马丁 · 建设图纸" ||
      (activation?.actor === d.playerId &&
        activation.text.endsWith("→ 马丁 · 建设图纸") &&
        fee?.actor === d.playerId &&
        fee.text === "支付 2 金券"))
  )
    return saved;
  const s = structuredClone(saved);
  s.decision = null;
  if (
    s.cause?.text === "建设" &&
    s.cause.actor === d.playerId &&
    !s.queue.length
  )
    grantMain(s, false);
  advance(s);
  return s;
}

/** Rebuild only uncommitted Agnes menus. Historical commands keep their stored cost. */
function restoreCleanupChoice(saved: GameState): GameState {
  const d = saved.decision;
  if (
    saved.legacyCards032 ||
    !d ||
    (d.kind !== "o:entrepreneur-cleanup" && d.kind !== "o:cleanup-tactical")
  )
    return saved;
  const p = player(saved, d.playerId);
  if (p.oripathy?.entrepreneur !== "agnes" || !hasDilemma(p, 5, "B"))
    return saved;
  const stale =
    d.kind === "o:cleanup-tactical"
      ? d.options.some((o) =>
          o.steps.some(
            (step) => step.kind === "o:markers-spend" && step.data?.count === 2,
          ),
        )
      : d.options.some(
          (o) => o.id === "tactical" && o.steps[0]?.data?.cost !== 1,
        ) ||
        (p.oripathy.markers === 1 &&
          !d.options.some((o) => o.id === "tactical") &&
          p.oripathy.dilemmas.some((v) => v.marker && !v.used && v.round <= 5));
  if (!stale) return saved;
  const s = structuredClone(saved);
  s.decision = null;
  prepend(s, [task(d.kind, d.playerId)]);
  advance(s);
  return s;
}

const SECOND_SEAT_TITLE = "双人局 · 后手可放置 1 个影响力";
const skipOpeningPlacement = () => option("skip", "不放置", []);

// Older saves queued this mandatory placement just before round one. Leave
// completed choices and replay order intact, but let a pending choice pass.
function restoreSecondSeatChoice(saved: GameState): GameState {
  const d = saved.decision;
  if (
    saved.legacySecondSeat ||
    saved.phase !== "setup" ||
    saved.players.length !== 2 ||
    d?.kind !== "place" ||
    d.playerId === saved.players[saved.first].id ||
    saved.queue[0]?.kind !== "start-round" ||
    d.options.some((o) => o.id === "skip")
  )
    return saved;
  return {
    ...saved,
    decision: {
      ...d,
      title: SECOND_SEAT_TITLE,
      options: [...d.options, skipOpeningPlacement()],
    },
  };
}

/** Upgrade pending legacy rounds without changing already paid fees or placed cards. */
function withParallelPhase(saved: GameState, historical = false): GameState {
  const original = historical
    ? saved
    : restoreSecondSeatChoice(
        restoreCleanupChoice(restoreBuildChoice(restoreDilemmaMarkers(saved))),
      );
  if (original.parallel || !original.decision) return original;
  const kind =
    original.phase === "select"
      ? "select-role"
      : original.phase === "harvest"
        ? "harvest"
        : null;
  if (!kind || original.decision.kind !== kind) return original;
  let count = 0;
  while (original.queue[count]?.kind === kind) count++;
  // An ability's individual harvest remains an individual action.
  if (
    original.queue[count]?.kind !==
    (kind === "harvest" ? "cleanup" : "begin-actions")
  )
    return original;
  const s = structuredClone(original);
  const current = s.decision!;
  const remaining = s.queue.splice(0, count);
  beginParallel(s, kind, remaining, current);
  return s;
}

export function getParallelChoiceToken(
  original: GameState,
  id: string,
): string | null {
  const phase = withParallelPhase(original).parallel;
  const entry = phase?.players[id];
  return phase && entry?.decision && !entry.ready
    ? `${phase.id}:${id}:${entry.revision}`
    : null;
}

/** Steps that ask where a removed player marker goes. */
const SETTLES = ["capture-marker", "removed-marker", "o:removed-marker"];
/**
 * Several influences can leave the map at once, and each marker first gets a
 * place: back to the supply, or on a card. While every marker its owner could
 * use still waits for that answer, the owner's next step waits too. Otherwise
 * the step would take a marker that then goes on a card as well.
 */
function settleRemovedFirst(s: GameState) {
  if (s.legacySettle || !s.queue.some((v) => SETTLES.includes(v.kind))) return;
  const { actor, kind } = s.queue[0];
  if (SETTLES.includes(kind)) return;
  const waits = (v: Step) => v.actor === actor && SETTLES.includes(v.kind);
  const waiting = s.queue.filter(waits);
  if (waiting.length && stock(s, actor) <= waiting.length)
    s.queue = [...waiting, ...s.queue.filter((v) => !waits(v))];
}
function advance(s: GameState) {
  let iterations = 0;
  while (!s.parallel && !s.decision && s.queue.length) {
    ensure(++iterations < 10000, "效果链超过上限");
    settleRemovedFirst(s);
    const current = s.queue.shift()!;
    const lasting = s.players.map((p) => p.persistent.map((v) => v.roleId));
    const marks = roleHitMarks(s);
    execute(s, current);
    if (s.oripathy?.expert)
      for (const seat of s.players)
        fanExpert(seat.oripathy?.entrepreneur)?.reconcile?.(s, seat, log);
    noteRoleHits(s, marks, current);
    noteLastingEnds(s, lasting);
  }
}
/**
 * Say in the log when a persistent role card leaves the table, and where it
 * went. Many effects end one, so the step loop compares before and after
 * rather than each of them saying it.
 */
function noteLastingEnds(s: GameState, before: string[][]) {
  s.players.forEach((p, i) => {
    for (const role of before[i] ?? []) {
      if (p.persistent.some((v) => v.roleId === role)) continue;
      const where = p.removed.includes(role)
        ? "，角色牌移出游戏"
        : p.discard.includes(role)
          ? "，角色牌进入弃牌"
          : p.hand.includes(role)
            ? "，角色牌回到手牌"
            : "";
      log(s, p.id, `${ROLE_BY_ID[role]?.name ?? role} 的持续效果结束${where}`);
    }
  });
}
/** Engine functions handed to the effects kept in other files. */
const runtime = (s: GameState, actor?: string): OripathyRuntime => ({
  task,
  gain,
  pay,
  option,
  player,
  decide,
  prepend,
  log,
  random,
  stock,
  emptySlots,
  occupied,
  triggerLevel: (p, company) => sharedLevel(s, p, company),
  unlocked: (company, level) => unlocked(company, level, !!s.oripathy),
  enterpriseSteps,
  mainOptions,
  buildOptions,
  roleSteps,
  canPay,
  entrySteps,
  freeCells,
  removeInfluence: (state, site, index) =>
    removeInfluence(state, site, index, actor),
  removalText,
  cityOptions,
});
const canDock: FanApi["canDock"] = (state, id, node) =>
  nodeOpen(state, node) &&
  !state.players.some((v) => v.id !== id && v.city === node) &&
  !paulBlocksCityMove(state, node);
const fanRuntime = (s: GameState): FanApi => ({
  ...runtime(s),
  lastRound,
  regions: regionStandings,
  destinations: emptySlotsForMoving,
  canRetire,
  canPlayRole: (id, r, mode) => fanCanPlay(s, id, r, mode, fanRuntime(s)),
  companyLimit: (c) => companyLimit(c, s.round),
  markerCap: (role) =>
    (({ passenger: 5, dorothy: 4, "o-lin": 2 }) as Record<string, number>)[
      role
    ] ??
    fanRoleLasting(role)?.cap ??
    0,
  discardWhenEmpty: (role) =>
    ["passenger", "o-lin"].includes(role) ||
    !!fanRoleLasting(role)?.discardAtZero,
  companies: [
    ...Object.keys(s.companyDecks ?? {}),
    ...[
      ...VERIFIED_ENTERPRISES,
      ...(s.oripathy ? ["stonehoove", "maylander"] : []),
    ].filter(
      (c) => !s.replacedCards?.includes(c) && !s.rules?.banned?.includes(c),
    ),
  ],
  pattern: (key) => PATTERN_BY_ID[key],
  facility: (key) => FACILITY_BY_ID[key],
  canDeclare: (p, key) => patternMatches(p, key).length > 0,
  specialReady: (p, key) =>
    specialReady(PATTERN_BY_ID[key], (cost) => canPay(p, cost)),
  canDock,
  canExplore: (state, id) => exploreOptions(state, id).length > 0,
  canMoveCity: (state, id) => cityOptions(state, id, { free: true }).length > 0,
  recallable,
  enterpriseName: (company) => ENTERPRISE_NAMES[company] ?? company,
  roleCard: (id) => ROLE_BY_ID[id],
  startingRole: (id) => BASE_ROLES.some((role) => role.id === id),
  enterpriseImage: (state, company) =>
    state.oripathy
      ? (oripathyEnterpriseImage(company) ?? ENTERPRISE_IMAGES[company])
      : ENTERPRISE_IMAGES[company],
  ownedSlotText,
  slotText,
  canMoveInfluence,
  officialCompany: (state, id, company, level) =>
    enterpriseEffectSteps(state, id, company, level),
  tacticBanned: (p, role) =>
    !!fanExpert(p.oripathy?.entrepreneur)?.blocksTactic?.(p, role, s),
  officialReward: (state, id, company, level) =>
    upgradeReward(state, id, company, level),
});
setFanApi(fanRuntime);
function fanReactions(s: GameState, id: string, event: FanEvent): Step[] {
  return fanHasReactions(player(s, id))
    ? fanRoleReactions(s, id, event, fanRuntime(s))
    : [];
}
function execute(s: GameState, step: Step) {
  if (s.modReactions?.length && intercept(s, step, log)) return;
  const id = step.actor;
  const p = player(s, id);
  const d = step.data ?? ({} as Record<string, any>);
  const data = d as Record<string, any>;
  const count = Number(data.count ?? 1);
  if (step.kind.startsWith("o:")) {
    const tools = runtime(s, id);
    executeOripathy(
      s,
      step,
      // A dilemma takes an ordinary marker back, never a piece of a card.
      s.pieces && step.kind === "o:dilemma-marker"
        ? {
            ...tools,
            occupied: (...a) =>
              occupied(...a).filter((slot) => !pieceAt(s, slot)),
          }
        : tools,
    );
    if (step.kind === "o:entrepreneur-at" && p.oripathy) {
      const expert = fanExpert(p.oripathy.entrepreneur);
      const plans = expert?.plans?.(p);
      if (plans?.length) p.oripathy.blueprint.push(...plans);
      if (expert?.startMarkers) p.oripathy.markers = expert.startMarkers;
    }
    // The security keeps its own list of free slots.
    if (s.pieces && s.decision && step.kind.startsWith("o:security-"))
      s.decision.options = s.decision.options.filter(
        (o) => step.kind === "o:security-shift" || !neutralAt(s, o.id),
      );
    return;
  }
  if (step.kind.startsWith("fan:")) {
    executeFan(s, step, fanRuntime(s));
    return;
  }
  switch (step.kind) {
    case "fan-role-event":
      prepend(s, fanReactions(s, id, data.event));
      return;
    case "fan-use-role": {
      const role: string = data.role;
      const side: string = data.side;
      p.played = [...(p.played ?? []), { role, mode: side }];
      log(
        s,
        id,
        `使用 ${ROLE_BY_ID[role].name} · ${side === "strategy" ? "策略" : "计谋"}`,
      );
      prepend(s, [
        task("role-side", id, { side }),
        ...roleSteps(s, id, role, side),
        ...(fanHasReactions(p)
          ? [task("fan-role-event", id, { event: { kind: "role-used", role } })]
          : []),
      ]);
      return;
    }
    case "gain": {
      const source = track(step);
      const before = source ? { ...p.wallet } : undefined;
      const reward = data.reward as Reward;
      for (const r of RESOURCES)
        if (r !== "score") p.wallet[r] += reward[r] ?? 0;
      changeScore(s, p, reward.score ?? 0);
      if (source && before) actual(source, before, p.wallet);
      const shown = scoreOverride(s, p) ? { ...reward, score: 0 } : reward;
      if (
        !data.modEmptyHarvest &&
        (shown === reward || Object.values(shown).some(Boolean))
      )
        log(s, id, "获得 " + moneyText(shown));
      prepend(s, [
        ...(data.harvest
          ? [
              ...(data.harvest === true
                ? expertStep(p, "harvested", { reward })
                : []),
              ...watchSteps(s.players, id, "harvested", { reward }),
            ]
          : []),
        ...flowSteps(s.players, id, shown),
      ]);
      return;
    }
    case "gain-goods": {
      const goods = data.goods as Record<string, number>;
      for (const [key, n] of Object.entries(goods)) changeGood(s, p, key, n);
      log(s, id, `获得 ${goodsText(s, goods)}`);
      return;
    }
    case "pay": {
      const cost = data.cost as Reward;
      ensure(canPay(p, cost), "资源不足");
      const options = paymentOptions(p, cost);
      if (options.length > 1 || options[0]?.markers) {
        decide(
          s,
          id,
          "选择资源支付方式",
          options.map((o) =>
            option(
              o.id,
              `${moneyText(o.cost)}${o.markers ? ` + ${o.markers} 个${ROLE_BY_ID[payingRole(p)!.roleId].name}标记` : ""}`,
              [
                task("spend-markers", id, { count: o.markers }),
                task("pay-plain", id, { cost: o.cost }),
              ],
            ),
          ),
          "payment",
        );
        return;
      }
      const payment = task("pay-plain", id, { cost });
      const origin = track(step);
      if (origin) tag(payment, origin);
      prepend(s, [payment]);
      return;
    }
    case "economy-payment":
    case "pay-plain": {
      const source = track(step);
      const before = source ? { ...p.wallet } : undefined;
      const cost = data.cost as Reward;
      ensure(
        RESOURCES.every((r) => r === "score" || p.wallet[r] >= (cost[r] ?? 0)),
        "资源不足",
      );
      if (step.kind === "economy-payment") {
        const extra = commitEconomy(s, p, { cost, goods: data.goods });
        if (extra) log(s, id, "支付 " + extra);
        if (!Object.keys(cost).length) return;
      }
      for (const r of RESOURCES) if (r !== "score") p.wallet[r] -= cost[r] ?? 0;
      changeScore(s, p, -(cost.score ?? 0));
      if (source && before) actual(source, before, p.wallet);
      const shown = scoreOverride(s, p) ? { ...cost, score: 0 } : cost;
      if (Object.values(shown).some(Boolean))
        log(s, id, "支付 " + moneyText(shown));
      prepend(
        s,
        flowSteps(
          s.players,
          id,
          Object.fromEntries(
            Object.entries(shown).map(([r, n]) => [r, -(n ?? 0)]),
          ),
        ),
      );
      return;
    }
    case "spend-markers": {
      if (count === 0) return;
      const effect = payingRole(p);
      ensure(effect && payingMarkers(p) >= count, "角色牌上的标记数量不足");
      effect.markers -= count;
      if (
        effect.markers === 0 &&
        (effect.roleId === "passenger" ||
          fanRoleLasting(effect.roleId)?.discardAtZero)
      ) {
        p.persistent = p.persistent.filter((v) => v !== effect);
        p.discard.push(effect.roleId);
      }
      return;
    }
    case "conditional":
      decide(
        s,
        id,
        `可选：支付 ${moneyText(data.cost)}${optionalText(data) ? `，${optionalText(data)}` : ""}`,
        canPay(p, data.cost)
          ? [
              option("yes", "执行", [pay(id, data.cost), ...data.steps]),
              option("no", "跳过", []),
            ]
          : [option("no", "资源不足，跳过", [])],
        "optional",
      );
      return;
    case "schedule":
      s.scheduled.push({ at: data.at, step: data.step });
      return;
    case "award-select":
      decide(
        s,
        id,
        "梅兰德基金会：选择剩余授勋牌",
        s.oripathy!.awards.map((award) => {
          const own = scriptAward(s, award);
          return option(
            award,
            own ? `${own.name} · ${own.detail}` : AWARD_TEXT[award],
            [task(own ? "award-at" : "o:award-at", id, { award })],
            undefined,
            own ? own.image : oripathyArt(award),
          );
        }),
        "o:award-select",
      );
      return;
    case "award-at":
      prepend(s, scriptTakeAward(s, p, data.award));
      return;
    case "cause":
      s.cause = { actor: id, text: data.text };
      return;
    case "role-side":
      prepend(s, [
        ...expertStep(p, "skill", {
          mode: data.side,
          role: p.played?.at(-1)?.role ?? null,
        }),
        ...watchSteps(s.players, id, "skill", {
          mode: data.side,
          role: p.played?.at(-1)?.role ?? null,
        }),
      ]);
      if (s.cause) s.cause.side = data.side;
      return;
    case "draft-company": {
      const pool: string[] =
        data.pool ??
        s.enterpriseDeck.splice(
          0,
          data.shown ?? (s.players.length === 2 ? 4 : 2),
        );
      decide(
        s,
        id,
        "选择初始合作企业",
        pool.map((c) =>
          option(
            c,
            ENTERPRISE_NAMES[c],
            [
              task("add-company", id, { company: c }),
              ...(count > 1
                ? [
                    task("draft-company", id, {
                      pool: pool.filter((v) => v !== c),
                      count: count - 1,
                    }),
                  ]
                : []),
            ],
            undefined,
            s.oripathy
              ? (oripathyEnterpriseImage(c) ?? ENTERPRISE_IMAGES[c])
              : ENTERPRISE_IMAGES[c],
          ),
        ),
        "company-draft",
        true,
      );
      return;
    }
    case "add-company":
      s.activeEnterprises.push(data.company);
      p.enterprise[data.company] = 1;
      return;
    case "finalize-companies": {
      if (s.players.length === 3)
        s.activeEnterprises.push(s.enterpriseDeck.shift()!);
      for (const v of s.players)
        for (const company of s.activeEnterprises) v.enterprise[company] ??= 0;
      prepend(
        s,
        s.players.flatMap((v) => expertStep(v, "companies")),
      );
      if (s.activeEnterprises.includes("rhine")) {
        ensure(COMPLETE_RHINE_RULES, "莱茵生命三张原版科室须核验后接入规则包");
        if (!s.players.some((v) => v.enterprise.rhine > 0))
          s.activeLab = Math.floor(random(s) * RHINE_DEPARTMENTS.length);
      }
      for (const v of s.players)
        for (const [company, level] of Object.entries(v.enterprise))
          if (level) {
            if (company === "rhine")
              prepend(s, [task("switch-lab", v.id, { initial: true })]);
            else prepend(s, upgradeReward(s, v.id, company, level));
          }
      return;
    }
    case "initial-node":
      decide(
        s,
        id,
        "选择城市起始资源点",
        s.board.nodes
          .filter(
            (n) =>
              n.tier === "green" &&
              !s.players.some((v) => v.city === n.id) &&
              !startAt(s.board, n.id)?.closed?.includes(s.players.length),
          )
          .map((n) =>
            option(
              n.id,
              n.id,
              [task("initial-enter", id, { node: n.id })],
              n.id,
            ),
          ),
        "initial-node",
      );
      return;
    case "initial-enter": {
      p.city = data.node;
      const bonus = startAt(s.board, data.node)?.gain;
      if (bonus) prepend(s, [gain(id, { ...bonus })]);
      prepend(s, [task("discover", id, { node: data.node })]);
      return;
    }
    case "trim-hand":
      decide(
        s,
        id,
        `选择放回游戏盒的角色（剩 ${count} 张）`,
        p.hand
          .filter(canRetire)
          .map((role) =>
            option(
              role,
              ROLE_BY_ID[role].name,
              [
                task("retire-hand", id, { role, private: true }),
                ...(count > 1
                  ? [task("trim-hand", id, { count: count - 1 })]
                  : []),
              ],
              undefined,
              ROLE_BY_ID[role].image,
            ),
          ),
        "trim",
        true,
      );
      return;
    case "retire-hand":
      p.hand = p.hand.filter((r) => r !== data.role);
      p.removed.push(data.role);
      if (data.private) p.privateRemoved.push(data.role);
      return;
    case "discover": {
      const n = s.board.nodes.find((n) => n.id === data.node);
      ensure(n, "资源点不存在");
      ensure(!s.sites[n.id].resource, "资源点已经探索");
      const eventId = s.eventDecks[n.tier].shift();
      ensure(eventId, "事件牌堆数量不匹配");
      prepend(s, watchSteps(s.players, id, "explored", { place: n.id }));
      const own = scriptEvent(s, eventId);
      if (own) {
        s.sites[n.id].resource = own.resource;
        s.sites[n.id].amount = own.amount;
        if (own.goods) s.sites[n.id].goods = { ...own.goods };
        log(s, id, `探索 ${n.id}：${own.name}`);
        decide(
          s,
          id,
          `${own.name} · 选择事件结果`,
          scriptEventOptions(s, p, own, n.id, fanRuntime(s)),
          "event",
        );
        orderEventFace(s, own.name);
        if (data.place)
          s.queue.unshift(task("place", id, { count: 1, targets: [n.id] }));
        return;
      }
      const event = EVENT_BY_ID[eventId];
      s.sites[n.id].resource = event.resource;
      s.sites[n.id].amount = event.amount;
      log(s, id, `探索 ${n.id}：${event.name}`);
      let options = event.options;
      if (s.expansion && eventId === "yellow-1")
        options = [
          ...options,
          {
            label: "支付 1 异铁，提升一家企业",
            cost: { iron: 1 },
            effect: "upgrade",
          },
        ];
      if (s.expansion && eventId === "red-2")
        options = [
          // Card face: 失去 1 分 ➡ 选择 1 家企业，提升企业等级，触发企业特效。
          {
            label: "失去 1 分，选择一家企业提升一级并触发其企业特效",
            cost: { score: 1 },
            effect: "upgrade-trigger",
          },
          ...options,
        ];
      decide(
        s,
        id,
        `${event.name} · 选择事件结果`,
        options
          .filter((o) => canPay(p, o.cost ?? {}))
          .map((o, i) =>
            option(
              String(i),
              o.label,
              [
                ...(o.cost ? [pay(id, o.cost)] : []),
                ...(o.gain ? [gain(id, o.gain)] : []),
                ...(o.others
                  ? s.players
                      .filter((v) => v.id !== id)
                      .map((v) => gain(v.id, o.others!))
                  : []),
                ...(o.effect
                  ? [
                      task(
                        o.effect === "local-place" ||
                          o.effect === "adjacent-road-place"
                          ? "place"
                          : o.effect,
                        id,
                        o.effect === "local-place" ||
                          o.effect === "adjacent-road-place"
                          ? {
                              targets: [
                                ...(o.effect === "local-place" ? [n.id] : []),
                                ...roadsFor(s, n.id).map((r) => r.id),
                              ],
                              count: 1,
                            }
                          : {},
                      ),
                    ]
                  : []),
              ],
              n.id,
              s.expansion && eventId === "yellow-1"
                ? "/assets/cards-167/11.webp"
                : s.expansion && eventId === "red-2"
                  ? "/assets/cards-156/6.webp"
                  : event.image,
            ),
          ),
        "event",
      );
      orderEventFace(s, event.name);
      if (data.place)
        s.queue.unshift(task("place", id, { count: 1, targets: [n.id] }));
      return;
    }
    case "toll": {
      const owners = [
        ...new Set(
          s.sites[data.road].slots.filter((v): v is string => !!v && v !== id),
        ),
      ];
      const cash = roadCost(s, id, data.road);
      if (!cash) return;
      if (!owners.length) {
        prepend(s, [pay(id, { cash })]);
        return;
      }
      decide(
        s,
        id,
        `${data.road} · 选择收取路费的玩家`,
        [
          ...owners.map((owner) =>
            option(owner, player(s, owner).name, [
              pay(id, { cash }),
              gain(owner, { cash }),
            ]),
          ),
          ...(s.oripathy?.security.some((slot) =>
            slot.startsWith(`${data.road}:`),
          )
            ? [option("bank", "银行 · 岩蹄安保", [pay(id, { cash })])]
            : neutralsOn(s, data.road)
                .slice(0, 1)
                .map((label) =>
                  option("bank", `银行 · ${label}`, [pay(id, { cash })]),
                )),
        ],
        "toll",
      );
      if (s.decision)
        s.decision.map = { roads: [data.road], selected: [], free: false };
      return;
    }
    case "place": {
      if (count <= 0) return;
      // Card packs may name the piece: one of theirs, or "" for ordinary only.
      const mode = {
        normal: data.piece === "",
        piece: data.piece || undefined,
      };
      const targets = emptySlots(s, id, data.targets, mode);
      if (!targets.length) {
        log(
          s,
          id,
          `跳过 ${count} 次放置影响力（${placementShortage(s, id, mode.normal, mode.piece) ?? "没有合法位置"}）`,
        );
        return;
      }
      const options = targets.map((slot) =>
        option(
          slot,
          slotText(slot),
          [
            task("place-at", id, {
              slot,
              ...(data.piece === undefined ? {} : { piece: data.piece }),
            }),
            ...(count > 1
              ? [task("place", id, { ...data, count: count - 1 })]
              : []),
          ],
          slotParts(slot)[0],
        ),
      );
      if (data.secondSeat) options.push(skipOpeningPlacement());
      decide(
        s,
        id,
        data.secondSeat
          ? SECOND_SEAT_TITLE
          : `${data.source ? `${data.source} · ` : ""}放置${mode.piece ? pieceKind(mode.piece)!.label : "影响力"} · 剩 ${count} 次`,
        options,
        "place",
      );
      return;
    }
    case "place-at": {
      if (
        p.oripathy?.entrepreneur === "paul" &&
        !data.markerChoice &&
        data.piece === undefined
      ) {
        prepend(s, [task("o:paul-marker", id, data)]);
        return;
      }
      if (
        s.pieceKinds &&
        !data.normal &&
        !data.markerChoice &&
        data.piece === undefined
      ) {
        const { kinds, only } = offeredPieces(s, p, stock(s, id));
        const picks = [
          ...(!only.length && stock(s, id) > 0 ? [""] : []),
          ...kinds,
        ];
        if (kinds.length) {
          const as = (piece: string) =>
            task("place-at", id, { ...data, piece });
          if (picks.length === 1) prepend(s, [as(picks[0])]);
          else
            decide(
              s,
              id,
              "选择放置的影响力标记",
              picks.map((kind) =>
                option(
                  kind || "normal",
                  kind
                    ? `${pieceKind(kind)!.label} · 剩 ${piecesLeft(s, id, kind)}`
                    : "普通影响力",
                  [as(kind)],
                ),
              ),
              "piece",
            );
          return;
        }
      }
      const kind: string | undefined = data.piece || undefined;
      const piece = kind && pieceKind(kind);
      const [site, index] = slotParts(data.slot);
      ensure(
        emptySlots(s, id, undefined, {
          normal: !!data.normal || data.piece === "",
          piece: kind,
        }).includes(data.slot),
        "该位置无法放置影响力",
      );
      if (piece) {
        (s.pieces ??= {})[data.slot] = { kind: kind!, by: id };
        if (!piece.neutral) s.sites[site].slots[index] = id;
        log(s, id, `在 ${site} 放置${piece.label}`);
        prepend(s, [
          ...(piece.neutral
            ? []
            : [
                ...fanReactions(s, id, { kind: "placed" }),
                ...watchSteps(s.players, id, "placed", { slot: data.slot }),
              ]),
          ...pieceSteps(
            s,
            { kind: kind!, by: id },
            "placed",
            { slot: data.slot, actor: id },
            fanRuntime(s),
          ),
        ]);
        return;
      }
      if (data.gang) {
        ensure(
          p.oripathy?.entrepreneur === "paul" &&
            p.oripathy.gangSlots.length < 4,
          "帮派标记不足",
        );
        p.oripathy.gangSlots.push(data.slot);
      } else ensure(stock(s, id) > 0, "普通玩家标记不足");
      s.sites[site].slots[index] = id;
      log(s, id, `在 ${site} 放置影响力`);
      prepend(s, [
        ...fanReactions(s, id, { kind: "placed" }),
        ...watchSteps(s.players, id, "placed", { slot: data.slot }),
      ]);
      return;
    }
    case "remove": {
      if (count <= 0) return;
      const targets = occupied(s, data.who ?? "any", id, data.targets);
      decide(
        s,
        id,
        `${data.source ? `${data.source} · ` : ""}移除影响力 · 剩 ${count} 次`,
        targets.map((slot) =>
          option(
            slot,
            ownedSlotText(s, slot),
            [
              task("remove-at", id, {
                slot,
                ...(s.modReactions?.length ? { modProtectable: true } : {}),
              }),
              ...(count > 1
                ? [task("remove", id, { ...data, count: count - 1 })]
                : []),
            ],
            slotParts(slot)[0],
          ),
        ),
        "remove",
      );
      return;
    }
    case "remove-at": {
      const [site, index] = slotParts(data.slot);
      ensure(
        s.sites[site].slots[index] ||
          s.oripathy?.security.includes(data.slot) ||
          (s.pieces && neutralAt(s, data.slot)),
        "影响力不存在",
      );
      prepend(s, removeInfluence(s, site, index, id));
      log(s, id, `移除 ${site} 的影响力`);
      return;
    }
    case "capture-marker": {
      const effect = p.persistent.find((v) => v.roleId === "dorothy");
      if (!effect || effect.markers >= 4) return;
      decide(
        s,
        id,
        `${removalText(s, id, data)}多萝西：是否将被移除的影响力存入角色牌`,
        [
          option("yes", "存入一个标记", [task("capture-marker-at", id)]),
          option("no", "放回供应堆", []),
        ],
        "capture",
      );
      return;
    }
    case "removed-marker": {
      const dorothy = p.persistent.find((v) => v.roleId === "dorothy");
      const told = (marker: boolean) =>
        task("fan-role-event", id, { event: { ...data.event, marker } });
      decide(
        s,
        id,
        `${removalText(s, id, data)}选择被移除玩家标记的去向`,
        [
          option("supply", "返回供应堆", [told(true)]),
          option("expert", "保存在企业家牌上", [
            task("o:markers-gain", id, { count: 1 }),
            told(false),
          ]),
          ...(dorothy && dorothy.markers < 4
            ? [
                option("dorothy", "保存在多萝西牌上", [
                  task("capture-marker-at", id),
                  told(false),
                ]),
              ]
            : []),
        ],
        "o:removed-marker",
      );
      return;
    }
    case "capture-marker-at": {
      const effect = p.persistent.find((v) => v.roleId === "dorothy");
      if (effect && effect.markers < 4) effect.markers++;
      return;
    }
    case "dorothy-cleanup": {
      const effect = p.persistent.find((v) => v.roleId === "dorothy");
      if (!effect || effect.markers < 2) return;
      decide(
        s,
        id,
        "多萝西：支付两个标记，放置一次影响力",
        [
          option("yes", "执行", [
            task("dorothy-spend", id),
            task("place", id, { count: 1 }),
          ]),
          option("no", "保留标记", []),
        ],
        "dorothy-cleanup",
      );
      return;
    }
    case "dorothy-spend": {
      const effect = p.persistent.find((v) => v.roleId === "dorothy");
      ensure(effect && effect.markers >= 2, "多萝西标记不足");
      effect.markers -= 2;
      return;
    }
    case "shift": {
      if (count <= 0) return;
      const who = data.owner ?? id;
      const slotOwner = (slot: string) => {
        const [site, index] = slotParts(slot);
        return s.sites[site].slots[index];
      };
      const possible = occupied(s, who, id).filter((slot) => {
        const pieceOwner = who === "opponent" ? slotOwner(slot) : who;
        return (
          !!pieceOwner && emptySlotsForMoving(s, pieceOwner, slot).length > 0
        );
      });
      if (!possible.length) return;
      decide(
        s,
        id,
        `${data.source ? `${data.source} · ` : ""}移动影响力 · 剩 ${count} 次`,
        [
          ...possible.map((slot) => {
            const pieceOwner =
              (who === "opponent" ? slotOwner(slot) : who) ?? id;
            return option(
              slot,
              `起点 ${ownedSlotText(s, slot)}`,
              [
                task("shift-target", id, {
                  ...data,
                  // Only fan cards move "any opponent"; official steps stay as saved before.
                  ...(who === "opponent" ? { who } : {}),
                  owner: pieceOwner,
                  slot,
                  count,
                }),
              ],
              slotParts(slot)[0],
            );
          }),
          // The main action moves up to two pieces (rulebook p.6, 「至多2次」),
          // so each move may be given up. Moves from card effects may not
          // (p.13, 「若非条件式效果，则不能放弃执行」).
          // Last here, so the first option stays a move; the window lists it
          // first. It gives up one move, and the rest are still offered.
          ...(data.upTo
            ? [
                option("skip", "不移动影响力", [
                  ...(count > 1
                    ? [task("shift", id, { ...data, count: count - 1 })]
                    : []),
                ]),
              ]
            : []),
        ],
        "shift-from",
      );
      return;
    }
    case "shift-target": {
      const owner = data.owner ?? id;
      const slots = emptySlotsForMoving(s, owner, data.slot);
      if (!slots.length && s.pieces && pieceFixed(s, data.slot))
        log(s, id, `${ownedSlotText(s, data.slot)} 不能移动`);
      decide(
        s,
        id,
        `${data.source ? `${data.source} · ` : ""}选择影响力目标位置`,
        slots.map((slot) =>
          option(
            slot,
            slotText(slot),
            [
              task("shift-at", id, { from: data.slot, to: slot, owner }),
              ...(count > 1
                ? [
                    task("shift", id, {
                      ...data,
                      owner: data.who ?? owner,
                      count: count - 1,
                    }),
                  ]
                : []),
            ],
            slotParts(slot)[0],
          ),
        ),
        "shift-to",
      );
      return;
    }
    case "shift-at": {
      const [a, ai] = slotParts(data.from);
      const [b, bi] = slotParts(data.to);
      const special = s.pieces?.[data.from] && pieceAt(s, data.from);
      const neutral = special && special.piece.neutral;
      ensure(
        neutral || s.sites[a].slots[ai] === data.owner,
        "源位置不属于指定玩家",
      );
      ensure(
        emptySlotsForMoving(s, data.owner, data.from).includes(data.to),
        "目标位置无法放置",
      );
      if (!neutral) {
        s.sites[a].slots[ai] = null;
        s.sites[b].slots[bi] = data.owner;
      }
      if (special) {
        delete s.pieces![data.from];
        s.pieces![data.to] = { kind: special.kind, by: special.by };
        prepend(
          s,
          pieceSteps(
            s,
            special,
            "moved",
            { slot: data.to, from: data.from, actor: id },
            fanRuntime(s),
          ),
        );
      }
      const moved = player(s, data.owner).oripathy;
      if (moved?.gangSlots.includes(data.from))
        moved.gangSlots = moved.gangSlots.map((slot) =>
          slot === data.from ? data.to : slot,
        );
      log(s, id, `将影响力从 ${a} 移动至 ${b}`);
      prepend(
        s,
        watchSteps(s.players, id, "moved", {
          from: data.from,
          to: data.to,
          owner: neutral ? null : data.owner,
        }),
      );
      return;
    }
    case "replace": {
      const slots = occupied(
        s,
        "any",
        id,
        data.resourceOnly ? s.board.nodes.map((n) => n.id) : undefined,
      );
      decide(
        s,
        id,
        "选择要替换的影响力",
        slots.map((slot) =>
          option(
            slot,
            ownedSlotText(s, slot),
            [
              task("remove-at", id, { slot }),
              task("place-exact", id, {
                slot,
                ...(data.normal ? { normal: true, markerChoice: true } : {}),
              }),
            ],
            slotParts(slot)[0],
          ),
        ),
        "replace",
      );
      return;
    }
    case "mercenary-choice":
      decide(
        s,
        id,
        "佣兵指挥部：替换或放置一次影响力",
        [
          ...(occupied(s, "any", id).length
            ? [option("replace", "替换一个影响力", [task("replace", id)])]
            : []),
          ...(emptySlots(s, id).length
            ? [option("place", "放置一个影响力", [task("place", id)])]
            : []),
        ],
        "mercenary",
      );
      return;
    case "place-exact":
      if (
        emptySlots(s, id, undefined, { normal: !!data.normal }).includes(
          data.slot,
        )
      )
        prepend(s, [task("place-at", id, data)]);
      else
        log(
          s,
          id,
          `替换后未补放影响力（${placementShortage(s, id, !!data.normal) ?? "原位置不可放置"}）`,
        );
      return;
    case "explore":
      decide(s, id, "选择探索目标", exploreOptions(s, id), "explore");
      return;
    case "city":
      decide(s, id, "选择城市移动目标", cityOptions(s, id, data), "city");
      return;
    case "relocate": {
      const from = p.city;
      ensure(from || data.dock, "城市尚未入场");
      p.city = data.to;
      if (s.oripathy?.lock?.owner === id)
        s.oripathy.lock.region = s.board.nodes.find(
          (n) => n.id === data.to,
        )!.region;
      const next: Step[] = [];
      let removed = 0;
      const displaced =
        s.sites[data.to].slots.some((owner) => owner && owner !== id) ||
        !!s.oripathy?.security.some((slot) => slot.startsWith(`${data.to}:`)) ||
        neutralsOn(s, data.to).length > 0;
      for (const siteId of [data.road, data.to].filter(Boolean))
        s.sites[siteId].slots.forEach((owner, index) => {
          const slot = `${siteId}:${index}`;
          const security = s.oripathy?.security.includes(slot);
          const neutral = !!s.pieces && neutralAt(s, slot);
          if ((owner && owner !== id) || security || neutral) {
            // What nobody can move is still pushed off by a city.
            if (data.eunectes && !(s.pieces && pieceFixed(s, slot)))
              next.push(
                security
                  ? task("o:security-destination", id, { slot })
                  : task("shift-target", id, { slot, owner }),
              );
            else {
              removed++;
              next.push(...removeInfluence(s, siteId, index, id));
            }
          }
        });
      log(
        s,
        id,
        data.dock
          ? `城市重新停靠于 ${data.to}`
          : `城市从 ${from} 移动到 ${data.to}`,
      );
      if (!s.sites[data.to].resource)
        next.push(task("discover", id, { node: data.to }));
      // The influence goes on the site the city left (铸基者 errata of
      // 2023-12-15 to rulebook p.7: 「在出发点放置影响力」). A free move is the
      // same move without its cost, so it places there too; a card that also
      // places on the road it travelled adds that placement.
      if (from) next.push(task("place", id, { count: 1, targets: [from] }));
      if (data.placeRoad)
        next.push(task("place", id, { count: 1, targets: [data.road] }));
      if (data.gavial && displaced) next.push(task("place", id));
      if (p.oripathy?.entrepreneur === "agnes" && hasDilemma(p, 5, "A"))
        next.push(gain(id, { ore: 2 }), task("shift", id));
      next.push(
        ...expertStep(p, "cityMoved", {
          ...(from ? { from } : {}),
          to: data.to,
        }),
        ...watchSteps(s.players, id, "cityMoved", {
          ...(from ? { from } : {}),
          to: data.to,
        }),
      );
      if (removed && (s.trackFanCityRemovals || fanMainCityMove(p).placeRoad))
        p.fanCityRemovals = (p.fanCityRemovals ?? 0) + removed;
      if (!data.dock) next.push(...fanAfterCityMove(s, id, fanRuntime(s)));
      prepend(s, next);
      return;
    }
    case "build":
      decide(
        s,
        id,
        `选择设施、城市位置与支付方式${data.note ? ` · ${data.note}` : ""}`,
        buildOptions(s, id, data),
        "build",
        data.source === "deck",
      );
      if (data.nonWild && !s.legacyPhonePlacement && !s.decision)
        log(s, id, "新兴建筑群：没有可在城市空格中建设的非彩色设施，跳过建设");
      if (data.colouredOnly && !s.decision)
        log(s, id, "没有可以建设的非彩色设施，跳过");
      if (data.source === "blueprint" && s.decision)
        s.decision.blueprintOnly = true;
      return;
    case "reduced-build-payment":
      decide(
        s,
        id,
        `${data.source ? `${data.source} · ` : ""}选择减免后的付款`,
        (data.costs as Reward[]).map((cost, i) =>
          option(String(i), moneyText(cost), [pay(id, cost), ...data.steps]),
        ),
        "build-payment",
      );
      return;
    case "swap-payment": {
      const ways = data.ways as PayWay[];
      const from = [...new Set(ways.flatMap((v) => v.swap?.source ?? []))];
      decide(
        s,
        id,
        `${from.join("、")}：建设的费用可以换一种付法`,
        ways.map((way, i) => {
          const { swap, cost } = way;
          const uses = (way.uses ?? [way]).flatMap(({ swap, times }) => {
            const owner = swap && s.players.find((v) => v.id === swap.owner);
            return owner ? [{ swap: swap!, times, owner }] : [];
          });
          return option(
            String(i),
            `${wayText(way)}${swap && from.length > 1 ? `（${swap.source}）` : ""}`,
            [
              pay(id, cost),
              ...uses.flatMap(({ swap, times, owner }) =>
                swap.toOwner && owner.id !== id
                  ? [
                      gain(
                        owner.id,
                        Object.fromEntries(
                          Object.entries(swap.pay).map(([r, n]) => [
                            r,
                            (n ?? 0) * times,
                          ]),
                        ),
                      ),
                    ]
                  : [],
              ),
              ...data.steps,
              ...uses.flatMap(({ swap, times, owner }) =>
                swap.index >= 0
                  ? expertStep(owner, "swap-used", {
                      i: swap.index,
                      actor: id,
                      count: times,
                      facility: data.facility,
                    })
                  : [],
              ),
            ],
          );
        }),
        "o:build-payment",
      );
      return;
    }
    case "subsidy-payment":
      decide(
        s,
        id,
        `${data.source}的补贴：可用 1 金券替代 1 个基础资源（每次建设一次）`,
        discountCosts(p, data.cost, canPay).map((cost, i) => {
          const swapped = BASIC.find(
            (r) => (cost[r] ?? 0) < (data.cost[r] ?? 0),
          );
          return option(
            String(i),
            `${swapped ? `1 金券替代 1 ${RESOURCE_NAMES[swapped]}` : "照常支付"}：${cost.rock ?? 0} 源岩、${cost.ore ?? 0} 源石、${cost.iron ?? 0} 异铁、${cost.cash ?? 0} 金券`,
            [pay(id, cost), ...data.steps],
          );
        }),
        "o:build-payment",
      );
      return;
    case "construct": {
      const cardId = data.instance.split("@")[0];
      const card = FACILITY_BY_ID[cardId];
      const slot =
        data.cell === "instruction"
          ? fanExpert(p.oripathy?.entrepreneur)?.buildingSlot?.(p, s)
          : undefined;
      const previous = p.built[data.cell];
      ensure(!previous || data.stack, "城市位置已被占用");
      if (s.modRules) {
        ensure(
          card.cashCost <= override(s, "price", Infinity, id),
          "标价超出建设限制",
        );
        ensure(
          slot ||
            previous ||
            Number(data.cell) < override(s, "capacity", 12, id),
          "超出城市容量",
        );
      }
      ensure(
        slot || previous || freeCells(p).includes(data.cell),
        "城市位置不存在",
      );
      if (previous)
        ensure(
          fanExpert(p.oripathy?.entrepreneur)?.stack ||
            (p.oripathy?.entrepreneur === "martin" &&
              card.points > FACILITY_BY_ID[previous.cardId].points),
          "马丁叠建需要分数严格更高的新设施",
        );
      let pool: string[] =
        data.source === "special"
          ? [data.instance]
          : data.source === "deck"
            ? s.facilityDeck
            : data.source === "blueprint"
              ? p.oripathy!.blueprint
              : s.market;
      let pos = pool.indexOf(data.instance);
      if (pos < 0) {
        const persistent = p.persistent.find((v) =>
          v.stash.includes(data.instance),
        );
        ensure(persistent, "设施不在可建造的供应中");
        pool = persistent.stash;
        pos = pool.indexOf(data.instance);
      }
      if (pool === s.market) takeMarket(s, data.instance);
      else pool.splice(pos, 1);
      const completedStash = p.persistent.find(
        (v) =>
          (v.roleId === "closure" || isFanId(v.roleId)) &&
          v.stash === pool &&
          !v.stash.length,
      );
      if (completedStash) {
        p.persistent = p.persistent.filter((v) => v !== completedStash);
        p.discard.push(completedStash.roleId);
      }
      if (slot && !card.special) slot(cardId, card.color);
      else
        p.built[data.cell] = {
          cardId,
          used: false,
          ...(previous
            ? {
                layers: [
                  { ...previous, layers: undefined },
                  ...(previous.layers ?? []),
                ],
              }
            : {}),
        };
      if (data.mortgage) {
        const role = data.mortgage === true ? "o-jessica" : data.mortgage;
        p.persistent = p.persistent.filter((v) => v.roleId !== role);
        p.persistent.push({
          roleId: role,
          markers: 0,
          stash: [],
          cell: data.cell,
          mortgageCardId: cardId,
        });
        if (p.selected === role) p.selected = null;
      }
      changeScore(s, p, card.points);
      refill(s);
      log(
        s,
        id,
        "建设 " +
          card.name +
          (slot ? `（${extraBuildSiteName(p)}）` : "") +
          (scoreOverride(s, p) ? "" : "，获得 " + card.points + " 分"),
      );
      if (card.effect !== "none" && FACILITY_EFFECT_TEXT[card.effect])
        log(s, id, `${card.name} · ${FACILITY_EFFECT_TEXT[card.effect]}`);
      prepend(s, [
        ...fanReactions(s, id, { kind: "built", cell: data.cell, cardId }),
        ...entrySteps(s, id, cardId, data.cell),
        ...s.players.flatMap((v) =>
          v.id !== id
            ? fanReactions(s, v.id, {
                kind: "other-built",
                actor: id,
                cell: data.cell,
                cardId,
              })
            : [],
        ),
        ...(p.oripathy?.entrepreneur === "martin" &&
        card.name.includes("城市化区域")
          ? [task("o:share-urban", id, { cardId, cell: data.cell })]
          : []),
        ...expertStep(p, "built", {
          facility: cardId,
          cell: data.cell,
          stacked: !!previous,
        }),
        ...watchSteps(s.players, id, "built", {
          facility: cardId,
          cell: data.cell,
          stacked: !!previous,
        }),
        ...(scoreOverride(s, p)
          ? []
          : flowSteps(s.players, id, { score: card.points })),
      ]);
      return;
    }
    case "override-first":
      s.firstOverride = p.seat;
      log(s, id, "本回合获得起始玩家标记");
      return;
    case "extend": {
      if (!s.extensions.length || !freeCells(p).length) return;
      decide(
        s,
        id,
        "物流中枢：是否建设延伸枢纽",
        [
          ...s.extensions.flatMap((cardId) =>
            freeCells(p).map((cell) =>
              option(
                `${cardId}:${cell}`,
                `${FACILITY_BY_ID[cardId].color === "blue" ? "蓝" : FACILITY_BY_ID[cardId].color === "yellow" ? "黄" : "红"}色延伸枢纽 → 城市 ${Number(cell) + 1}`,
                [task("construct-extension", id, { cardId, cell })],
                undefined,
                FACILITY_BY_ID[cardId].image,
              ),
            ),
          ),
          option("no", "跳过", []),
        ],
        "extend",
      );
      return;
    }
    case "construct-extension": {
      ensure(
        s.extensions.includes(data.cardId) && freeCells(p).includes(data.cell),
        "延伸枢纽或城市位置不可用",
      );
      p.built[data.cell] = { cardId: data.cardId, used: false };
      changeScore(s, p, -1);
      s.extensions = s.extensions.filter((v) => v !== data.cardId);
      log(s, id, `建设延伸枢纽，失去 1 分`);
      if (!scoreOverride(s, p))
        prepend(s, flowSteps(s.players, id, { score: -1 }));
      prepend(
        s,
        fanReactions(s, id, {
          kind: "built",
          cell: data.cell,
          cardId: data.cardId,
        }),
      );
      return;
    }
    case "copy-entry": {
      const [r, c] = cellCoords(data.cell);
      const cells = Object.keys(p.built).filter((k) => {
        const [a, b] = cellCoords(k);
        return (
          Math.abs(a - r) + Math.abs(b - c) === 1 &&
          (FACILITY_BY_ID[p.built[k].cardId].special ||
            FACILITY_BY_ID[p.built[k].cardId].color !== "wild")
        );
      });
      decide(
        s,
        id,
        "选择十字相邻设施，结算其入场效果",
        cells.map((k) =>
          option(
            k,
            FACILITY_BY_ID[p.built[k].cardId].name,
            entrySteps(s, id, p.built[k].cardId, k),
          ),
        ),
        "copy",
      );
      return;
    }
    case "garage":
      decide(
        s,
        id,
        "载具仓库：选择入场效果",
        [
          option("influence", "移除一个影响力并移动一次", [
            task("remove", id, { count: 1, who: "any" }),
            task("shift", id, { count: 1 }),
          ]),
          ...(exploreOptions(s, id).length
            ? [option("explore", "执行一次探索", [task("explore", id)])]
            : []),
        ],
        "garage",
      );
      return;
    case "market-remove": {
      const available = s.market.filter(
        (v) => !data.excluded?.includes(FACILITY_BY_ID[v.split("@")[0]].name),
      );
      decide(
        s,
        id,
        data.martin ? "技术研发 · 选择一张供应设施置于牌堆底" : "选择市场设施",
        [
          ...available.map((instance) =>
            option(
              instance,
              FACILITY_BY_ID[instance.split("@")[0]].name,
              [
                task("market-remove-at", id, { instance, ...data }),
                ...(count > 1
                  ? [
                      task("market-remove", id, {
                        ...data,
                        count: count - 1,
                        excluded: data.different
                          ? [
                              ...(data.excluded ?? []),
                              FACILITY_BY_ID[instance.split("@")[0]].name,
                            ]
                          : data.excluded,
                      }),
                    ]
                  : []),
              ],
              undefined,
              FACILITY_BY_ID[instance.split("@")[0]].image,
            ),
          ),
          ...(data.upTo
            ? [
                option("done", "完成选择", [
                  ...(data.stash
                    ? [task("close-empty-stash", id, { role: data.stash })]
                    : []),
                ]),
              ]
            : []),
        ],
        "market-remove",
      );
      return;
    }
    case "close-empty-stash": {
      const index = p.persistent.findIndex(
        (v) => v.roleId === data.role && !v.stash.length,
      );
      if (index >= 0) {
        p.persistent.splice(index, 1);
        p.discard.push(data.role);
      }
      return;
    }
    case "market-remove-at": {
      const index = s.market.indexOf(data.instance);
      ensure(index >= 0, "设施已经离开市场");
      takeMarket(s, data.instance);
      if (data.stash)
        p.persistent
          .find((v) => v.roleId === data.stash)!
          .stash.push(data.instance);
      else if (data.plans) p.oripathy?.blueprint.push(data.instance);
      else if (data.bottom) s.facilityDeck.push(data.instance);
      refill(s);
      log(
        s,
        id,
        `取走市场中的 ${FACILITY_BY_ID[data.instance.split("@")[0]].name}`,
      );
      return;
    }
    case "allocate": {
      if (count <= 0) return;
      decide(
        s,
        id,
        `选择资源 · 剩 ${count} 个`,
        (data.resources ?? BASIC).map((r: Resource) =>
          option(r, RESOURCE_NAMES[r], [
            gain(id, { [r]: 1 }),
            ...(count > 1
              ? [task("allocate", id, { ...data, count: count - 1 })]
              : []),
          ]),
        ),
        "allocate",
      );
      return;
    }
    case "least-resource": {
      const min = Math.min(...BASIC.map((r) => p.wallet[r]));
      const least = BASIC.filter((r) => p.wallet[r] === min);
      // Only a tie between the lowest resources leaves something to choose.
      if (least.length === 1) {
        prepend(s, [gain(id, { [least[0]]: 4 })]);
        return;
      }
      decide(
        s,
        id,
        "选择持有数量最少的基础资源",
        BASIC.filter((r) => p.wallet[r] === min).map((r) =>
          option(r, RESOURCE_NAMES[r], [gain(id, { [r]: 4 })]),
        ),
        "least",
      );
      return;
    }
    case "sell": {
      const options: Option[] = [option("done", "完成出售", [])];
      for (const [r, price] of Object.entries(data.prices))
        for (let n = 1; n <= p.wallet[r as Resource]; n++)
          options.push(
            option(
              `${r}:${n}`,
              `出售 ${n} ${RESOURCE_NAMES[r as Resource]} → ${n * Number(price)} 金券`,
              [
                task("pay-plain", id, { cost: { [r]: n } }),
                gain(id, { cash: n * Number(price) }),
                task("sell", id, data),
              ],
            ),
          );
      decide(s, id, "选择出售的数量，可多次出售", options, "sell");
      s.decision!.trade = Object.fromEntries(
        Object.entries(data.prices).map(([r, price]) => [
          r,
          { price: Number(price), buy: false, sell: p.wallet[r as Resource] },
        ]),
      );
      return;
    }
    case "forced-sale": {
      const targets = data.all ? s.players : s.players;
      decide(
        s,
        id,
        "选择强制出售的资源种类",
        BASIC.map((r) =>
          option(
            r,
            RESOURCE_NAMES[r],
            data.all
              ? targets.flatMap((v) => [
                  task("pay-plain", v.id, { cost: { [r]: v.wallet[r] } }),
                  gain(v.id, { cash: v.wallet[r] * data.price }),
                ])
              : [
                  task("forced-sale-player", id, {
                    resource: r,
                    price: data.price,
                  }),
                ],
          ),
        ),
        "forced-sale",
      );
      return;
    }
    case "forced-sale-player":
      decide(
        s,
        id,
        "选择出售资源的玩家",
        s.players.map((v) =>
          option(v.id, v.name, [
            task("pay-plain", v.id, {
              cost: { [data.resource]: v.wallet[data.resource as Resource] },
            }),
            gain(v.id, {
              cash: v.wallet[data.resource as Resource] * data.price,
            }),
          ]),
        ),
        "target-player",
      );
      return;
    case "forced-take":
      decide(
        s,
        id,
        "异客：选择对手和基础资源",
        s.players
          .filter((v) => v.id !== id)
          .flatMap((v) =>
            BASIC.map((r) =>
              option(`${v.id}:${r}`, `${v.name} · ${RESOURCE_NAMES[r]}`, [
                task("pay-plain", v.id, {
                  cost: { [r]: Math.min(4, v.wallet[r]) },
                }),
                gain(id, { [r]: Math.min(4, v.wallet[r]) }),
                gain(id, { score: 1 }),
                gain(v.id, { score: 1 }),
              ]),
            ),
          ),
        "forced-take",
      );
      return;
    case "forced-loss":
      decide(
        s,
        id,
        "选择对手和要移除的资源",
        s.players
          .filter((v) => v.id !== id)
          .flatMap((v) =>
            [...BASIC, "prime" as Resource].map((r) =>
              option(`${v.id}:${r}`, `${v.name} · ${RESOURCE_NAMES[r]}`, [
                pay(v.id, { [r]: Math.min(4, v.wallet[r]) }),
              ]),
            ),
          ),
        "forced-loss",
      );
      return;
    case "recall": {
      const cards = recallable(p);
      p.hand.push(...cards);
      p.discard = p.discard.filter((r) => !cards.includes(r));
      if (cards.length) log(s, id, `回收 ${cards.length} 张角色牌`);
      prepend(
        s,
        cards.map(() => task("recall-reward", id)),
      );
      return;
    }
    case "recall-reward":
      decide(
        s,
        id,
        "锡人：选择收回一张弃牌的奖励",
        [
          option("cash", "获得 5 金券", [gain(id, { cash: 5 })]),
          option("shift", "移动一个影响力", [task("shift", id, { count: 1 })]),
        ],
        "recall",
      );
      return;
    case "public-road":
      decide(
        s,
        id,
        "选择改造为公路的航道",
        s.board.roads
          .filter((r) => !s.sites[r.id].publicRoad)
          .map((r) =>
            option(
              r.id,
              r.id,
              [task("public-road-at", id, { road: r.id })],
              r.id,
            ),
          ),
        "public-road",
      );
      return;
    case "public-road-at": {
      const owners = [
        ...new Set(s.sites[data.road].slots.filter(Boolean)),
      ] as string[];
      const steps: Step[] = [];
      s.sites[data.road].slots.forEach((_, index) =>
        steps.push(...removeInfluence(s, data.road, index, id)),
      );
      s.sites[data.road].publicRoad = true;
      prepend(s, [
        ...steps,
        ...(data.noCompensation
          ? []
          : owners.map((owner) => gain(owner, { score: 1 }))),
      ]);
      log(s, id, `${data.road} 改造为公路`);
      return;
    }
    case "different-opponents": {
      const used: string[] = data.used ?? [];
      const slots = occupied(s, "opponent", id).filter(
        (slot) =>
          !used.includes(
            s.sites[slotParts(slot)[0]].slots[slotParts(slot)[1]]!,
          ),
      );
      decide(
        s,
        id,
        "选择不同对手的影响力",
        slots.map((slot) =>
          option(
            slot,
            ownedSlotText(s, slot),
            [
              task("remove-at", id, { slot }),
              task("place-exact", id, { slot }),
              ...(count > 1
                ? [
                    task("different-opponents", id, {
                      count: count - 1,
                      used: [
                        ...used,
                        s.sites[slotParts(slot)[0]].slots[slotParts(slot)[1]],
                      ],
                    }),
                  ]
                : []),
            ],
            slotParts(slot)[0],
          ),
        ),
        "different-opponents",
      );
      return;
    }
    case "persistent": {
      const existing = p.persistent.find((v) => v.roleId === data.role);
      if (existing) {
        if (data.markers > existing.markers)
          decide(
            s,
            id,
            "持续角色再次入场 · 追加标记",
            Array.from(
              {
                length:
                  Math.min(data.markers - existing.markers, stock(s, id)) + 1,
              },
              (_, n) =>
                option(String(n), n + " 个标记", [
                  task("increase-lasting", id, { role: data.role, n }),
                ]),
            ),
            "persistent-markers",
          );
        return;
      }
      if (data.markers > 0 && !data.fixed) {
        decide(
          s,
          id,
          `${data.source ? `${data.source} · ` : ""}选择放置在持续角色上的玩家标记数量`,
          Array.from(
            { length: Math.min(data.markers, stock(s, id)) + 1 },
            (_, n) =>
              option(String(n), `${n} 个标记`, [
                task(
                  "persistent-at",
                  id,
                  data.discardAtZero
                    ? { role: data.role, markers: n, discardAtZero: true }
                    : { role: data.role, markers: n },
                ),
              ]),
          ),
          "persistent-markers",
        );
        return;
      }
      prepend(s, [task("persistent-at", id, data)]);
      return;
    }
    case "increase-lasting":
      p.persistent.find((v) => v.roleId === data.role)!.markers += data.n;
      return;
    case "persistent-at":
      if (
        (data.discardAtZero || ["passenger", "o-lin"].includes(data.role)) &&
        data.markers === 0
      )
        p.discard.push(data.role);
      else
        p.persistent.push({
          roleId: data.role,
          markers: data.markers,
          stash: [],
        });
      if (p.selected === data.role) p.selected = null;
      if (data.discardAtZero && data.markers === 0)
        log(s, id, `${ROLE_BY_ID[data.role].name} 未放标记，进入角色弃牌区`);
      else log(s, id, `${ROLE_BY_ID[data.role].name} 的持续效果生效`);
      return;
    case "retire-role":
      if (
        !data.lastingEnd &&
        fanExpert(p.oripathy?.entrepreneur)?.keepOnce?.(p, s)
      ) {
        prepend(s, expertStep(p, "disable", { role: data.role }));
        return;
      }
      log(s, id, `${ROLE_BY_ID[data.role]?.name ?? data.role} 移出游戏`);
      p.removed.push(data.role);
      p.persistent = p.persistent.filter((e) => e.roleId !== data.role);
      p.discard = p.discard.filter((r) => r !== data.role);
      if (p.selected === data.role) p.selected = null;
      if (data.role.startsWith("o-flow-")) endSpentMuelsyse(s, p);
      return;
    case "end-lasting":
      if (!p.persistent.some((v) => v.roleId === data.role)) return;
      p.persistent = p.persistent.filter((v) => v.roleId !== data.role);
      p.discard.push(data.role);
      return;
    case "finish-extra-role":
      if (
        !p.hand.includes(data.role) &&
        !p.removed.includes(data.role) &&
        !p.discard.includes(data.role) &&
        !p.persistent.some((v) => v.roleId === data.role)
      )
        p.discard.push(data.role);
      return;
    case "finish-role": {
      if (p.selected && (!data.role || p.selected === data.role)) {
        p.discard.push(p.selected);
        p.selected = null;
      }
      return;
    }
    case "upgrade": {
      const companies = s.activeEnterprises.filter(
        (c) =>
          c in p.enterprise &&
          c !== data.exclude &&
          (data.all
            ? s.players.some(
                (other) => other.enterprise[c] < companyLimit(c, s.round),
              )
            : p.enterprise[c] < companyLimit(c, s.round)),
      );
      decide(
        s,
        id,
        `${data.source ? `${data.source} · ` : ""}选择提升合作等级的企业`,
        companies.map((c) =>
          option(
            c,
            `${ENTERPRISE_NAMES[c]} · ${p.enterprise[c]} → ${Math.min(companyLimit(c, s.round), p.enterprise[c] + count)}`,
            [task("upgrade-at", id, { company: c, count, all: !!data.all })],
            undefined,
            s.oripathy
              ? (oripathyEnterpriseImage(c) ?? ENTERPRISE_IMAGES[c])
              : ENTERPRISE_IMAGES[c],
          ),
        ),
        "upgrade",
      );
      return;
    }
    case "upgrade-at": {
      const company = data.company;
      const targets = data.all
        ? Array.from(
            { length: s.players.length },
            (_, i) => s.players[(p.seat + i) % s.players.length],
          )
        : [p];
      const steps: Step[] = [];
      for (const v of targets) {
        if (!(company in v.enterprise)) continue;
        const previousLevel = v.enterprise[company];
        for (let i = 0; i < count; i++) {
          if (v.enterprise[company] >= companyLimit(company, s.round)) break;
          v.enterprise[company]++;
          if (!unlocked(company, v.enterprise[company], !!s.oripathy))
            steps.push(
              ...upgradeReward(s, v.id, company, v.enterprise[company]),
            );
        }
        if (v.enterprise[company] !== previousLevel)
          log(
            s,
            v.id,
            `${ENTERPRISE_NAMES[company]} 合作等级提升至 ${v.enterprise[company]}`,
          );
        if (v.enterprise[company] > previousLevel)
          steps.push(
            ...s.players.flatMap((owner) =>
              expertStep(owner, "upgraded", {
                actor: v.id,
                company,
                count: v.enterprise[company] - previousLevel,
              }),
            ),
            ...fanReactions(s, v.id, {
              kind: "upgraded",
              count: v.enterprise[company] - previousLevel,
            }),
            ...watchSteps(s.players, v.id, "upgraded", {
              company,
              count: v.enterprise[company] - previousLevel,
            }),
          );
      }
      prepend(s, steps);
      return;
    }
    case "upgrade-trigger":
      decide(
        s,
        id,
        `${data.source ? `${data.source} · ` : ""}选择提升并触发的同一家企业`,
        s.activeEnterprises
          .filter((c) => c in p.enterprise)
          .map((c) =>
            option(
              c,
              ENTERPRISE_NAMES[c],
              [
                task("upgrade-at", id, { company: c, count: 1 }),
                task(
                  "trigger",
                  id,
                  data.source
                    ? { company: c, source: data.source }
                    : { company: c },
                ),
              ],
              undefined,
              s.oripathy
                ? (oripathyEnterpriseImage(c) ?? ENTERPRISE_IMAGES[c])
                : ENTERPRISE_IMAGES[c],
            ),
          ),
        "upgrade-trigger",
      );
      return;
    case "trigger": {
      const pool = data.company ? [data.company] : s.activeEnterprises;
      const options = pool.flatMap((c: string) =>
        Array.from(
          {
            length: data.borrowFrom
              ? (player(s, data.borrowFrom).enterprise[c] ?? 0)
              : sharedLevel(s, p, c),
          },
          (_, i) => i + 1,
        )
          .filter((l) => unlocked(c, l, !!s.oripathy))
          .map((l) =>
            option(
              `${c}:${l}`,
              enterpriseLevelText(s, c, l),
              enterpriseSteps(s, id, c, l),
              undefined,
              s.oripathy
                ? (oripathyEnterpriseImage(c) ?? ENTERPRISE_IMAGES[c])
                : ENTERPRISE_IMAGES[c],
            ),
          ),
      );
      if (data.allUnlocked) {
        prepend(
          s,
          options.flatMap((o) => o.steps),
        );
        return;
      }
      decide(
        s,
        id,
        `${data.source ? `${data.source} · ` : ""}选择一个已解锁的企业特效`,
        options,
        "trigger",
      );
      return;
    }
    case "trigger-all-company":
      decide(
        s,
        id,
        "凯尔希：选择企业，触发所有已解锁特效",
        s.activeEnterprises
          .filter((c) => {
            const level = sharedLevel(s, p, c);
            // A first level can be a reward or blank, with no effect to trigger.
            return s.legacyPhoneEffects
              ? level > 0
              : Array.from({ length: level }, (_, i) => i + 1).some((n) =>
                  unlocked(c, n, !!s.oripathy),
                );
          })
          .map((c) =>
            option(
              c,
              ENTERPRISE_NAMES[c],
              [
                task("trigger-order", id, {
                  company: c,
                  levels: Array.from(
                    { length: sharedLevel(s, p, c) },
                    (_, i) => i + 1,
                  ).filter((l) => unlocked(c, l, !!s.oripathy)),
                }),
              ],
              undefined,
              s.oripathy
                ? (oripathyEnterpriseImage(c) ?? ENTERPRISE_IMAGES[c])
                : ENTERPRISE_IMAGES[c],
            ),
          ),
        "trigger-all-company",
      );
      return;
    case "trigger-order": {
      const levels: number[] = data.levels;
      if (!levels.length) return;
      decide(
        s,
        id,
        "选择下一个企业特效的结算顺序",
        levels.map((level) =>
          option(String(level), enterpriseLevelText(s, data.company, level), [
            ...enterpriseSteps(s, id, data.company, level),
            task("trigger-order", id, {
              ...data,
              levels: levels.filter((l) => l !== level),
            }),
          ]),
        ),
        "trigger-order",
      );
      return;
    }
    case "blacksteel-action":
      decide(
        s,
        id,
        `${data.sourceName ?? "黑钢国际"} · 剩 ${count} 次`,
        [
          option("place", "放置一次", [
            task("place", id, { count: 1 }),
            ...(count > 1
              ? [task("blacksteel-action", id, { ...data, count: count - 1 })]
              : []),
          ]),
          option("remove", "移除一次", [
            task("remove", id, { count: 1, who: "any" }),
            ...(count > 1
              ? [task("blacksteel-action", id, { ...data, count: count - 1 })]
              : []),
          ]),
        ],
        "blacksteel",
      );
      return;
    case "opponent-loss":
      decide(
        s,
        id,
        "选择对手",
        s.players
          .filter((v) => v.id !== id)
          .map((v) => option(v.id, v.name, [pay(v.id, data.reward)])),
        "opponent",
      );
      return;
    case "refresh-market":
      s.facilityDeck = shuffle(s, [
        ...s.facilityDeck,
        ...s.market,
        ...Object.values(s.oripathy?.marketUnder ?? {}).flat(),
      ]);
      if (s.oripathy) s.oripathy.marketUnder = {};
      s.market = [];
      refill(s);
      return;
    case "shuffle-facilities":
      s.facilityDeck = shuffle(s, s.facilityDeck);
      return;
    case "switch-lab":
      ensure(COMPLETE_RHINE_RULES, "莱茵生命三张原版科室须核验后接入规则包");
      decide(
        s,
        id,
        "选择莱茵生命科室",
        RHINE_DEPARTMENTS.map((_, i) => i)
          .filter((i) => data.initial || i !== s.activeLab)
          .map((i) =>
            option(String(i), RHINE_DEPARTMENTS[i].name, [
              task("set-lab", id, { lab: i, initial: !!data.initial }),
            ]),
          ),
        "lab",
      );
      return;
    case "set-lab":
      ensure(
        RHINE_DEPARTMENTS[data.lab]?.rewardEvidenceComplete,
        "科室奖励需原版牌面核验",
      );
      s.activeLab = data.lab;
      log(s, id, `莱茵生命激活 ${RHINE_DEPARTMENTS[data.lab].name}`);
      if (!data.initial && p.enterprise.rhine > 0)
        prepend(s, upgradeReward(s, id, "rhine", p.enterprise.rhine));
      return;
    case "rhine-reward": {
      const department = RHINE_DEPARTMENTS[data.lab];
      ensure(department?.rewardEvidenceComplete, "科室奖励需原版牌面核验");
      if (data.level <= 1) return;
      const reward = department.rewards[String(data.level)];
      ensure(reward, "科室奖励等级不存在");
      const effects = originalLabSteps(id, department.name, reward);
      // A reward with a cost names itself in its optional-payment prompt.
      if (!reward.cost)
        log(
          s,
          id,
          `莱茵生命${department.name} ${data.level} 级奖励：${labRewardText(reward)}`,
        );
      prepend(
        s,
        reward.cost
          ? [
              task("conditional", id, {
                cost: reward.cost,
                steps: effects,
                what: `莱茵生命${department.name} ${data.level} 级奖励：${labRewardText(reward)}`,
              }),
            ]
          : effects,
      );
      return;
    }
    case "rhine-structural-downgrade": {
      ensure(p.enterprise.rhine > 0, "莱茵生命合作等级无法再降低");
      p.enterprise.rhine--;
      log(s, id, `结构科：莱茵生命合作等级降低至 ${p.enterprise.rhine}`);
      prepend(s, upgradeReward(s, id, "rhine", p.enterprise.rhine));
      return;
    }
    case "rhine-defense-choice":
      decide(
        s,
        id,
        "防卫科：选择替换一次或移动两次影响力",
        [
          option("replace", "替换一次", [task("replace", id)]),
          option("shift", "移动两次", [task("shift", id, { count: 2 })]),
        ],
        "rhine-defense",
      );
      return;
    case "company-draw": {
      const { company, level } = data,
        deck = s.companyDecks![company][level];
      const label = fanCompany(company)!.decks[level].label;
      if (!deck.length) {
        prepend(s, [gain(id, { score: 1 })]);
        return;
      }
      const pool = deck.slice(0, 2);
      decide(
        s,
        id,
        label + " · 选择干员或获得 1 分",
        [
          option("score", "获得 1 分", [
            task("company-return", id, { company, level }),
            gain(id, { score: 1 }),
          ]),
          ...([...p.hand, ...p.discard].some(canRetire) ? pool : []).map(
            (role) =>
              option(
                role,
                ROLE_BY_ID[role].name,
                [task("operative-recruit", id, { company, level, role })],
                undefined,
                ROLE_BY_ID[role].image,
              ),
          ),
        ],
        "operative-draw",
        true,
      );
      return;
    }
    case "company-return": {
      const { company, level, role } = data;
      s.companyDecks![company][level] = shuffle(
        s,
        s.companyDecks![company][level].filter((r) => r !== role),
      );
      return;
    }
    case "operative-draw": {
      const pool = s.operativeDeck.splice(
        0,
        data.select
          ? s.operativeDeck.length
          : s.oripathy || s.players.length === 2
            ? 3
            : 2,
      );
      decide(
        s,
        id,
        "罗德岛：选择干员或获得 1 分",
        [
          option("score", "获得 1 分", [
            gain(id, { score: 1 }),
            task("return-operatives", id, { roles: pool }),
          ]),
          ...(p.hand.some(canRetire) || p.discard.some(canRetire)
            ? pool
            : []
          ).map((role) =>
            option(
              role,
              ROLE_BY_ID[role].name,
              [task("operative-recruit", id, { role, pool })],
              undefined,
              ROLE_BY_ID[role].image,
            ),
          ),
        ],
        "operative-draw",
        true,
      );
      return;
    }
    case "return-operatives":
      s.operativeDeck = shuffle(s, [...s.operativeDeck, ...data.roles]);
      return;
    case "operative-recruit":
      decide(
        s,
        id,
        "选择公开退役一张手牌或弃牌",
        [...p.hand, ...p.discard]
          .filter(canRetire)
          .map((role) =>
            option(
              role,
              ROLE_BY_ID[role].name,
              [
                task("retire-hand", id, { role }),
                task("operative-recruit-at", id, { ...data, retire: role }),
              ],
              undefined,
              ROLE_BY_ID[role].image,
            ),
          ),
        "operative-retire",
      );
      return;
    case "operative-recruit-at":
      p.discard = p.discard.filter((r) => r !== data.retire);
      p.hand.push(data.role);
      if (data.company) {
        prepend(s, [task("company-return", id, data)]);
        log(s, id, "招募 " + ROLE_BY_ID[data.role].name, [id]);
        if (data.retire.startsWith("o-flow-")) endSpentMuelsyse(s, p);
        return;
      }
      s.operativeDeck = shuffle(s, [
        ...s.operativeDeck,
        ...data.pool.filter((r: string) => r !== data.role),
      ]);
      log(s, id, `招募 ${ROLE_BY_ID[data.role].name}`);
      if (data.retire.startsWith("o-flow-")) endSpentMuelsyse(s, p);
      return;
    case "rhodes-recall":
      decide(
        s,
        id,
        "罗德岛：收回一张弃牌，其余手牌弃置",
        recallable(p).map((role) =>
          option(
            role,
            ROLE_BY_ID[role].name,
            [task("rhodes-recall-at", id, { role })],
            undefined,
            ROLE_BY_ID[role].image,
          ),
        ),
        "rhodes-recall",
      );
      return;
    case "rhodes-road-income":
      prepend(s, [
        gain(id, {
          cash: s.board.roads.reduce(
            (n, road) =>
              n + s.sites[road.id].slots.filter((owner) => owner === id).length,
            0,
          ),
        }),
      ]);
      return;
    case "rhodes-recall-at":
      log(
        s,
        id,
        `收回 ${ROLE_BY_ID[data.role]?.name ?? data.role}，其余 ${p.hand.length} 张手牌移入弃牌区`,
      );
      p.discard = p.discard.filter((r) => r !== data.role);
      p.discard.push(...p.hand);
      p.hand = [data.role];
      prepend(s, [gain(id, { cash: 10 })]);
      return;
    case "harvest":
      if (!p.city) return;
      s.decision = planHarvest(s, id, data);
      return;
    case "pattern-declare": {
      const pattern = PATTERN_BY_ID[data.pattern];
      if (stock(s, id) <= 0) return;
      const matches = patternMatches(p, pattern.id);
      decide(
        s,
        id,
        `宣告 ${pattern.name} · 选择组合`,
        matches.map((cells, i) =>
          option(
            String(i),
            `城市格 ${cells.map((c) => Number(c) + 1).join("、")}`,
            [task("pattern-declare-at", id, { pattern: pattern.id, cells })],
          ),
        ),
        "pattern",
      );
      return;
    }
    case "pattern-declare-at": {
      for (const cell of data.cells) p.built[cell].used = true;
      const pattern = PATTERN_BY_ID[data.pattern];
      const already = p.claims.some((c) => c.patternId === pattern.id);
      const usedThisRound = p.claims.some(
        (c) => c.patternId === pattern.id && c.cooldown > 0,
      );
      p.claims.push({
        patternId: pattern.id,
        cooldown: usedThisRound ? 1 : 0,
        uses: pattern.level === 2 ? (already ? 0 : 2) : -1,
        cells: [...data.cells],
      });
      if (data.extraCash) p.wallet.cash += data.extraCash;
      else changeScore(s, p, pattern.score);
      log(
        s,
        id,
        "宣告 " +
          pattern.name +
          (data.extraCash
            ? "，获得 " + data.extraCash + " 金券"
            : scoreOverride(s, p)
              ? ""
              : "，获得 " + pattern.score + " 分"),
      );
      prepend(s, [
        ...(data.extraCash
          ? []
          : watchSteps(s.players, id, "declared", { pattern: pattern.id })),
        ...flowSteps(
          s.players,
          id,
          data.extraCash
            ? { cash: data.extraCash }
            : { score: scoreOverride(s, p) ? 0 : pattern.score },
        ),
      ]);
      if (!data.extraCash)
        for (const seat of s.players)
          prepend(
            s,
            expertStep(seat, "declared", { actor: id, pattern: pattern.id }),
          );
      for (const cell of data.cells)
        if (p.built[cell]?.cardId === "o-settlement")
          prepend(s, [task("o:settlement-return", id, { cell })]);
        else if (p.built[cell])
          prepend(
            s,
            fanFacilityUsed(s, id, p.built[cell].cardId, cell, fanRuntime(s)),
          );
      if (pattern.effect === "o-emerging")
        prepend(s, [task("build", id, { nonWild: true })]);
      if (pattern.effect === "o-management")
        prepend(s, [task("o:management", id)]);
      if (pattern.effect === "relay")
        prepend(s, [gain(id, { rock: 1, ore: 1, iron: 1 })]);
      if (isFanId(pattern.id))
        prepend(s, fanDeclared(s, id, pattern.id, fanRuntime(s)));
      return;
    }
    case "special": {
      const index = p.claims.findIndex(
        (c) => c.patternId === data.pattern && c.cooldown === 0 && c.uses !== 0,
      );
      ensure(data.borrowed || index >= 0, "样式行动本回合不可用");
      const claim = p.claims[index];
      const pattern = PATTERN_BY_ID[data.pattern];
      if (!data.borrowed) {
        for (const c of p.claims)
          if (c.patternId === pattern.id) c.cooldown = 1;
        if (claim.uses > 0) claim.uses--;
        // The journal names the pattern and what it does, uses left included
        // (a borrowed pattern is named by the choice that borrowed it).
        log(s, id, `使用 ${specialLabel(p, pattern.id, s.mobilizePlaces)}`);
      }
      if (
        !data.borrowed &&
        pattern.level === 2 &&
        pattern.effect !== "command-center" &&
        !fanKeepsRoles(pattern.id)
      ) {
        ensure(!p.roleUsedThisTurn, "本轮已使用角色，不能执行此高级样式");
        s.roleBlocked = true;
      }
      const markers = p.claims.filter((c) => c.patternId === pattern.id).length;
      const steps: Step[] = [];
      switch (pattern.effect) {
        case "o-offices":
          steps.push(task("o:company-double-trigger", id));
          break;
        case "military":
          steps.push(task("place", id, { count: Math.min(3, markers) }));
          break;
        case "mobilize":
          // The card shows the replace icon (green and red arrows), as on
          // 佣兵指挥部 and 雷蛇's tactic, not the single green place arrow.
          steps.push(
            s.mobilizePlaces
              ? task("place", id, { count: 1 })
              : task("replace", id),
          );
          break;
        case "composite":
          steps.push(task("composite-payment", id));
          break;
        case "outpost":
          steps.push(
            task("place", id, { count: 2, targets: [p.city] }),
            task("shift", id, { count: markers }),
          );
          break;
        case "enterprise-park":
          steps.push(task("upgrade", id, { count: 2 }));
          break;
        case "city-expansion":
          steps.push(
            pay(id, { score: 1 }),
            task("build", id, { source: "deck" }),
            task("shuffle-facilities", id),
          );
          break;
        case "commercial":
          steps.push(task("commercial-reward", id), task("extra-main", id));
          break;
        case "industrial-core":
          steps.push(
            task("conditional", id, {
              cost: { cash: 6 },
              steps: [
                task("extra-main", id, { special: true }),
                task("extra-main", id, { special: true }),
              ],
            }),
          );
          break;
        case "efficient":
          steps.push(
            task("conditional", id, {
              cost: { ore: 3 },
              steps: [
                task("city", id, { free: true }),
                task("city", id, { free: true }),
              ],
            }),
          );
          break;
        case "command-center":
          s.roleDualThisTurn = true;
          steps.push(task("extra-main", id));
          break;
        case "security":
          steps.push(task("security", id, { count: 2 }));
          break;
        default: {
          const fan = fanSpecial(s, id, pattern.id, markers, fanRuntime(s));
          if (!fan) throw new RuleError("该样式没有特殊行动");
          steps.push(...fan);
        }
      }
      prepend(s, steps);
      return;
    }
    case "pay-basic": {
      if (count <= 0) return;
      const resources: Resource[] = data.resources ?? BASIC;
      ensure(
        resources.reduce((n, r) => n + p.wallet[r], 0) >= count,
        "基础资源不足",
      );
      decide(
        s,
        id,
        `${data.source ? `${data.source} · ` : ""}支付基础资源 · 剩 ${count} 个`,
        resources
          .filter((r) => p.wallet[r] > 0)
          .map((r) =>
            option(r, RESOURCE_NAMES[r], [
              pay(id, { [r]: 1 }),
              ...(count > 1
                ? [task("pay-basic", id, { ...data, count: count - 1 })]
                : []),
            ]),
          ),
        "pay-basic",
      );
      return;
    }
    case "composite-payment": {
      const options: Option[] = [];
      for (const rock of compositePayments(p)) {
        const cost = compositeCost(rock);
        if (cityOptions(s, id, { free: true }).length)
          options.push(
            option(String(rock), `支付 ${moneyText(cost)}`, [
              pay(id, cost),
              task("city", id, { free: true, placeRoad: true }),
            ]),
          );
      }
      options.push(option("skip", "跳过付费效果", []));
      decide(s, id, "复合动力系统：选择资源组合", options, "composite-payment");
      return;
    }
    case "commercial-reward":
      decide(
        s,
        id,
        "核心商业区：选择奖励",
        [
          option("cash", "4 金券", [gain(id, { cash: 4 })]),
          ...BASIC.map((r) =>
            option(r, `1 ${RESOURCE_NAMES[r]}`, [gain(id, { [r]: 1 })]),
          ),
        ],
        "commercial",
      );
      return;
    case "platform-payment":
      decide(
        s,
        id,
        "大型采集平台：选择支付方式",
        [
          ...(p.wallet.cash >= 16
            ? [option("cash", "支付 16 金券", [pay(id, { cash: 16 })])]
            : []),
          option("score", "失去 1 分", [pay(id, { score: 1 })]),
        ],
        "platform",
      );
      return;
    case "security":
      if (count <= 0) return;
      decide(
        s,
        id,
        "警备队辖区：选择行动",
        [
          ...(canPay(p, { rock: 2, iron: 1 })
            ? [
                option("replace", "支付 2 源岩、1 异铁，替换一个影响力", [
                  pay(id, { rock: 2, iron: 1 }),
                  task("replace", id),
                  ...(count > 1
                    ? [task("security", id, { count: count - 1 })]
                    : []),
                ]),
              ]
            : []),
          option("place", "放置影响力，获得 1 源石", [
            task("place", id, { count: 1 }),
            gain(id, { ore: 1 }),
            ...(count > 1 ? [task("security", id, { count: count - 1 })] : []),
          ]),
          option("remove", "移除影响力，获得 2 异铁", [
            task("remove", id, { count: 1, who: "any" }),
            gain(id, { iron: 2 }),
            ...(count > 1 ? [task("security", id, { count: count - 1 })] : []),
          ]),
        ],
        "security",
      );
      return;
    case "extra-main":
      grantMain(s, !!data.special);
      return;
    case "start-round": {
      if (s.round === 1) {
        const { funds } = rulesFor(s.rules, s.players.length);
        // Funds grow with the place in turn order, counted from the first
        // round's starting player.
        s.players.forEach((v, i) => {
          const place = (i - s.first + s.players.length) % s.players.length;
          v.wallet.cash += funds[place];
          if (s.players.length === 2 && place === 1) changeScore(s, v, 3);
        });
      }
      s.phase = "select";
      s.lap = 1;
      s.mainDone = false;
      s.mainRemaining = override(s, "main", 1, s.players[s.first].id);
      delete s.ordinaryMainRemaining;
      s.extraOnly = false;
      s.roleBlocked = false;
      s.roleDualThisTurn = false;
      const steps: Step[] = [];
      const marketSteps: Step[] = [];
      if (s.oripathy && s.players.length === 3)
        marketSteps.push(
          task("market-remove", s.players[s.first].id, { count: 1 }),
        );
      if (s.players.length === 2)
        for (let i = 0; i < s.players.length; i++)
          marketSteps.push(
            task(
              "market-remove",
              s.players[(s.first + i) % s.players.length].id,
              { count: 1 },
            ),
          );
      if (s.expansion && s.round === redZoneOpensAt(s.players.length, s.rules))
        for (let i = 0; i < s.players.length; i++)
          steps.push(
            task("upgrade", s.players[(s.first + i) % s.players.length].id),
          );
      // Infection flow card p. 10: red-zone upgrades precede market removal.
      if (s.oripathy) steps.push(...marketSteps);
      else steps.unshift(...marketSteps);
      for (let i = 0; i < s.players.length; i++) {
        const v = s.players[(s.first + i) % s.players.length];
        const expert = fanExpert(v.oripathy?.entrepreneur);
        const onlyAttached =
          v.hand.length > 0 &&
          expert?.separateAttachedRecall &&
          v.hand.every((r) => attachedExpert(r) === expert);
        if (!v.hand.length || onlyAttached) {
          const cards = recallable(v).filter(
            (r) => !onlyAttached || attachedExpert(r) !== expert,
          );
          if (cards.length) {
            const reason = onlyAttached ? "普通角色牌用完" : "手牌用完";
            log(s, v.id, `${reason}，回收 ${cards.length} 张角色牌`);
            v.hand.push(...cards);
            v.discard = v.discard.filter((r) => !cards.includes(r));
          }
        }
      }
      if (s.modRules) {
        for (const seat of s.players) {
          const cap = override(s, "hand", Infinity, seat.id);
          if (seat.hand.length <= cap) continue;
          const excess: string[] = [];
          let kept = 0;
          seat.hand = seat.hand.filter((role) => {
            if (attachedExpert(role) || isExtraRole(role) || ++kept <= cap)
              return true;
            excess.push(role);
            return false;
          });
          if (!excess.length) continue;
          seat.discard.push(...excess);
          log(
            s,
            seat.id,
            "回合初手牌超限，按原顺序将末尾 " +
              excess.length +
              " 张普通角色牌弃置",
          );
        }
      }
      const dilemma = dilemmaIn(s.rules, s.round);
      if (s.oripathy?.expert && dilemma)
        for (const actor of playerOrder(s))
          steps.push(
            dilemma === s.round
              ? task("o:dilemma", actor)
              : task("dilemma-moved", actor, { round: dilemma }),
          );
      if (s.oripathy?.expert)
        for (const v of s.players)
          // Official p. 5: the first dilemma comes before the covering, so
          // round 1 already gives this command.
          if (
            v.oripathy?.entrepreneur === "agnes" &&
            (hasDilemma(v, 1) ||
              (s.round === dilemmaRounds(s.rules)[0] && !s.legacyCards))
          )
            steps.push(task("o:commands", v.id, { count: 1 }));
      for (const seat of s.players) steps.push(...expertStep(seat, "round"));
      if (s.entitySources) steps.push(...entityRound(s));
      if (s.statusSources) steps.push(...statusRound(s));
      if (s.round > 1 && s.economies) steps.push(...economyRound(s));
      if (s.modDelayed?.length) steps.push(...s.modDelayed.splice(0));
      steps.push(...scriptMoment(s, id, "round"));
      steps.push(task("parallel-roles", id));
      for (const v of s.players) steps.push(...expertStep(v, "cover"));
      for (const v of playerOrder(s))
        steps.push(...watchSteps(s.players, v, "covered"));
      steps.push(...scriptMoment(s, id, "covered"));
      steps.push(task("begin-actions", id));
      prepend(s, steps);
      return;
    }
    // A dilemma printed for another round than this one; `round` is its own.
    case "dilemma-moved": {
      const who = p.oripathy?.entrepreneur;
      if (!who) return;
      const round = Number(data.round);
      const expert = ALL_ENTREPRENEURS.find((v) => v.id === who)!;
      const face = expert.dilemmas[OFFICIAL_NUMBERS.dilemmas.indexOf(round)];
      decide(
        s,
        id,
        `第 ${s.round} 回合 · ${expert.name}的抉择（牌面第 ${round} 回合）`,
        ["A", "B"].map((side) =>
          option(
            side,
            dilemmaDescription(who, round, side),
            [task("o:dilemma-at", id, { round, side })],
            undefined,
            oripathyArt(face + (side === "B" ? "-back" : "")),
          ),
        ),
        "o:dilemma",
      );
      return;
    }
    case "parallel-roles":
      beginParallel(s, "select-role");
      return;
    case "together": {
      const asked = data.asked as { id: string }[];
      beginParallel(
        s,
        "together",
        asked.map((v) => task("together-ask", v.id, v)),
        undefined,
        { title: data.title, then: data.then, as: data.as },
      );
      return;
    }
    case "together-ask": {
      const answers = data.answers as {
        workshopOrder?: Option["workshopOrder"];
        id: string;
        label: string;
        value: unknown;
        image?: string;
      }[];
      if (!answers.length) return;
      if (answers.length === 1) {
        s.parallel!.players[id].answer = answers[0].value;
        return;
      }
      decide(
        s,
        id,
        data.title,
        answers.map((v) => ({
          ...option(
            v.id,
            v.label,
            [task("together-answer", id, { value: v.value })],
            undefined,
            v.image,
          ),
          ...(v.workshopOrder ? { workshopOrder: v.workshopOrder } : {}),
        })),
        data.look ?? "together",
        true,
      );
      return;
    }
    case "together-answer":
      s.parallel!.players[id].answer = data.value;
      return;
    case "parallel-harvest": {
      const turn = Number(data.turn ?? 1);
      if (s.oripathy && turn === 1)
        for (const v of s.players) {
          for (const role of v.coveredFlows ?? []) {
            if (isExtraRole(role)) v.hand.push(role);
            else v.discard.push(role);
          }
          v.coveredFlows = [];
          if (v.selected && isExtraRole(v.selected)) {
            v.hand.push(v.selected);
            v.selected = null;
          }
        }
      // How often each player gathers: a scenario may say so for this round.
      const { low, high } = RULE_NUMBERS.harvests;
      const usual = rulesFor(s.rules, s.players.length).harvests;
      const times: Record<string, number> =
        data.times ??
        Object.fromEntries(
          s.players.map((v) => [
            v.id,
            Math.max(
              low,
              Math.min(
                high,
                override(
                  s,
                  "harvest",
                  Math.floor(scriptHarvests(s, v.id) ?? usual),
                  v.id,
                ),
              ),
            ),
          ]),
        );
      const most = Math.max(...Object.values(times));
      if (!most) {
        log(s, null, "本回合不采集");
        return;
      }
      if (turn < most)
        prepend(s, [task("parallel-harvest", id, { times, turn: turn + 1 })]);
      beginParallel(
        s,
        "harvest",
        playerOrder(s)
          .filter((v) => times[v] >= turn)
          .map((v) => task("harvest", v)),
        undefined,
        most > 1 ? { title: `第 ${turn} 次采集（共 ${most} 次）` } : undefined,
      );
      return;
    }
    case "select-role": {
      if (!p.hand.length) return;
      decide(
        s,
        id,
        "秘密盖放本回合角色牌",
        p.hand.map((role) =>
          option(
            role,
            ROLE_BY_ID[role].name,
            [task("select-role-at", id, { role })],
            undefined,
            ROLE_BY_ID[role].image,
          ),
        ),
        "select-role",
        true,
      );
      return;
    }
    case "select-role-at":
      p.selected = data.role;
      p.hand = p.hand.filter((r) => r !== data.role);
      p.revealed = false;
      if (p.persistent.some((v) => v.roleId === "o-muelsyse"))
        prepend(s, [task("o:cover-flow", id)]);
      prepend(s, fanReactions(s, id, { kind: "covered", role: data.role }));
      log(s, id, "盖放了一张角色牌");
      return;
    case "begin-actions":
      s.phase = "actions";
      s.active = s.first;
      if (s.oripathy?.lock?.owner === s.players[s.first].id)
        s.oripathy.lock = null;
      if (s.oripathy)
        for (const v of s.players) v.oripathy!.turnBlocked = false;
      for (const v of s.players) v.roleUsedThisTurn = false;
      log(s, null, `第 ${s.round} 回合 · 第 1 轮行动`);
      prepend(s, watchSteps(s.players, s.players[s.active].id, "turn"));
      return;
    case "cleanup": {
      s.phase = "cleanup";
      const steps: Step[] = scriptMoment(s, id, "cleanup");
      const at = s.scheduled.filter((v) => v.at === "cleanup");
      s.scheduled = s.scheduled.filter((v) => v.at !== "cleanup");
      for (let i = 0; i < s.players.length; i++) {
        const v = s.players[(s.first + i) % s.players.length];
        const effects = at
          .filter((t) => t.step.actor === v.id)
          .map((t) => t.step);
        for (const persistent of v.persistent) {
          const added: Record<string, string> = {
            "o-swire": "o:swire-cleanup",
            "o-gavial": "o:gavial-cleanup",
            "o-lin": "o:lin-cleanup",
            "o-jessica": "o:mortgage-cleanup",
          };
          if (added[persistent.roleId])
            effects.push(task(added[persistent.roleId], v.id));
          if (persistent.roleId === "mudrock")
            effects.push(
              task("conditional", v.id, {
                cost: { rock: 2 },
                steps: [task("place", v.id, { count: 1 })],
              }),
            );
          if (
            persistent.roleId === "dorothy" &&
            (!s.legacyPhoneEffects || persistent.markers >= 2)
          )
            effects.push(task("dorothy-cleanup", v.id));
          if (isFanId(persistent.roleId)) {
            const effect = fanRoleCleanup(
              s,
              v.id,
              persistent.roleId,
              fanRuntime(s),
            );
            if (effect) effects.push(effect);
          }
        }
        if (v.oripathy?.awards.includes("1187"))
          effects.push(task("o:award-cleanup", v.id));
        effects.push(...scriptAwardCleanup(s, v));
        if (v.oripathy?.entrepreneur)
          effects.push(task("o:entrepreneur-cleanup", v.id));
        steps.push(task("cleanup-order", v.id, { effects }));
      }
      steps.push(...scriptMoment(s, id, "end"), task("next-round", id));
      prepend(s, steps);
      return;
    }
    case "cleanup-order": {
      const effects: Step[] = data.effects;
      // Asked again after each one: an earlier effect can give a later one
      // something to do, or take it away.
      const useful = effects.filter(
        (effect) => s.listIdleCleanup || changesTable(s, [effect]),
      );
      if (!useful.length) return;
      if (useful.length === 1) {
        const rest = effects.filter((effect) => effect !== useful[0]);
        prepend(s, [
          useful[0],
          ...(rest.length
            ? [task("cleanup-order", id, { effects: rest })]
            : []),
        ]);
        return;
      }
      const labels = effects.map((effect) => cleanupLabel(s, effect));
      decide(
        s,
        id,
        "选择收尾效果的执行顺序",
        useful.map((effect) => {
          const index = effects.indexOf(effect);
          return option(String(index), labels[index], [
            task("cause", id, {
              text: labels[index].includes("：")
                ? labels[index].split("：")[0]
                : labels[index],
            }),
            effect,
            task("cleanup-order", id, {
              effects: effects.filter((_, i) => i !== index),
            }),
          ]);
        }),
        "cleanup-order",
      );
      return;
    }
    case "next-round": {
      for (const v of s.players) {
        for (const claim of v.claims) claim.cooldown = 0;
        for (const d of v.oripathy?.dilemmas ?? []) d.used = false;
        if (v.selected) {
          const cards = recallable(v);
          v.hand.push(v.selected, ...cards);
          v.discard = v.discard.filter((r) => !cards.includes(r));
          v.selected = null;
        }
        v.revealed = false;
        fanExpert(v.oripathy?.entrepreneur)?.endRound?.(v);
        delete v.singleCovered;
        v.played = [];
        if (v.removedBy) delete v.removedBy;
        if (v.fanCityRemovals !== undefined) delete v.fanCityRemovals;
        if (v.fanDual && v.fanDual.round <= s.round) delete v.fanDual;
        scriptOver(s, v, "round");
      }
      const threshold = override(s, "finish", 0);
      const early =
        scriptEnds(s) ||
        (threshold && s.players.some((v) => v.wallet.score >= threshold)
          ? "即时分达到 " + threshold + "，按原有终局规则结算"
          : undefined);
      if (early && s.round < lastRound(s)) log(s, null, `提前结束：${early}`);
      s.first = s.firstOverride ?? (s.first + 1) % s.players.length;
      s.firstOverride = null;
      if (early || s.round >= lastRound(s)) {
        s.phase = "finished";
        s.finalScores = scoreGame(s);
        const teams = teamStandings(s, s.finalScores);
        s.winners = rankedScores(s)
          .filter((line) => line.rank === 1)
          .map((line) => line.playerId);
        const goal = reachedGoal(s);
        if (goal) {
          s.outcome = goal;
          s.winners = goal.won ? s.players.map((v) => v.id) : [];
          log(
            s,
            null,
            `拓荒结束：${goal.won ? "合作成功" : "合作失败"}（目标：${goal.text}）`,
          );
          return;
        }
        if (teams.length) {
          // Between equal teams the same things decide, added up.
          const level = (members: string[]) =>
            members
              .map((v) =>
                standing(
                  s,
                  s.finalScores.find((x) => x.playerId === v)!,
                ).slice(1),
              )
              .reduce((a, b) => a.map((n, i) => n + b[i]));
          const top = teams.filter((v) => v.total === teams[0].total);
          const most = top
            .map((v) => level(v.members))
            .reduce((a, b) => {
              const i = a.findIndex((n, k) => n !== b[k]);
              return i >= 0 && b[i] > a[i] ? b : a;
            });
          const won = top.filter(
            (v) => String(level(v.members)) === String(most),
          );
          s.winners = won.flatMap((v) => v.members);
          log(
            s,
            null,
            `拓荒结束：${won.map((v) => `${teamName(s, v.team)}（${v.members.map((m) => player(s, m).name).join("、")}）`).join("、")} 获胜，${teams.map((v) => `${teamName(s, v.team)} ${v.total} 分`).join("，")}`,
          );
          return;
        }
        log(
          s,
          null,
          `拓荒结束：${s.winners.map((id) => player(s, id).name).join("、")} 获胜`,
        );
      } else {
        s.round++;
        prepend(s, [task("start-round", s.players[s.first].id)]);
      }
      return;
    }
    default:
      throw new RuleError(`未知效果：${step.kind}`);
  }
}
function emptySlotsForMoving(
  s: GameState,
  owner: string,
  from: string,
): string[] {
  if (s.pieces && pieceFixed(s, from)) return [];
  // Moving ignores supply. Vacating the origin can only add that very
  // slot to the empty list, and a move back to it is excluded below.
  return emptySlots(s, owner, undefined, { moving: true }).filter(
    (to) => to !== from,
  );
}
function canMoveInfluence(s: GameState, id: string): boolean {
  return occupied(s, "self", id).some(
    (slot) => emptySlotsForMoving(s, id, slot).length > 0,
  );
}
function queueMain(s: GameState, actor: string, action: string, steps: Step[]) {
  prepend(s, mainActionSteps(s, actor, action, steps, fanRuntime(s)));
}
function mainOptions(
  s: GameState,
  id: string,
  preview?: (options: Option[]) => void,
): Option[] {
  const options: Option[] = [];
  if (emptySlots(s, id).length)
    options.push(
      option("deploy", "部署 · 放置一次影响力", [
        task("place", id, { count: 1 }),
      ]),
    );
  if (canMoveInfluence(s, id))
    options.push(
      option(
        "shift",
        s.legacyShift ? "调度 · 移动两次影响力" : "调度 · 至多移动两次影响力",
        [
          task(
            "shift",
            id,
            s.legacyShift ? { count: 2 } : { count: 2, upTo: true },
          ),
        ],
      ),
    );
  if (exploreOptions(s, id).length)
    options.push(
      option("explore", "探索 · 支付路费并结算事件", [task("explore", id)]),
    );
  const { cityCost } = rulesFor(s.rules, s.players.length);
  const cityMove = fanMainCityMove(
    player(s, id),
    override(s, "move", cityCost, id),
  );
  if (cityOptions(s, id, cityMove).length)
    options.push(
      option("city", `城市移动 · 支付 ${cityMove.oreCost} 源石`, [
        task(
          "city",
          id,
          cityMove.oreCost === cityCost && !cityMove.placeRoad
            ? undefined
            : cityMove,
        ),
      ]),
    );
  const builds = buildOptions(s, id, {});
  if (builds.length) {
    preview?.(builds);
    options.push(option("build", "建设 · 购买并放置设施", [task("build", id)]));
  }
  return options;
}
function convertible(s: GameState, p: Player) {
  const spec = fanExpert(p.oripathy?.entrepreneur)?.convertSpecial?.(p, s);
  if (!spec || p.wallet.prime < spec.required) return [];
  const actor = {
    ...p,
    wallet: { ...p.wallet, prime: p.wallet.prime - spec.required },
  };
  const table = { ...s, mainDone: false, extraOnly: false };
  const before = expertStep(p, "convert");
  const options = expertActions(table, actor, stock(s, p.id), canPay, canDock)
    .filter((a) => a.group === "main")
    .map((a) =>
      option(a.id, a.label, [
        ...before,
        task("o:ability", p.id, { action: a.command.action }),
      ]),
    );
  for (const claim of actor.claims) {
    const pattern = PATTERN_BY_ID[claim.patternId];
    if (
      claim.cooldown ||
      claim.uses === 0 ||
      !specialReady(pattern, (cost) => canPay(actor, cost)) ||
      (pattern.level === 2 &&
        pattern.effect !== "command-center" &&
        !fanKeepsRoles(pattern.id) &&
        p.roleUsedThisTurn) ||
      options.some((o) => o.id === pattern.id)
    )
      continue;
    options.push(
      option(pattern.id, specialLabel(actor, pattern.id, s.mobilizePlaces), [
        ...before,
        task("special", p.id, { pattern: pattern.id }),
      ]),
    );
  }
  return options;
}
export function getLegalActions(s: GameState, id: string): LegalAction[] {
  return legalActions(s, id, false);
}
function legalActions(
  s: GameState,
  id: string,
  legacyConversion: boolean,
  preview?: (options: Option[]) => void,
): LegalAction[] {
  s = withParallelPhase(s);
  const p = player(s, id);
  const decision = currentDecision(
    s,
    s.parallel ? s.parallel.players[id].decision : s.decision,
  );
  if (decision)
    return decision.playerId === id
      ? decision.options.map((o) => ({
          id: o.id,
          label: o.label,
          group: "choice",
          command: { type: "choose", optionId: o.id },
          target: o.target,
          ...(o.workshopOrder ? { workshopOrder: o.workshopOrder } : {}),
        }))
      : [];
  if (s.parallel) return [];
  if (s.phase !== "actions" || s.players[s.active].id !== id || s.queue.length)
    return [];
  const actions: LegalAction[] = [
    ...expertActions(s, p, stock(s, id), canPay, canDock),
  ];
  if (s.oripathy?.expert)
    for (const v of guestActions(s, p))
      if (v.timing !== "main" || !(s.mainDone || s.extraOnly))
        actions.push({
          id: `expert:guest:${v.owner.seat}:${v.id}`,
          label: v.label,
          group: v.timing,
          command: {
            type: "ability",
            action: `guest:${v.owner.seat}:${v.id}`,
          },
        });
  if (!s.mainDone) {
    for (const o of mainOptions(s, id, preview))
      actions.push({
        id: o.id,
        label: o.label,
        group: "main",
        command: { type: "main", action: o.id },
      });
    for (const claim of p.claims) {
      const pattern = PATTERN_BY_ID[claim.patternId];
      if (
        s.extraOnly ||
        claim.cooldown ||
        claim.uses === 0 ||
        !specialReady(pattern, (cost) => canPay(p, cost)) ||
        (pattern.level === 2 &&
          pattern.effect !== "command-center" &&
          !fanKeepsRoles(pattern.id) &&
          p.roleUsedThisTurn)
      )
        continue;
      if (!actions.some((a) => a.id === `special:${pattern.id}`))
        actions.push({
          id: `special:${pattern.id}`,
          label: specialLabel(p, pattern.id, s.mobilizePlaces),
          group: "main",
          command: { type: "special", patternId: pattern.id },
        });
    }
  }
  const conversion = fanExpert(p.oripathy?.entrepreneur)?.convertSpecial?.(
    p,
    s,
  );
  const conversions = conversion ? convertible(s, p) : [];
  if (conversion && conversions.length) {
    if (conversion.forced)
      for (let i = actions.length - 1; i >= 0; i--) {
        const a = actions[i];
        if (
          a.group === "main" &&
          (a.command.type === "special" || a.command.type === "ability")
        )
          actions.splice(i, 1);
      }
    if (conversion.forced && !legacyConversion) {
      for (const o of conversions)
        actions.push({
          id: `quick-special:${o.id}`,
          label: o.label,
          quickBadge: conversion.badge,
          group: "quick",
          command: {
            type: "ability",
            action: "convert-special",
            optionId: o.id,
          },
        });
    } else
      actions.push({
        id: "expert:convert-special",
        label: conversion.label,
        group: "quick",
        command: { type: "ability", action: "convert-special" },
      });
  }
  // Strategy and tactic in a row may come from more than one source; when
  // they overlap, say which, and which of them is spent by using it.
  const holder = dualRole(p);
  const amiya = !!holder;
  const amiyaName =
    !holder || holder === "o-amiya"
      ? "阿米娅 · 合作协议"
      : ROLE_BY_ID[holder].name;
  const freeDual = s.active === s.first || !!s.roleDualThisTurn;
  const optionalAmiya = amiya && pendingRulings(s);
  const fanDual = p.fanDual?.round === s.round ? p.fanDual : undefined;
  const dualSources = (roleGrant?: Player["fanDual"]): ActionSource[] => [
    ...(amiya
      ? [
          {
            name: amiyaName,
            note:
              optionalAmiya && (freeDual || roleGrant)
                ? "本次保留"
                : "用后弃置",
            spent: !(optionalAmiya && (freeDual || roleGrant)),
          },
        ]
      : []),
    ...(s.active === s.first
      ? [{ name: "大总统先手", note: "不消耗", spent: false }]
      : []),
    ...(s.roleDualThisTurn
      ? [{ name: "拓荒指挥中枢", note: "不消耗", spent: false }]
      : []),
    ...(roleGrant
      ? [
          {
            name: roleGrant.source,
            note:
              freeDual || (amiya && !optionalAmiya) ? "本次保留" : "使用后消耗",
            spent: !freeDual && (!amiya || optionalAmiya),
          },
        ]
      : []),
  ];
  const sourceText = (list: ActionSource[]) =>
    list.map((v) => `${v.name}（${v.note}）`).join("；");
  // Shown when sources overlap; with 合作协议 optional, its sole use says it
  // spends the card, and a single side says the card stays.
  const singleList: ActionSource[] | undefined = optionalAmiya
    ? [{ name: amiyaName, note: "保留", spent: false }]
    : undefined;
  const modeNote = (mode: string, roleGrant?: Player["fanDual"]) => {
    const dual = mode.includes("-");
    const sources = dual ? dualSources(roleGrant) : singleList;
    const list =
      dual && (sources?.length ?? 0) <= 1 && !optionalAmiya && !roleGrant
        ? undefined
        : sources;
    return list
      ? {
          sources: list,
          hint: dual ? `连续使用的来源：${sourceText(list)}` : sourceText(list),
        }
      : {};
  };
  const roleModes =
    amiya && !optionalAmiya
      ? ["strategy-tactic", "tactic-strategy"]
      : freeDual || amiya
        ? ["strategy", "tactic", "strategy-tactic", "tactic-strategy"]
        : ["strategy", "tactic"];
  if (p.selected && !s.roleBlocked && !p.oripathy?.turnBlocked) {
    const modes =
      fanDual && roleModes.length === 2 && !amiya
        ? ["strategy", "tactic", "strategy-tactic", "tactic-strategy"]
        : roleModes;
    for (const mode of fanExpert(p.oripathy?.entrepreneur)?.blocksTactic?.(
      p,
      p.selected,
      s,
    )
      ? ["strategy"]
      : modes)
      if (
        !isFanId(p.selected) ||
        fanCanPlay(s, id, p.selected, mode, fanRuntime(s))
      )
        actions.push({
          id: `role:${mode}`,
          label:
            mode === "strategy"
              ? "角色策略"
              : mode === "tactic"
                ? "角色计谋"
                : mode === "strategy-tactic"
                  ? "先策略后计谋"
                  : "先计谋后策略",
          group: "quick",
          command: { type: "role", mode },
          ...modeNote(mode, fanDual),
        });
  }
  if (p.oripathy?.awards.includes("1184"))
    actions.push({
      id: "award:1184",
      label: "授勋 · 触发企业特效",
      group: "quick",
      command: { type: "ability", action: "award:1184" },
    });
  if (s.script) actions.push(...scriptActions(s, p));
  if (s.commandSources) actions.push(...commandOptions(s, id));
  if (!s.roleBlocked)
    for (const role of p.coveredFlows ?? [])
      for (const mode of fanExpert(p.oripathy?.entrepreneur)?.blocksTactic?.(
        p,
        role,
        s,
      )
        ? ["strategy"]
        : attachedExpert(role) || p.singleCovered?.includes(role)
          ? ["strategy", "tactic"]
          : roleModes)
        if (!isFanId(role) || fanCanPlay(s, id, role, mode, fanRuntime(s)))
          actions.push({
            id: `role:flow:${role}:${mode}`,
            label: `${ROLE_BY_ID[role].name} · ${mode.includes("-") ? "策略与计谋" : mode === "strategy" ? "策略" : "计谋"}`,
            group: "quick",
            command: { type: "role", mode: `flow|${role}|${mode}` },
            ...modeNote(mode),
          });
  if (stock(s, id) > 0)
    for (const patternId of s.patterns)
      if (patternMatches(p, patternId).length)
        actions.push({
          id: `declare:${patternId}`,
          label: `宣告 · ${PATTERN_BY_ID[patternId].name}`,
          group: "quick",
          command: { type: "declare", patternId },
        });
  if (s.mainDone || !actions.some((a) => a.group === "main"))
    actions.push({
      id: "end",
      label: "结束本轮行动",
      group: "end",
      command: { type: "end" },
    });
  return actions;
}
/** The kept table is shared between states, never copied with them. */
function withoutRollback({ rollback: _, ...state }: GameState): GameState {
  return state;
}
// Resolve on fresh states. Only the final result is committed, journaled as one
// command and acknowledged by the server. Reuse the single-choice effects.
function applyTrade(original: GameState, id: string, command: Command) {
  const d = original.decision;
  const plan = command.trade;
  ensure(
    d?.playerId === id &&
      d.trade &&
      ["sell", "fan:trade", "fan:buy"].includes(d.kind) &&
      !original.parallel,
    "当前不能交易",
  );
  ensure(
    Object.keys(command).length === 2 &&
      plan &&
      typeof plan === "object" &&
      !Array.isArray(plan),
    "交易格式无效",
  );
  const entries = Object.entries(plan);
  ensure(entries.length > 0 && entries.length <= 4, "请选择交易数量");
  let cash = player(original, id).wallet.cash;
  for (const [r, n] of entries) {
    const offer = d.trade[r as Resource];
    ensure(
      ["rock", "ore", "iron", "prime"].includes(r) &&
        offer &&
        Number.isSafeInteger(n) &&
        n !== 0 &&
        (n > 0 ? offer.buy : -n <= offer.sell),
      "交易数量或方向无效",
    );
    cash -= n * offer.price;
  }
  ensure(Number.isSafeInteger(cash) && cash >= 0, "交易金券不足");
  let s = original;
  const choosing = () =>
    s.decision?.kind === d.kind && s.decision.playerId === id;
  // Every deal ends with the step that opens the desk again.
  const desk = d.options.find((o) => o.id !== "done")?.steps.at(-1);
  const comesBack = () =>
    s !== original &&
    s.queue.some((v) => v.kind === desk?.kind && v.actor === desk.actor);
  for (const [r, n] of entries.sort((a, b) => a[1] - b[1])) {
    const prefix =
      (d.kind === "fan:trade" ? (n < 0 ? "sell:" : "buy:") : "") + r + ":";
    for (let left = Math.abs(n); left > 0;) {
      // A pack's skill can ask something after a deal. What is dealt stands,
      // and the desk comes back for the rest once that is answered.
      if (!choosing()) {
        ensure(comesBack(), "交易环节已结束");
        log(s, id, "交易先停在这里，还没成交的可以接着选");
        s.revision = original.revision + 1;
        return s;
      }
      const amount = s.decision!.options.reduce((best, o) => {
        const count = o.id.startsWith(prefix)
          ? Number(o.id.slice(prefix.length))
          : 0;
        return count <= left && count > best ? count : best;
      }, 0);
      ensure(amount > 0, "交易选项不可用");
      s = applyCommand(s, id, { type: "choose", optionId: prefix + amount });
      left -= amount;
    }
  }
  if (choosing()) s = applyCommand(s, id, { type: "choose", optionId: "done" });
  s.revision = original.revision + 1;
  return s;
}

export function applyCommand(
  original: GameState,
  id: string,
  command: Command,
): GameState {
  original = withParallelPhase(original);
  ensure(original.phase !== "finished", "对局已经结束");
  ensure(
    command !== null && typeof command === "object" && !Array.isArray(command),
    "行动指令格式无效",
  );
  if (command.type === "undo") {
    ensure(Object.keys(command).length === 1, "行动指令格式无效");
    ensure(
      original.rollback?.actor === id,
      "这一步已经支付或结算，不能返回行动选择",
    );
    const s = rolledBack(original);
    const text = `撤回「${original.rollback.label}」，重新选择行动`;
    const last = s.log.at(-1);
    if (last?.actor !== id || last.text !== text) log(s, id, text);
    s.revision++;
    return s;
  }
  if (command.type === "trade") return applyTrade(original, id, command);
  if (command.type === "choose-many") {
    const batch = batchChoice(original, id);
    ensure(batch, "此选择不能批量提交");
    ensure(
      Object.keys(command).length === 2 &&
        Array.isArray(command.optionIds) &&
        (batch.exchange
          ? command.optionIds.length > 0 &&
            command.optionIds.length <= batch.count
          : command.optionIds.length === batch.count) &&
        command.optionIds.every(
          (v) => typeof v === "string" && v.length <= 128,
        ),
      batch.exchange
        ? `请选择 1 至 ${batch.count} 项`
        : `请选满 ${batch.count} 项后确认`,
    );
    const ids = command.optionIds!;
    for (const value of new Set(ids))
      ensure(
        ids.filter((v) => v === value).length <= (batch.limits[value] ?? 0),
        "所选项目或数量不可用",
      );
    if (batch.exchange) {
      const s = structuredClone(withoutRollback(original));
      const { step } = s.decision!.exchange!;
      s.decision = null;
      prepend(s, [{ ...step, data: { ...step.data, ids: [...ids] } }]);
      advance(s);
      const result = withParallelPhase(s);
      result.revision++;
      return result;
    }
    const kind = (
      original.parallel
        ? original.parallel.players[id].decision
        : original.decision
    )!.kind;
    let next = original;
    for (const [index, optionId] of ids.entries()) {
      const d = next.parallel
        ? next.parallel.players[id]?.decision
        : next.decision;
      ensure(
        d?.playerId === id &&
          d.kind === kind &&
          batchChoice(next, id)?.count === ids.length - index,
        "选择内容已变化，请重新选择",
      );
      // Each step uses the ordinary validator on a copy. Any failure discards
      // the entire batch; persistence and broadcast happen only after success.
      next = applyCommand(next, id, { type: "choose", optionId });
    }
    next.revision = original.revision + 1;
    return next;
  }
  return resolveLegalCommand(original, id, command, false);
}

/** Apply a known command to an isolated search branch using the same
 * validator as a live turn. Special protocol commands keep the full path. */
export function simulateBotCommand(s: GameState, id: string, command: Command) {
  if (
    command.type === "undo" ||
    command.type === "trade" ||
    command.type === "choose-many"
  )
    return applyCommand(s, id, command);
  const original = withParallelPhase(s);
  ensure(original.phase !== "finished", "对局已经结束");
  return resolveLegalCommand(original, id, command, true);
}

function resolveLegalCommand(
  original: GameState,
  id: string,
  command: Command,
  simulation: boolean,
) {
  // Old replays open a separate choice before selecting a forced conversion.
  const legal = legalActions(
    original,
    id,
    command.type === "ability" &&
      command.action === "convert-special" &&
      command.optionId === undefined,
  );
  const legalAction = matchAction(legal, command);
  ensure(legalAction, "此操作在当前阶段不可执行");
  return resolveAction(
    original,
    (simulation ? cloneSimulation : structuredClone)(withoutRollback(original)),
    id,
    legalAction,
    command,
  );
}

function matchAction(legal: LegalAction[], command: Command) {
  return legal.find(({ command: expected }) => {
    const keys = Object.keys(expected) as (keyof Command)[];
    return (
      Object.keys(command).length === keys.length &&
      keys.every(
        (key) =>
          Object.prototype.hasOwnProperty.call(command, key) &&
          command[key] === expected[key],
      )
    );
  });
}

// Native search states are plain data. Copy shared subtrees once per
// draft (parallel prompts can also occur in the main decision). Preserve
// sparse slots and fall back to structuredClone for other object types.
function copyBranch<T>(source: T): T {
  const seen = new Map<object, object>();
  function copy(value: unknown): unknown {
    if (value === null || typeof value !== "object") return value;
    const known = seen.get(value);
    if (known) return known;
    if (Array.isArray(value)) {
      const out = new Array<unknown>(value.length);
      seen.set(value, out);
      for (let i = 0; i < value.length; i++)
        if (Object.hasOwn(value, i)) out[i] = copy(value[i]);
      return out;
    }
    const record = value as Record<string, unknown>;
    if (
      Object.getPrototypeOf(value) !== Object.prototype ||
      Object.hasOwn(value, "__proto__")
    )
      return structuredClone(value);
    const out: Record<string, unknown> = { ...record };
    seen.set(value, out);
    for (const key of Object.keys(record))
      if (typeof record[key] === "object" && record[key] !== null)
        out[key] = copy(record[key]);
    return out;
  }
  return copy(source) as T;
}

// Native geometry and slot arrays dominate the small copies made during
// settlement. Keep both the caller and the policy detached from the draft.
function cloneSimulation<
  T extends Pick<
    GameState,
    "board" | "sites" | "script" | "entitySources" | "commandSources"
  >,
>(table: T): T {
  if (
    table.script ||
    table.board.own ||
    table.entitySources ||
    table.commandSources
  )
    return structuredClone(table);
  const { board, sites, ...rest } = table;
  const cells: GameState["sites"] = {};
  for (const key of Object.keys(sites)) {
    const v = sites[key];
    cells[key] = {
      ...v,
      slots: v.slots.slice(),
      ...(v.goods ? { goods: { ...v.goods } } : {}),
    };
  }
  return {
    ...copyBranch(rest),
    sites: cells,
    board: {
      ...board,
      nodes: board.nodes.map((n) => (n.start ? structuredClone(n) : { ...n })),
      roads: board.roads.map((r) => ({ ...r, nodes: r.nodes.slice() })),
    },
  } as T;
}
/** Advance one sampled branch. The menu belongs only to this snapshot
 * and actor. The chooser can filter its copy, never inject an action. */
export function simulateBotStep(
  source: GameState,
  id: string,
  select: (view: PlayerView) => Command | undefined,
  autoSingle = false,
) {
  const original = withParallelPhase(source);
  if (original.phase === "finished") return;
  const draft = cloneSimulation(withoutRollback(original));
  // Settlement rollouts can accept mandatory prompts without projecting
  // another seat view. Recheck the acting seat's actual legal menu first.
  // Shift choices track movement and may deliberately stop a line.
  if (autoSingle) {
    const prompt = draft.parallel
      ? draft.parallel.players[id]?.decision
      : draft.decision;
    if (
      prompt?.playerId === id &&
      prompt.options.length === 1 &&
      prompt.kind !== "shift-from" &&
      prompt.kind !== "shift-to" &&
      prompt.kind !== "harvest"
    ) {
      const only = legalActions(draft, id, false);
      if (only.length === 1) return resolveAction(original, draft, id, only[0]);
    }
  }
  const view = seatView(
    { ...draft, rollback: original.rollback },
    id,
    false,
    true,
  );
  const legal = view.actions;
  view.actions = legal.map((a) => ({ ...a, command: { ...a.command } }));
  const pick = select(view);
  if (!pick) return;
  const action = matchAction(legal, pick);
  if (action) return resolveAction(original, draft, id, action);
}

function resolveAction(
  original: GameState,
  s: GameState,
  id: string,
  legalAction: LegalAction,
  command = legalAction.command,
): GameState {
  const p = player(s, id);
  const quickReactions =
    legalAction.group === "quick" &&
    !command.action?.startsWith("mod-command:") &&
    !/^guest:\d+$/.test(command.action ?? "")
      ? fanReactions(s, id, { kind: "quick-used" })
      : [];
  function settleCommand(result: ReturnType<typeof useCommand>) {
    if (!result) return;
    const { steps, stage, timing, label } = result;
    if (stage) {
      prepend(s, steps);
      return;
    }
    s.cause = { actor: id, text: label };
    log(s, id, label);
    if (timing === "main") {
      consumeMain(s, true);
      queueMain(s, id, "table", steps);
    } else prepend(s, steps);
    if (timing === "quick")
      quickReactions.push(...fanReactions(s, id, { kind: "quick-used" }));
  }
  if (s.parallel) {
    const entry = s.parallel.players[id];
    const decision = currentDecision(s, entry.decision)!;
    const selected = decision.options.find((o) => o.id === command.optionId)!;
    log(s, id, selected.label, [id]);
    entry.decision = null;
    entry.queue.unshift(...selected.steps);
    entry.revision++;
    advanceParallelChoice(s, id);
    syncParallel(s);
  } else if (command.type === "choose") {
    const decision = currentDecision(s, s.decision)!;
    const selected = decision.options.find((o) => o.id === command.optionId)!;
    const choice = choiceText(decision.title, selected.label);
    log(s, id, choice.text, decision.private ? [id] : undefined, choice.answer);
    s.decision = null;
    if (decision.kind === "mod-target") {
      const result = resumeCommand(s, id, selected.steps[0]);
      if (!result && !s.decision && selected.id !== "skip")
        log(s, id, "行动来源、目标或费用已变化，本次未扣费", [id]);
      settleCommand(result);
    } else if (decision.kind === "o:extra-action") {
      // The option id is the action, expert action id, or pattern id.
      const key = selected.id;
      queueMain(
        s,
        id,
        key.startsWith("expert:")
          ? "expert"
          : Object.hasOwn(PATTERN_BY_ID, key)
            ? "special"
            : key,
        selected.steps,
      );
    } else prepend(s, selected.steps);
  } else if (command.type === "main") {
    const selected = mainOptions(s, id).find((o) => o.id === command.action)!;
    consumeMain(s, false);
    s.cause = { actor: id, text: selected.label.split(" · ")[0] };
    log(s, id, selected.label);
    queueMain(s, id, selected.id, selected.steps);
  } else if (command.type === "role") {
    const flow = command.mode!.startsWith("flow|")
      ? command.mode!.split("|")
      : null;
    const role = flow ? flow[1] : p.selected!;
    const mode = flow ? flow[2] : command.mode!;
    const attached = attachedExpert(role);
    const owner =
      attached &&
      s.players.find((v) => v.oripathy?.entrepreneur === attached.id);

    const holder = dualRole(p);
    const usesFanDual =
      !flow &&
      mode.includes("-") &&
      p.fanDual?.round === s.round &&
      s.active !== s.first &&
      !s.roleDualThisTurn &&
      (!holder || pendingRulings(s));
    if (usesFanDual) delete p.fanDual;
    const extraRole = flow && !attached && !isExtraRole(role);
    if (flow) {
      p.coveredFlows = p.coveredFlows!.filter((v) => v !== role);
      if (!extraRole) p.discard.push(role);
    }
    p.revealed = flow ? p.revealed : true;
    p.roleUsedThisTurn = true;
    p.played = [...(p.played ?? []), { role, mode }];
    s.cause = {
      actor: id,
      text: `${ROLE_BY_ID[role].name} · ${{ strategy: "策略", tactic: "计谋", "strategy-tactic": "策略后计谋", "tactic-strategy": "计谋后策略" }[mode]}`,
    };
    log(
      s,
      id,
      `使用 ${ROLE_BY_ID[role].name} · ${{ strategy: "策略", tactic: "计谋", "strategy-tactic": "策略后计谋", "tactic-strategy": "计谋后策略" }[mode]}`,
    );
    // The card text, so the journal says what the role does without the
    // reader opening the card.
    for (const part of mode.split("-") as ("strategy" | "tactic")[])
      log(
        s,
        id,
        `${ROLE_BY_ID[role].name} · ${part === "strategy" ? "策略" : "计谋"}效果：${ROLE_BY_ID[role][part]}`,
      );
    prepend(s, [
      ...(owner && (flow || !original.players[s.active].revealed)
        ? expertStep(owner, "flip", { role })
        : []),
      ...(!(attached && flow) &&
      holder &&
      role !== holder &&
      // Optional 合作协议 is spent only when it is what grants both sides.
      (!pendingRulings(s) ||
        (mode.includes("-") &&
          s.active !== s.first &&
          !s.roleDualThisTurn &&
          !usesFanDual))
        ? [
            holder === "o-amiya"
              ? task("o:consume-amiya", id)
              : task("end-lasting", id, { role: holder }),
          ]
        : []),
      ...mode
        .split("-")
        .flatMap((side) => [
          task("role-side", id, { side }),
          ...roleSteps(s, id, role, side),
        ]),
      ...(extraRole
        ? [task("finish-extra-role", id, { role })]
        : flow
          ? []
          : [task("finish-role", id, { role })]),
      ...(owner && owner.id !== id
        ? expertStep(owner, "copy", { role, mode })
        : []),
      ...(fanHasReactions(p)
        ? [task("fan-role-event", id, { event: { kind: "role-used", role } })]
        : []),
    ]);
  } else if (command.type === "ability") {
    if (command.action?.startsWith("guest:")) {
      const [, seat, ...rest] = command.action.split(":");
      const owner = s.players[Number(seat)];
      if (!rest.length) prepend(s, expertStep(owner, "guest", { actor: id }));
      else {
        const { label, group } = legalAction;
        s.cause = { actor: id, text: label };
        log(s, id, `发动 ${owner.name}开放的行动：${label}`);
        const steps = expertStep(owner, "guest-act", {
          actor: id,
          action: rest.join(":"),
        });
        if (group === "main") {
          consumeMain(s, true);
          queueMain(s, id, "expert", steps);
        } else prepend(s, steps);
      }
    } else if (command.action === "convert-special") {
      const options = convertible(s, p);
      if (command.optionId !== undefined) {
        const selected = options.find((o) => o.id === command.optionId)!;
        log(
          s,
          id,
          `${legalAction.quickBadge ?? "快速行动"} · ${selected.label}`,
        );
        prepend(s, selected.steps);
      } else
        decide(
          s,
          id,
          "选择作为快速行动执行的特殊行动",
          options,
          "convert-special",
        );
    } else if (command.action === "award:1184") {
      s.cause = { actor: id, text: "授勋 · 触发企业特效" };
      prepend(s, [task("o:award-use", id)]);
    } else if (command.action?.startsWith("mod-command:")) {
      settleCommand(useCommand(s, id, command.action));
    } else if (isScriptAction(command.action)) {
      const text = legalAction.label;
      s.cause = { actor: id, text };
      log(s, id, `剧本 · ${text}`);
      const { main, steps } = scriptAct(s, p, command.action!);
      if (main) {
        consumeMain(s, true);
        queueMain(s, id, "table", steps);
      } else prepend(s, steps);
    } else {
      // Say which entrepreneur ability was used and what its dilemma side
      // does; the ability's own steps log their choices after this.
      const used = expertActions(s, p, stock(s, id), canPay, canDock).find(
        (a) => a.command.action === command.action,
      );
      const round = Number(String(command.action).split(":")[1]);
      s.cause = { actor: id, text: used?.label ?? "企业家能力" };
      const side = p.oripathy?.dilemmas.find((v) => v.round === round)?.side;
      log(
        s,
        id,
        `发动 ${used?.label ?? "企业家能力"}${side && p.oripathy?.entrepreneur ? `（第 ${dilemmaRoundOf(s.rules, round)} 回合抉择 ${dilemmaDescription(p.oripathy.entrepreneur, round, side)}）` : ""}`,
      );
      const ability = task("o:ability", id, { action: command.action });
      if (used?.group === "main") {
        consumeMain(s, true);
        queueMain(s, id, "expert", [ability]);
      } else prepend(s, [ability]);
    }
  } else if (command.type === "declare") {
    s.cause = {
      actor: id,
      text: `宣告 ${PATTERN_BY_ID[command.patternId!].name}`,
    };
    prepend(s, [task("pattern-declare", id, { pattern: command.patternId })]);
  } else if (command.type === "special") {
    s.cause = {
      actor: id,
      text: `特殊行动 · ${PATTERN_BY_ID[command.patternId!].name}`,
    };
    consumeMain(s, true);
    queueMain(s, id, "special", [
      task("special", id, { pattern: command.patternId }),
    ]);
  } else if (command.type === "end") {
    s.cause = null;
    const next = (s.active + 1) % s.players.length;
    const turnOver = scriptMoment(s, id, "turn");
    scriptOver(s, p, "turn");
    if (next === s.first && s.lap >= rulesFor(s.rules, s.players.length).laps) {
      s.phase = "harvest";
      prepend(s, [
        ...turnOver,
        ...s.players.flatMap((v) => expertStep(v, "unused")),
        ...scriptMoment(s, id, "reap"),
        task("parallel-harvest", id),
        ...scriptMoment(s, id, "harvest"),
        task("cleanup", id),
      ]);
    } else {
      s.active = next;
      if (next === s.first) s.lap++;
      s.mainDone = false;
      s.mainRemaining = override(s, "main", 1, s.players[next].id);
      delete s.ordinaryMainRemaining;
      s.extraOnly = false;
      s.roleBlocked = false;
      s.roleDualThisTurn = false;
      s.players[next].roleUsedThisTurn = false;
      if (s.oripathy) {
        s.oripathy.turn++;
        if (s.oripathy.lock?.owner === s.players[next].id)
          s.oripathy.lock = null;
        s.players[next].oripathy!.turnBlocked = false;
      }
      prepend(s, [
        ...turnOver,
        ...watchSteps(s.players, s.players[next].id, "turn"),
      ]);
    }
  }
  s.queue.push(...quickReactions);
  advance(s);
  const result = withParallelPhase(s);
  result.revision++;
  const back = rollbackAfter(
    original,
    result,
    id,
    command,
    legalAction.label.split(" · ")[0],
  );
  if (back) result.rollback = back;
  return result;
}
/** How one resource turns into points at the end of the game. */
export type ResourceRate = {
  resource: "rock" | "ore" | "iron" | "prime" | "cash";
  /** What counts towards it: the resource, plus Martin's stacks for iron. */
  have: number;
  /** How many make a point; null when this resource scores nothing. */
  per: number | null;
  points: number;
  /** How many more are needed for the next point; null when none is to be had. */
  toNext: number | null;
};
/**
 * The end-game exchange of resources for points, for one player: the base
 * rates (9 rock, 8 ore, 6 iron, each pure ore), or Paul's own scoring, and
 * Martin's stacks counting as iron.
 */
export function resourceScoring(
  p: Pick<Player, "wallet" | "oripathy" | "built">,
  players: number,
  rules?: TableRules,
): ResourceRate[] {
  const usual = rulesFor(rules, players).rates;
  const alternate =
    p.oripathy?.entrepreneur === "paul" && hasDilemma(p, 7, "A");
  const stacks = Object.values(p.built).filter((v) => v.layers?.length).length;
  const ironExtra =
    p.oripathy?.entrepreneur === "martin" && hasDilemma(p, 3, "A") ? stacks : 0;
  const rate = (
    resource: ResourceRate["resource"],
    have: number,
    per: number | null,
  ): ResourceRate => ({
    resource,
    have,
    per: per || null,
    points: per ? Math.floor(have / per) : 0,
    toNext: per ? per - (have % per) : null,
  });
  return [
    rate(
      "rock",
      p.wallet.rock,
      alternate ? (players === 3 ? 7 : 6) : usual.rock,
    ),
    rate("ore", p.wallet.ore, alternate ? null : usual.ore),
    rate(
      "iron",
      p.wallet.iron + ironExtra,
      alternate ? (players === 3 ? 5 : 4) : usual.iron,
    ),
    rate("prime", p.wallet.prime, alternate ? 1 : usual.prime),
    rate(
      "cash",
      p.wallet.cash,
      alternate ? (players === 3 ? 30 : 25) : usual.cash,
    ),
  ];
}
/**
 * Each region's influence by player and who would score it: pieces on its
 * sites and roads, 2 for a city parked there, and the Oripathy bonuses. The
 * end-game scoring and the table's region view both read this.
 */
/**
 * The backs of a player's face-down role cards: the role covered this round
 * until it is revealed, then any flows covered beside it. Everyone at the table
 * sees these backs, so they say which deck a card came from but not which card.
 */
export function coveredBacks(p: Player): CardBack[] {
  const back = (role: string): CardBack =>
    attachedExpert(role)?.back?.id ??
    (isExtraRole(role)
      ? "flow"
      : ROLE_BY_ID[role]?.operative
        ? "rhodes"
        : "role");
  return [
    ...(p.selected && !p.revealed ? [back(p.selected)] : []),
    ...(p.coveredFlows ?? []).map(back),
  ];
}
export type RegionPosition = Pick<
  GameState,
  | "board"
  | "sites"
  | "oripathy"
  | "rules"
  | "script"
  | "pieces"
  | "pieceKinds"
  | "modRules"
  | "modEntities"
> & {
  round?: number;
  players: Pick<Player, "id" | "city" | "oripathy">[];
};
export function regionStandings(
  s: RegionPosition,
  deltas: { region: string; playerId: string; count: number }[] = [],
): RegionStanding[] {
  const rules = rulesFor(s.rules, s.players.length);
  const geometry = [...s.board.nodes, ...s.board.roads];
  const regions = new Map<string, typeof geometry>();
  for (const site of geometry) {
    const group = regions.get(site.region);
    if (group) group.push(site);
    else regions.set(site.region, [site]);
  }
  const gangRegions = (p: RegionPosition["players"][number]) =>
    new Set(
      (p.oripathy?.gangSlots ?? [])
        .map(
          (slot) =>
            [...s.board.nodes, ...s.board.roads].find(
              (n) => n.id === slot.slice(0, slot.lastIndexOf(":")),
            )?.region,
        )
        .filter((v): v is string => !!v),
    );
  return Array.from(regions, ([region, sites]) => {
    const special = pieceRegion(
      s as GameState,
      new Set(sites.map((v) => v.id)),
    );
    const security =
      s.oripathy?.security.filter((slot) =>
        sites.some((site) => slot.startsWith(`${site.id}:`)),
      ).length ?? 0;
    const players = s.players.map((p) => {
      const held: string[] = [];
      const extra = special.players.get(p.id);
      for (const site of sites)
        s.sites[site.id].slots.forEach((owner, index) => {
          if (owner === p.id) held.push(`${site.id}:${index}`);
        });
      const influence =
        held.length +
        deltas
          .filter((d) => d.region === region && d.playerId === p.id)
          .reduce((sum, d) => sum + d.count, 0) +
        (extra?.more ?? 0);
      const home =
        s.board.nodes.find((n) => n.id === p.city)?.region === region;
      const cityBase = home ? override(s, "control", 2, p.id) : 2;
      const city = home
        ? cityBase +
          (p.oripathy?.entrepreneur === "agnes" && hasDilemma(p, 7, "B")
            ? 2
            : (fanExpert(p.oripathy?.entrepreneur)?.cityInfluence?.(
                p as Player,
                s as GameState,
              ) ?? 0))
        : 0;
      const contract = s.oripathy?.contracts.includes(p.id)
        ? Math.floor(security / 2)
        : 0;
      const gangBonus =
        p.oripathy?.entrepreneur === "paul" &&
        hasDilemma(p, 5, "A") &&
        gangRegions(p).has(region)
          ? 1
          : 0;
      const other =
        contract +
        gangBonus +
        (extra?.bonuses.reduce((n, v) => n + v.value, 0) ?? 0);
      const bonuses = [
        ...(contract ? [{ name: "岩蹄安保合约", value: contract }] : []),
        ...(gangBonus ? [{ name: "保罗帮派加成", value: gangBonus }] : []),
        ...(home && cityBase !== 2
          ? [{ name: "工坊城市控制力", value: cityBase - 2 }]
          : []),
        ...(home && city !== cityBase
          ? [
              {
                name:
                  p.oripathy?.entrepreneur === "agnes"
                    ? "艾格尼丝城市加成"
                    : "企业家城市加成",
                value: city - cityBase,
              },
            ]
          : []),
        ...(extra?.bonuses ?? []),
      ];
      const gang = p.oripathy?.gangSlots ?? [];
      return {
        playerId: p.id,
        influence,
        city,
        other,
        total: influence + city + other,
        detail: {
          sites: held.map((slot) => slot.slice(0, slot.lastIndexOf(":"))),
          gang: held
            .filter((slot) => gang.includes(slot))
            .map((slot) => slot.slice(0, slot.lastIndexOf(":"))),
          ...(extra ? { pieces: extra.pieces } : {}),
          city: city ? p.city : null,
          bonuses,
        },
      };
    });
    const teams = teamsOf(s);
    // Partners who count together send whoever of them has most.
    const sides = teams?.regions
      ? Array.from({ length: teams.count }, (_, team) =>
          players.filter((v) => teamOf(s, v.playerId) === team),
        )
      : players.map((v) => [v]);
    const sums = sides.map((side) => side.reduce((n, v) => n + v.total, 0));
    const max = Math.max(...sums);
    const leaders = sides
      .filter((_, i) => sums[i] === max && max > 0)
      .map(
        (side) => side.reduce((a, b) => (b.total > a.total ? b : a)).playerId,
      );
    const agnes = leaders.find((id) => {
      const p = s.players.find((p) => p.id === id)!;
      return (
        (p.oripathy?.entrepreneur === "agnes" && hasDilemma(p, 7, "A")) ||
        fanExpert(p.oripathy?.entrepreneur)?.winsTies?.(
          p as Player,
          s as GameState,
        )
      );
    });
    const winner = leaders.length === 1 ? leaders[0] : (agnes ?? null);
    const { ties, regionPoints } = rules;
    const shared = !winner && leaders.length > 1 && ties !== "none";
    const bonus = s.players.some(
      (p) =>
        p.oripathy?.entrepreneur === "paul" &&
        hasDilemma(p, 7, "B") &&
        gangRegions(p).has(region),
    )
      ? 1 + special.points
      : special.points;
    return {
      region,
      sites: sites.map((v) => v.id),
      players,
      leaders,
      winner,
      ...(shared ? { shared: leaders } : {}),
      points: winner
        ? regionPoint(regionPoints, region) +
          bonus -
          (leaders.length > 1 ? 2 : 0)
        : shared
          ? Math.floor(
              (regionPoint(regionPoints, region) + bonus) /
                (ties === "half" ? 2 : 1),
            )
          : 0,
    };
  });
}
const regionPoint = (points: Record<string, number>, region: string) =>
  points[region] ?? DEFAULT_REGION_POINTS;
/** What a player has of the thing that decides between equal totals. */
function tieBreakValue(s: GameState, p: Player, what: TieBreak): number {
  switch (what) {
    case "facilities":
      return Object.keys(p.built).length;
    case "claims":
      return p.claims.length;
    case "influence":
      return Object.values(s.sites).reduce(
        (n, site) => n + site.slots.filter((v) => v === p.id).length,
        0,
      );
    default:
      return p.wallet[what];
  }
}
/** The total, then what this table compares between equal totals, in order. */
function standing(s: GameState, line: ScoreLine): number[] {
  return [
    line.total,
    ...rulesFor(s.rules, s.players.length).tieBreak.map((what) =>
      tieBreakValue(s, player(s, line.playerId), what),
    ),
  ];
}
export function rankedScores(s: GameState) {
  const compare = (a: number[], b: number[]) =>
    b.map((v, i) => v - a[i]).find((v) => v) ?? 0;
  let rank = 1;
  return s.finalScores
    .map((line) => ({ line, level: standing(s, line) }))
    .sort((a, b) => compare(a.level, b.level))
    .map(({ line, level }, i, all) => {
      if (i && compare(all[i - 1].level, level)) rank = i + 1;
      return { ...line, rank };
    });
}

export function scoreGame(s: GameState): ScoreLine[] {
  const control: Record<string, Record<string, number>> = {};
  for (const r of regionStandings(s))
    for (const id of r.winner ? [r.winner] : (r.shared ?? []))
      (control[id] ??= {})[r.region] = r.points;
  const gangRegions = (p: Player) =>
    new Set(
      (p.oripathy?.gangSlots ?? [])
        .map(
          (slot) =>
            [...s.board.nodes, ...s.board.roads].find(
              (n) => n.id === slot.slice(0, slot.lastIndexOf(":")),
            )?.region,
        )
        .filter((v): v is string => !!v),
    );
  return s.players.map((p) => {
    const regions = control[p.id] ?? {},
      expert: Record<string, number> = {};
    const martin = p.oripathy?.entrepreneur === "martin",
      paul = p.oripathy?.entrepreneur === "paul";
    const piles = Object.values(p.built),
      stacks = piles.filter((v) => v.layers?.length).length;
    const resources: Reward = Object.fromEntries(
      resourceScoring(p, s.players.length, s.rules)
        .filter((r) => r.resource !== "cash" || r.per)
        .map((r) => [r.resource, r.points]),
    );
    if (martin && hasDilemma(p, 3))
      expert[
        hasDilemma(p, 3, "A") ? "设施集群（另获同数异铁）" : "最高设施叠层"
      ] = hasDilemma(p, 3, "A")
        ? stacks
        : Math.max(0, ...piles.map((v) => 1 + (v.layers?.length ?? 0))) * 2;
    if (p.oripathy?.entrepreneur === "agnes") {
      if (hasDilemma(p, 5)) {
        const influence = (id: string) =>
          Object.values(s.sites).reduce(
            (n, site) => n + site.slots.filter((v) => v === id).length,
            0,
          );
        const mine = influence(p.id);
        expert["影响力优势"] = s.players.every(
          (v) => v.id === p.id || influence(v.id) < mine,
        )
          ? 2
          : -1;
      }
      if (hasDilemma(p, 7, "A"))
        expert["区块治理"] = Object.keys(regions).length;
    }
    Object.assign(
      expert,
      fanExpert(p.oripathy?.entrepreneur)?.score?.(p, s, fanRuntime(s)),
    );
    for (const v of s.players)
      Object.assign(
        expert,
        fanExpert(v.oripathy?.entrepreneur)?.scoreOther?.(v, p, s),
      );
    if (paul && hasDilemma(p, 7, "B")) expert["帮派秩序"] = gangRegions(p).size;
    if (p.oripathy?.entrepreneur === "pioneer" && hasDilemma(p, 7))
      expert[hasDilemma(p, 7, "A") ? "至纯源石储备" : "荒野管辖"] = hasDilemma(
        p,
        7,
        "A",
      )
        ? Math.floor(p.wallet.prime / 4)
        : Object.keys(regions).length * 2;
    const script = scriptScores(s, p);
    return {
      playerId: p.id,
      ongoing: p.wallet.score,
      regions,
      resources,
      ...(Object.keys(expert).length ? { expert } : {}),
      ...(Object.keys(script).length ? { script } : {}),
      total:
        p.wallet.score +
        Object.values(regions).reduce((a, b) => a + b, 0) +
        Object.values(resources).reduce((a, b) => a + b, 0) +
        Object.values(expert).reduce((a, b) => a + b, 0) +
        Object.values(script).reduce((a, b) => a + b, 0),
    };
  });
}
/** What a seat may place next, for the note beside a placement. */
function placingPieces(s: GameState, id: string): Pick<PlayerView, "placing"> {
  const left = stock(s, id);
  const asked =
    s.decision?.kind === "place" && s.decision.playerId === id
      ? (s.decision.options[0]?.steps[0]?.data?.piece as string | undefined)
      : undefined;
  if (asked)
    return {
      placing: [
        { label: pieceKind(asked)!.label, left: piecesLeft(s, id, asked) },
      ],
    };
  if (asked === "") return {};
  const { kinds, only } = offeredPieces(s, player(s, id), left);
  return kinds.length
    ? {
        placing: [
          ...(only.length ? [] : [{ label: "普通影响力", left }]),
          ...kinds.map((kind) => ({
            label: pieceKind(kind)!.label,
            left: piecesLeft(s, id, kind),
          })),
        ],
      }
    : {};
}
export function projectView(
  s: GameState,
  id: string,
  { historical = false }: { historical?: boolean } = {},
): PlayerView {
  const view = seatView(s, id, historical, false);
  // Only refine detached options for the actor. Never change saved choices or bot input.
  const d = view.decision;
  if (!d || d.playerId !== id) return view;
  if (d.kind === "o:management") {
    const claims = player(s, id).claims;
    for (const option of d.options) {
      const index = Number(option.id);
      const claim = claims[index];
      if (
        !claim ||
        !claims.some(
          (other, i) => i !== index && other.patternId === claim.patternId,
        )
      )
        continue;
      const left = claim.uses < 0 ? "不限次" : "剩 " + claim.uses + " 次";
      const cells = claim.cells?.length
        ? " · 格 " + claim.cells.map((k) => Number(k) + 1).join("、")
        : "";
      option.label += " · 标记 " + (index + 1) + " · " + left + cells;
      const action = view.actions.find(
        (a) => a.command.type === "choose" && a.command.optionId === option.id,
      );
      if (action) action.label = option.label;
    }
  }
  if (d.kind === "o:extra-action") {
    // Repeated claims grant one shared action. Only collapse identical command IDs.
    d.options = d.options.filter(
      (o, i, list) => list.findIndex((x) => x.id === o.id) === i,
    );
    view.actions = view.actions.filter(
      (a, i, list) => list.findIndex((x) => x.id === a.id) === i,
    );
  }
  const raw = s.parallel ? s.parallel.players[id]?.decision : s.decision;
  if (!raw || raw.kind !== d.kind) return view;
  if (d.kind === "optional" && !d.title.includes("，")) {
    // Describe only known, unconditional effects after a payment.
    const steps = raw.options.find((o) => o.id === "yes")?.steps;
    if (steps?.[0]?.kind === "pay") {
      const effects = steps
        .slice(1)
        .map((t) => t.kind)
        .join(",");
      if (effects === "o:extra-action" && !steps[1].data?.special)
        d.title += "，额外执行一次普通主要行动";
      else if (
        effects === "extra-main,extra-main" &&
        steps.slice(1).every((t) => t.data?.special)
      )
        d.title += "，额外两次主要行动，可用特殊行动";
      else if (effects === "harvest" && !steps[1].data?.free)
        d.title =
          d.title.replace(/(\d+) 分数/g, "$1 分") +
          "，执行一次采集，按路线支付路费";
    }
  }
  if (d.kind === "harvest" && raw.map?.free)
    d.title = d.title.replace(
      "选择采集资源点，共用航道只付一次路费",
      "免费采集 · 选择资源点，无需支付路费",
    );
  return view;
}

function seatView(
  s: GameState,
  id: string,
  historical: boolean,
  simulation: boolean,
): PlayerView {
  s = withParallelPhase(s, historical);
  player(s, id);
  const {
    queue,
    scheduled,
    randomState,
    facilityDeck,
    eventDecks,
    enterpriseDeck,
    companyDecks,
    operativeDeck,
    log,
    parallel,
    decision: representativeDecision,
    entitySources: _entitySources,
    modEntitySerial: _modEntitySerial,
    modEntities: _modEntities,
    modDelayed: _modDelayed,
    ...visible
  } = withoutRollback(s);
  // Detach only this seat's prompt. In a parallel phase the other seats'
  // pending menus and queues never appear in this view.
  const {
    decision: prompt,
    players,
    ...publicState
  } = (simulation ? cloneSimulation : structuredClone)({
    ...visible,
    decision: parallel ? parallel.players[id].decision : representativeDecision,
  });
  const decision = currentDecision(s, prompt);
  // Reuse the legal offers already calculated for this seat. Only IDs and
  // available cells, never the private steps of a future decision.
  let offers: Option[] | undefined;
  const actions = historical
    ? []
    : legalActions(s, id, false, (options) => {
        offers = options;
      });
  let buildTargets: PlayerView["buildTargets"];
  const choosing =
    !historical && decision?.playerId === id && decision.kind === "build";
  if (choosing || offers) {
    const cards = new Set<string>();
    for (const option of choosing ? decision.options : offers!) {
      const card = option.id.split("@")[0];
      if (cards.has(card)) continue;
      cards.add(card);
      const effects = facilityEffects(card);
      if (!effects) continue;
      buildTargets ??= {};
      for (const effect of effects) {
        if (effect.kind === "remove")
          buildTargets.remove ??= occupied(s, "any", id);
        if (effect.kind === "place") buildTargets.place ??= emptySlots(s, id);
      }
    }
    if (offers && buildTargets)
      buildTargets.offers = [
        ...new Set(offers.map((o) => o.id.slice(0, o.id.lastIndexOf(":")))),
      ];
  }
  let decisionMap = decision?.map;
  // Old saves contain pending payments without a map snapshot.
  if (decision?.playerId === id && !decisionMap && decision.kind === "harvest")
    decisionMap = savedHarvestMap(s, decision);
  if (decision?.playerId === id && !decisionMap && decision.kind === "toll") {
    const road = decision.title.split(" · ")[0];
    if (s.board.roads.some((r) => r.id === road))
      decisionMap = { roads: [road], selected: [], free: false };
  }
  return {
    ...publicState,
    ...(s.commandSources &&
    !historical &&
    actions.length &&
    !decision &&
    !parallel
      ? { commandIssues: commandIssues(s, id) }
      : {}),
    ...(s.modEntities
      ? { modEntities: structuredClone(entityView(s, id)) }
      : {}),
    ...(buildTargets ? { buildTargets } : {}),
    undo:
      !historical && s.rollback?.actor === id
        ? { label: s.rollback.label }
        : null,
    ...(companyDecks
      ? {
          companyStocks: Object.fromEntries(
            Object.entries(companyDecks)
              .filter(([c]) => s.activeEnterprises.includes(c))
              .map(([c, d]) => [
                c,
                Object.fromEntries(
                  Object.entries(d).map(([l, pile]) => [l, pile.length]),
                ),
              ]),
          ),
        }
      : {}),
    sites: Object.fromEntries(
      Object.entries(publicState.sites).map(([siteId, site]) => [
        siteId,
        {
          ...site,
          slots: site.slots.map((owner, index) =>
            s.oripathy?.security.includes(`${siteId}:${index}`) ||
            (s.pieces && neutralAt(s, `${siteId}:${index}`))
              ? "@stonehoove"
              : owner,
          ),
        },
      ]),
    ),
    parallel: parallel
      ? {
          id: parallel.id,
          kind: parallel.kind,
          ...(parallel.title ? { title: parallel.title } : {}),
          participants: [...parallel.order],
          ready: parallel.order.filter(
            (playerId) => parallel.players[playerId].ready,
          ),
          choiceToken: getParallelChoiceToken(s, id),
        }
      : null,
    log: log
      .filter((e) => !e.visibility || e.visibility.includes(id))
      .map(({ visibility, ...event }) => event),
    players: players.map((p) => ({
      id: p.id,
      name: p.name,
      seat: p.seat,
      wallet: p.wallet,
      city: p.city,
      discard: p.discard,
      revealed: p.revealed,
      built: p.built,
      claims: p.claims,
      enterprise: p.enterprise,
      ...s.players.reduce(
        (fields, owner) => ({
          ...fields,
          ...fanExpert(owner.oripathy?.entrepreneur)?.tableState?.(p),
        }),
        {},
      ),
      persistent: p.persistent,
      ...(p.goods ? { goods: p.goods } : {}),
      ...(p.economyCaps ? { economyCaps: p.economyCaps } : {}),
      ...(p.economyDebt ? { economyDebt: p.economyDebt } : {}),
      ...(p.id === id && p.privateRemoved.length
        ? { boxedAtSetup: p.privateRemoved }
        : {}),
      removed: p.removed.filter((role) => !p.privateRemoved.includes(role)),
      tokenLimit: p.tokenLimit,
      roleUsedThisTurn: p.roleUsedThisTurn,
      played: p.played ?? [],
      hand: p.id === id ? p.hand : [],
      handCount: p.hand.length,
      availableMarkers: stock(s, p.id),
      selected: p.id === id || p.revealed ? p.selected : null,
      coveredFlows: p.id === id ? p.coveredFlows : [],
      ...fanExpert(p.oripathy?.entrepreneur)?.visibleState?.(p, id),
      ...fanStateView(p, id, s),
      coveredBacks: coveredBacks(p),
      oripathy: p.oripathy,
    })),
    decision: decision
      ? {
          playerId: decision.playerId,
          title:
            decision.private && decision.playerId !== id
              ? "该玩家正在进行秘密选择"
              : decision.title,
          kind: decision.kind,
          ...(decision.playerId === id && decision.trade
            ? { trade: decision.trade }
            : {}),
          private: decision.private,
          ...(decision.playerId === id && batchChoice(s, id)
            ? { batch: batchChoice(s, id) }
            : {}),
          ...(decision.playerId === id && decisionMap
            ? { map: decisionMap }
            : {}),
          options:
            decision.playerId === id
              ? decision.options.map(({ steps, ...o }) => {
                  // Whitelist display-only geometry. Never expose the effect queue,
                  // random state, hidden cards, or choices belonging to another seat.
                  const harvest = steps.find((v) => v.kind === "harvest")?.data;
                  const declaration = steps.find(
                    (v) => v.kind === "pattern-declare-at",
                  )?.data;
                  const relocate = steps.find(
                    (v) => v.kind === "relocate",
                  )?.data;
                  const roads =
                    decision.kind === "explore" && o.target
                      ? routeTo(s, id, o.target).roads
                      : relocate
                        ? relocate.road
                          ? [String(relocate.road)]
                          : []
                        : harvest
                          ? (harvest.roads as string[])
                          : decision.kind === "harvest" && o.id === "done"
                            ? decisionMap?.roads
                            : decision.kind === "toll"
                              ? decisionMap?.roads
                              : undefined;
                  const free =
                    !!harvest?.free ||
                    (decision.kind === "harvest" && !!decisionMap?.free);
                  const preview = {
                    ...(roads
                      ? {
                          roads,
                          tolls: roads.map((road) => ({
                            road,
                            amount:
                              relocate || free ? 0 : roadCost(s, id, road),
                            recipients: [
                              ...new Set(
                                s.sites[road].slots.filter(
                                  (owner): owner is string =>
                                    !!owner && owner !== id,
                                ),
                              ),
                              ...(s.oripathy?.security.some((slot) =>
                                slot.startsWith(`${road}:`),
                              ) || neutralsOn(s, road).length
                                ? ["bank"]
                                : []),
                            ],
                          })),
                        }
                      : {}),
                    ...(harvest
                      ? { selected: harvest.selected as string[] }
                      : {}),
                    ...(declaration
                      ? {
                          cells: declaration.cells as string[],
                          patternId: String(declaration.pattern),
                        }
                      : {}),
                  };
                  return {
                    ...o,
                    ...(Object.keys(preview).length ? { preview } : {}),
                  };
                })
              : [],
        }
      : null,
    me: id,
    ...(s.pieceKinds ? placingPieces(s, id) : {}),
    actions,
    influencePlacements: actions.some(
      (a) => a.command.type === "main" && a.command.action === "deploy",
    )
      ? emptySlots(s, id).map((slot) => ({
          target: slotParts(slot)[0],
          optionId: slot,
          label: slot.replace(":", " · 格 "),
        }))
      : [],
    influenceMoves: (() => {
      if (decision?.playerId === id && decision.kind === "shift-from")
        return decision.options.flatMap((o) => {
          const data = o.steps.find((v) => v.kind === "shift-target")?.data;
          if (!data) return [];
          return {
            from: String(data.slot),
            owner: String(data.owner),
            destinations: emptySlotsForMoving(
              s,
              String(data.owner),
              String(data.slot),
            ),
          };
        });
      if (decision?.playerId === id && decision.kind === "shift-to") {
        const data = decision.options[0]?.steps.find(
          (v) => v.kind === "shift-at",
        )?.data;
        return data
          ? [
              {
                from: String(data.from),
                owner: String(data.owner),
                destinations: decision.options.map((o) => o.id),
              },
            ]
          : [];
      }
      return actions.some(
        (a) => a.command.type === "main" && a.command.action === "shift",
      )
        ? occupied(s, id, id)
            .map((from) => ({
              from,
              owner: id,
              destinations: emptySlotsForMoving(s, id, from),
            }))
            .filter((m) => m.destinations.length)
        : [];
    })(),
    cityDestinations: actions.some(
      (a) => a.command.type === "main" && a.command.action === "city",
    )
      ? cityOptions(
          s,
          id,
          fanMainCityMove(
            player(s, id),
            override(
              s,
              "move",
              rulesFor(s.rules, s.players.length).cityCost,
              id,
            ),
          ),
        ).map((o) => ({
          target: o.target!,
          road: String(o.steps.find((v) => v.kind === "relocate")!.data!.road),
          optionId: o.id,
          label: o.label,
        }))
      : [],
    compositeMove: (() => {
      if (
        !actions.some(
          (a) =>
            a.command.type === "special" &&
            PATTERN_BY_ID[a.command.patternId!]?.effect === "composite",
        )
      )
        return undefined;
      const payments = compositePayments(player(s, id));
      const destinations = cityOptions(s, id, {
        free: true,
        placeRoad: true,
      }).map((o) => ({
        target: o.target!,
        road: String(o.steps.find((v) => v.kind === "relocate")!.data!.road),
        optionId: o.id,
        label: o.label,
      }));
      return payments.length && destinations.length
        ? { payments, destinations }
        : undefined;
    })(),
    explorationTargets: actions.some(
      (a) => a.command.type === "main" && a.command.action === "explore",
    )
      ? exploreOptions(s, id).map((o) => ({
          target: o.target!,
          optionId: o.id,
          label: o.label,
        }))
      : [],
    deckCounts: {
      facility: facilityDeck.length,
      operatives: operativeDeck.length,
    },
    regionStandings: regionStandings(s),
  };
}

/** Everything on the table, without the telling of it and what is pending. */
function tableOf(s: GameState): string {
  const { log, logWallets, queue, decision, cause, ...table } = s;
  return JSON.stringify(table);
}
/**
 * Whether these steps can change anything at all, tried out on a copy: an
 * unpaid condition, no target, or a question whose every answer comes to
 * nothing all count as doing nothing. In doubt it says yes.
 */
function changesTable(s: GameState, steps: Step[], depth = 0): boolean {
  if (depth > 8) return true;
  const trial: GameState = structuredClone({
    ...s,
    log: s.log.slice(-1),
    queue: steps,
    decision: null,
  });
  const before = tableOf(trial);
  try {
    advance(trial);
  } catch {
    return true;
  }
  if (tableOf(trial) !== before) return true;
  const { decision, queue } = trial;
  return !!decision?.options.some((o) =>
    changesTable(trial, [...o.steps, ...queue], depth + 1),
  );
}

/** What a cleanup effect does, so the order choice can tell effects apart. */
function cleanupLabel(s: GameState, effect: Step): string {
  const role = (id: string) => ROLE_BY_ID[id]?.name ?? id;
  const data = effect.data ?? {};
  if (effect.kind.startsWith("fan:") && typeof data.cleanupText === "string")
    return data.cleanupText;
  switch (effect.kind) {
    case "remove":
      return `${data.source ? `${data.source}：` : ""}收回 ${data.count ?? 1} 个临时放置的影响力`;
    case "upgrade":
      return `${data.source ? `${data.source}：` : ""}选择一家企业提升${Number(data.count ?? 1) > 1 ? ` ${data.count} 级` : ""}合作等级`;
    case "conditional":
      return `${role("mudrock")}：支付 2 源岩，放置 1 个影响力`;
    case "dorothy-cleanup":
      return `${role("dorothy")}：支付两个标记，放置一次影响力`;
    case "o:swire-cleanup":
      return `${role("o-swire")}：移除标记，获得 6 金券并提升合作等级`;
    case "o:gavial-cleanup":
      return `${role("o-gavial")}：转移到相邻资源点并移动影响力`;
    case "o:lin-cleanup":
      return `${role("o-lin")}：可移除标记，取走对手 10 金券`;
    case "o:mortgage-cleanup":
      return `${role("o-jessica")}：可赎回抵押，获得 2 分`;
    case "o:muelsyse-cleanup":
      return `${role("o-muelsyse")}：放置并移动一次影响力`;
    case "o:award-cleanup":
      return "授勋奖励：获得 3 金券、1 个基础资源，移动一次影响力";
    case "o:entrepreneur-cleanup": {
      const who = s.players.find((p) => p.id === effect.actor)?.oripathy
        ?.entrepreneur;
      const name = ALL_ENTREPRENEURS.find((v) => v.id === who)?.name;
      return name ? `企业家收尾：${name}` : "企业家收尾";
    }
    default:
      return "结算收尾效果";
  }
}
