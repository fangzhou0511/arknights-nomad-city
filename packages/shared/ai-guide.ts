/**
 * Everything an AI has to know to write cards, without reading the project.
 * Lists come from the tables the rules themselves run on, so they cannot fall
 * behind; `tests/ai-desk.test.ts` sees to it that no field goes unmentioned.
 */
import {
  ENTERPRISE_TEXT,
  FACILITY_BY_ID,
  FACILITY_EFFECT_TEXT,
  PATTERN_BY_ID,
  RESOURCE_NAMES,
  ROLE_BY_ID,
} from "../rules/src/data.ts";
import {
  ENTREPRENEURS,
  ORIPATHY_ENTERPRISE_TEXT,
} from "../rules/src/oripathy-data.ts";
import { BLOCKS, type FieldDef } from "../rules/src/mods/blocks.ts";
import { MOMENTS, PHASE_LAPS, PHASE_TIMES } from "../rules/src/mods/compile.ts";
import { FUNCS, PROPS, VALUES } from "../rules/src/mods/library.ts";
import { originals } from "../rules/src/mods/originals.ts";
import {
  EXPERT_EVENTS,
  LIMITS,
  PACK_FORMAT,
  PIECE_EVENTS,
  ROLE_EVENTS,
} from "../rules/src/mods/pack.ts";
import { expertGiven, HAPPENED } from "../rules/src/mods/slots.ts";
import { RULE_NUMBERS, TIE_BREAKS, TIES } from "../rules/src/scenario.ts";
import { AI_EXAMPLES } from "./ai-example.ts";
import { FIGURES, VIEWS } from "./card-looks.ts";
import { BOXES, FONTS } from "./face-text.ts";
import { cardTemplates } from "./card-templates.ts";

export const GUIDE_PAGES = {
  start: "怎么做、文件、效果和式子的写法、常见错误",
  cards: "角色、设施、城市样式、合作企业、企业家的每个字段，和牌面",
  face: "牌面：图、颜色、背景、排版标记，怎么看画出来的样子，怎么只美化",
  blocks: "全部积木、式子里能用的数值和函数",
  scenario: "剧本：改全桌规则、事件、授勋、组队、自己的资源",
  official: "官方卡的编号、数值和效果，用来参考强弱和替换原卡",
} as const;
type Page = keyof typeof GUIDE_PAGES;

const table = (head: string[], rows: string[][]) =>
  [
    `| ${head.join(" | ")} |`,
    `|${head.map(() => "---").join("|")}|`,
    ...rows.map(
      (row) => `| ${row.map((v) => v.replace(/\|/g, "\\|")).join(" | ")} |`,
    ),
  ].join("\n");
/** JSON with short things on one line: half the length to read. */
function close(v: unknown, depth = 0): string {
  const flat = JSON.stringify(v);
  if (flat.length + depth <= 96 || !v || typeof v !== "object") return flat;
  const inner = " ".repeat(depth + 1);
  const list = Array.isArray(v);
  const lines = list
    ? v.map((x) => inner + close(x, depth + 1))
    : Object.entries(v)
        .filter(([, x]) => x !== undefined)
        .map(
          ([k, x]) => `${inner}${JSON.stringify(k)}: ${close(x, depth + 1)}`,
        );
  return `${list ? "[" : "{"}\n${lines.join(",\n")}\n${" ".repeat(depth)}${list ? "]" : "}"}`;
}
const code = (v: unknown) => "```json\n" + close(v) + "\n```";
const listed = (all: Record<string, string>) =>
  Object.entries(all)
    .map(([key, name]) => `\`${key}\` ${name}`)
    .join("、");
const events = (
  all: Record<string, string>,
  given = (key: string) => HAPPENED[key] ?? [],
) =>
  Object.entries(all)
    .map(
      ([key, name]) =>
        `\`${key}\` ${name}${
          given(key).length
            ? `（${given(key)
                .map((v) => `\`${v}\``)
                .join("、")}）`
            : ""
        }`,
    )
    .join("；");

/** How the AI hands the cards over: by itself, or through its player. */
const byItself = (here: string) => `## 你要做的事

你在帮玩家做《游城拓荒》的同人卡。玩家说想要什么，你写成一个 JSON，发到玩家电脑上正开着的游戏里。**不用看游戏的源码**，这份说明就够了。

1. 读完这一页，再读要用到的页：\`curl.exe -s "${here}/api/ai?page=cards" -o cards.md\`，其他页见下表。每页都不短，存成文件再读，免得被截断。
2. 牌面有歧义时先问玩家：数值、能用几次、谁来选、付不起怎么办、能不能放弃。**玩家拿一张官方卡来打比方时**（「效果和罗德岛办事处差不多」），先读那张卡的模板再改，见「照官方卡改」，这样最省事，也最不容易弄错意思。
3. 把卡写进一个 UTF-8 的 \`card.json\`，发送：

\`\`\`
curl.exe -s -X POST ${here}/api/ai/cards -H "Content-Type: application/json" --data-binary "@card.json" -o out.json
\`\`\`

（Mac、Linux 上是 \`curl\`。Windows 的 PowerShell 里要写 \`curl.exe\`，并且从文件发送，直接把中文写在命令里会变成问号。）

4. 返回里有 \`problems\` 就是没有保存，按 \`at\` 指的位置改好再发。没有就是保存了，\`effects\` 是游戏对这张卡的理解，**逐句和玩家要的效果对一遍**。
5. 试跑：\`POST /api/ai/try\`，内容 \`{"id":"c1234abcd","games":3}\`。游戏会让电脑玩家打完几局，告诉你卡用了几次、平均赚多少、对局记录里写了什么、有没有出错。看 \`example\` 里实际发生的事是不是牌面说的那样。
6. 看牌面：\`GET /api/ai/cards/<id>/faces\`，字放不下、段落乱就改 \`face\`，见 face 页。
7. 告诉玩家：打开游戏，进「模组工坊 → 创作台」，卡已经在里面，可以微调、试玩、放进工坊开房。

## 接口

${table(
  ["接口", "作用"],
  [
    ["`GET /api/ai?page=…`", "说明的各页"],
    [
      "`GET /api/ai/examples/<种类>`",
      `完整的例子：${Object.keys(AI_EXAMPLES).join("、")}`,
    ],
    [
      "`GET /api/ai/templates`",
      "官方卡的模板有哪些：编号、名字、种类、一句话的内容",
    ],
    [
      "`GET /api/ai/templates/<编号或名字>`",
      "一张官方卡，效果已经用积木拼好，和官方一样，可以直接改",
    ],
    ["`POST /api/ai/check`", "只检查，不保存"],
    ["`POST /api/ai/cards`", "送一张新卡（一个卡包），返回编号 `id` 和 `rev`"],
    ["`GET /api/ai/cards`", "现有的卡"],
    [
      "`GET /api/ai/cards/<id>`",
      "读一张卡的现在内容，玩家在创作台改过的也在里面",
    ],
    [
      "`PUT /api/ai/cards/<id>`",
      '改这张卡。内容是 `{"rev": 读到的数, "note": "改了什么", "pack": 整个卡包}`',
    ],
    [
      "`PUT /api/ai/cards/<id>/images/<图片名>`",
      "存一张图，内容就是图片文件本身，1 MB 以内",
    ],
    [
      "`GET /api/ai/cards/<id>/faces`",
      "看每一面牌面画出来的样子，和放不下的字，见 face 页",
    ],
    [
      "`POST /api/ai/try`",
      '试跑。内容是 `{"id": …}` 或 `{"pack": …}`，可加 `games`（1–12）、`seed`、`card`（只试其中一张的 id）。一局约 1 秒',
    ],
  ],
)}

**照官方卡改**：每张官方角色、设施、样式、合作企业，和五位企业家，都有用积木拼好的模板。

1. 按编号读：\`curl.exe -s "${here}/api/ai/templates/o-rhodes-red" -o t.json\`。编号在 \`GET /api/ai/templates\` 和 official 页里；地址里也可以直接写卡名，例如「罗德岛办事处」，对上几张时会列出来让你挑。
2. \`effects\` 是这张官方卡每一步做什么，先看它是不是玩家说的那张。
3. 在 \`pack\` 上改：换掉 \`id\`、\`name\`、\`note\`（卡和主体都有），只动玩家说的不一样的地方，牌面文字和积木一起改，其他原样留着。然后把整个 \`pack\` 发到 \`POST /api/ai/cards\`。
4. \`face.art\` 是官方插画。玩家要一张新的角色或设施时，删掉它，换成 \`figure\` 或玩家给的图；\`skills\`、\`sub\` 也要改。
5. 想把两张卡的效果合在一起，就读两张模板，把一张的积木搬过去；注意式子里用到的 \`zones\`、\`parts\`、\`formulas\` 要一起搬。
6. 只想改官方卡自己的数字，就保留官方编号写 \`"replaces": "编号"\`，它会顶替官方那张。

**改已有的卡**：先 GET，在读到的 \`pack\` 上改，只动玩家说的地方，再 PUT 回同一个 \`id\`，\`rev\` 用刚读到的。返回 409 说明玩家刚改过，重新 GET 再改，不要拿旧内容盖掉。\`images\` 里写着「已保存」的图片照原样留着就行。\`note\` 写一句改了什么，玩家会看到。

**不要**替玩家删卡，也不要改游戏文件夹里的任何文件。`;

