import type {
  GameEvent,
  PlayerView,
} from "../../../packages/rules/src/types.ts";

export type ScoreChange = {
  round: number;
  delta: number;
  /** Where the points came from, e.g. 「建设 企业办事处」. */
  source: string;
  /** The group it is summed under, e.g. 「建设设施」. */
  group: string;
};

/** How far back to look for what caused a change. */
const LOOKBACK = 12;

/**
 * What caused a score change shown on entry `at`: the nearest entry before it
 * that names a cause (a build, a declared pattern, a role, an enterprise, a
 * dilemma, an event), or the entry itself when nothing does.
 */
function cause(
  log: GameEvent[],
  at: number,
  me: string,
  names: Record<string, string>,
): { source: string; group: string } {
  for (let i = at; i >= Math.max(0, at - LOOKBACK); i--) {
    const e = log[i];
    // An earlier change of this seat's balance ends the search, unless it
    // only states a gain or payment of points (a cause may grant twice).
    if (i < at && e.wallets?.[me] && !/^(获得|支付) \d+ 分数$/.test(e.text))
      break;
    const text = e.text;
    const mine = e.actor === me;
    let m: RegExpExecArray | null;
    if (mine && (m = /^建设 ?(.+?)，(?:获得 -?|失去 )\d+ 分/.exec(text)))
      return { source: `建设 ${m[1]}`, group: "建设设施" };
    if (mine && (m = /^(.+?) · 入场：/.exec(text)))
      return { source: `${m[1]} 入场效果`, group: "建设设施" };
    if (mine && /^授勋：|^梅兰德基金会：选择剩余授勋牌/.test(text))
      return { source: "梅兰德授勋", group: "合作企业" };
    if (mine && (m = /^宣告 (.+?)，获得 -?\d+ 分/.exec(text)))
      return { source: `宣告 ${m[1]}`, group: "宣告样式" };
    if (mine && (m = /抉择 → ([AB]) 方案/.exec(text)))
      return {
        source: `第 ${e.round} 回合抉择 ${m[1]} 方案`,
        group: "企业家抉择",
      };
    if (mine && (m = /^(.+?) · 选择事件结果/.exec(text)))
      return { source: `探索事件 ${m[1]}`, group: "探索事件" };
    if (mine && (m = /^剧本 · (.+)$/.exec(text)))
      return { source: m[1], group: "剧本" };
    if (mine && (m = /^选择一个已解锁的企业特效 → (.+?)：/.exec(text)))
      return { source: `${m[1]} 企业特效`, group: "合作企业" };
    if (mine && (m = /^(.+?) 合作等级提升至 (\d)/.exec(text)))
      return { source: `${m[1]} ${m[2]} 级升级奖励`, group: "合作企业" };
    if ((m = /^马丁：选择一位对手分享(.+?)的入场效果/.exec(text)))
      return {
        source: `${names[e.actor ?? ""] ?? "对手"} 分享 ${m[1]} 入场效果`,
        group: "对手给的分",
      };
    if (!mine && e.actor && (m = /^(\S+) 改造为公路$/.exec(text)))
      return {
        source: `${names[e.actor] ?? "对手"} 把 ${m[1]} 改为公路，补偿被移除的影响力`,
        group: "对手给的分",
      };
    if (mine && (m = /^使用 特殊行动 · (.+?)(?: · |$)/.exec(text)))
      return { source: `样式行动 ${m[1]}`, group: "样式行动" };
    if (mine && (m = /^使用 (.+?) · /.exec(text)))
      return { source: `角色 ${m[1]}`, group: "角色" };
    if (mine && (m = /^(.+?)：选择干员或获得 1 分/.exec(text)))
      return { source: `${m[1]} 放弃招募`, group: "角色" };
  }
  const text = log[at].text;
  return { source: text, group: "其他" };
}

/**
 * Every change to a player's running score, read from the public journal:
 * each public entry carries the balances that changed since the last one, so
 * the difference is what that step gained or lost.
 */
export function scoreChanges(game: PlayerView, me: string): ScoreChange[] {
  const names = Object.fromEntries(game.players.map((p) => [p.id, p.name]));
  const changes: ScoreChange[] = [];
  let last = 0;
  game.log.forEach((e, i) => {
    const score = e.wallets?.[me]?.score;
    if (score === undefined || score === last) return;
    changes.push({
      round: e.round,
      delta: score - last,
      ...cause(game.log, i, me, names),
    });
    last = score;
  });
  return changes;
}

/** The changes summed by group, largest gain first and losses last. */
export function scoreGroups(changes: ScoreChange[]) {
  const groups = new Map<string, { gain: number; loss: number }>();
  for (const c of changes) {
    const g = groups.get(c.group) ?? { gain: 0, loss: 0 };
    if (c.delta > 0) g.gain += c.delta;
    else g.loss += c.delta;
    groups.set(c.group, g);
  }
  return [...groups.entries()]
    .map(([group, v]) => ({ group, ...v, net: v.gain + v.loss }))
    .sort((a, b) => b.net - a.net);
}
