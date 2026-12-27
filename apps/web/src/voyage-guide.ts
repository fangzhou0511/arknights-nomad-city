import type { PlayerView, Wallet } from "../../../packages/rules/src/types.ts";

export type VoyageTip = {
  title: string;
  goal: string;
  why: string;
  next: string;
};
const tip = (
  title: string,
  goal: string,
  why: string,
  next: string,
): VoyageTip => ({ title, goal, why, next });
const sum = (scores: Partial<Wallet> | Record<string, number>) =>
  Object.values(scores).reduce((n, x) => n + x, 0);

export function voyageResult(game: PlayerView) {
  const scores = game.finalScores.find((v) => v.playerId === game.me)!;
  const rival = game.finalScores.find((v) => v.playerId !== game.me)!;
  const regions = sum(scores.regions),
    resources = sum(scores.resources);
  const parts = [
    {
      name: "局中得分",
      value: scores.ongoing,
      other: rival.ongoing,
      lesson: "建设前先看样式，把相邻的城市格留给下一张设施。",
    },
    {
      name: "区域得分",
      value: regions,
      other: sum(rival.regions),
      lesson: "下次盯住只差一枚标记的区域，移动城市也能改变区域归属。",
    },
    {
      name: "资源换分",
      value: resources,
      other: sum(rival.resources),
      lesson: "最后一次采集前先看换分门槛，金券留到终局没有分。",
    },
  ];
  const gap = [...parts].sort(
    (a, b) => a.value - a.other - (b.value - b.other),
  )[0];
  return {
    scores,
    rival,
    parts,
    lesson:
      gap.value < gap.other
        ? gap.name + "落后 " + (gap.other - gap.value) + " 分。" + gap.lesson
        : "下一局试试用更少的路费维持这些收益，把省下的金券用于建设。",
  };
}

