/** Declarative campaign routing. A chapter selects exactly one scenario and
 * its board for the configured seat count. Rooms still play ordinary games. */
import type { CardPack } from "./pack.ts";
import type { Resource } from "../types.ts";

export const conditions = {
  win: "获胜",
  loss: "失败",
  always: "任意结算",
  quest: "完成任务",
  failed: "任务失败",
  choice: "选择值相等",
  entity: "指定实体存活",
};
export type Exit = {
  label: string;
  when: keyof typeof conditions;
  key?: string;
  value?: string;
  to?: string;
  ending?: string;
};
export type Chapter = {
  id: string;
  title: string;
  scenario: string;
  seats: number;
  retry: boolean;
  exits: Exit[];
};
export type CampaignDef = {
  id: string;
  name: string;
  chapters: Chapter[];
  resources?: Resource[];
  roles?: string[];
  statuses?: string[];
  choices?: string[];
};
export const campaignId = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[\p{L}\p{N}_-]{1,32}$/u.test(v) &&
  !Object.hasOwn(Object.prototype, v);
const label = (v: unknown, max: number) =>
  typeof v === "string" && !!v.trim() && v.length <= max;
const list = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : []);
export const campaignChoices = (pack: CardPack, scenario?: string) =>
  new Set(
    pack.cards.flatMap((d) =>
      d?.scenario && (!scenario || d.id === scenario)
        ? Object.entries(d.zones ?? {})
            .filter(
              ([, z]) =>
                z?.variable?.life === "game" &&
                (z.variable.type === "int" || z.variable.type === "bool") &&
                !z.variable.countdown &&
                !z.variable.shared &&
                z.see !== "self",
            )
            .map(([id]) => id)
        : [],
    ),
  );
export const campaignStatuses = (pack: CardPack) =>
  new Set(
    pack.cards.flatMap((d) =>
      d?.scenario
        ? list(d.statuses)
            .filter((t) => t && (t.host ?? "player") === "player")
            .map((t) => t.name)
        : [],
    ),
  );
export const campaignRoles = (pack: CardPack) =>
  new Set(
    pack.cards.flatMap((d) =>
      d && !d.scenario && !d.company
        ? list(d.roles)
            .filter((r) => r && !r.extra)
            .map((r) => r.id)
        : [],
    ),
  );
export function checkCampaign(
  pack: CardPack,
  say: (path: string, msg: string) => void,
) {
  const c = pack.campaign;
  const shape = (v: unknown, at: string, keys: string[]) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) {
      say(at, "定义不完整");
      return false;
    }
    for (const k of Object.keys(v))
      if (!keys.includes(k)) say(at + "." + k, "未知战役选项");
    return true;
  };
  if (
    !c ||
    !shape(c, "campaign", [
      "id",
      "name",
      "chapters",
      "resources",
      "roles",
      "statuses",
      "choices",
    ])
  ) {
    if (!c) say("campaign", "请填写战役");
    return;
  }
  if (!campaignId(c.id) || !label(c.name, 40))
    say("campaign.name", "战役须有稳定编号和 1～40 字的名称");
  const valid = {
    resources: new Set(["rock", "ore", "iron", "cash", "prime", "score"]),
    roles: campaignRoles(pack),
    statuses: campaignStatuses(pack),
    choices: campaignChoices(pack),
  };
  for (const key of ["roles", "resources", "statuses", "choices"] as const) {
    const values = c[key];
    if (
      values !== undefined &&
      (!Array.isArray(values) ||
        values.length > 32 ||
        new Set(values).size !== values.length ||
        values.some((v) => typeof v !== "string" || !valid[key].has(v)))
    )
      say("campaign." + key, "请核对继承白名单，每类最多 32 项且不能重复");
  }
  if (
    !Array.isArray(c.chapters) ||
    !c.chapters.length ||
    c.chapters.length > 32
  )
    return say("campaign.chapters", "战役需有 1～32 章");
  const ids = new Set(c.chapters.map((d) => d?.id));
  if (ids.size !== c.chapters.length)
    say("campaign.chapters", "章节编号不可重复");
  c.chapters.forEach((d, i) => {
    const at = "campaign.chapters." + i;
    if (!shape(d, at, ["id", "title", "scenario", "seats", "retry", "exits"]))
      return;
    if (!campaignId(d.id) || !label(d.title, 40))
      say(at + ".title", "章节须有稳定编号和 1～40 字的标题");
    const card = pack.cards.find((v) => v?.id === d.scenario && v?.scenario);
    if (!card?.scenario) return say(at + ".scenario", "请选择本包中的剧本");
    const maps = list(card.scenario.maps);
    if (
      !Number.isInteger(d.seats) ||
      d.seats < 2 ||
      d.seats > 6 ||
      !(maps.length
        ? maps.some((m) => list(m?.seats).includes(d.seats))
        : d.seats <= 4)
    )
      say(at + ".seats", "该剧本地图不支持此人数");
    if (typeof d.retry !== "boolean") say(at + ".retry", "重试须为开关");
    if (!Array.isArray(d.exits) || d.exits.length > 12 || !d.exits.length)
      return say(at + ".exits", "每章请设 1～12 条分支或结局");
    d.exits.forEach((e, j) => {
      const p = at + ".exits." + j;
      if (!shape(e, p, ["label", "when", "key", "value", "to", "ending"]))
        return;
      if (
        !label(e.label, 40) ||
        typeof e.when !== "string" ||
        !Object.hasOwn(conditions, e.when)
      )
        say(p, "请填写分支名称和条件");
      if (
        (e.key !== undefined && !label(e.key, 64)) ||
        (e.value !== undefined && !label(e.value, 32))
      )
        say(p, "分支条件参数无效");
      if (e.when === "quest" || e.when === "failed") {
        if (
          !list(card.scenario?.quests).some(
            (q) => q && !q.hidden && q.id === e.key,
          )
        )
          say(p + ".key", "请选择本章剧本的公开任务");
      } else if (
        e.when === "entity" &&
        !list(card.entities).some((v) => v && v.id === e.key)
      )
        say(p + ".key", "请选择本章剧本的实体");
      else if (e.when === "choice") {
        const z = card.zones?.[e.key ?? ""]?.variable;
        if (
          !e.key ||
          !campaignChoices(pack, d.scenario).has(e.key) ||
          !e.value ||
          !z ||
          !(z.type === "bool"
            ? ["true", "false"].includes(e.value)
            : z.type === "int" &&
              String(Number(e.value)) === e.value &&
              Number.isSafeInteger(Number(e.value)) &&
              Number(e.value) >= z.min &&
              Number(e.value) <= z.max)
        )
          say(p + ".value", "请选择公开整局变量，填范围内整数或 true、false");
      }
      if (
        e.to !== undefined
          ? !campaignId(e.to) ||
            !ids.has(e.to) ||
            e.to === d.id ||
            e.ending !== undefined
          : !label(e.ending, 160)
      )
        say(p + ".to", "请选择另一章或填写 1～160 字结局");
    });
  });
}