const byHand = `## 你要做的事

你在帮玩家做《游城拓荒》的同人卡。玩家说想要什么，你写成**一个完整的 JSON**，玩家会把你的回答整段复制进游戏的创作台。

1. 牌面有歧义时先问玩家：数值、能用几次、谁来选、付不起怎么办、能不能放弃。
2. 只按这份说明里有的积木、字段和函数写，不要自己发明名字。
3. 回答里放一个 \`\`\`json 代码块，内容是整个卡包，从头写到尾，不要省略，不要写注释。
4. 代码块外面用几句话说明这张卡每一处效果做什么，方便玩家核对。
5. 玩家说「和某张官方卡差不多」时，请他在创作台的 AI 窗口里写出那张卡的名字再复制，积木拼好的那张卡会附在后面；直接在它上面改，换掉 \`id\`、\`name\`、\`note\`，只动玩家说的地方。
6. 玩家把检查出来的问题贴回来时，改好后**重发完整的 JSON**，不要只发改动的几行。`;

const shape = `## 文件

一个文件是一个卡包，里面有一张或几张卡：

\`\`\`json
{
 "format": "${PACK_FORMAT}",
 "name": "卡包名字",
 "author": "可不写",
 "note": "可不写",
 "images": {},
 "cards": [ { "id": "surveyor", "kind": "role", "name": "测绘员艾达", "roles": [ … ] } ]
}
\`\`\`

\`kind\` 决定这张卡是什么，主体写在对应的字段里：

${table(
  ["kind", "是什么", "主体"],
  [
    ["`role`", "角色，有策略和计谋两面", "`roles`，一般一张"],
    ["`facility`", "设施，建在城市里", "`facilities`，一种或同名的几种颜色"],
    ["`pattern`", "城市样式，用设施拼出图形来宣告", "`patterns`"],
    ["`company`", "合作企业，1–5 级", "`company`"],
    ["`entrepreneur`", "企业家，四张两难抉择", "`expert`"],
    ["`scenario`", "剧本，改全桌的玩法", "`scenario`"],
  ],
)}

每张卡还可以有：

${table(
  ["字段", "内容"],
  [
    ["`note`", "一句话介绍，200 字以内"],
    [
      "`replaces`",
      "顶替哪张官方卡，写官方编号（见 official 页）。不写就是新卡",
    ],
    ["`zones`", "自己的记录，见「记录」"],
    [
      "`components`",
      "以本卡 parts 的段落名为键，最多 32 项。每项写 summary、version，可用 args 声明输入，output 写 type 和 value。",
    ],
    [
      "`signals`",
      "声明本包事件。每项写全包唯一的 name，可加 args。private 为 true 时仅本卡可用。",
    ],
    [
      "`triggers`",
      "响应已声明的事件。event 是事件名，part 是本卡段落名，phase 选 before 或 after。可用 when、priority、limit 约束响应。",
    ],
    [
      "`overrides`",
      "调整公开规则。每项写 key、priority、mode、value。比如 key 为 control、mode 为 add、value 为 1 时，城市基础控制力增加 1。",
    ],
    [
      "`commands`",
      "自定义行动列表。写 id、label、timing（main、quick 或 free）、limit、per（turn、round 或 game）和本卡段落名 part。可用 cost、cooldown 限制使用。",
    ],
    [
      "`entities`",
      "地图实体模板。每项写 id、name、kind（unit、convoy、boss 或 building）、cap 和 hp。可用 onCreate、onMove、onHit、onDestroy、onRound 指定本卡段落。",
    ],
    ["`listen`", "同包的监听名数组，每个事件要有同名 parts 段落。"],
    [
      "`statuses`",
      '本卡状态列表，例如 [{"name":"护盾","duration":2,"cap":3,"mode":"both"}]。可选 gain、tick、lost 为本卡段落名。用 stacks(\'护盾\') 读取。',
    ],
    [
      "`reactions`",
      '结算前规则列表。例如 [{"name":"抵挡","event":"remove","op":"cancel","status":"护盾","consume":true,"priority":1,"resource":"cash","amount":0}]。不填 status 时对全桌生效。',
    ],
    [
      "`decks`",
      "牌堆列表。每堆含 id、name、scope（table/player）、see（all/self/hidden）、order（top/random/weighted）、cards。每张牌含 id、name、copies，可指定 draw、use、discard 段落。",
    ],
    [
      "`economy`",
      "goods 数组的元素需有 id、name、min、max、start。可加 growth、yield、rate、credit、interest。组合费用为 baskets 数组，每组含 name 和 choices 费用表数组。",
    ],
    [
      "`panel`",
      "对局面板含 name 和 items，类型 text、counter、meter、cards 或 action。行动按钮只能引用已有合法行动。",
    ],
    [
      "`parts`",
      '几处共用的一段效果，`{"收信": [积木…]}`，用 `{"do":"call","name":"收信"}` 执行',
    ],
    [
      "`formulas`",
      '起了名字的式子，`{"富裕": "p => p.cash >= 20"}`，用时写 `富裕(me)`。里面看不到 `set` 记下的数',
    ],
    ["`pieces`", "自己的特殊影响力，见 cards 页"],
  ],
)}

- **编号**（所有 \`id\`）：小写字母、数字和 \`-\`，字母开头，最多 32 个。整个卡包里不能重复；一张卡和它的主体可以用同一个编号。
- 名字最多 24 个字；策略、计谋、样式说明各 300 字；企业说明 600 字；选项文字 400 字。
- 卡包最多 ${LIMITS.cards} 张卡，${LIMITS.bytes / 1024 / 1024} MB；图片每张 1 MB。
- \`image\` 都写 \`""\`，游戏会照 \`face\` 把整张牌画出来，见 face 页。`;

