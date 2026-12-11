import { assetUrl } from "../resource-media.ts";
import {
  oripathyEnterpriseImage,
  ORIPATHY_ENTERPRISE_TEXT,
} from "../../../../packages/rules/src/oripathy-data.ts";
import { useState, type CSSProperties } from "react";
import {
  ENTERPRISE_IMAGES,
  ENTERPRISE_NAMES,
  ENTERPRISE_TEXT,
  PLAYER_COLORS,
} from "../../../../packages/rules/src/data.ts";
import { RHINE_DEPARTMENTS } from "../../../../packages/rules/src/original-labs.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { highResolutionArt } from "../art.ts";
import { departmentDetail, type CardDetail } from "./enterprise-content.ts";
import { EnterpriseTrack } from "./EnterpriseTrack.tsx";
import { RhineLabBoard } from "./RhineLabBoard.tsx";

export function EnterpriseBoard({
  game,
  company,
  viewer,
  onDetail,
}: {
  game: PlayerView;
  company: string;
  viewer: PlayerView["players"][number];
  onDetail: (detail: CardDetail) => void;
}) {
  const [previewLab, setPreviewLab] = useState<number | null>(null);
  const lab = previewLab ?? game.activeLab;
  const active =
    game.activeLab == null ? null : RHINE_DEPARTMENTS[game.activeLab];
  const preview = lab == null ? null : RHINE_DEPARTMENTS[lab];
  const previewDetail = lab == null ? null : departmentDetail(lab, game);
  const currentDetail =
    game.activeLab == null ? null : departmentDetail(game.activeLab, game);
  return (
    <div className="enterprise-desk">
      <figure className="enterprise-original-board">
        <button
          aria-label={`放大${ENTERPRISE_NAMES[company]}企业板`}
          onClick={() =>
            onDetail({
              title: ENTERPRISE_NAMES[company],
              image: game.oripathy
                ? (oripathyEnterpriseImage(company) ??
                  ENTERPRISE_IMAGES[company])
                : ENTERPRISE_IMAGES[company],
              text: [
                game.oripathy
                  ? (ORIPATHY_ENTERPRISE_TEXT[company] ??
                    ENTERPRISE_TEXT[company])
                  : ENTERPRISE_TEXT[company],
                company === "rhine" ? currentDetail?.text : "",
              ]
                .filter(Boolean)
                .join("\n"),
              ...(company === "rhine" && lab != null ? { rhineLab: lab } : {}),
            })
          }
        >
          {company === "rhine" && lab != null ? (
            <RhineLabBoard lab={lab} />
          ) : (
            <img
              src={assetUrl(
                highResolutionArt(
                  game.oripathy
                    ? (oripathyEnterpriseImage(company) ??
                        ENTERPRISE_IMAGES[company])
                    : ENTERPRISE_IMAGES[company],
                ),
              )}
              alt={`${ENTERPRISE_NAMES[company]}原版企业板`}
              draggable={false}
            />
          )}
        </button>
        <figcaption>
          {company === "rhine" && preview
            ? `企业板 + ${preview.name}科室板`
            : "原版企业板"}
          <span>点击放大 ↗</span>
        </figcaption>
      </figure>
      <div className="enterprise-capabilities">
        {company === "rhine" && (
          <section className="rhine-department" aria-label="莱茵生命共享科室">
            <div className="department-heading">
              <h3>
                {active ? `激活科室：${active.name}` : "等待初始科室选择"}
              </h3>
              {previewDetail && (
                <button
                  className="subtle-button"
                  onClick={() => onDetail(previewDetail)}
                >
                  科室详情
                </button>
              )}
            </div>
            <div
              className="department-tabs"
              role="group"
              aria-label="预览莱茵生命科室"
            >
              {RHINE_DEPARTMENTS.map((department, index) => (
                <button
                  key={department.id}
                  aria-label={`预览${department.name}`}
                  aria-pressed={lab === index}
                  onClick={() =>
                    setPreviewLab(index === game.activeLab ? null : index)
                  }
                >
                  {department.name}
                  {index === game.activeLab && <small>激活</small>}
                </button>
              ))}
              <span role="status">
                {preview && lab !== game.activeLab
                  ? `正在预览${preview.name} · ${active ? `激活${active.name}` : "等待激活"}`
                  : "全体共用 · 切换时仅操作者获得奖励"}
              </span>
            </div>
          </section>
        )}
        {company === "stonehoove" && game.oripathy && (
          <SecuritySupply game={game} />
        )}
        <EnterpriseTrack
          game={game}
          company={company}
          viewer={viewer}
          lab={lab ?? null}
          onDetail={onDetail}
        />
        <p className="enterprise-reading-note">
          <span>◆</span>{" "}
          企业特效在能力触发时结算；升级奖励在到达对应等级时结算。
        </p>
      </div>
    </div>
  );
}

/** Eight security markers and two lifetime contracts in the whole supply. */
const SECURITY_SUPPLY = 8;
const CONTRACT_SUPPLY = 2;

/**
 * What 岩蹄安保 still has to give: security markers left to place (a placing
 * effect does nothing once they are all on the map) and lifetime contracts
 * left for the level 5 reward, so a player can tell before choosing.
 */
function SecuritySupply({ game }: { game: PlayerView }) {
  const onMap = game.oripathy?.security.length ?? 0;
  const left = Math.max(0, SECURITY_SUPPLY - onMap);
  const holders = (game.oripathy?.contracts ?? []).map((id) =>
    game.players.find((p) => p.id === id),
  );
  const contractsLeft = Math.max(0, CONTRACT_SUPPLY - holders.length);
  return (
    <section className="security-supply" aria-label="岩蹄安保供应">
      <p>
        <span>安保影响力</span>
        <strong>{left}</strong>
        <small>
          / {SECURITY_SUPPLY} 供应剩余 · 场上 {onMap}
          {left === 0 && " · 已用完，放置安保的效果不再生效"}
        </small>
      </p>
      <p>
        <span>终身安保合约</span>
        <strong>{contractsLeft}</strong>
        <small>
          / {CONTRACT_SUPPLY} 剩余
          {holders.length > 0 && " · 持有："}
          {holders.map((p, i) => (
            <span key={p?.id ?? i}>
              {i > 0 && "、"}
              <b
                className="named-player"
                style={
                  {
                    "--seat-color": PLAYER_COLORS[p?.seat ?? 0],
                  } as CSSProperties
                }
              >
                {p?.name ?? "?"}
              </b>
            </span>
          ))}
        </small>
      </p>
    </section>
  );
}
