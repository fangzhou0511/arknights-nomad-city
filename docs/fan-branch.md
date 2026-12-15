# 同人卡分支开发档案

给在这个分支上写代码的人和 AI 工具看。动手前先读完「不能做的事」和「改动范围」。

- 分支：`local/fan-cards`，从 `dev` 的 `12ce045`（v0.29.2 的内容）分出
- 用途：建房时挑选同人卡，和官方卡一起玩
- 动手前再读 [fan-habits.md](fan-habits.md)：做事流程、哪些要问用户、代码和文字习惯、交付前自查、审查记录
- 制作角色和企业家时，接着读 [fan-roles-entrepreneurs.md](fan-roles-entrepreneurs.md)：牌面文字、做法、要加的接口、要问用户的问题和测试
- 本文更新于 2026-12-15。代码和本文不一致时，以代码为准，并顺手改正本文

## 不能做的事

**这个分支不会向主库提交 PR，平时只在本地使用。** 主库是 `origin`（`ignorantichliebedich/arknights-nomad-city`）。

1. 不从这个分支向主库开 PR，也不把这里的提交合并或摘取到要提给主库的分支（`dev`、`feat/*`、`fix/*`）。
2. 不推送到任何远端，包括自己的 `fork`。推到 fork 等于公开，每次都要先得到用户同意。2026-12-15 用户同意推过一次，放在 fork 的 `fan-cards-preview` 分支，只供库主参考，不用来开 PR。
3. 不把同人图片加进 git。图片在 `apps/web/public/assets/fan/`，已被忽略，不要用 `git add -f`。版权归鹰角网络和各模组作者，公开前要先征得作者同意。
4. 没有用户同意，不提交、不改版本号、不写 `CHANGELOG.md`。`CONTRIBUTING.md` 里「递增版本」「推送 GitHub」两步在这个分支不适用。
5. 不用 `git checkout .`、`git restore .`、`git reset --hard`、`git clean`、`git stash` 清理工作区。这里常有没提交的成果，删掉就找不回来。
6. 牌面有歧义时先问用户，不自己编规则。官方规则以规则书和牌面原文为准，不加房规。

可以把 `dev` 合并进这个分支来跟上主库，方向不能反过来。合并前也先问用户。

## 改动范围

| 位置                                                                    | 能不能改                                                   |
| ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| `packages/rules/src/fan/cards/`                                         | 可以。一张卡一个文件，平时只需要改这里                     |
| `packages/rules/src/fan/index.ts`、`types.ts`                           | 可以。登记新卡，或增加新的入口                             |
| `packages/shared/fan-cards.ts`                                          | 可以。选卡窗口的目录：名称、分类、图片                     |
| `apps/web/src/components/FanCardWindow.tsx`、`fan-cards.css`            | 可以。选卡窗口                                             |
| `tools/prepare-fan-cards.ts`、`tests/` 里的 `fan-*`                     | 可以                                                       |
| `packages/rules/src/engine.ts`、`data.ts`、`special-label.ts`           | 只能加所有同人卡通用的入口。不写具体卡名，不改官方卡的行为 |
| `apps/server/src/server.ts`、`store.ts`，以及 `apps/web/src` 的其他文件 | 只在接入同人卡确实需要时小改                               |
| `packages/rules/src/oripathy-*.ts`、`original-labs.ts` 等官方规则文件   | 不改                                                       |
| `packages/rules/src/bot*.ts`                                            | 不改。人机调优已暂停，用户说开始才动                       |
| `apps/server/src/replay/`                                               | 不改。这是冻结的旧引擎，用来回放旧对局                     |

发现官方规则有错时，告诉用户，在别的分支处理，不在这里顺手改。

## 整体结构

```text
选卡窗口 FanCardWindow.tsx
   │  目录：packages/shared/fan-cards.ts
   ▼
服务端 server.ts      校验编号，自动打开需要的扩展，随房间保存 room.fanCards
   │
   ▼
引擎 createGame({ fanCards })      把选中的卡混进牌池
   │
   ▼
fan/index.ts          引擎与插件之间唯一的接口
   │
   ▼
fan/cards/*.ts        每张卡的数据和效果，通过 api 调用引擎函数
```

一张卡有两种编号，不要混用：

