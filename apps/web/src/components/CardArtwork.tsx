import { assetUrl } from "../resource-media.ts";
import { useState } from "react";
import { highResolutionArt } from "../art.ts";

import { OPERATIVES } from "../../../../packages/rules/src/data.ts";
import { ROLE_SKILL_NAMES } from "../role-skills.ts";
import "../operative-face.css";

const scans = new Map(OPERATIVES.map((role) => [role.image, role]));

/** Keep the supplied scan intact. Reflow its small print from the rule data. */
export function CardFace({
  src,
  title,
  original,
}: {
  src: string;
  title: string;
  original?: boolean;
}) {
  const role = scans.get(src);
  const art = (
    <img src={assetUrl(highResolutionArt(src))} alt={title} draggable={false} />
  );
  if (!role || original) return art;
  const names = ROLE_SKILL_NAMES[role.id];
  return (
    <i className="operative-face">
      {art}
      <i className="operative-copy" aria-hidden="true">
        <i>
          <b>策略</b>
          <strong>{names[0]}</strong>
          <br />
          {role.strategy}
        </i>
        <i>
          <b>计谋</b>
          <strong>{names[1]}</strong>
          <br />
          {role.tactic}
        </i>
      </i>
    </i>
  );
}

export function CardArtwork({ src, title }: { src: string; title: string }) {
  const [large, setLarge] = useState(false);
  const [original, setOriginal] = useState(false);
  return (
    <div className={`card-artwork ${large ? "enlarged" : ""}`}>
      <button
        className="subtle-button"
        onClick={() => setLarge(!large)}
        aria-pressed={large}
      >
        {large ? "适应窗口" : "放大牌面"}
      </button>
      {scans.has(src) && (
        <button
          className="subtle-button"
          aria-pressed={original}
          onClick={() => setOriginal(!original)}
        >
          {original ? "清晰排印" : "扫描原图"}
        </button>
      )}
      <div className="artwork-viewport">
        <CardFace src={src} title={title} original={original} />
      </div>
    </div>
  );
}
