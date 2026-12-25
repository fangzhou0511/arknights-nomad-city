/**
 * The official cards as templates: every effect from blocks, and a face the
 * game draws again whenever something on it is changed. The creator offers
 * them to start from, and the desk gives them to an AI by the card's name.
 */
import type {
  ExpertDef,
  FaceStyle,
  ModuleDef,
} from "../rules/src/mods/compile.ts";
import { FACILITY_BY_ID } from "../rules/src/data.ts";
import { OFFICIAL_EXAMPLES } from "../rules/src/mods/examples-official.ts";
import { officialCards } from "../rules/src/mods/examples-official-cards.ts";
import type { CardKind } from "../rules/src/mods/originals.ts";
import { ENTREPRENEURS, oripathyArt } from "../rules/src/oripathy-data.ts";
import { ROLE_TITLES } from "./role-titles.ts";
import { DILEMMA_ORDER, DILEMMA_WORDS } from "./template-dilemmas.ts";

export type CardTemplate = {
  /** The official card's id. */
  id: string;
  kind: CardKind;
  name: string;
  /** Tells it apart from others, in a few words. */
  shows: string;
  /** The printed card, to hold the drawn one against. */
  printed: string;
  card: ModuleDef;
};

const BLUE = "#0a5c90";
const LIME = "#8d9413";
/** Roles that everybody may start with have a brown title. */
const FIRST =
  "liskarm elysium texas cannott tinman mountain mlynar o-amiya".split(" ");
const COMPANIES: Record<string, string> = {
  rhodes: "#0d6fb4",
  heide: "#8f7440",
  rhine: "#8fae34",
  bank: "#22683a",
  raythean: "#5d615f",
  mama: "#c0a00f",
  blacksteel: "#9c413f",
  rim: "#8a4797",
  stonehoove: "#c4713a",
  maylander: "#1f6480",
};
const COLORS = { red: "红色", yellow: "黄色", blue: "蓝色", wild: "彩色" };

type Known = {
  /** What there is to learn from it. */
  shows: string;
  /** Which printed portrait; a plain figure stands in where there is none. */
  portrait?: number;
  figure?: string;
  tint: string;
  sub: string;
  text: string;
  titles: [a: string, b: string][];
};
const EXPERTS: Record<string, Known> = {
  thiago: {
    shows: "掷骰子、牌上放标记、收尾反复选",
    portrait: 0,
    tint: "#55702c",
    sub: "你会掷骰子，在游戏中你会获得声望。",
    text: "剩余游戏：每收尾阶段一次，支付 4 金券，掷 2 个骰子，可以获得 1 声望，再选 1 个骰子发动点数对应的效果。\n声望是放在这张牌上的玩家标记，可以选择不获得。",
    titles: [
      ["降本增效", "巨额贷款"],
      ["感染者协作", "企业赞助商"],
      ["声名在外", "公益事业"],
      ["我愿必达", "孤注一掷"],
    ],
  },
  agnes: {
    shows: "一个技能两种用法、每回合给标记、终局计分",
    portrait: 3,
    tint: "#73211e",
    sub: "你在游戏中会获得指令、解锁专属的战术行动。",
    text: "执行战术行动时：支付 2 指令，当作快速行动；或者获得 10 金券，当作特殊行动。每种战术行动每回合只能使用 1 次。\n指令是放在这张牌上的玩家标记，可以选择不获得。",
    titles: [
      ["集中驻扎", "分遣部署"],
      ["后勤保障", "合作战略"],
      ["战术巡航", "特勤小组"],
      ["权威支持", "源石之力"],
    ],
  },
  paul: {
    shows: "自己的特殊影响力、区块加成",
    portrait: 2,
    tint: "#253f88",
    sub: "你拥有 4 个帮派标记。",
    text: "放置影响力时，可以用帮派标记代替玩家标记。它同样是你的影响力。",
    titles: [
      ["宣扬平等", "广纳人才"],
      ["建设据点", "隐蔽运输"],
      ["强大领袖", "民心所向"],
      ["兑现繁荣", "建立秩序"],
    ],
  },
  martin: {
    shows: "自己的图纸、叠建、建设后触发",
    portrait: 1,
    tint: "#ad7c2d",
    sub: "你拥有 9 张自己的建设图纸。",
    text: "建设时可以移除 1 个自己的影响力，把分数更高的设施建在旧设施上面。\n你建设城市化区域时，选择 1 名对手，对方也结算它的入场效果。",
    titles: [
      ["拓荒热潮", "改进锅炉"],
      ["复合设施", "拥挤城区"],
      ["技术研发", "另辟蹊径"],
      ["紧急动员", "源石工业"],
    ],
  },
  pioneer: {
    shows: "开局有标记、收下被移除的影响力",
    figure: "figure-tophat",
    tint: "#b7b3ad",
    sub: "在此牌上放置 2 个玩家标记。",
    text: "当你的影响力被移除或替换时，可将其放置在此牌上。\n剩余游戏：收尾阶段任意次，移除此牌上 3 个标记 → 放置 1 个影响力 或获得 1 至纯源石。",
    titles: [
      ["收购矿区", "前期勘查"],
      ["探查禁区", "联邦拨款"],
      ["规范化开采", "规划安置点"],
      ["源石大亨", "称霸荒原"],
    ],
  },
};
/** Facilities no supply holds: they stand from the start or come by effect. */
const APART: Record<string, { text: string; note: string }> = {
  core: {
    text: "",
    note: "每座城市开局就有一座官方的，这张是另外多出来的。不进牌堆：用「建设设施」指定它，或放进企业家的图纸。官方效果数核心指挥塔时不算它，要算就用「多建一座核心指挥塔」。",
  },
  "extension-blue": {
    text: "只能通过其他牌的效果进行建造",
    note: "官方有蓝、黄、红各一张，这里改颜色就行。不进牌堆：用「建设设施」指定它，或放进企业家的图纸。物流中枢建的还是官方那三张。",
  },
};
export const bustOf = (n: number) => `/assets/entrepreneur-bust-${n}.webp`;
const avatarOf = (n: number) => `/assets/avatar-${n}.webp`;

