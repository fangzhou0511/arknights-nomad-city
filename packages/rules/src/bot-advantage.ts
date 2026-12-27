import { dilemmaRoundOf, OFFICIAL_NUMBERS } from "./data.ts";
import { dilemmaDescription } from "./oripathy-experts.ts";
import { planningEnd, dilemmaSlot, roundsLeft } from "./bot-pace.ts";
import { fanExpert } from "./fan/index.ts";
import type { PlayerView } from "./types.ts";

type Seat = PlayerView["players"][number];
type Face = {
  slot: number;
  side: string;
  from: number;
  extra: boolean;
  coverCost?: number;
  waivesPermission?: boolean;
  recruit: boolean;
  issue: number;
  invite: boolean;
  recycle: boolean;
  passive: number;
  cost: number;
};

export type EntrepreneurPlan = {
  owner: string;
  key: string;
  faces: Face[];
  minimum: number;
  unrestricted: number;
};

/** Public text only. Learn the payment unit from the counter, without
 * assuming that other cards use the same quantity or reward. */
export function roleCosts(note: string) {
  const fees = [
    ...note.replace(/\s/g, "").matchAll(/(\d+)个?发动(?:初始|任意)?角色/g),
  ]
    .map((m) => Number(m[1]))
    .filter((n) => n > 0);
  return {
    minimum: fees.length ? Math.min(...fees) : 0,
    unrestricted: Math.max(...fees, 0),
  };
}

/** Build at draft time even for balanced seats. Old saves can reconstruct
 * this list; a locked-in choice removes the other face from the forecast.
 * A possible future activation never contributes to the actual scoreboard. */
export function entrepreneurPlan(view: PlayerView, prior?: EntrepreneurPlan) {
  const me = view.players.find((p) => p.id === view.me);
  const info = me?.oripathy;
  if (!me || !info?.entrepreneur) return;
  const owner = info.entrepreneur;
  const key =
    info.dilemmas.map((d) => d.round + d.side).join("/") +
    "@" +
    planningEnd(view) +
    (me.revelation ? "+" : "");
  if (prior?.owner === owner && prior.key === key) return prior;
  const expert = fanExpert(owner);
  const counter =
    expert?.guestAction &&
    expert.presentation
      ?.tableMarkers?.(me)
      .find((m) => roleCosts(m.note).minimum > 0);
  const fees = counter ? roleCosts(counter.note) : undefined;
  const faces: Face[] = [];
  for (const slot of OFFICIAL_NUMBERS.dilemmas) {
    const from = dilemmaRoundOf(view.rules, slot);
    if (from < 1 || from > planningEnd(view)) continue;
    const selected = info.dilemmas.find((d) => d.round === slot);
    for (const side of selected ? [selected.side] : ["A", "B"]) {
      const text = (dilemmaDescription(owner, slot, side) ?? "").replace(
        /\s/g,
        "",
      );
      const role = text.split(/每发动(?:一个|1个)?角色技能/)[1]?.split("。")[0];
      const issue =
        role && counter && role.includes(counter.label)
          ? Number(/(?:给对手|分配)(\d+)/.exec(role)?.[1] ?? 0)
          : 0;
      const extra =
        /额外盖[放牌]|额外(?:打出|发动|使用)(?:一个|一张|1个|1张)?角色/.test(
          text,
        );
      const recruit = /干员特派|挑选干员/.test(text);
      const coverCost =
        counter && extra
          ? Number(/归还(\d+)[^。]{0,8}额外盖[放牌]/.exec(text)?.[1] ?? 0)
          : 0;
      const waivesPermission =
        !!counter && /对手(?:无[需须]|不需要)许可/.test(text);
      const invite = !!counter && /强制(?:让)?对手[^。]{0,8}发动/.test(text);
      const recycle = !!counter && /归还自己[^。]{0,14}发动/.test(text);
      const passive = Number(
        /(?:每回合|每轮|每次收尾)(?:自动)?(?:获得|得)(\d+)分/.exec(text)?.[1] ??
          0,
      );
      const cost = Number(/^(?:[^·]+·)?失去(\d+)分/.exec(text)?.[1] ?? 0);
      if (
        issue ||
        extra ||
        recruit ||
        invite ||
        recycle ||
        passive ||
        cost ||
        waivesPermission
      )
        faces.push({
          slot,
          side,
          from,
          extra,
          coverCost,
          waivesPermission,
          recruit,
          issue,
          invite,
          recycle,
          passive,
          cost,
        });
    }
  }
  return {
    owner,
    key,
    faces,
    minimum: fees?.minimum ?? 0,
    unrestricted: fees?.unrestricted ?? 0,
  };
}

// Award the first payable use, not unbounded piles of spare counters. The
// public count does not tell us which particular card a rival can use.
const ready = (n: number, plan: EntrepreneurPlan) =>
  n >= plan.unrestricted
    ? 1
    : n >= plan.minimum
      ? 0.8
      : (0.4 * n) / plan.minimum;

