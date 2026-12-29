import { useEffect, useRef, useState } from "react";
import { motionOff } from "../phone/live-step.ts";

/** As long as the fade in phone/motion.css. */
const LEAVE_MS = 100;
import type { LegalAction } from "../../../../packages/rules/src/types.ts";

export function PhoneActions({
  actions,
  onEnter,
  onClose,
  onMore,
}: {
  actions: LegalAction[];
  onEnter: (a: LegalAction) => void;
  onClose: () => void;
  onMore: () => void;
}) {
  const declarations = actions.filter((a) => a.command.type === "declare");
  const dialog = useRef<HTMLDialogElement>(null);
  const timer = useRef(0);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      clearTimeout(timer.current);
      el.close();
    };
  }, []);
  // A clock ends it, not the animation: a fade that never runs cannot leave
  // an invisible sheet over the table. Choosing an action does not wait.
  const leave = () => {
    if (timer.current) return;
    if (motionOff()) return onClose();
    setLeaving(true);
    timer.current = window.setTimeout(onClose, LEAVE_MS);
  };
  return (
    <dialog
      aria-label="选择行动"
      ref={dialog}
      className="phone-thumb"
      data-leaving={leaving || undefined}
      onCancel={(e) => {
        e.preventDefault();
        leave();
      }}
      onClickCapture={(e) => {
        if (leaving) e.stopPropagation();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) leave();
      }}
    >
      <section>
        <header>
          {actions.some((a) => a.command.type === "main")
            ? "主要行动"
            : "选择行动"}
          <button aria-label="关闭" onClick={leave}>
            ×
          </button>
        </header>
        <div>
          {actions
            .filter((a) => a.command.type === "main")
            .map((a) => {
              const [title, caption] = a.label.split(" · ");
              return (
                <button key={a.id} onClick={() => onEnter(a)}>
                  <b>{title}</b>
                  <small>{caption}</small>
                </button>
              );
            })}
          <button onClick={onMore}>
            <b>更多技能 ›</b>
            <small>打开全部行动</small>
          </button>
        </div>
        {declarations.length > 0 && (
          <aside className="thumb-declarations">
            <strong>可宣告样式 · {declarations.length}</strong>
            <nav>
              {declarations.map((a) => (
                <button key={a.id} onClick={() => onEnter(a)}>
                  {a.label.replace(/^宣告\s*·\s*/, "")} ›
                </button>
              ))}
            </nav>
          </aside>
        )}
      </section>
    </dialog>
  );
}
