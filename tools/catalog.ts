import { mkdirSync, writeFileSync } from "node:fs";
import {
  FACILITIES,
  ROLES,
  EVENTS,
  PATTERNS,
  ENTERPRISE_NAMES,
  ENTERPRISE_TEXT,
  ENTERPRISES,
  ENTERPRISE_IMAGES,
  VERIFIED_ENTERPRISES,
  RULES_VERSION,
  facilityText,
} from "../packages/rules/src/data.ts";
import {
  ORIPATHY_RULES_VERSION,
  ORIPATHY_ENTERPRISE_TEXT,
  oripathyEnterpriseImage,
} from "../packages/rules/src/oripathy-data.ts";
import { isFanId } from "../packages/rules/src/fan/index.ts";
import oripathyEvidence from "../assets/oripathy-evidence.json" with { type: "json" };
import originalLabs from "../assets/original-labs.json" with { type: "json" };
const officialFacilities = FACILITIES.filter((f) => !isFanId(f.id));
const baseFacilities = officialFacilities
  .filter((f) => !f.expansion)
  .reduce((n, f) => n + f.copies, 0);
const catalog = {
  rulesVersion: RULES_VERSION,
  oripathyRulesVersion: ORIPATHY_RULES_VERSION,
  sources: {
    official: "https://ak.hypergryph.com/boardgame_nomadcity/",
    wiki: "https://prts.wiki/w/游城拓荒：铸基者",
    archive:
      "https://steamcommunity.com/sharedfiles/filedetails/?id=3064722448",
    manual:
      "https://steamusercontent-a.akamaihd.net/ugc/2282825689394632887/8F1D80001580DF5B3F528E7B80302B646C2AF857/",
    oripathyManual: oripathyEvidence.sources.officialManual,
  },
  components: {
    base: {
      facilities: baseFacilities,
      roles: 20,
      events: 22,
      patterns: 6,
      playerAids: 4,
      total: 100,
    },
    enterprise: {
      roles: 8,
      operatives: 8,
      facilities: 3,
      replacementEvents: 2,
      patterns: 6,
      total: 27,
      companyBoards: 8,
      laboratoryBoards: 3,
      publicRoadTokens: 8,
    },
    oripathy: {
      total: oripathyEvidence.printedCardCount,
      groups: oripathyEvidence.componentGroups,
    },
  },
  facilities: officialFacilities.map((f) => ({
    ...f,
    text: facilityText(f.id),
    evidence: [
      { kind: "card-face", asset: f.image },
      {
        kind: "printed-manual",
        source: f.oripathy ? "oripathyManual" : "manual",
        pages: f.oripathy ? [1, 6] : [7, 13],
      },
    ],
  })),
  roles: ROLES.filter((r) => !isFanId(r.id)).map((r) => ({
    ...r,
    copies: r.operative || r.id.startsWith("o-flow-") ? 1 : 4,
    evidence: [
      {
        kind: "printed-manual",
        source: r.oripathy ? "oripathyManual" : "manual",
        pages: r.oripathy
          ? [7, 8]
          : r.operative
            ? [19, 20]
            : r.expansion
              ? [19]
              : [14],
      },
      { kind: "card-face", asset: r.image },
    ],
  })),
  events: EVENTS.map((e) => ({
    ...e,
    copies: 1,
    evidence: [{ kind: "card-face", asset: e.image }],
  })),
  replacementEvents: [
    {
      id: "yellow-1",
      image: "/assets/cards-167/11.webp",
      addedOption: "支付 1 异铁，提升一家企业一级",
    },
    {
      id: "red-2",
      image: "/assets/cards-156/6.webp",
      addedOption: "失去 1 分，选择一家企业提升一级并触发其企业特效",
    },
  ],
  patterns: PATTERNS.filter((p) => !isFanId(p.id)).map((p) => ({
    ...p,
    copies: 1,
    evidence: [
      { kind: "card-face", asset: p.image },
      {
        kind: "printed-manual",
        source: p.oripathy ? "oripathyManual" : "manual",
        pages: p.oripathy ? [1, 6] : [8, 9, 11, 18],
      },
    ],
  })),
  enterprises: [
    ...ENTERPRISES.map((id) => ({
      id,
      name: ENTERPRISE_NAMES[id],
      rulesVersion: RULES_VERSION,
      text: ENTERPRISE_TEXT[id],
      enabled: VERIFIED_ENTERPRISES.includes(id),
      evidence: [
        {
          kind: "card-face",
          asset: ENTERPRISE_IMAGES[id],
        },
        { kind: "printed-manual", pages: [16, 21, 22] },
      ],
    })),
    ...Object.entries(ORIPATHY_ENTERPRISE_TEXT).map(([id, text]) => ({
      id,
      name: ENTERPRISE_NAMES[id],
      rulesVersion: ORIPATHY_RULES_VERSION,
      text,
      enabled: true,
      evidence: [
        { kind: "card-face", asset: oripathyEnterpriseImage(id) },
        { kind: "printed-manual", source: "oripathyManual", pages: [9] },
      ],
    })),
  ],
  laboratory: originalLabs,
  evidenceIssues: [
    {
      id: "rhine-original-labs",
      status: "verified",
      component: "莱茵生命三张原版科室",
      evidence:
        "工程科依据原说明书，防卫科依据官方指导图，结构科依据公开高清实物开箱及独立实物镜头；共享激活、切换与升级结算按原规则书页 22 实现。逐档数据、原文及来源见 laboratory。",
      impact: "完整八企业抽选池和三张原版科室接入正式企业扩展。",
    },
  ],
};
mkdirSync("assets", { recursive: true });
writeFileSync("assets/catalog.json", JSON.stringify(catalog, null, 2) + "\n");
console.log(
  `规则目录：本体 ${catalog.components.base.total} 张，企业 ${catalog.components.enterprise.total} 张；规则版本 ${RULES_VERSION}`,
);