const effects = `## 效果

一段效果是一组**积木**，从上到下执行。每块积木是一个对象，\`do\` 是积木的名字：

\`\`\`json
[
 { "do": "gain", "res": { "cash": 5 } },
 { "do": "place", "count": 1, "when": "me.stock > 0" },
 { "do": "choose", "title": "测绘员艾达 · 选一项", "options": [
   { "label": "支付 3 金券，移动 1 个影响力", "when": "me.cash >= 3 && canMove()", "then": [
     { "do": "pay", "res": { "cash": 3 } },
     { "do": "shift", "whose": "self" }
   ] },
   { "label": "不执行", "idle": true, "then": [] }
 ] }
]
\`\`\`

- 每块积木都能加 \`when\`：一个条件，不满足就跳过这一块，后面照做。
- 资源写成 \`{"cash": 3, "rock": 1}\`。能写的有 ${listed(RESOURCE_NAMES)}（\`score\` 就是分）。数量可以是式子：\`{"cash": "2 * round"}\`。
- **\`pay\`、\`payBasic\` 付不起时，这段效果到此为止**，后面的都不做。所以「可以支付」要用 \`choose\` 加 \`when\` 判断付得起，再加一个 \`"idle": true\` 的放弃选项；「必须支付」才直接写。
- 「如果支付了 3 金券，就得到 2 异铁」就是 \`pay\` 后面接 \`gain\`，不用再判断。
- \`choose\` 的选项：\`label\` 文字，\`when\` 什么时候能选，\`then\` 选了做什么。\`each\` 加 \`as\` 能把一组东西每个变成一个选项：\`{"each": "others", "as": "rival", "label": "{rival.name}", "then": [{"do":"pay","res":{"cash":2},"who":"rival"}]}\`。能选的只剩 \`idle\` 时不会弹出来。\`image\`、\`target\` 是选项的配图和地图上对应的位置，可不写。
- \`who\` 是谁来做，不写就是「我」（用这张牌的人）。可以是一名玩家，也可以是一组：\`"who": "others"\`。
- 放置、移动、提升这类积木自己会问玩家选哪里，也自己处理「没有能做的」，不用再包一层 \`choose\`。
- 一段效果最多 400 步，积木套积木最多 ${LIMITS.depth} 层。出错不会让游戏停下，只会跳过剩下的部分，试跑时在 \`troubles\` 里能看到。

最常用的积木（全部 ${Object.keys(BLOCKS).length} 块和每个字段见 blocks 页）：

${table(
  ["写法", "效果"],
  [
    ['`{"do":"gain","res":{"cash":3}}`', "获得 3 金券"],
    ['`{"do":"pay","res":{"rock":1}}`', "支付 1 源岩"],
    ['`{"do":"payBasic","count":2}`', "支付合计 2 个基础资源，玩家自己分配"],
    ['`{"do":"allocate","count":2}`', "获得合计 2 个基础资源，玩家自己选"],
    ['`{"do":"place","count":1}`', "放置 1 个影响力"],
    [
      '`{"do":"remove","whose":"opponent"}`',
      "移除 1 个对手的影响力；`any` 任何人，`self` 自己",
    ],
    ['`{"do":"shift","whose":"self"}`', "移动 1 个自己的影响力"],
    ['`{"do":"replace"}`', "把 1 个对手的影响力换成自己的"],
    ['`{"do":"upgrade"}`', "提升 1 家合作企业 1 级"],
    ['`{"do":"trigger"}`', "触发 1 个已解锁的企业特效"],
    ['`{"do":"build","cashDiscount":4}`', "建设 1 张设施，少付 4 金券"],
    ['`{"do":"city","free":true}`', "免费移动城市"],
    ['`{"do":"explore"}`、`{"do":"harvest"}`', "探索一次；采集一次"],
    ['`{"do":"extraMain"}`', "本轮多一次主要行动"],
    ['`{"do":"stay"}`', "角色牌留场（牌面写「持续」）。`marks` 是放几个标记"],
    ['`{"do":"retire"}`', "角色牌用后放回游戏盒（牌面写「一次性」）"],
    ['`{"do":"if","if":"条件","then":[…],"else":[…]}`', "如果……否则……"],
    [
      '`{"do":"each","in":"others","as":"p","body":[…]}`',
      "对每个对手做一遍，`p` 是轮到的那一个",
    ],
    ['`{"do":"later","body":[…]}`', "本回合收尾时再做"],
    ['`{"do":"set","name":"n","to":"式子"}`', "记下一个数，后面的式子里用 `n`"],
    [
      '`{"do":"dice","sides":6,"as":"die","log":"掷出 {die}"}`',
      "掷骰子，`log` 必须写",
    ],
  ],
)}

## 式子

条件和数量可以写式子，是一个**字符串**。它不是 JavaScript，只有这些：

- 数、\`'文字'\`（用单引号）、\`true\`、\`false\`、\`null\`、列表 \`[a, b]\`、记录 \`{cash: 3}\`
- \`+ - * / %\`、\`== != < <= > >=\`、\`&& || !\`、\`条件 ? 甲 : 乙\`、\`x in 一组\`
- 取属性 \`me.cash\`、\`others\`，函数 \`count(一组)\`、\`any(一组, p => p.cash >= 5)\`

不能用 \`===\`、\`&\`、\`Math.\`、\`.length\` 以外的 JavaScript 方法（没有 \`.filter()\`、\`.includes()\`），也没有赋值。数量会去掉小数。

- 玩家：\`me\`、\`others\`、\`players\`。属性：\`me.cash\`、\`me.basicTotal\`、\`me.stock\`（手里剩的影响力标记）、\`me.facilities\`、\`me.hand\`、\`me.city\`……
- 常用：\`round\` 第几回合；\`any(emptySlots())\` 有地方能放影响力；\`canMove()\` 有影响力能移动；\`any(canUpgrade())\` 有企业能提升；\`any(canTrigger())\` 有特效能触发；\`canBuild()\` 有设施能建；\`canPay({cash: 3})\` 付得起；\`influence('self')\` 自己在场上的影响力（一组，数个数要 \`count(influence('self'))\`）；\`level('heide')\` 和某企业的合作等级。
- 文字里用 \`{}\` 插入式子：\`"label": "获得 {2 * round} 金券"\`。

## 记录

要跨回合记住的东西（存了几封信、选了谁、这回合用过没有）写在 \`zones\`：

\`\`\`json
"zones": { "信件": { "label": "信件", "start": 0, "see": "all", "note": "最多 5 封" } }
\`\`\`

- 读：\`note('信件')\`，别人的 \`note('信件', p)\`。改：\`{"do":"note","name":"信件","to":"note('信件') + 1"}\`。每名玩家各有一份。
- \`label\` 写了才显示在牌旁边；\`start\` 开始时是什么，可以是数、文字、\`[]\`；\`see\` 是 \`all\` 大家看得到或 \`self\` 只有自己；\`round\` 为 \`true\` 时每回合结束清空；\`markers\`、\`facilities\` 表示里面放的是玩家标记、设施，仍算玩家所有。
- \`set\` 记的数只在这一段效果里有，效果做完就没了。

## 自定义变量

每张卡在自己的 \`zones\` 里声明变量，编号固定，显示名用 \`label\`。例如：

\`\`\`json
"zones": {
 "research":{"label":"科研进度","start":0,"variable":{"type":"int","min":0,"max":30,"scope":"player","life":"game"}},
 "used":{"label":"本阶段已发动","start":false,"see":"self","variable":{"type":"bool","scope":"player","life":"phase"}}
}
\`\`\`

- 用 \`note('research') >= 3\` 比较。写入用 \`{"do":"variable","name":"research","op":"add","to":1,"when":"note('research') < 30"}\`。操作有 \`set\`、\`add\`、\`sub\`、\`reset\`，恢复初值省略 \`to\`。开关用 \`true\` 和 \`false\`，不能增减。越界会中止该效果。
- \`scope\` 选 \`player\` 每人一份或 \`table\` 全桌公开共用。后者省略 \`who\`。\`life\` 选 \`game\` 整局、\`round\` 本回合或 \`phase\` 本阶段，进入和退出额外阶段也重置。私密变量只读写自己的，勿将其放进公开文字。
- \`variable.shared: true\` 只在同包已启用且显式声明该编号的卡之间共享，必须公开。复制完整定义，保持初值、类型、作用域、上下限、保留方式、倒计时和进度条一致。\`meter: true\` 需要上下限不同的整数。整局整数可以用 \`countdown: true\`，下限和初值均为 0，写入后每过一回合减一，到 0 停。
- \`{"do":"call","name":"奖励","argument":2}\` 在本卡段落里用 \`param\` 读取整数。跨卡时发送 \`{"do":"signal","name":"研究完成","argument":2}\`，接收卡声明 \`"listen":["研究完成"]\` 并在 \`parts\` 写同名段落。只通知同包已启用的监听者，以发起玩家身份执行。事件省略参数传 0，接收中不可再次派发。单卡试玩不能验证多卡联动。`;

const rules = `## 游戏里的词和数值

- 一局 8 回合，每回合每人 2 轮，每轮一次**主要行动**（部署影响力、探索、移动城市、建设、特殊行动），主要行动之外还能用**快速行动**，总次数没有限制，所以每个快速行动自己要写清楚能用几次；**不占行动**（\`free\`）和它一样，只是不算「执行了快速行动」。
- 每回合每人盖放一张角色牌，用它也是快速行动。起始玩家策略、计谋两面都能用，其他人只能选一面，所以两面都要有用。回合末是**收尾**：留场的牌、企业家的收尾效果在这时结算。
- 资源：源岩、源石、异铁是三种**基础资源**；至纯源石很贵重；金券是钱。终局按 9 源岩、8 源石、6 异铁、1 至纯源石各换 1 分，金券不换分。
- 价值大约是：源岩、源石 3 金券，异铁 4，至纯源石 15，1 分约 8–10 金券，放置 1 个影响力约 4–5 金券，移动 1 个约 3，提升 1 级企业约 6。
- 强度参考：角色的一面大约值 8–14 金券；设施造价多在 6–24 金券、−1 到 3 分；一级样式 3–4 分，二级 6 分；开局金券 10–18。官方卡的数值见 official 页。
- 场上有**资源点**和**航道**，都能放影响力；它们分在 A–F 几个**区块**，终局影响力最多的人得区块分。
- 城市是 3 列 4 行共 12 格，核心指挥塔在中间偏下。设施分红、黄、蓝、彩色（\`wild\`）。
- 企业家、授勋这些只在开了对应扩展的局里出现，选了卡以后会自动打开。`;