| 编号     | 例子                 | 用在哪里                               |
| -------- | -------------------- | -------------------------------------- |
| 目录编号 | `pattern-325`        | 选卡窗口、房间存档、插件的 `id`        |
| 规则编号 | `fan-small-platform` | 牌面数据和对局状态，必须以 `fan-` 开头 |

`fan-` 前缀让引擎能认出同人卡，没选时不会混进对局（`isFanId`）。

## 加入牌池的规则

以下都已和用户商定，不要改：

- 同人角色全部算罗德岛干员。干员和设施与官方牌一起洗，再抽回原来的张数。
- 城市样式加入同级牌池，照常抽 4 张一级、2 张二级。
- 企业家直接加进可选名单，原有的都保留。
- 同人「城建开拓区」与官方版并存，名字标「（同人）」。「阿米娅·医疗」「阿米娅·术士」是普通罗德岛角色，和手牌里的阿米娅无关。
- 「灰礼帽」3 张只跟随开斯特公爵代理人，不进罗德岛牌堆。
- 选了需要扩展的卡，会自动打开对应扩展。
- 不公布哪些牌没被抽进本局。
- 效果没写好的卡标「未实装」，选了也不影响对局。

## 统一接口

引擎不认识任何具体的同人卡，只通过 [fan/index.ts](../packages/rules/src/fan/index.ts) 的函数找到插件；插件也不导入引擎，只用传进来的 `api`。

### 引擎调用插件

| 函数                                          | 谁在用                             | 作用                                     |
| --------------------------------------------- | ---------------------------------- | ---------------------------------------- |
| `FAN_PATTERNS`、`FAN_FACILITIES`、`FAN_ROLES` | `data.ts`                          | 把同人样式、设施、角色并入官方牌表       |
| `FAN_FACILITY_TEXT`、`fanFacilityNote(id)`    | `data.ts`                          | 设施的入场说明和补充说明                 |
| `FAN_ROLE_SKILLS`、`fanRoleLasting(id)`       | `role-skills.ts`、`role-status.ts` | 角色的技能名与持续状态说明               |
| `fanContent(chosen)`                          | `createGame`                       | 选中的卡各往牌池加什么                   |
| `fanSpecial(…)`                               | `engine.ts` 的 `special` 步骤      | 取得样式的特殊行动                       |
| `fanEntry(…)`                                 | `engine.ts` 的 `entrySteps`        | 取得设施的入场效果                       |
| `fanRoleSteps(…)`                             | `engine.ts` 的 `roleSteps`         | 取得角色的策略或计谋效果                 |
| `fanRoleCleanup(…)`                           | `engine.ts` 的 `cleanup`           | 将持续角色效果排入收尾顺序               |
| `fanRoleReactions(…)`                         | 引擎执行实际行动时                 | 让当前持续角色响应行动                   |
| `fanMainCityMove(…)`                          | 主要行动列表和地图落点             | 取得主要行动的移动费用和航道放置规则     |
| `fanCost(…)`                                  | `engine.ts` 的 `buildOptions`      | 修改建造费用，资源和金券两种付款都会经过 |
| `executeFan(…)`                               | `engine.ts` 的 `execute`           | 执行以 `fan:` 开头的步骤                 |
| `fanSpecialText(…)`                           | `special-label.ts`                 | 行动按钮和日志的说明                     |
| `fanDeclaredText(…)`                          | `SupplyWindow.tsx`                 | 供应窗口里，宣告次数旁的说明             |
| `fanReady(id)`                                | `fan-cards.ts`                     | 这张卡是否已实装                         |
| `isFanId(id)`                                 | 引擎、工具和测试                   | 是否为同人卡的规则编号                   |

### 插件调用引擎

效果函数收到一个 `ctx`（类型 `FanContext`）：

| 字段                | 内容                                            |
| ------------------- | ----------------------------------------------- |
| `state`             | 当前对局                                        |
| `id`、`player`      | 执行效果的玩家                                  |
| `data`              | 排入这个步骤时带的数据                          |
| `api`               | 引擎函数，见下表                                |
| `step(name, data?)` | 生成一个本卡自己的步骤                          |
| `markers`           | 仅样式的 `special` 有：玩家在这张样式上的标记数 |
| `cell`              | 仅设施的 `entry` 有：设施建在哪一格             |

