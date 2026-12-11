import { useState, type CSSProperties } from "react";
import { ENTERPRISE_IMAGES } from "../../../../packages/rules/src/data.ts";
import {
  RHINE_DEPARTMENTS,
  type OriginalLabReward,
} from "../../../../packages/rules/src/original-labs.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { highResolutionArt } from "../art.ts";
import { assetUrl } from "../resource-media.ts";
import { departmentDetail, labEffectShort } from "./enterprise-content.ts";
import { LabLadder } from "./LabLadder.tsx";
import { Tokens } from "./LabSwitchGain.tsx";
import { ScoreHex } from "./TablePieces.tsx";

/** Tab colour and short code of each department, as printed on the boards. */
const LAB_LOOK: Record<string, { code: string; color: string }> = {
  engineering: { code: "ENG", color: "#bfa54e" },
  defense: { code: "DEF", color: "#cf5f6b" },
  structural: { code: "STRU", color: "#6a62bd" },
};
export const RHINE_BOARD_IMAGE = ENTERPRISE_IMAGES.rhine;

type Table = Pick<PlayerView, "players" | "me" | "activeLab">;

function Reward({ reward }: { reward: OriginalLabReward }) {
  const effect =
    reward.effect === "downgrade-and-reward"
      ? "降 1 级合作等级，获得降级后等级的奖励"
      : labEffectShort(reward);
  return (
    <span className="lab-sheet-reward">
      {reward.cost && (
        <>
          <span className="lab-sheet-word">支付</span>
          <Tokens reward={reward.cost} />
          <i aria-hidden="true">➜</i>
        </>
      )}
      {reward.gain && (
        <>
          {!reward.cost && <span className="lab-sheet-word">获得</span>}
          <Tokens reward={{ ...reward.gain, score: undefined }} />
          {reward.gain.score ? <ScoreHex value={reward.gain.score} /> : null}
        </>
      )}
      {effect && <em>{effect}</em>}
    </span>
  );
}

/**
 * The Rhine Lab enterprise board with a department board laid over its
 * department area (levels 2 to 5), as on the table.
 */
export function RhineLabBoard({ lab }: { lab: number }) {
  const department = RHINE_DEPARTMENTS[lab];
  if (!department) return null;
  const look = LAB_LOOK[department.id] ?? { code: "", color: "#888" };
  return (
    <div
      className="rhine-lab-board"
      style={{ "--lab-color": look.color } as CSSProperties}
    >
      <img
        src={assetUrl(highResolutionArt(RHINE_BOARD_IMAGE))}
        alt="莱茵生命企业板"
        draggable={false}
      />
      <div className="lab-sheet" aria-label={`${department.name}科室板`}>
        {[5, 4, 3, 2].map((level) => (
          <div className="lab-sheet-row" key={level}>
            <Reward reward={department.rewards[String(level)]} />
          </div>
        ))}
        <div className="lab-sheet-tab" aria-hidden="true">
          <small>RHINE LAB 科室板</small>
          <b>{look.code}</b>
          <strong>{department.name}</strong>
        </div>
      </div>
    </div>
  );
}

/** Buttons to look at each department board; the active one is marked. */
export function LabTabs({
  lab,
  active,
  onLab,
}: {
  lab: number;
  active: number | null | undefined;
  onLab: (lab: number) => void;
}) {
  return (
    <div className="rhine-lab-tabs" role="group" aria-label="查看科室板">
      {RHINE_DEPARTMENTS.map((department, index) => (
        <button
          key={department.id}
          aria-pressed={lab === index}
          style={
            {
              "--lab-color": LAB_LOOK[department.id]?.color,
            } as CSSProperties
          }
          onClick={() => onLab(index)}
        >
          {department.name}
          {index === active && <small>激活</small>}
        </button>
      ))}
    </div>
  );
}

/**
 * Detail window body for the Rhine board: switch between the three
 * department boards, each laid on the main board, with its level ladder.
 */
export function RhineLabDetail({
  game,
  initial,
  text,
}: {
  game?: Table | null;
  initial?: number | null;
  text?: string;
}) {
  const [lab, setLab] = useState(initial ?? game?.activeLab ?? 0);
  const detail = departmentDetail(lab, game ?? undefined);
  return (
    <div className="card-detail rhine-lab-detail">
      {/* Framed like the other boards' CardArtwork: tabs where its button is. */}
      <div className="card-artwork rhine-lab-figure">
        <LabTabs lab={lab} active={game?.activeLab} onLab={setLab} />
        <div className="artwork-viewport">
          <RhineLabBoard lab={lab} />
        </div>
      </div>
      <div>
        {text?.split("\n").map((line, i) => (
          <p key={i}>{line}</p>
        ))}
        {detail?.ladder && (
          <>
            <h4 className="rhine-lab-ladder-title">
              {RHINE_DEPARTMENTS[lab].name}
              {lab === game?.activeLab ? "（当前激活）" : "（未激活）"}
            </h4>
            <LabLadder rows={detail.ladder} />
          </>
        )}
      </div>
    </div>
  );
}