const mistakes = `## 常见错误

${table(
  ["写错的样子", "应该"],
  [
    [
      "牌面写了效果，积木没写；或两边数字不一样",
      "牌面文字（`strategyText`、`text`、`description`、抉择的 `a` `b`……）和积木要逐句对应。文字自己不会生效",
    ],
    ["「可以支付 3 金券」直接写 `pay`", "用 `choose`，带放弃选项"],
    [
      "「持续」的角色只写了 `lasting`",
      '计谋里要有 `{"do":"stay"}`，牌才会留下，`lasting` 才起作用',
    ],
    [
      "选项的 `when` 只看钱够不够",
      "也要看做得成：`any(emptySlots())`、`canMove()`、`any(canUpgrade())`",
    ],
    [
      "用 `influence('self') >= 3`",
      "它是一组，写 `count(influence('self')) >= 3`",
    ],
    ["`count(一组, 条件)`", "`count` 只数个数，先 `filter(一组, x => 条件)`"],
    [
      '`"when": true && …` 或条件里用双引号',
      '条件是一整个字符串，里面的文字用单引号：`"when": "side(3) == \'A\'"`',
    ],
    [
      "四张抉择的即时效果都写在一起不分面",
      "`on.dilemma` 每次抉择都会执行，用 `if` 分开：`round == 1 && side == 'A'`",
    ],
    [
      "抉择给的长期效果不判断",
      "写 `side(3) == 'A'`：第 3 回合的抉择选了 A 面才有",
    ],
    [
      "抉择给了行动，没写 `marked`",
      '那一面有用这个标记的行动（写了 `uses`，没写 `own`、`again`），抉择的 `marked` 里就要有它：`["A"]`；没有就不要写',
    ],
    [
      "同一面给两个行动，都写 `uses`",
      '它们共用一个标记，一回合只能用其中一个。要各用各的，第一个照旧，其余的加 `"own": true, "stamp": true`：各拿一个自己的标记，牌面各印一行「未使用 / 已使用」',
    ],
    [
      "每回合一次的留场效果没有限次",
      "收尾本来每回合一次；其他时机要用记录（`round: true`）自己记",
    ],
    ["编号写中文或大写", "`id` 用小写英文，名字写在 `name`"],
  ],
)}`;

const cardFields = `## 角色 \`roles[]\`

${table(
  ["字段", "内容"],
  [
    ["`id`、`name`、`image`", '编号、名字、`""`'],
    ["`strategyText`、`tacticText`", "策略和计谋的牌面文字，必填"],
    ["`strategy`、`tactic`", "两面的效果，必填。没有效果写 `[]`"],
    ["`skills`", '两面的技能名，`["勘测", "长期合同"]`'],
    ["`canStrategy`、`canTactic`", "条件，不满足就不能用这一面"],
    ["`lasting`", "计谋留场以后的事，见下。计谋里要有 `stay`"],
    [
      "`dice`",
      '这一面要掷骰时的提示，`{"text": "掷 1 次骰", "side": "tactic"}`',
    ],
    ["`details`", "一起展示的其他牌的编号，少用"],
    [
      "`extra`",
      "`true`：不进牌库，由效果发到手上（`gainRole`），每回合可以在角色牌之外多盖放一张，像流形。只用在一张卡带的其他角色牌上",
    ],
    ["`face`", "牌面怎么画"],
  ],
)}

\`lasting\`：

${table(
  ["字段", "内容"],
  [
    ["`status`", "留场时显示的一句话，可以带 `{}`"],
    [
      "`cap`",
      "最多放几个标记。配合 `stay` 的 `marks`、积木 `marks`、式子 `marks(self)`",
    ],
    ["`discardAtZero`", "标记用完就离场"],
    ["`cleanup`、`cleanupText`", "每次收尾做什么；那时显示的名字"],
    [
      "`on`",
      `别的事发生时做什么，\`{"built": [积木…]}\`。时机：${events(ROLE_EVENTS)}`,
    ],
    [
      "`paysBasics`",
      "付基础资源时可以用这张牌上的标记代替，写一次最多用几个，像异客",
    ],
    [
      "`dual`",
      "`true`：下一张角色牌的策略和计谋都执行，然后这张牌离场，像阿米娅",
    ],
    [
      "`cityMove`",
      '移动城市的修正，`{"oreDiscount": 1, "placeRoad": false}`：少付几源石、经过的航道放不放影响力。两项都要写',
    ],
  ],
)}

\`on\` 里括号中的名字能在式子里用，\`actor\` 是做这件事的人；除了 \`other-built\`，只在「我」做的时候触发。

## 设施 \`facilities[]\`

${table(
  ["字段", "内容"],
  [
    ["`id`、`name`、`image`", '编号、名字、`""`'],
    [
      "`color`",
      "`red`、`yellow`、`blue`、`wild`（彩色）。同名的几种颜色写成几项，编号各不相同",
    ],
    [
      "`cost`、`cashCost`",
      "用资源付的造价、用金券付的造价，建的人二选一，都要写",
    ],
    ["`points`", "建成得几分，−5 到 20"],
    ["`copies`", "牌堆里放几张，1–8"],
    ["`text`、`note`", "牌面文字；补充说明"],
    ["`entry`", "入场效果。式子里 `cell` 是建在的城市格"],
    ["`used`", "用这张设施宣告样式以后做什么，积木。`cell` 是它所在的城市格"],
    ["`unique`", "每座城市只能有一张"],
    ["`special`", "不进牌堆，只由别的效果给出（`copies` 可以是 0）"],
    [
      "`price`",
      '造价按局面变，`{"cash": "cash - blue"}`。式子里 `rock`、`cash` 等是原价，`built` 是已建几个，`red` `yellow` `blue` `wild` 是各色几个，`wildKinds` 是几种彩色',
    ],
    ["`face`", "牌面怎么画"],
  ],
)}

## 城市样式 \`patterns[]\`

${table(
  ["字段", "内容"],
  [
    ["`id`、`name`、`image`", '编号、名字、`""`'],
    ["`level`、`score`", "1 或 2 级；宣告得几分"],
    [
      "`shape`",
      "图形，每格 `[行, 列, 颜色]`，行列从 0 开始，4×4 以内，1–9 格。一格两种颜色都行时，两个颜色中间用竖线隔开，见例子。宣告时可以旋转",
    ],
    ["`description`", "牌面文字，必填"],
    [
      "`cost`、`special`、`specialText`",
      "宣告后能用的特殊行动：先付 `cost`，再做 `special`；`specialText` 是行动的名字。式子里 `markers` 是自己在这张样式上的标记数。**花费写在 `cost`，不要在 `special` 里再 `pay` 一遍**",
    ],
    ["`declared`", "宣告时马上做什么，积木"],
    ["`declaredText`", "宣告过以后显示的一句话"],
    ["`keepsRoles`", "`true`：二级样式发动特殊行动以后，本轮仍能用角色牌"],
    ["`afterCityMove`", "自己移动城市以后做什么"],
    ["`face`", "牌面怎么画"],
  ],
)}

## 合作企业 \`company\`

${table(
  ["字段", "内容"],
  [
    ["`id`、`name`、`image`", '编号、名字、`""`'],
    [
      "`text`",
      "牌面文字，每级一行：`1 级：获得 4 金券。` `3 级升级奖励：获得 1 分。`",
    ],
    [
      "`effects`",
      '特效，`{"1": [积木…], "2": […]}`。到了那一级以后，每次触发企业时能选',
    ],
    [
      "`rewards`",
      "升级奖励，写法一样，第一次升到那一级时得一次。同一级一般只写特效或奖励其中一样",
    ],
    ["`limit`", "现在最高能到几级，式子"],
    [
      "`decks`",
      '专属干员，`{"4": {"label": "干员特派", "roles": ["编号"]}}`，升到那一级抽。角色写在同一张卡的 `roles` 里',
    ],
    ["`face`", "牌面怎么画"],
  ],
)}

\`effects\`、\`rewards\` 的式子里能用 \`company\`（这家企业）和 \`level\`。

## 企业家 \`expert\`

第 1、3、5、7 回合各做一次抉择，从 A、B 两面选一面，之后这一面一直有效。剧本可以把它们挪到别的回合，\`side(3)\` 这样的写法仍按牌面的 1、3、5、7 认。

${table(
  ["字段", "内容"],
  [
    ["`id`、`name`、`image`", '编号、名字、`""`'],
    [
      "`dilemmas`",
      '**正好 4 项**，依次是第 1、3、5、7 回合。每项：`image`（`""`）、`a`、`b` 两面的文字、`marked` 哪几面带行动标记、`back` 是 B 面自己的图（一般不写）、`face`',
    ],
    ["`actions`", "专属行动，见下"],
    [
      "`on`",
      `各时机做什么，\`{"dilemma": [积木…]}\`。时机：${events(EXPERT_EVENTS, expertGiven)}。名字按「谁＋做了什么」来：对手做的 \`rival…\`，任何人（含自己）做的 \`any…\`，自己做的多数没有前缀；\`upgraded\`、\`triggered\`、\`declared\` 例外，任何人做了都算，只算自己用 \`own…\`。\`stacked\` 是不是叠建；得到（\`gained\`、\`…Gained\`）和付出（\`paid\`、\`…Paid\`）的时机里 \`reward.score\`、\`reward.cash\` 等是这次得到或付出的数量；\`…Acted\` 的 \`action\` 是 \`deploy\` 部署、\`shift\` 调度、\`explore\` 探索、\`city\` 移动城市、\`build\` 建设、\`special\` 样式的特殊行动、\`expert\` 企业家的特殊行动。它们自己引起的事不会再触发`,
    ],
    [
      "一个永续技能",
      `写成一句话：谁、做了什么 → 时机；对什么、还要满足什么 → \`if\`；就怎样 → \`then\`。属于某一面：\`{"rivalBuilt": [{"do": "if", "if": "side(5) == 'A' && (facility.color == 'red')", "then": [积木…]}]}\`；一直都有：\`"if": "true && (facility.color == 'red')"\`，没有条件就写 \`"true"\`。一个技能一块 \`if\`，在创作台里就是单独一页。「每累计 2 次才做」加 \`"every": 2\`：满足到第 2 次才做 \`then\`，然后从头数，整局接着数；牌面写「每累计放置 2 个影响力后：…」或「每累计 2 次建设设施后：…」。常用的对象：\`facility.color == 'red'\`、\`reward.score >= 1\`、\`slot.site.isRoad\`、\`slot.site.region == 'A'\`、\`owner == me\`、\`company == '编号'\`、\`mode == 'tactic'\`、\`action == 'explore'\``,
    ],
    [
      "`scores`",
      '终局计分，一组 `{"name": "信件", "points": "式子", "when": "side(7) == \'A\'", "others": false}`。`others` 为 `true` 时给对手算，`actor` 是那名玩家',
    ],
    ["`avatar`、`bust`", "头像、半身像的图片名，可不写"],
    ["`face`", "企业家牌怎么画"],
  ],
)}

