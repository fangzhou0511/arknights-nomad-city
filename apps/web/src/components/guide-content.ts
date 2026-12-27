import {
  ENTERPRISES,
  ENTERPRISE_IMAGES,
  ENTERPRISE_NAMES,
  ENTERPRISE_TEXT,
  FACILITIES,
  ROLES,
  facilityText,
} from "../../../../packages/rules/src/data.ts";
import {
  ORIPATHY_ENTERPRISE_TEXT,
  oripathyEnterpriseImage,
} from "../../../../packages/rules/src/oripathy-data.ts";
import {
  isFanId,
  onFanChange,
} from "../../../../packages/rules/src/fan/index.ts";

/** 感染者 enterprises use their own board; base ones keep the base board. */
const baseCompany = (id: string) =>
  (ENTERPRISES as readonly string[]).includes(id);

export type GuideTopic = {
  id: string;
  title: string;
  category: string;
  keywords: string;
  text: string;
  /** A picture, or "score" for the score hexagon, which is part of the page. */
  image?: string;
};
export const GUIDE_FEATURES: GuideTopic[] = [
  {
    id: "matchmaking",
    title: "匹配同行者与公开房间",
    category: "操作",
    keywords: "匹配 大厅 找房间 招募 二人 三人 四人 人数 离座",
    text: "创房许可下方可进入“匹配同行者”或“找房间”。选择本体、企业扩展、感染者常规或企业家抉择，人数默认不限，也可指定二、三、四人局。相容队列凑齐时自动建房；不足时会补入同玩法、同人数或人数不限的公开房间。\n新建房间默认公开招募。房主在线、尚未开局且有空席时，其他玩家可在大厅找到房间。只想邀请朋友时，建房前关闭“公开招募同行者”，用房间码或链接邀请。人数不限的公开房间可由指定人数的匹配确定局制；修改局制会重置准备。匹配支持取消和刷新恢复。开局前点击“离开席位”可释放席位，房主离座时转交其余玩家；返回上一级继续保留席位。",
  },
  {
    id: "join",
    title: "邀请朋友与进入房间",
    category: "操作",
    keywords: "建房 房间码 加入 准备 开局 连接",
    text: "首页填写企业家昵称，可以创建房间，也可以输入六位房间码后加入。朋友的邀请链接会直接打开入座许可。\n大厅中点击空席或“邀请朋友”分享地址。2–4 位玩家都在线并准备后，由房主点击“开始拓荒”。开局后锁定席位。",
  },
  {
    id: "hand",
    title: "展开手牌、选牌与秘密盖放",
    category: "操作",
    keywords: "角色 扇形 收起 放大 悬停 罗德岛",
    text: "点击地图下方“角色手牌”，或把鼠标放到露出的牌头上展开。悬停单张牌会放大；移开后扇面自动收起，已选牌保留，可再次展开继续确认。\n点选只是预览，点击“确认盖放”才提交。所有玩家确认后一起进入行动阶段。罗德岛招募的角色也出现在同一扇面，盖放内容向对手保密。",
  },
  {
    id: "turn",
    title: "主要行动与角色能力",
    category: "操作",
    keywords: "回合 两轮 策略 计谋 大总统 结束",
    text: "每回合有两轮主要行动。轮到你时，从地图左侧“行动”打开安排窗口，选择可用行动并按提示确认。完成主要行动后点击“结束本轮行动”。\n角色的策略、计谋和可用顺序以当前行动窗口为准；大总统会有独立标识。灰色按钮或等待提示表示尚未满足条件，或正在等待其他玩家。",
  },
  {
    id: "bots",
    title: "邀请人机同行",
    category: "操作",
    keywords: "AI 单人 队友 添加 移除 自动 准备 席位",
    text: "房主打开“邀请朋友”，切换到“人机同行”，即可添加或移除自动席位。大厅空席也会打开同一邀请凭证；朋友与人机合计 2–4 位企业家，开局后锁定席位。\n人机自动准备、选牌、行动和采集，每人独立持有资源并计分。全部真人离线时暂停，使用原席位重新连接后接续对局。",
  },
  {
    id: "practice",
    title: "进入实操新手教程",
    category: "操作",
    keywords: "练习 实践 训练 教练 七课 进度 重练 退出",
    text: "点击顶部“实操练习”，或在新手教程中点击“进入实操教程”，使用正式棋桌亲自练习。默认和人机教练连续打完八回合，带着自己的资源、城市和标记进入下一回合。\n想单学某一步，可切到七项专项练习，涵盖盖放、部署、移动、探索、建设、策略和采集。两种进度分别保存在本机。“退出练习”返回原页面，联机房间状态保持原样。",
  },
  {
    id: "save-end",
    title: "存档、读取与结束游戏",
    category: "操作",
    keywords: "存档 保存 读取 结束 终止 退出 存档位",
    text: "对局中顶部的「存档」打开存档界面：12 个存档位，「保存」把当前进度存入下一个空位，房内所有玩家共享。房主可以读取任一存档，房主或保存者可以删除。\n房主点「结束游戏」时会先问是否保存：选「是」进入存档界面，保存后再点「结束游戏」；选「否」直接结束。房里有其他玩家在线时，结束和对局中读取存档都要他们同意。结束后所有人不能再行动，房主读取存档即可继续。",
  },
  {
    id: "deploy",
    title: "直接点击地图放置影响力",
    category: "操作",
    keywords: "部署 空位 高亮 主要行动 标记 取消 红区 航道 资源点 开局",
    text: "部署消耗一次主要行动和一枚可用标记。可以选择未被公路覆盖的航道空格，或已放置资源指示物且没有其他玩家城市停靠的资源点空格，不要求与自己的城市相邻。卡牌或企业家能力另有限制时按效果执行。\n开局落城本身不提供部署行动。双人局有一项后手补偿：决定初始资源点后，非起始玩家可立即放置 1 个影响力，也可跳过。红区的资源点在四人第 4、三人第 5、两人第 6 回合开放，连接红区的航道从开局就能使用。\n直接点击高亮处，查看棋子预览，再按企业家立绘上方的“确认放置”，也可以双击直接确认。同一地点的空格没有区别，点地点即放在第一个空格。只剩一个地点可放时（例如城市移动后的出发点、卡牌让你在航道放置），直接自动落子，不再询问。\n点击其他地点改选，按“取消放置”或 Escape 撤回；确认前不消耗主要行动或标记。原来的“行动 → 部署”入口仍然可用。",
  },
  {
    id: "move",
    title: "拖动移动城市与影响力",
    category: "操作",
    keywords: "拖拽 棋子 目的地 调度 移动 高亮",
    text: "拖起自己的移动城市或可调度的影响力，地图会用动态虚线标出合法目的地。城市拖到合法目的地松手即移动，通常支付 3 源石，移动后在出发点放置影响力。调度影响力松手后请确认落点。\n移到无效位置或取消预览不会提交行动。也可以从“行动”窗口进入对应操作，再点选高亮目标。",
    image: "/assets/city-model-0.svg",
  },
  {
    id: "explore",
    title: "探索与事件选择",
    category: "操作",
    keywords: "未知 事件 道路 路费",
    text: "在行动窗口选择探索，再点选未知资源点，核对沿途路费。事件出现后查看牌面与结果，亲自确认一个选项。\n关闭窗口只收起展示，不会替你选择。再次点击地图旁的“事件”可以继续；刷新后也会恢复待选步骤。",
  },
  {
    id: "harvest",
    title: "采集、路线与支付路费",
    category: "操作",
    keywords: "资源 结算 收款人 收费 金券 并行",
    text: "回合末所有玩家同时在地图规划采集。逐点选择或撤回资源点，查看共用航道、路费和可选收款人，再确认自己的方案。\n全员确认后统一支付与领取资源。本阶段收到的路费在统一结算时到账，规划预算以阶段开始时的金券为准。选择不采集也需要确认。",
  },
  {
    id: "build",
    title: "设施供应、建设与宣告",
    category: "操作",
    keywords: "建筑 城市格 样式 付款 建造",
    text: "打开侧边“设施供应”，查看原牌面并进入建设；依次选择设施、城市格与付款方式。更换设施后重新核对格位和费用。\n符合城市样式时，可在行动窗口选择宣告，查看实际采用的设施组合后确认。结算结果保留到点击“继续拓荒”。",
  },
  {
    id: "city",
    title: "查看城市与其他玩家资源",
    category: "操作",
    keywords: "3×4 建筑 缩略图 悬停 余额",
    text: "点击侧边玩家或“移动城市”缩略图打开城市详情。3 列 × 4 行展示实际格位；悬停建筑或使用方向键浏览，点击可放大牌面。\n窗口顶部切换玩家，资源盘同步展示对应余额；侧边各玩家下方也会实时显示公开资源。",
  },
  {
    id: "company",
    title: "查询合作企业与科室",
    category: "操作",
    keywords: "升级 等级 莱茵 结构科 罗德岛 奖励",
    text: "点击侧边“合作企业”，选择企业与要查看的玩家。等级轨道区分企业特效、升级奖励和当前／下一等级；原版企业板可以放大。\n莱茵生命的科室可独立预览；实际激活科室单独标明。预览、切换查看对象与打开完整牌面均不提交指令。",
  },
  {
    id: "map",
    title: "地图视野与快捷操作",
    category: "操作",
    keywords: "放大 缩小 全屏 拖动 复位 键盘 Escape",
    text: "桌面端可在地图旁调整 100%–300% 缩放，放大后拖动空白处或使用滚动条移动视野；“复位”回到完整棋盘。手机横屏优先，地图固定完整显示，不需要缩放或拖动镜头；拓荒许可约占半屏，许可、长说明、配件和日志的内容区可上下滑动，长说明也可通过上一页／下一页查看。顶部“全屏”会尝试申请横屏，不支持方向锁时请横放手机。\nTab 切换控件，Enter 或空格激活按钮。手牌支持左右方向键、Home、End；Escape 收起预览或逐层关闭弹窗。桌面地图上沿提示可悬停展开、点击固定；手机点击回合与终局计分查看。",
  },
  {
    id: "score",
    title: "实时分数、终局与日志",
    category: "操作",
    keywords: "积分 计分 排名 记录 历史",
    text: "地图边缘按玩家颜色与符号显示实时分数；最终得分还会计入区域与剩余资源。终局面板可按明细对照。\n“拓荒日志”位于地图旁，记录资源与行动结算。隐藏信息按玩家身份显示，其他人的秘密手牌与牌库顺序不会出现在公开日志里。",
    image: "score",
  },
  {
    id: "recover",
    title: "刷新、离线与继续对局",
    category: "操作",
    keywords: "保存 恢复 等待 断线 席位 重连",
    text: "每次有效操作都会保存。使用原浏览器、原地址重新打开房间，可恢复自己的席位与待选步骤；请保留该站点的浏览器数据。\n离线玩家保留席位，轮到其行动或需要其确认时等待。同一席位只保留一个活动标签页，在新标签页打开后，旧页会提示席位已转移。",
  },
];
const topics = (): GuideTopic[] => [
  ...GUIDE_FEATURES,
  ...ROLES.map((card) => ({
    id: `role:${card.id}`,
    title: isFanId(card.id) ? `${card.name}（同人）` : card.name,
    category: "角色",
    keywords: card.operative ? "罗德岛合作 干员 手牌" : "手牌 角色牌",
    text: `策略：${card.strategy}\n计谋：${card.tactic}`,
    image: card.image,
  })),
  ...FACILITIES.map((card) => ({
    id: `facility:${card.id}`,
    title: isFanId(card.id) ? `${card.name}（同人）` : card.name,
    category: "设施",
    keywords: "建筑 建设",
    text: facilityText(card.id),
    image: card.image,
  })),
  ...Object.keys(ENTERPRISE_NAMES).map((id) => ({
    id: `company:${id}`,
    title: ENTERPRISE_NAMES[id],
    category: "企业",
    keywords: "合作 等级 奖励",
    text: baseCompany(id)
      ? ENTERPRISE_TEXT[id]
      : (ORIPATHY_ENTERPRISE_TEXT[id] ?? ENTERPRISE_TEXT[id]),
    image: ENTERPRISE_IMAGES[id],
  })),
  // A base enterprise the 感染者 expansion replaces with a board of its own.
  ...Object.keys(ORIPATHY_ENTERPRISE_TEXT)
    .filter(baseCompany)
    .map((id) => ({
      id: `company-oripathy:${id}`,
      title: `${ENTERPRISE_NAMES[id]}（感染者）`,
      category: "企业",
      keywords: "合作 等级 奖励 感染者 替换",
      text: `加入感染者扩展后改用这块企业板。\n${ORIPATHY_ENTERPRISE_TEXT[id]}`,
      image: oripathyEnterpriseImage(id) ?? ENTERPRISE_IMAGES[id],
    })),
];
export const GUIDE_TOPICS: GuideTopic[] = [];
onFanChange(() => {
  GUIDE_TOPICS.length = 0;
  GUIDE_TOPICS.push(...topics());
});