常用的 `api` 函数如下，完整清单是 [oripathy-effects.ts](../packages/rules/src/oripathy-effects.ts) 里的 `OripathyRuntime`，官方感染者扩展用的是同一套。

| 函数                                                 | 作用                                                      |
| ---------------------------------------------------- | --------------------------------------------------------- |
| `task(kind, id, data?)`                              | 生成一个引擎步骤                                          |
| `gain(id, reward)`、`pay(id, cost)`                  | 生成获得、支付步骤。失去分数也用 `pay`，如 `{ score: 1 }` |
| `option(id, label, steps)`                           | 生成一个选项，选中后执行 `steps`                          |
| `decide(state, id, title, options, kind)`            | 请玩家选择。没有选项时直接跳过                            |
| `prepend(state, steps)`                              | 把步骤插到队列最前面                                      |
| `log(state, id, text)`                               | 写日志                                                    |
| `canPay(player, cost)`                               | 资源是否够付。不检查分数                                  |
| `random(state)`                                      | 随机数                                                    |
| `stock`、`emptySlots`、`occupied`、`freeCells`       | 查询剩余标记、可放位置、已有影响力、城市空格              |
| `entrySteps`、`roleSteps`、`enterpriseSteps`         | 取得某张设施、角色或企业特效的步骤                        |
| `enterpriseName`、`enterpriseImage`、`ownedSlotText` | 查询企业名称、企业卡图与场上格子归属说明                  |
| `roleCard(id)`                                       | 查询角色名称和牌图                                        |

资源字段：`rock` 源岩、`ore` 源石、`iron` 异铁、`prime` 至纯源石、`cash` 金券、`score` 分数。

### 常用的引擎步骤

`api.task` 的第一个参数是步骤名，以下都在 `engine.ts` 的 `execute` 里：

| 步骤                 | 作用                     | 常用数据                                                                                           |
| -------------------- | ------------------------ | -------------------------------------------------------------------------------------------------- |
| `harvest`            | 采集                     | `free: true` 不付路费                                                                              |
| `build`              | 建设，照常付费           | `source: "deck"` 从牌堆选；`colouredOnly: true` 只选非彩色设施；`free: true` 免费；`note` 标题附注 |
| `place`              | 放置影响力               | `count`、`targets`                                                                                 |
| `remove`             | 移除影响力               | `count`；`who`：`any`、`self`、`opponent`                                                          |
| `shift`              | 移动影响力               | `count`                                                                                            |
| `replace`            | 替换一个影响力           | 无                                                                                                 |
| `explore`            | 探索                     | 无                                                                                                 |
| `city`               | 移动城市                 | `free: true` 免费                                                                                  |
| `upgrade`            | 选一家企业提升           | `count`                                                                                            |
| `trigger`            | 触发一个已解锁的企业特效 | `company` 限定企业                                                                                 |
| `sell`               | 出售资源                 | `prices`                                                                                           |
| `conditional`        | 可选：付费后执行         | `cost`、`steps`                                                                                    |
| `schedule`           | 留到之后执行             | `at: "cleanup"`、`step`                                                                            |
| `extra-main`         | 多一次主要行动           | `special: true` 可用于特殊行动                                                                     |
| `shuffle-facilities` | 洗设施牌堆               | 无                                                                                                 |

使用前先看一眼该步骤的实现，以及官方卡怎么用它。已有的步骤能做到就不要新写。

## 写插件的规矩

1. 只从 `types.ts` 用 `import type` 引入类型。不导入 `engine.ts` 或 `data.ts`，否则会循环引用。
2. `special` 和 `entry` 只返回步骤，不直接改 `state`。步骤按顺序执行。
3. 一个步骤里最多调用一次 `decide`。要连续问几次，就排几个步骤。
4. 随机只用 `api.random`，不用 `Math.random` 或当前时间。对局回顾靠重放指令还原，结果必须每次相同。
5. 排队中的步骤会随存档保存，`step.data` 只放能转成 JSON 的内容。
6. 已经开过局的卡，不改规则编号和步骤名，否则旧存档会出错。改效果也会让旧对局的回顾对不上，先告诉用户。
7. 界面只显示服务端给的选项，不在前端判断规则。

## 加一张卡

城市样式和设施步骤相同，以样式为例：

