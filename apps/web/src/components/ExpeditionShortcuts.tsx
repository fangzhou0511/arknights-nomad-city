import { useState } from "react";
import { FeedbackDesk } from "./FeedbackDesk.tsx";
import { InkIcon } from "./DuskCover.tsx";

export function ExpeditionShortcuts({
  onGuide,
  onLookup,
  onSound,
  onRules,
}: Record<"onGuide" | "onLookup" | "onSound" | "onRules", () => void>) {
  const [mailOpen, setMailOpen] = useState(false);
  return (
    <>
      <nav className="dusk-utilities" aria-label="首页工具">
        <button onClick={onSound} aria-label="声音设置">
          <InkIcon name="sound" />
          声音
        </button>
        {import.meta.env.MODE !== "android" && (
          <button
            aria-label="拓荒信箱"
            aria-haspopup="dialog"
            onClick={(e) => {
              e.currentTarget.focus();
              setMailOpen(true);
            }}
          >
            <InkIcon name="mail" />
            信箱
          </button>
        )}
        <button aria-label="规则速览" onClick={onRules}>
          <InkIcon name="rules" />
          规则
        </button>
      </nav>
      <nav className="dusk-guides" aria-label="帮助">
        <button
          className="shortcut-guide"
          aria-label="拓荒指南"
          onClick={onGuide}
        >
          <InkIcon name="guide" />
          拓荒指南
        </button>
        <button onClick={onLookup}>
          <InkIcon name="search" />
          功能查询
        </button>
      </nav>
      {import.meta.env.MODE !== "android" && (
        <FeedbackDesk open={mailOpen} onClose={() => setMailOpen(false)} />
      )}
    </>
  );
}
