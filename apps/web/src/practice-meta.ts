export const LEARNER = "practice-learner";
export const COACH = "practice-coach";
export const PRACTICE_KEY = "nomad:practice:1";
export const PRACTICE_LESSONS = [
  {
    key: "role",
    title: "选牌与秘密盖放",
    goal: "展开下方手牌，选一张角色牌，再确认盖放。",
    tip: "先看打算建什么，再挑能补齐材料或争夺区域的能力。双方盖好后才行动。",
  },
  {
    key: "deploy",
    title: "亲自放置影响力",
    goal: "点击地图上的高亮空格或“＋”，再确认放置。",
    tip: "资源点上的标记能带来回合末的采集机会。放在航道上会影响路费。两者都可能改变区域归属。",
  },
  {
    key: "city",
    title: "移动你的城市",
    goal: "拖起红色城市，沿虚线选择合法停靠点，松手移动。",
    tip: "搬近目标可节省今后的路费。拖到合法落点松手即支付 3 源石，出发点还会留下一枚影响力。",
  },
  {
    key: "explore",
    title: "探索与事件",
    goal: "选择“探索”，点未知资源点，核对路费，再亲自选择事件结果。",
    tip: "选项给你一次补给，资源点则能反复采集。事件后别忘了落下影响力。",
  },
  {
    key: "build",
    title: "建设一座设施",
    goal: "打开设施供应，先练习建设“城邦工业区”：选择城市空格和付款方式，再确认。",
    tip: "相邻设施能拼出城市样式。先留出需要的空格，今后就有机会宣告得分。",
  },
  {
    key: "ability",
    title: "使用角色策略",
    goal: "打开行动窗口，使用极境的“角色策略”，选择补给资源。",
    tip: "策略不占主要行动。先补上缺的材料，同一轮就有机会用它建设。",
  },
  {
    key: "harvest",
    title: "规划路线与采集",
    goal: "点击高亮资源点规划采集，核对路费，确认你的采集方案。",
    tip: "本课至少选一处。多勾一处看看总路费，共用航道只收费一次。采集的材料能用来建设。",
  },
] as const;