function paymentPriority(
  view: PlayerView,
  me: Seat,
  plan: EntrepreneurPlan,
  base: number[],
  point: number,
) {
  const kind = view.decision?.kind;
  // A forecast is not an unlocked source. A skipped or missing choice
  // must never outweigh a known payment at the next cleanup.
  const active = (f: Face) =>
    me.oripathy?.dilemmas.find((d) => d.round === f.slot && d.side === f.side);
  if (
    !plan.minimum ||
    !me.revelation ||
    !plan.faces.some((f) => f.issue && active(f))
  )
    return;
  const grant = kind === "fan-revelation";
  if (!grant && kind !== "fan-transfer") return;
  const seats = new Map(view.players.map((p) => [p.id, p]));
  const mine = me.revelation.count;
  const canRecycle = plan.faces.some((f) => f.recycle && active(f));
  const canInvite = plan.faces.some(
    (f) =>
      f.invite && f.from <= view.round && active(f)?.marker && !active(f)?.used,
  );
  function potential(p: Seat, n: number) {
    if (p === me) return canRecycle ? ready(n, plan) : 0;
    if (p.oripathy?.turnBlocked || (!canInvite && p.revelation?.used)) return 0;
    if (!p.handCount && !p.persistent.length && !p.discard.length) return 0;
    return ready(n, plan);
  }
  if (roundsLeft(view) <= 2) return; // Terminal conversions take precedence.
  view.actions.forEach((a, i) => {
    const ids = a.command.optionId?.split(":") ?? [];
    const from = grant ? undefined : seats.get(ids[0]);
    const to = seats.get(ids[grant ? 0 : 1]);
    if (!to?.revelation || (!grant && !from?.revelation)) return;
    const n = to.revelation.count;
    let change = potential(to, n + 1) - potential(to, n);
    if (from?.revelation) {
      const m = from === me ? mine : from.revelation.count;
      change += potential(from, m - 1) - potential(from, m);
    }
    base[i] += change * point;
  });
}

/** Point-equivalent tie breaks, capped by remaining rounds and available
 * cards. The actual ability still needs a legal menu and a profitable trade. */
export function planAdvantages(
  view: PlayerView,
  base: number[],
  point: number,
  prior?: EntrepreneurPlan,
) {
  const kind = view.decision?.kind;
  if (
    !["o:dilemma", "fan-revelation", "fan-transfer"].includes(kind ?? "") ||
    view.actions.length < 2
  )
    return;
  const me = view.players.find((p) => p.id === view.me);
  if (!me?.oripathy || me.oripathy.turnBlocked || view.script) return;
  const plan = prior ?? entrepreneurPlan(view);
  if (!plan?.faces.length) return;
  if (kind !== "o:dilemma") return paymentPriority(view, me, plan, base, point);
  const slot = dilemmaSlot(view);
  const left = roundsLeft(view);
  const rivals = view.players.filter((p) => p !== me);
  const issued =
    plan.faces.find((f) => f.issue && f.from < view.round)?.issue ?? 0;
  const invite = plan.faces.some((f) => f.invite && f.from < view.round);
  const available = rivals.reduce((n, p) => n + (p.revelation?.count ?? 0), 0);
  // Only charge the additional cost of the choice. An obligatory fee
  // shared by both alternatives is already sunk.
  const common = Math.min(
    ...view.actions.map(
      (a) =>
        plan.faces.find((f) => f.slot === slot && f.side === a.command.optionId)
          ?.cost ?? 0,
    ),
  );
  view.actions.forEach((a, i) => {
    const face = plan.faces.find(
      (f) => f.slot === slot && f.side === a.command.optionId,
    );
    if (!face) return;
    let value = face.passive * left;
    if (face.extra && face.recruit && me.hand.length > 0)
      value += Math.min(1, me.hand.length / 2);
    // A paid quick cover can turn stock into a play without giving
    // up deployment. Count only the uses already funded by our seat.
    if (face.coverCost && me.revelation && !view.roleBlocked) {
      const uses = Math.floor(me.revelation.count / face.coverCost);
      value += Math.min(uses, left, me.hand.length + me.discard.length);
    }
    // Forgoing permission removes a future veto. Count distinct rivals
    // with an affordable use now, never their unrevealed card identities.
    if (face.waivesPermission && plan.minimum) {
      const exposed = rivals.filter(
        (p) =>
          !p.oripathy?.turnBlocked &&
          (p.revelation?.count ?? 0) >= plan.minimum &&
          (p.handCount || p.discard.length || p.persistent.length),
      );
      base[i] -= Math.min(1, exposed.length) * point;
    }
    // Compare the repeatable supply against the one-off extra play.
    // Extra uses depend on another seat actually being able to spend.
    if (face.issue && plan.minimum && plan.faces.some((f) => f.invite)) {
      const uses = Math.floor((available + face.issue * left) / plan.minimum);
      value += 0.5 * Math.min(uses, left);
    }
    if (face.invite && issued && plan.minimum) {
      const funded = Math.min(
        left,
        Math.floor((available + issued * left) / plan.minimum),
      );
      // Funding is a ceiling. Opponents also benefit and may be unable to act.
      value += funded * 0.5;
    }
    if (face.recycle && invite && plan.minimum) {
      const held = me.revelation?.count ?? 0;
      if (held >= plan.minimum && me.discard.length) value += 1;
    }
    if (value > 0)
      base[i] += Math.min(2, Math.max(0, value - face.cost + common)) * point;
  });
}