export const LESSONS = [
  {
    title: "召集同行的企业家",
    kicker: "01 / ASSEMBLY",
    text: "第八回合结束时，比一比局中分、区域分和资源换分的总和。先从基础版开始，第一回合的目标是找到一处以后还能采集的资源点。",
    tips: [
      "2–4 人都在线并准备后，由房主开始；自带大地图的剧本最多 6 人。",
      "双击高亮绿点落城。城市是探路和采集的起点，附近的航道会影响以后每次出行的路费。",
      "起点会翻事件。按钮上的收益现在就拿，原卡右上角的产出留到采集时再看。",
    ],
  },
  {
    title: "选一张牌，再确认盖放",
    kicker: "02 / ROLE CARDS",
    text: "先看设施供应，算算想建的那张还缺什么。缺材料就挑有补给能力的角色，想争区域就看谁能帮你多落子。",
    tips: [
      "悬停单张牌会放大，移开鼠标后扇面收回。",
      "所有玩家都盖好牌后才开始行动。盖放保留能力，轮到你再决定何时发动。",
      "练习一次“选牌 → 确认”，这张练习牌不会进入正式对局。",
    ],
  },
  {
    title: "在地图上亲自落子",
    kicker: "03 / YOUR TURN",
    text: "每回合有两轮主要行动。探索能翻出事件，部署能巩固已有地点。想让补给跟得上，就在资源点留影响力，回合末再来采集。",
    tips: [
      "拖起城市或影响力，虚线提示合法目的地。",
      "城市拖到合法地点松手就会付款移动。拖动影响力则要另行确认。",
      "角色能力按窗口中可用的策略与计谋选择，行动结束后点击“结束本轮行动”。",
    ],
  },
  {
    title: "把设施建进你的城市",
    kicker: "04 / CITY BUILDING",
    text: "设施能得分，也能拼成城市样式。先看样式需要怎样的相邻关系，再选设施和城市格。用金券代替建材前，记得留路费。",
    tips: [
      "城市面板为 3 列 × 4 行，悬停或聚焦建筑可阅读牌面。",
      "换一张设施牌后，重新选择格位和付款方式。",
      "满足城市样式条件后可宣告，确认前查看使用的设施组合。",
    ],
  },
  {
    title: "选择路线，一起结算",
    kicker: "05 / HARVEST",
    text: "下回合想造什么，就先收什么。两条路线共用的航道只付一次路费，试着再勾一个点，看看总价增加多少。",
    tips: [
      "资源点与收款人都选好后，再确认自己的方案。",
      "全员确认后统一收付；本阶段收到的路费不会提前加入规划预算。",
      "即使不采集也要确认。离线玩家的待选步骤会保留。",
    ],
  },
  {
    title: "看懂分数，开始拓荒",
    kicker: "06 / THE FRONTIER",
    text: "地图边缘是局中分。终局再算区域与剩余资源。最后几次行动前，看看哪片区域只差一枚影响力，哪种材料再收一点就能换分。",
    tips: [
      "基础版每 9 源岩、8 源石、6 异铁各换 1 分。至纯源石每个 1 分，金券不计分。",
      "费用与结算可在“拓荒日志”追溯。",
      "忘记操作时，随时打开顶部“功能查询”，输入“路费”“拖动”或角色名检索。",
    ],
  },
];