\`actions\` 每项：

${table(
  ["字段", "内容"],
  [
    ["`id`、`label`", "编号；按钮上的字，可以带 `{}`"],
    [
      "`timing`",
      "`main` 特殊行动（占一次主要行动）、`quick` 快速行动、`free` 不占行动",
    ],
    [
      "`turns`",
      '满足条件时换一种，`[{"when": "条件", "timing": "free"}]`，取第一个满足的',
    ],
    ["`when`", "什么时候能用。资源够不够也写在这里"],
    [
      "`uses`、`side`",
      "来自第几回合（1、3、5、7）的抉择、哪一面。选了那一面才有，每回合一次；选这一面时拿 1 个自己的影响力当标识，用过移到「已使用」",
    ],
    [
      "`own`",
      "不用这一面的标识，自己算每回合一次；不属于哪一面的行动不写它就不限次数",
    ],
    [
      "`stamp`",
      '和 `own`、`uses` 一起写：这个行动有自己的标识（再占 1 个影响力），单独算已使用、未使用。同一面第二个要印标识的行动写 `"own": true, "stamp": true`',
    ],
    [
      "`who`",
      "谁能按：不写是自己，`opponent` 只有对手，`any` 任何人（含自己）。别人在自己的回合里按，每人每回合一次（写了 `again` 就不限）；`do` 里「我」还是企业家的主人，按的人是 `actor`",
    ],
    ["`again`", "不占标识，不限次数"],
    ["`once`", "整局一次"],
    ["`do`", "效果"],
  ],
)}

会改到别的规则的字段，牌面真的写了才用：

${table(
  ["字段", "内容"],
  [
    [
      "`guest`",
      '给对手开放一个行动，`{"label", "when", "do"}`，`actor` 是使用的对手',
    ],
    ["`onMain`", '有人做主要行动前，`{"when", "do"}`，能用 `actor`、`action`'],
    [
      "`convert`",
      '发动样式的特殊行动时可以改做这个，`{"label", "when", "required", "forced", "badge", "do"}`；`required` 要几个标记，`forced` 必须改，`badge` 角标',
    ],
    [
      "`scoreChange`",
      '得分失分换成别的，`{"when", "do", "text"}`，`n` 是分数变化，`free` 是标记的空位',
    ],
    ["`sharedLevel`", "企业合作等级按多少算，能用 `actor`、`company`"],
    [
      "`banTactic`、`keepOnce`",
      "哪些角色（`role`）的计谋不能用；一次性角色什么时候可以留下",
    ],
    ["`blocksCity`", "对手的城市不能停在哪里，`place` 是那个资源点"],
    ["`cityInfluence`", "自己的城市在所在区块多算几个影响力"],
    ["`winsTies`", "区块平手时归自己，那个区块少 2 分"],
    ["`tracksHarvest`", "记下采集到的资源"],
    [
      "`counter`",
      '企业家牌上放标记，`{"label": "指令", "note": "说明", "start": 2, "keepsRemoved": true}`；`start` 开局几个，`keepsRemoved` 自己的影响力被移除或替换时可以存上来；用积木 `expertMarks` 增减，式子 `me.expertMarks`',
    ],
    [
      "`plans`",
      '开局的图纸（只有自己能建的设施），`[{"card": "设施编号", "copies": 2}]`，本卡 `facilities` 里的或官方的。不进牌堆的设施写 `"copies": 0, "special": true`，用图纸或积木 `build` 的 `only` 来建',
    ],
    [
      "`stack`",
      '能叠建在自己的设施上，`{"points": "more", "influence": false, "when": "条件"}`；`points`：`more` 分数要更高、`same` 一样或更高、`any` 不限；`influence` 另外移除自己一个影响力；`above`、`below` 是上下两张',
    ],
    [
      "`swaps`",
      '建设的费用可以换一种付法，一组 `{"who": "opponent", "pay": {"cash": 1}, "for": {"basic": 1}, "most": 1, "when": "side(5) == \'A\'", "toOwner": false, "do": [积木…]}`。`who` 是谁能这样付：`opponent` 对手（不写就是它）、`self` 自己、`any` 所有人；`pay` 付什么，写 `{}` 就是白白少付 `for` 那么多；`for` 代替造价里的什么，`basic` 是任意基础资源；`most` 一次建设最多换几次，1–20；`when` 能用 `actor`（建设的玩家）、`facility`；`toOwner` 付出的归自己，不写就是付给银行；`do` 有人这样付了以后我做什么，能用 `actor`、`count`（换了几次）、`facility`；`after` 设施建好以后做什么，不管怎么付的，能用 `actor`、`facility`、`cell`；`also` 同一个技能里再加几种付法，一组 `{"pay", "for", "most", "toOwner", "do"}`：减免都算上，代替的可以一起用；`name` 给自己看的名字',
    ],
    [
      "`subsidy`",
      "旧写法：对手建设时可以付 1 金券代替 1 个基础资源，付给银行。新卡用 `swaps`",
    ],
    [
      "`attached`、`handLabel`、`attachedReturn`、`back`",
      '专属角色牌：编号列表（写在本卡 `roles` 里）、怎么称呼、都弃了就收回时的记录（`{count}` 是张数）、牌背的字 `{"label": "…"}`',
    ],
    [
      "`extraSite`",
      '多一个放影响力的地方，`{"when", "zone", "name", "label", "hint"}`，`zone` 是 `start` 为 `[]` 的记录',
    ],
    [
      "`patternNote`",
      '在样式牌上加说明，`{"when", "label", "source", "lines"}`，`pattern` 是那张样式',
    ],
  ],
)}

## 特殊影响力 \`pieces\`

任何一种卡都能带自己的棋子，最多 ${LIMITS.pieces} 种：\`"pieces": {"gang": {"label": "帮派", "sign": "帮", "color": "#9663b8", "cap": 4, "offered": "true"}}\`。用积木 \`placePiece\`、\`removePiece\`、\`movePiece\`，式子 \`pieces('gang', 'self')\`、\`piecesLeft('gang')\`。

${table(
  ["字段", "内容"],
  [
    ["`label`、`sign`、`color`、`note`", "名字、棋子上的一个字、颜色、说明"],
    ["`cap`", "每名玩家最多几个在场上，1–12"],
    ["`marker`", "放它要用掉一个玩家标记"],
    ["`neutral`", "不属于任何人，只占格子"],
    ["`weight`", "算几个影响力，不写是 1"],
    ["`offered`、`only`", "平时放影响力时可以换成它；只能放它"],
    ["`free`、`safe`、`fixed`", "采集免路费；对手动不了它；不能被移动"],
    ["`regionBonus`、`regionPoints`", "区块里多算几个影响力；拿下区块多几分"],
    [
      "`on`",
      `${listed(PIECE_EVENTS)}做什么。能用 \`slot\`、\`place\`、\`actor\`，移动时还有 \`from\``,
    ],
  ],
)}