1. 看牌面图，把效果和不清楚的地方列给用户，确认后再写。
2. 在 `fan/cards/` 新建文件，导出一个 `FanModule`。`id` 用目录编号，牌面的 `id` 以 `fan-` 开头。
3. 在 `fan/index.ts` 导入，并加进 `FAN_MODULES`。
4. 在 `tests/` 加规则测试，有新界面时再加浏览器测试。
5. 更新下面的进度表。

最短的完整例子，[small-platform.ts](../packages/rules/src/fan/cards/small-platform.ts)：

```ts
import type { FanModule } from "../types.ts";

export const smallPlatform: FanModule = {
  id: "pattern-325",
  patterns: [
    {
      card: {
        id: "fan-small-platform",
        name: "小型采集平台",
        score: 3,
        level: 1,
        expansion: true,
        image: "/assets/fan/325.webp",
        shape: [
          [0, 0, "yellow"],
          [1, 0, "wild"],
          [1, 1, "blue"],
        ],
        effect: "fan-small-platform",
        description:
          "彩虹格须为任意彩色设施。失去 1 分，进行一次免费采集（不付路费）。",
      },
      special: ({ id, api }) => [
        api.pay(id, { score: 1 }),
        api.task("harvest", id, { free: true }),
      ],
      specialText: () => "失去 1 分，免费采集一次",
    },
  ],
};
```

`shape` 每格是行、列、颜色。`blue|red` 表示两色都行，`wild` 表示只认彩色设施。

需要玩家中途选择时，参考 [large-platform.ts](../packages/rules/src/fan/cards/large-platform.ts) 的 `steps.payment`；效果随标记数变化时，参考 [city-expansion.ts](../packages/rules/src/fan/cards/city-expansion.ts)。

### 写一种设施

参考 [city-cannon.ts](../packages/rules/src/fan/cards/city-cannon.ts)（最短）和 [black-market.ts](../packages/rules/src/fan/cards/black-market.ts)（入场后要玩家选择）。同一种设施有几个颜色时，每个颜色一条，见 [office-tower.ts](../packages/rules/src/fan/cards/office-tower.ts)。

| 字段    | 内容                                                                                                        |
| ------- | ----------------------------------------------------------------------------------------------------------- |
| `card`  | 牌面数据。`cost` 是资源价，`cashCost` 是金券价，`points` 是分数，`copies` 是放进牌堆的张数，`unique` 是唯一 |
| `entry` | 入场效果，返回步骤。没有入场效果就不写                                                                      |
| `text`  | 入场效果的说明，以「入场：」开头                                                                            |
| `note`  | 不属于入场效果的说明，如费用减免                                                                            |
| `cost`  | 修改建造费用，见 [artificial-beach.ts](../packages/rules/src/fan/cards/artificial-beach.ts)                 |

### 角色剩余入口与企业家入口

角色的基础入口、持续收尾、事件、移动减费、建设减费和双用权已接通。代理人的选人、抉择、额外盖牌、行动和收尾已接通。完整的接口清单和逐张说明见 [fan-roles-entrepreneurs.md](fan-roles-entrepreneurs.md)：

| 类别   | 引擎里要接的位置                                                                                                                            |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 角色   | 已接 `ROLES`、`roleSteps`、收尾及事件；城市移动、建设和双用权分别接入对应的合法行动与结算步骤                                               |
| 企业家 | `oripathy-experts.ts` 里挑选、抉择、行动和收尾的步骤；`engine.ts` 的计分。官方名单 `ENTREPRENEURS` 不动，同人的另列一份。水月的计分仍待确认 |

用户已同意为代理人在 `oripathy-*.ts` 里加入通用入口。企业家由 `FanModule.expert` 提供，附属角色只进入角色查询表，由选中该企业家的玩家领取。

## 进度

| 类别     | 卡                                                                                           | 状态       |
| -------- | -------------------------------------------------------------------------------------------- | ---------- |
| 城市样式 | 小型采集平台、大型采集平台、城建开拓区（同人）                                               | 已完成     |
| 设施     | 高档写字楼、“非法”黑市、城防炮、附属指挥塔、人工海滩                                         | 已完成     |
| 角色     | 海蒂、霍尔海雅、菲亚梅塔、阿米娅·术士、伺夜、空弦、圣约送葬人、但书、温米、阿米娅·医疗、魔王 | 已实装     |
| 企业家   | 开斯特公爵代理人（8 面抉择、3 张灰礼帽）                                                     | 已实装     |
| 企业家   | 水月                                                                                         | 待用户确认 |