// Advice reads only this seat's public view. It never supplies or filters commands.
export function voyageGuide(game: PlayerView): VoyageTip {
  const { round, lap, decision, actions } = game;
  const me = game.players.find((v) => v.id === game.me)!;
  const w = me.wallet;
  const phase =
    round <= 2
      ? "开出第一个稳定的采集点"
      : round <= 5
        ? "把材料建成能得分的设施"
        : round === 6
          ? "红区开放，比较路费与收益"
          : "守住区域，把余料换成分";
  const after =
    lap === 1 ? "接着还有第二轮主要行动。" : "各方行动结束后，一起规划采集。";
  if (game.phase === "finished") {
    const { scores, rival, lesson } = voyageResult(game);
    return tip(
      "八回合复盘",
      "你 " + scores.total + " 分 · 教练 " + rival.total + " 分",
      lesson,
      "再开一局，试试不同的起点和设施组合。",
    );
  }
  if (!actions.length) {
    const sent = game.parallel?.ready.includes(game.me);
    return tip(
      sent ? "方案已提交" : "观察教练的选择",
      sent ? "等教练也确认后一起结算。" : "留意教练的城市和影响力落在哪里。",
      "对手的一枚标记可能改变区域领先者，也会影响下次要付的路费。",
      phase,
    );
  }
  switch (decision?.kind) {
    case "initial-node":
      return tip(
        "把城市停在哪里",
        "双击高亮的绿色资源点落城。先看看旁边有哪些航道。",
        "城市是探路和采集的起点。路越短，越容易留下金券建城。",
        "翻开起点事件，选第一批补给。",
      );
    case "event":
      return tip(
        "眼前的补给怎么选",
        "比较两种用途，点选一项后确认。",
        "原卡右上角是这里今后的产出。按钮给的是这一次的收益，两者可以不同。",
        game.phase === "actions"
          ? "留意后续落子，决定能否再来采集。"
          : "看设施供应，按库存决定保留哪张。",
      );
    case "market-remove":
      return game.phase === "select"
        ? tip(
            "先留住想建的设施",
            "选一张暂时不需要的设施，从供应中移走。",
            "两人局每回合各移走一张，空位会补牌。想建的那张要留给行动阶段。",
            "按留下的设施和缺少的材料选角色。",
          )
        : tip(
            "调整设施供应",
            decision.title,
            "先看准要建的牌，再决定哪一张可以离开供应。",
            "把新的供应和手里的建材对一对。",
          );
    case "select-role":
      return tip(
        "为两轮行动选帮手",
        "展开底部手牌，读策略和计谋，再确认盖放。",
        "盖牌只是备好能力。想建设就找补给，想争区域就找能多落子的能力。",
        "都盖好后，轮到你时从「行动」发动。",
      );
    case "explore":
      return tip(
        "花路费换新机会",
        "点未知资源点，看路径和总价，再确认探索。",
        "你有 " +
          w.cash +
          " 金券。探索会翻事件，还可能让你在新地点放置影响力。",
        "先比较事件收益，再检查新地点的产出。",
      );
    case "city":
      return tip(
        "换一个出发点",
        "选高亮目的地，确认前看费用。",
        "城市位置会改变路线和区域影响力。搬近目标，之后几次采集都可能省钱。",
        "回看出发点和目的地的标记。",
      );
    case "place":
    case "deploy":
      return tip(
        "留下一枚影响力",
        "选地图上的高亮空格，按提示放置。",
        "资源点的标记能让你在回合末采集。航道的标记会影响路费。两者都可能改变区域归属。",
        "用「区域影响力」查看谁暂时领先。",
      );
    case "build":
      return tip(
        "让一座设施有两种收益",
        "比较费用，选设施和城市空格，再确认。",
        "先看牌面分数，再看相邻空格。符合城市样式还能宣告，拿到额外收益。",
        "结算入场效果，再看「行动」能否宣告。",
      );
    case "pattern":
      return tip(
        "把布局换成分数",
        "核对高亮的设施组合后宣告。",
        "设施的位置决定能拼出哪些样式。现在的选择关系到以后还能怎样组合。",
        "查看分数和新增的行动机会。",
      );
    case "harvest": {
      const n = decision.map?.selected.length ?? 0;
      return tip(
        "让落子带来收入",
        n
          ? "已选 " + n + " 处。核对总路费，确认采集方案。"
          : "点可采集的资源点，看收益和路费，再确认方案。",
        "从城市到各点，共用航道只付一次。你有 " +
          w.cash +
          " 金券，别人本次付你的钱还不能用。",
        round === 8
          ? "这批资源直接影响终局换分。"
          : "把收获对照下一回合想建的设施。",
      );
    }
    case "toll":
      return tip(
        "这笔路费付给谁",
        "点选收款人，再确认。",
        "同一路段有多个收款人时，交给谁会改变对方下一回合的预算。",
        "等双方确认，看签收单中的实际收支。",
      );
    case "sell":
      return tip(
        "给下一步留足金券",
        "选出售数量，卖够后点完成出售。",
        "缺路费时可以卖材料。先留出建造目标设施的成本。",
        "检查金券够不够走目标路线。",
      );
    case "least":
    case "allocate":
      return tip(
        "按缺口拿补给",
        decision.title,
        "对照想建的设施，先拿缺少的材料。源石也能用于移动城市。",
        "领取后检查库存，再决定主要行动。",
      );
    case "remove":
    case "replace":
      return tip(
        "改变区域归属",
        decision.title,
        "优先看双方差距小的区域。少一枚标记也可能让对手失去采集机会。",
        "确认影响力变化，再看后续效果。",
      );
    case "recall":
    case "trim-hand":
      return tip(
        "规划下一次用牌",
        decision.title,
        "弃牌还有机会收回，放回游戏盒的牌则退出本局。",
        "保留能补上下一步缺口的能力。",
      );
  }
  if (decision)
    return tip(
      "结算当前效果",
      decision.title,
      "先把这项效果结算完，再决定下一步。留意选项里写的费用和影响对象。",
      phase,
    );
  const can = (type: string) => actions.some((a) => a.command.type === type);
  const main = (name: string) =>
    actions.some((a) => a.command.type === "main" && a.command.action === name);
  if (can("declare"))
    return tip(
      "城市样式已经成形",
      "打开「行动」，查看可以宣告的组合。",
      "这一步不占主要行动。先弄清样式奖励，再决定余下的行动。",
      after,
    );
  if (actions.every((a) => a.command.type === "end"))
    return tip(
      "交给下一位",
      "在「行动」里点结束本轮行动。",
      "这轮没有其他可执行的操作。结束只会交出这一次行动权。",
      after,
    );
  if (!can("main") && can("end"))
    return tip(
      "交棒前再看一眼",
      "检查剩余的快速行动，不用就结束本轮行动。",
      "主要行动已用完，角色能力等可能仍可发动。结束后就错过这次机会。",
      after,
    );
  const next = can("role") ? "角色能力可配合主要行动。" + after : after;
  if (round >= 7) {
    const close = game.regionStandings?.find(
      (r) =>
        r.players[0].total + r.players[1].total > 0 &&
        Math.abs(r.players[0].total - r.players[1].total) <= 1,
    );
    return tip(
      "终局前再争一分",
      close
        ? "看 " +
            close.region +
            " 区，双方差距最多一枚标记。对比落子和建造的分值。"
        : "查看区域影响力和资源换分，还差多少才多一分？",
      "源岩每 9、源石每 8、异铁每 6 个换 1 分。至纯源石每个 1 分，金券不计分。",
      next,
    );
  }
  if (main("build") && (round >= 3 || lap === 2))
    return tip(
      "把库存变成分数",
      "打开「设施供应」，找一张付得起又能拼样式的牌。",
      "花光金券会影响采集。比较用建材支付和用金券支付后还剩多少。",
      next,
    );
  if (main("explore"))
    return tip(
      phase,
      "从「行动」选探索，对比路费。也可直接在高亮空格部署。",
      "探索能拿事件补给，部署能巩固已有资源点。每轮主要行动有限，先看哪种收益更急。",
      next,
    );
  return tip(
    phase,
    "打开「行动」比较当前可用的操作。" +
      (main("deploy") ? "也可点地图高亮空格部署。" : ""),
    "先看库存和设施成本。资源不足时设法补给，路线太贵时考虑换个出发点。",
    next,
  );
}