## 牌面 \`face\`

不写也行，游戏会挑一个剪影和默认颜色，照官方牌的样子排好。要换图、颜色、背景和排版，见 face 页。

## 例子

一张完整的角色牌，留场、收尾、可选支付都有：

${code(AI_EXAMPLES.role)}

一位企业家，记录、共用的一段、分面的即时和长期效果、各种行动都有：

${code(AI_EXAMPLES.entrepreneur)}`;
const face = `## 牌面

牌面是照 \`face\` 和规则文字画出来的，改 \`face\` 只改样子，**不会改变效果**。玩家可以在创作台里接着换图、换色、拖动位置。

${table(
  ["字段", "内容"],
  [
    [
      "`figure`",
      `没有插画时的图。人物：${FIGURES.map(([id, name]) => `\`figure-${id}\` ${name}`).join("、")}。场景（设施用）：${VIEWS.map(([id, name]) => `\`view-${id}\` ${name}`).join("、")}`,
    ],
    ["`tint`、`ink`", "主色、剪影的颜色，`#rrggbb` 小写"],
    ["`art`", "用 `images` 里的一张图当插画，写图片名"],
    [
      "`fit`",
      "插画的位置：`x`、`y` 移动了画框的几分之几，`zoom` 大小 0.3–4，`flip` 左右翻转",
    ],
    [
      "`sub`、`story`",
      "名字旁的小字，企业家牌上是名字下面那一句（60 字）；没有效果的描述（200 字）",
    ],
    [
      "`scene`",
      "企业家和抉择牌的背景：`dossier` 灰色文件桌面（默认，和官方一样）、`desk` 棕色桌面、上面的场景 `view-…`，或 `images` 里的一张图。写在 `expert.face` 里管整套，写在一项抉择的 `face` 里只管那一项",
    ],
    [
      "`place`",
      '抉择牌上头像、故事框、白纸的位置，A、B 面分开写：`{"A": {"head": [左, 上, 大小], "story": [左, 上, 宽], "paper": 白纸从哪开始}}`。牌面宽 1200、高 1700，标题条占上面 210。默认头像 `[135, 246, 218]`、故事框宽 730、白纸 1010。文字多时白纸会自己往上长',
    ],
    ["`order`", "技能在创作台里的先后，创作台自己写，照原样留着"],
    ["`badge`、`mark`", "角标 3 字；背景大字 16 字"],
    ["`align`、`plain`", "`left` 或 `center`；文字不换成图标"],
    [
      "`print`",
      "牌面上换一种写法，不改效果：`strategy`、`tactic`、`text`、`1`–`5`、`a`、`b`；抉择还有 `titleA`、`titleB`、`storyA`、`storyB`；事件选项 `o0`–`o5`",
    ],
  ],
)}

规则文字按官方的说法写，会自动换成图标：「获得 3 金券」「支付 1 源石」「放置 1 个影响力」「移动 1 个自己的影响力」「提升 1 家企业」「持续。……」「一次性。……」。要加粗写 \`**航道**\`。

## 抉择牌的文字

\`dilemmas\` 里的 \`a\`、\`b\`：**一个技能一段，每段以标签开头**，会印成彩色标签，两段之间自动加分割线：

${code({
  a: "立即：放置 1 个影响力，获得 10 金券。\n剩余游戏：对手建设时：可以支付 1 金券，代替 1 个基础资源。\n快速行动：支付 2 金券，移动 1 个影响力。",
  marked: ["A"],
  face: {
    print: { titleA: "技术研发", storyA: "一两句背景。\n**主角做了什么。**" },
  },
})}

- 标签：\`立即：\`、\`剩余游戏：\`、\`快速行动：\`、\`特殊行动：\`、\`不占行动：\`、\`分数结算时：\`。段落的顺序和数量要和这一面的技能对得上。
- 用标记的行动，把那一面写进 \`marked\`，牌面下方就会印「未使用 / 已使用」；写了 \`stamp\` 的行动各再印一行。
- \`titleA\`、\`titleB\` 是抉择的名字，6 个字以内最好看；\`storyA\`、\`storyB\` 印在头像旁边的框里，60 字以内，官方的写法是先交代背景，最后一句加粗。
- 每一面的规则文字最好不超过 110 字。

## 自己排版

\`print\` 里的文字会**代替**规则文字印在牌面上，图标也不再自动换，要自己写成 \`[名字]\`。先用默认的样子，玩家要特别的效果时才这样写；写了以后改效果时要记得一起改。

${table(
  ["写法", "作用"],
  [
    ["`**粗体**`、`<i>斜体</i>`、`<u>下划线</u>`", "可以叠着用"],
    ["`<size 130>大字</size>`", "字号，按百分比，50–250"],
    ["`<color #9d2c27>红字</color>`、`<mark #f6dd8e>底色</mark>`", "颜色"],
    [
      `${Object.entries(FONTS)
        .map(([id, name]) => `\`<font ${id}>${name}</font>\``)
        .join("、")}`,
      "字体",
    ],
    ["`<left>`、`<center>`、`<right>`", "写在一行的开头，这一行靠哪边"],
    [
      Object.entries(BOXES)
        .map(([id, name]) => `\`<box ${id}>\` ${name}`)
        .join("、"),
      "写在一行的开头，给这一行加框；相连的几行写同一种，就在一个框里",
    ],
    ["`<gap 130>`", "写在最开头，所有行的行距，60–200"],
    ["`\\n`", "换行；连着两个是空一行"],
    [
      "`[立即]`、`[剩余游戏]`、`[快速行动]`、`[特殊行动]`、`[分数结算时]`",
      "彩色标签，写在一段开头",
    ],
    ["`[分隔线]`", "单独一行，印一条分割线"],
    [
      "`[金券]`、`[源岩]`、`[源石]`、`[异铁]`、`[至纯源石]`、`[3分]`",
      "资源和分数",
    ],
    [
      "`[放置]`、`[移除]`、`[移动]`、`[替换]`、`[建设]`、`[城市移动]`、`[提升]`、`[触发]`、`[干员特派]`、`[箭头]`、`[持续]`、`[一次性]`",
      "动作和标志。两次就写两个，例如 `[放置][放置]`",
    ],
  ],
)}