### 已确认的裁定

- 小型采集平台：彩虹格可用任意彩色设施，核心指挥塔也算。
- 大型采集平台：付 16 金券或失去 1 分；额外的主要行动可以是特殊行动；本轮不能用角色。
- 城建开拓区（同人）：失去 1 分，按标记数建 1 或 2 张，照常付费；付不起第二张时只建 1 张；最后洗牌。

- 高档写字楼：选一家企业提升 1 级。需要企业扩展。
- “非法”黑市：入场时用金券购买任意数量的资源，源岩 3、源石 3、异铁 4。
- 城防炮：移除 2 个影响力，不能放弃；场上不够时移除到没有为止。
- 附属指挥塔：没有效果，彩色，唯一。它不是核心指挥塔，不触发针对核心指挥塔的效果。
- 人工海滩：没有入场效果。城市里每有 1 种彩色设施，建造费用减 2 金券；按牌名计种类，核心指挥塔也算；两种付款方式都减，最低减到 0。

- 同人角色通用界面：在游戏内规则手册／功能查询中列出，标题统一标「（同人）」（与同人设施一致）。
- 海蒂：策略触发 1 家企业，收尾阶段必须选 1 家企业提升（不能放弃，仅在无可提升企业时自动跳过）；计谋选 3 家不同企业提升，不足 3 家可升时能升几家算几家（0 家时直接结算离场），用后放回游戏盒。
- 霍尔海雅：策略为条件式（可跳过），付 16 金券或 1 至纯源石后选 1 家企业触发两次，可触发同一已解锁特效两次或该企业两个不同等级特效；计谋执行 2 次，每遍均为条件式（可单独跳过），移除对手影响力或中立岩蹄安保标记时移动任意 1 名对手的影响力（不必是被移除者），若移除自己的影响力则该遍改为移动自己的影响力、选 1 家企业提升并获得 1 至纯源石。

- 菲亚梅塔：策略依次放置 1 个影响力、收回 1 张自己的角色弃牌并提升 1 家企业。正在使用的菲亚梅塔不在弃牌区，弃牌区空时继续提升。计谋从打出当回合的收尾阶段开始，每收尾阶段一次。在城市停靠或有己方影响力的资源点的相邻航道上，有合法目标时必须移除 1 个影响力。自己的、对手的和中立岩蹄安保标记都可选。

- 阿米娅·术士：可跳过打出计谋时的 10 金券付款，牌仍留场；当回合收尾就可付合计 3 个基础资源或 10 金券提升，也可跳过。
- 伺夜：放 0 个标记直接进弃牌区。打出当回合收尾起，每次有合法目标才可支付 1 异铁并用掉 1 个标记，然后移除 1 个影响力；最多三次，可随时停止，最后一个标记用完立即弃牌。图标是单独红色上箭头。
- 空弦：依次投骰和结算。免费建设和由效果带来的建设都计奖励；每实际提升一级、每实际触发一个企业特效各给 1 金券，其他玩家使你提升也计。
- 圣约送葬人：资源点给指示物标出的基础资源数量，略过至纯源石。由你造成的移除都可计，含自己的标记、城市移动和改公路；替换只计一次。收尾可延后，发动时先离场，花剩额度作废。
- 但书：自己共放两次，所有人放完后检查自己本次放置的位置，自己最多得 1 分、每名符合条件的对手最多得 5 金券。计谋当回合收尾可花钱存标记，只受可用标记数限制；在其他快速行动后可花 1 个标记提升并触发同一家企业，离场时归还余下标记。
- 温米：只给主要行动「移动城市」减 1 源石并在经过的一条航道放置 1 个影响力，有合法位置时必须放。退场门槛累加同一回合自己所有移动城市实际造成的移除，包含其他效果的移动和自己的影响力。
- 阿米娅·医疗：初始角色牌只算基础初始角色组。先锁定并弃置两张，再依次分别使用；锡人收回第二张后仍结算其效果，第二张留在手牌。两张都计作角色牌的使用。策略可收回刚弃置的那张。
- 魔王：减费最低为 0，减费后仍无法建设时不给移除选项。只有使用后未留场的角色牌可计标记，魔王自己的上场计谋不计；同一张双用只计一次。上限受玩家可用标记数限制。双用机会只在下一回合有效。