/** The larger scan, where there is one. */
const large = (image: string) =>
  image.replace(
    /(\/role-\d+|\/cards-625\/\d+|\/oripathy\/(?:1072|119[12]))\.webp$/,
    "$1-hd.webp",
  );
/** The card without its printed picture, which would show the old text. */
function drawn<T extends { image: string; face?: FaceStyle }>(
  v: T,
  face?: FaceStyle,
): T {
  return { ...v, image: "", ...(face ? { face } : {}) };
}
function fromCards(kind: Exclude<CardKind, "entrepreneur">): CardTemplate[] {
  return Object.entries(officialCards()[kind]).map(([id, known]) => {
    const card = structuredClone(known);
    let shows = "";
    let printed = "";
    if (card.roles && kind === "role") {
      printed = card.roles[0].image;
      const { tactic, lasting } = card.roles[0];
      shows =
        lasting || JSON.stringify(tactic).includes('"do":"stay"')
          ? "计谋留场"
          : JSON.stringify(tactic).includes('"do":"retire"')
            ? "一次性计谋"
            : "普通计谋";
      card.roles = card.roles.map((r, i) => {
        const official = i ? `o-${r.id}` : id;
        const [sub, a, b] = ROLE_TITLES[official];
        const tint = i ? LIME : FIRST.includes(id) ? undefined : BLUE;
        return {
          ...drawn(r, { art: large(r.image), sub, ...(tint ? { tint } : {}) }),
          skills: [a, b],
        };
      });
    }
    if (card.facilities && kind === "facility") {
      const [f] = card.facilities;
      printed = f.image;
      shows = COLORS[f.color as "red"];
      card.facilities = card.facilities.map((v) => ({
        ...drawn(v, { art: v.image }),
        text:
          id === "industrial"
            ? "你的城市里每有 1 种非彩色设施，此设施的造价减少 1 源岩。"
            : // The arrow on the card already says when.
              (v.text ?? "").replace(/^入场：|^没有入场效果。$/, ""),
      }));
    }
    if (card.patterns && kind === "pattern") {
      printed = card.patterns[0].image;
      shows = `${card.patterns[0].level} 级`;
      card.patterns = card.patterns.map((v) => drawn(v));
    }
    if (card.company) {
      printed = card.company.image;
      shows = "五个等级";
      card.company.text = card.company.text.replace(
        /：各? ?(\d) 分。/g,
        "：获得 $1 分。",
      );
      card.company = drawn(card.company, {
        art: large(printed),
        tint: COMPANIES[id],
        // Its first reward only settles which lab the game starts with.
        ...(id === "rhine"
          ? {
              print: {
                "1": "切换为另一科室，获得与自己当前合作等级对应的科室奖励。",
                // What the current department gives, one line for each.
                "2": "工程科：3 [源岩]\n防卫科：7 [金券]\n结构科：3 [源石]",
                "3": "工程科：2 [异铁]\n防卫科：3 [金券][箭头][替换] 或 [移动][移动]\n结构科：[1分]",
                "4": "工程科：3 [源岩][箭头][建设]\n防卫科：12 [金券][箭头]移除或放置，两次\n结构科：3 [源石][箭头]1 [至纯源石]",
                "5": "工程科：1 [至纯源石][箭头]免费[建设]，至多 23 [金券]\n防卫科：25 [金券][箭头]3 [至纯源石]\n结构科：降低 1 级，再得那一级的奖励",
              },
            }
          : {}),
      });
    }
    return { id, kind, name: card.name, shows, printed, card };
  });
}
function fromApart(): CardTemplate[] {
  return Object.entries(APART).map(([id, { text, note }]) => {
    const { name, color, points, image } = FACILITY_BY_ID[id];
    return {
      id,
      kind: "facility",
      name,
      shows: `${COLORS[color as "red"]} · 不进牌堆`,
      printed: image,
      card: {
        id,
        kind: "facility",
        name,
        note,
        facilities: [
          {
            id,
            name,
            image: "",
            face: { art: image },
            color,
            cost: {},
            cashCost: 0,
            points,
            copies: 0,
            special: true,
            text,
          },
        ],
      },
    };
  });
}
function fromExperts(): CardTemplate[] {
  return Object.entries(EXPERTS).map(([id, t]) => {
    const { expert, ...known } = structuredClone(OFFICIAL_EXAMPLES[id]);
    const words = DILEMMA_WORDS[id];
    const n = t.portrait;
    const art = n === undefined ? undefined : bustOf(n);
    return {
      id,
      kind: "entrepreneur",
      name: known.name,
      shows: t.shows,
      printed: oripathyArt(ENTREPRENEURS.find((v) => v.id === id)!.face),
      card: {
        ...known,
        note: t.text,
        expert: {
          ...expert!,
          image: "",
          ...(n === undefined ? {} : { avatar: avatarOf(n), bust: art }),
          face: {
            ...(art ? { art } : { figure: t.figure, fit: { x: 0.14 } }),
            tint: t.tint,
            sub: t.sub,
          },
          dilemmas: expert!.dilemmas.map((d, i) => ({
            ...d,
            image: "",
            a: words[i].a[0],
            b: words[i].b[0],
            face: {
              ...(DILEMMA_ORDER[`${id}.${i}`]
                ? { order: DILEMMA_ORDER[`${id}.${i}`] }
                : {}),
              print: {
                titleA: t.titles[i][0],
                titleB: t.titles[i][1],
                storyA: `${words[i].story}\n**${words[i].a[1]}**`,
                storyB: `${words[i].story}\n**${words[i].b[1]}**`,
              },
            },
          })) as unknown as ExpertDef["dilemmas"],
        },
      },
    };
  });
}
let made: Record<CardKind, CardTemplate[]> | undefined;
export const cardTemplates = (): Record<CardKind, CardTemplate[]> =>
  (made ??= {
    role: fromCards("role"),
    facility: [...fromCards("facility"), ...fromApart()],
    pattern: fromCards("pattern"),
    company: fromCards("company"),
    entrepreneur: fromExperts(),
  });