每个 \`<…>\` 都要在同一段里写上 \`</…>\`，行首的三种和 \`<gap>\` 不用。例子：

${code({
  print: {
    a: "[立即][放置]，获得 10 [金券]\n[分隔线]\n[快速行动]支付 2 [金券][箭头][移动]\n<center><box line><size 90>每回合一次，**航道**也可以</size>",
  },
})}

## 只美化牌面

玩家只要「排好看一点」时：

1. 只改 \`face\`（和 \`a\`、\`b\` 里的分段、标签），**积木、数值和 \`marked\` 一个都不动**。
2. 一套牌用同一个 \`tint\`；颜色选深一点的，标题是白字。官方五位用的是 #55702c、#73211e、#253f88、#ad7c2d、#b7b3ad。
3. 红字、底色、方框一面最多用一处，留给最要紧的那句话，其他靠粗体和图标。
4. 每一面都补上名字和故事，长短差不多。
5. \`place\` 一般不写。要写就整套写成一样的，头像和故事框不要叠在标题条和白纸上。
`;
/** How an AI that reaches the game looks at what it has made. */
const seeing = (here: string) => `
## 看画出来的样子

牌面由玩家电脑上开着的创作台来画。\`GET ${here}/api/ai/cards/<id>/faces\` 列出每一面：\`notes\` 是放不下、字太小、漏写技能这类问题，\`picture\` 是图片地址。存下来打开看：

\`\`\`
curl.exe -s "${here}/api/ai/cards/<id>/faces" -o faces.json
curl.exe -s "${here}/api/ai/cards/<id>/faces/<key>.jpg" -o face.jpg
\`\`\`

看一面、改一轮、再看，直到 \`notes\` 都空了。返回 503 是创作台没有开着，请玩家打开「模组工坊 → 创作台」；你看不了图片时，照 \`notes\` 改就行。`;
const moreExamples = `
设施、样式、企业各一张：

${code([AI_EXAMPLES.facility, AI_EXAMPLES.pattern, AI_EXAMPLES.company])}`;

const TYPES: Record<FieldDef["type"], string> = {
  num: "数或式子",
  cond: "条件",
  list: "一组，式子",
  id: "一个东西，式子",
  who: "玩家，式子",
  text: "文字，可带 {式子}",
  res: "资源",
  value: "式子",
  blocks: "一组积木",
  choices: "选项",
  answers: "选项，只有 label、when、each、as、value",
  sound: "音效名",
  good: "剧本资源的编号",
  coin: "资源，或剧本资源的编号",
  piece: "特殊影响力的编号",
  enum: "",
  flag: "true / false",
  name: "名字，不是式子",
  card: "牌的编号",
};
function blockPage() {
  const groups = new Map<string, string[][]>();
  for (const [name, def] of Object.entries(BLOCKS)) {
    const rows = groups.get(def.group) ?? [];
    groups.set(def.group, rows);
    rows.push([
      `\`${name}\``,
      def.label,
      Object.entries(def.fields)
        .map(([key, f]) => {
          const type = f.options
            ? f.options.map(([id, text]) => `\`${id}\` ${text}`).join("／")
            : TYPES[f.type];
          return `**\`${key}\`**${f.optional ? "" : "（必填）"} ${f.label}：${type}${f.hint ? `，${f.hint.replace(/^可写/, "可写 ")}` : ""}`;
        })
        .join("<br>") || "没有",
    ]);
  }
  const props = new Map<string, string[]>();
  for (const [name, { of, label }] of Object.entries(PROPS))
    props.set(of, [...(props.get(of) ?? []), `\`${name}\` ${label}`]);
  return `# 积木和式子

每块积木都能另外加 \`when\`（条件，不满足就跳过这一块）。没写「必填」的都可以不写。写「式子」的地方可以用前面记下的名字，例如 \`each\` 的 \`as\`。

${[...groups]
  .map(
    ([group, rows]) =>
      `## ${group}\n\n${table(["积木", "作用", "字段"], rows)}`,
  )
  .join("\n\n")}

- \`shift\`、\`remove\`、\`place\` 让玩家自己挑；\`shiftAt\`、\`removeAt\`、\`placeAt\` 用在前面已经选好了格子的时候。格子来自 \`influence(…)\`、\`emptySlots(…)\`，写在 \`choose\` 的 \`each\` 里。
- \`choose\` 选完，后面的积木看不到选了什么；要用的话在 \`then\` 里 \`set\` 或 \`note\`。选项还能用 \`options\` 套一层，对 \`each\` 的每一项再列选项。
- \`choose\` 里的 \`exchange\` 是官方黑市那种成批兑换，新卡用 \`repeat\` 或几个选项代替。
- \`together\` 的回答存在 \`as\` 里，用 \`chose(answers, '同意')\` 取选了某项的玩家。
- \`auction\` 拍下的人在 \`winner\`，价钱在 \`price\`。
- 角色牌的编号、企业的编号写成带单引号的文字：\`"company": "'heide'"\`。本卡自己的牌用 \`card('编号')\`；同一个卡包里自己做的企业，哪张卡都能用 \`card('企业编号')\`，例如 \`"when": "level(card('my-company')) >= 3"\`、\`"company": "card('my-company')"\`。这局没有那家企业时，等级是 0。

## 现成的数值

${Object.entries(VALUES)
  .map(([name, { label }]) => `- \`${name}\` ${label}`)
  .join("\n")}

## 属性

${[...props].map(([of, all]) => `**${of}**：${all.join("；")}`).join("\n\n")}

一组东西都能用 \`.count\` 取个数，例如 \`me.facilities.count\`。

## 函数

「玩家」不写就是我；「位置」不写就是全部。

${table(
  ["写法", "作用"],
  Object.values(FUNCS).map(({ use, label }) => [`\`${use}\``, label]),
)}

- 颜色是 \`'red'\`、\`'yellow'\`、\`'blue'\`、\`'wild'\`；资源是 \`'rock'\` 等。\`emptySlots()\` 的「位置」是一组，例如 \`emptySlots(me, roads)\`、\`emptySlots(me, [place])\`。
- 「每个区块里影响力有 3 个以上的有几个」：\`count(filter(regions, r => count(influence('self', r.regionSites)) >= 3))\`
- 「选一个对手的影响力」：\`choose\` 的选项写 \`{"each": "influence('opponent')", "as": "s", "label": "{s.ownedText}", "target": "s", "then": [...]}\`，\`then\` 里 \`s.owner\` 是那名玩家，\`s.site\` 是位置。
- 「金券最多的对手」：\`first(filter(others, p => all(others, q => q.cash <= p.cash)))\`
- 「城市里有几种颜色」：\`count(unique(map(me.facilities, f => f.color)))\``;
}

const range = (v: { low: number; high: number }) => `${v.low}–${v.high}`;
const scenarioPage = () => `# 剧本 \`scenario\`

一局最多一个剧本。剧本单独占一张卡（\`"kind": "scenario"\`），要配的角色、设施等写成同一个卡包里的其他卡。各项都可以不写，不写就照官方。

${table(
  ["字段", "内容"],
  [
    ["`rules`", "改数值，见下"],
    [
      "`quests`",
      "最多 24 项任务，含 id、name、text、scope（player 或 table）、when。可选 from、until、failWhen、after、via（done 或 failed）、group。reward、penalty 为本卡段落名。全桌可加 ending、defeat。",
    ],
    [
      "`phases`",
      `自己起名的新阶段，最多 ${LIMITS.phases} 个：\`name\`（10 字）、\`note\` 副标题（20 字，跟在名字后面，直说这个阶段做什么）、\`text\`、\`at\` 放在哪里（${listed(PHASE_TIMES)}）、\`when\` 这回合有没有、\`do\` 效果。\`how\` 选 \`turns\` 轮流、\`once\` 只做一次或 \`together\` 同时选择。\`enter\` 和 \`exit\` 填进入和退出阶段时执行的本卡段落名。轮流时 \`laps\` 限制轮数（1–${PHASE_LAPS}），\`lap\` 表示当前轮次，\`pass\` 允许停手，\`join\` 限定参与者，\`until\` 在轮次交界处判断是否结束。\`choices\` 可列出 label、part 和可选的 when。\`commands\` 为 true 时可选择符合条件的快速或自由行动。`,
    ],
    [
      "`harvest`",
      '每回合采集几次，`{"times": 式子, "text"}`，采集前给每名玩家各算一遍，0 是不采，最多 3。每回合都一样就用 `rules.harvests`',
    ],
    [
      "`moments`",
      `全局效果，最多 20 项：\`name\`、\`text\` 给玩家看的说明、\`at\` 时机、\`when\` 条件、\`do\` 效果。时机：${listed(MOMENTS)}。从起始玩家开始每人各做一次；\`once\` 为 \`true\` 时只做一次，「我」是起始玩家；\`turn\` 时「我」是刚行动完的人`,
    ],
    [
      "`actions`",
      "人人可用的行动，最多 12 个：`id`、`label`、`text`、`timing`（`main`、`quick`、`free`）、`when`、`do`；`limit` 和 `per`（`turn`、`round`、`game`）限次数，不写是每轮一次",
    ],
    ["`scores`", "终局计分，最多 12 项：`name`、`points` 式子、`when`、`text`"],
    ["`end`", '提前结束，`{"when", "text"}`，每回合结束时看一次'],
    [
      "`events`",
      '探索事件，`{"only": false, "cards": [...]}`。`only` 为 `true` 时不用官方的，那样每种颜色都要够地图用',
    ],
    ["`awards`", "授勋牌，写法一样。只在开了感染者之城的局里用"],
    [
      "`teams`",
      '组队：`count` 分几队（1 是全员合作，2 队要 4 人），`names` 队名，`score` 是 `sum` 相加或 `lowest` 取最低，`goal`（只有全员合作要写）`{"when", "text"}` 共同目标，`roads` 过队友的航道免路费，`safe` 不能动队友的影响力，`regions` 队友的影响力合起来算',
    ],
    [
      "`goods`",
      `自己的资源，最多 ${LIMITS.goods} 种：\`id\`、\`name\`（6 字）、\`color\`、\`image\`、\`icon\`（一到两个可见字符）、\`start\` 开局几个、\`max\` 最多几个、\`rate\` 终局几个换 1 分（0 不计分）。用积木 \`gainGood\`、\`payGood\`，式子 \`goods('编号')\``,
    ],
    [
      "`maps`",
      "自制地图。**不要自己写**，玩家在创作台的地图编辑器里画更方便；读回来的卡里有就照原样留着",
    ],
  ],
)}