#### 开斯特公爵代理人

- 每次盖牌后秘密预言部署、调度、探索、城市移动或建设。其他玩家首次命中时公开，每次命中均可拿 1 情报。额外执行的普通主要行动也算，特殊行动和企业家专属行动不算。
- 每次获得情报都能在 0 到可用标记与奖励数量的较小值之间自选。仅在自己行动和收尾时兑换，支付费用时不插入兑换。第 1、3 张抉择各自的快速行动在两次行动机会间共用一次额度，收尾后重置。
- 灰礼帽不参与开局修剪和招募退役。自己可正常盖放并按资格双用。对手收到的是额外盖牌，收发双方知道是哪张，其他人只见牌背和数量。对手使用时只选一面，自身盖牌仍可用。对手结算后代理人跟随触发同一面，各选目标、各付费用。
- 翻开一张可获得 1 情报。对手未用时翻开后进对手弃牌区，另可获得 4 情报。对手不能收回灰礼帽。未退役的灰礼帽全部在弃牌区时立即一起回到代理人手中。
- 士兵任选已解锁特效，水手允许特殊行动。老总可叠加，允许同一对手收两张，每次都检查其弃牌区。邦德查看一名收牌对手的原盖牌，公示不消耗该牌。收尾可从任意位置移出一张灰礼帽，先策略后计谋，再获得至多 2 情报。博士对第 3 张抉择的快速行动和每次收尾兑换都减 1 情报。

水月的待确认裁定见 [fan-roles-entrepreneurs.md](fan-roles-entrepreneurs.md)。

## 图片

原图在仓库外的 `../二创资源/`，编号和来源见其中的 `索引.csv`。更换或新增图片后，在仓库根目录运行：

```sh
node tools/prepare-fan-cards.ts
```

它按 `fan-cards.ts` 的目录生成 `apps/web/public/assets/fan/*.webp`，需要本机装有 Edge。新拉下来的仓库没有这些图，要重新生成。

## 检查

完整的自查表和手机测试方法见 [fan-habits.md](fan-habits.md#交付前自查)。

```sh
pnpm check
npx vitest run
npx vite build --config apps/web/vite.config.ts
npx playwright test tests/browser/fan-cards.spec.ts tests/browser/fan-patterns.spec.ts tests/browser/fan-facilities.spec.ts tests/browser/fan-roles.spec.ts tests/browser/fan-entrepreneurs.spec.ts --project=edge-1366
```

- 浏览器测试用的是构建结果，改过代码要先构建。每次运行会清空 `test-results/`。
- 工作区文件是 CRLF 换行，用脚本改文件时要保留，否则整份文件都会显示为改动。
- 只格式化改过的文件：`npx prettier --write --end-of-line crlf <文件>`。不要运行 `pnpm format`，它会重写整个仓库。

| 测试                                      | 覆盖内容                                         |
| ----------------------------------------- | ------------------------------------------------ |
| `tests/fan-cards.test.ts`                 | 选卡目录、牌池张数、没选时与原来一致             |
| `tests/fan-patterns.test.ts`              | 三张样式的规则和人机整局                         |
| `tests/fan-facilities.test.ts`            | 五种设施的规则和人机整局                         |
| `tests/fan-roles.test.ts`                 | 同人角色的规则、人机整局、随机与回放             |
| `tests/fan-roles-remaining.test.ts`       | 持续收尾、事件、移动与建设减费、角色复制和双用权 |
| `tests/browser/fan-cards.spec.ts`         | 选卡窗口                                         |
| `tests/browser/fan-patterns.spec.ts`      | 三张样式在对局界面里的流程                       |
| `tests/browser/fan-facilities.spec.ts`    | 设施在对局界面里的流程                           |
| `tests/fan-entrepreneurs.test.ts`         | 预言、情报、抉择、附属牌归属、整局和回放         |
| `tests/browser/fan-entrepreneurs.spec.ts` | 六人名册、抉择、领取情报和额外灰礼帽的使用       |
| `tests/browser/fan-roles.spec.ts`         | 角色在桌面与手机界面里的流程                     |
