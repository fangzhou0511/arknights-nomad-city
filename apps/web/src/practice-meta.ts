export const LEARNER = "practice-learner";
export const COACH = "practice-coach";
export const PRACTICE_KEY = "nomad:practice:1";
export const PRACTICE_LESSONS = [
  {
    key: "role",
    title: "选牌与秘密盖放",
    goal: "展开下方手牌，选一张角色牌，再确认盖放。",
    tip: "选中只是预览；你和人机教练都确认后，一起进入行动。",
  },
  {
    key: "deploy",
    title: "亲自放置影响力",
    goal: "点击地图上的高亮空格或“＋”，再确认放置。",
    tip: "确认前可以改选或取消。部署消耗一次主要行动和一枚影响力标记。",
  },
  {
    key: "city",
    title: "移动你的城市",
    goal: "拖起红色城市，沿虚线选择合法停靠点，松手移动。",
    tip: "本课准备了已探索停靠点。正常移动支付 3 源石；拖到合法落点后松手会直接支付并移动，影响力自动放在出发点。",
  },
  {
    key: "explore",
    title: "探索与事件",
    goal: "选择“探索”，点未知资源点，核对路费，再亲自选择事件结果。",
    tip: "事件结束后完成影响力落子。这次练习会翻开“清理虫巢”事件。",
  },
  {
    key: "build",
    title: "建设一座设施",
    goal: "打开设施供应，先练习建设“城邦工业区”：选择城市空格和付款方式，再确认。",
    tip: "本课备有建材。结果窗口中点“继续拓荒”后，可以查看自己的城市。",
  },
  {
    key: "ability",
    title: "使用角色策略",
    goal: "打开行动窗口，使用极境的“角色策略”，选择补给资源。",
    tip: "角色能力独立于主要行动。本课只练习策略，选择后会按牌文领取资源。",
  },
  {
    key: "harvest",
    title: "规划路线与采集",
    goal: "点击高亮资源点规划采集，核对路费，确认你的采集方案。",
    tip: "至少选一个资源点；你和人机教练都完成后，系统统一收付和领取资源。",
  },
] as const;