\`rules\`：

${table(
  ["字段", "内容"],
  [
    ...Object.entries(RULE_NUMBERS).map(([key, v]) => [
      `\`${key}\``,
      `${v.label}，${range(v)}`,
    ]),
    [
      "`dilemmas`",
      "四次抉择各在第几回合，`[1, 3, 5, 7]`，要一次比一次晚，0 是不做这一次",
    ],
    ["`patterns`", "一级、二级样式各几张，`[4, 2]`"],
    ["`funds`", '起始金券，按人数和顺位，`{"3": [10, 12, 18]}`，每位 0–60'],
    ["`redZone`", '红区第几回合开放，按人数，`{"4": 4}`'],
    [
      "`rates`",
      '几个换 1 分，`{"rock": 9, "ore": 8, "iron": 6, "prime": 1, "cash": 0}`，0 是不换',
    ],
    ["`regionPoints`", '每个区块几分，`{"A": 3}`'],
    ["`ties`", `区块并列怎么算：${listed(TIES)}`],
    ["`tieBreak`", `总分相同时依次比什么，一组：${listed(TIE_BREAKS)}`],
    ["`banned`", "不用的官方卡，编号列表"],
  ],
)}

\`events.cards\` 每项：

${table(
  ["字段", "内容"],
  [
    ["`id`、`name`", "编号、名字"],
    ["`tier`", "`green` 普通、`yellow` 丰富、`red` 危险，放在同色的资源点"],
    ["`resource`、`amount`", "这个点产什么（不含金券和分）、几个（1–5）"],
    ["`copies`、`fourOnly`", "放几张；只在 4 人局用"],
    ["`goods`", '同时产出的自己的资源，`{"编号": 1}`'],
    [
      "`options`",
      "1–6 个选项：`label`、`when`、`cost` 先付的资源、`gain` 再得的资源（这两样只能写数）、`do` 然后做的效果。`place` 是探索的资源点",
    ],
    ["`image`、`face`", "一般不写"],
  ],
)}

\`awards.cards\` 每项：\`id\`、\`name\`、\`text\`、\`take\` 拿到时、\`cleanup\` 留着时每次收尾、\`use\` 弃掉它做什么 \`{"label", "when", "do"}\`、\`points\` 终局分、\`image\`、\`face\`。

## 例子

${code(AI_EXAMPLES.scenario)}

投票这样的「大家同时选」用积木 \`together\`，拍卖用 \`auction\`。`;

const cost = (v: Partial<Record<string, number>>) =>
  Object.entries(v)
    .filter(([, n]) => n)
    .map(([k, n]) => `${n}${RESOURCE_NAMES[k as "rock"]}`)
    .join(" ") || "无";
const line = (text: string | undefined) => (text ?? "").replace(/\n/g, "<br>");
function officialPage() {
  const all = originals();
  const needs = (v: { needs: string | null }) =>
    v.needs === "oripathy"
      ? "感染者之城"
      : v.needs === "expert"
        ? "企业家"
        : v.needs === "expansion"
          ? "企业扩展"
          : "基础";
  return `# 官方卡

用来参考强弱和说法。要**替换**一张官方卡，在你的卡上写 \`"replaces": "编号"\`，同种类，一次一张；替换时效果可以写 \`"original"\` 表示和原卡一样，只改数字、文字或图片。效果写 \`"original"\` 时不能同时加别的积木。要新做一张就不写 \`replaces\`。

## 角色

${table(
  ["编号", "名字", "在哪", "策略", "计谋"],
  all.role.map((v) => {
    const r = ROLE_BY_ID[v.id];
    return [
      `\`${v.id}\``,
      v.name,
      needs(v),
      line(r.strategy),
      line(r.tactic) + (v.fixed ? "（要改就用模板，不能写 original）" : ""),
    ];
  }),
)}

## 设施

${table(
  ["编号", "名字", "颜色", "资源造价", "金券造价", "分", "效果"],
  all.facility.map((v) => {
    const f = FACILITY_BY_ID[v.id];
    return [
      `\`${v.id}\``,
      v.name,
      f.color,
      cost(f.cost),
      String(f.cashCost),
      String(f.points),
      line(FACILITY_EFFECT_TEXT[f.effect]).replace(/^入场：/, ""),
    ];
  }),
)}

## 城市样式

${table(
  ["编号", "名字", "级", "分", "格数", "效果"],
  all.pattern.map((v) => {
    const p = PATTERN_BY_ID[v.id];
    return [
      `\`${v.id}\``,
      v.name,
      String(p.level),
      String(p.score),
      String(p.shape.length),
      line(p.description),
    ];
  }),
)}

## 合作企业

${table(
  ["编号", "名字", "各级"],
  all.company.map((v) => [
    `\`${v.id}\``,
    v.name,
    line(
      ENTERPRISE_TEXT[v.id] ??
        (ORIPATHY_ENTERPRISE_TEXT as Record<string, string>)[v.id],
    ),
  ]),
)}

## 企业家

${ENTREPRENEURS.map((e) => `\`${e.id}\` ${e.name}`).join("、")}。替换企业家时抉择和效果都要写全：${cardTemplates()
    .entrepreneur.map((t) => t.name)
    .join("、")}有模板，在模板上改。`;
}

/** The guide for an AI that reaches this computer, page by page. */
export function aiGuide({ here, page }: { here: string; page: Page }): string {
  if (page !== "start")
    return pageOf[page]() + (page === "face" ? seeing(here) : "");
  return [
    "# 《游城拓荒》做卡说明（给 AI 看）",
    byItself(here),
    `## 说明的各页\n\n${table(
      ["地址", "内容"],
      Object.entries(GUIDE_PAGES).map(([id, what]) => [
        id === "start" ? "`/api/ai`（这一页）" : `\`/api/ai?page=${id}\``,
        what,
      ]),
    )}\n\n做角色、设施、样式、企业、企业家读 cards 和 blocks；要排版、换图换色读 face；做剧本再加 scenario；拿不准强弱时看 official。玩家要「和某张官方卡差不多」的，先读它的模板。`,
    rules,
    shape,
    effects,
    mistakes,
  ].join("\n\n");
}
const pageOf: Record<Exclude<Page, "start">, () => string> = {
  cards: () => `# 每种卡的字段\n\n${cardFields}\n${moreExamples}`,
  face: () => face,
  blocks: blockPage,
  scenario: scenarioPage,
  official: officialPage,
};
/** All of it in one file, for a chat the player copies to and from. */
export const wholeGuide = (): string =>
  [
    "# 《游城拓荒》做卡说明（给 AI 看）",
    byHand,
    rules,
    shape.replace(/（见 official 页）/, "（见后面的官方卡）"),
    effects,
    mistakes,
    ...Object.values(pageOf).map((run) => run()),
  ]
    .join("\n\n")
    .replace(/见 (cards|face|blocks|official) 页/g, "见后面");