export const allTemplates = () => Object.values(cardTemplates()).flat();

/** Spelled the way people do: no spaces, dots or quotation marks. */
const bare = (text: string) =>
  text.toLowerCase().replace(/[\s·・.。"“”'‘’「」『』()（）-]/g, "");
/** What people also call an official card. */
const ALSO: Record<string, string> = {
  罗德岛企业办事处: "罗德岛办事处",
  老妈: "约翰老妈",
  赫默: "淬羽赫默",
  嘉维尔: "百炼嘉维尔",
  杰西卡: "涤火杰西卡",
  小刻: "刻俄柏",
};
/**
 * The official cards a player's own words speak of. Names of one letter are
 * left out, and so is a name that is only part of a longer one found there.
 */
export function mentionedTemplates(text: string, most = 3): CardTemplate[] {
  const said = bare(text);
  const names = [
    ...allTemplates().map((t): [string, CardTemplate[]] => [t.name, [t]]),
    ...Object.entries(ALSO).map(([other, name]): [string, CardTemplate[]] => [
      other,
      findTemplates(name),
    ]),
    ...cardTemplates().entrepreneur.map((t): [string, CardTemplate[]] => [
      t.name.split("·")[0],
      [t],
    ]),
  ].filter(([name]) => bare(name).length > 1 && said.includes(bare(name)));
  const whole = names.filter(
    ([name]) =>
      !names.some(
        ([other]) => other !== name && bare(other).includes(bare(name)),
      ),
  );
  return [...new Set(whole.flatMap(([, all]) => all))].slice(0, most);
}
/** The templates a name may mean: only the exact ones if there are any. */
export function findTemplates(name: string): CardTemplate[] {
  const all = allTemplates();
  const id = all.filter((t) => t.id === name);
  if (id.length) return id;
  const wanted = bare(ALSO[name.trim()] ?? name);
  if (!wanted) return [];
  const same = all.filter((t) => bare(t.name) === wanted);
  return same.length
    ? same
    : all.filter(
        (t) => bare(t.name).includes(wanted) || wanted.includes(bare(t.name)),
      );
}
