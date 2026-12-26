import {
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { gameAudio } from "../audio.ts";
import { PhonePages } from "./PhonePages.tsx";

function onBackdrop(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const box = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < box.left ||
    event.clientX > box.right ||
    event.clientY < box.top ||
    event.clientY > box.bottom
  );
}

export function Modal({
  title,
  children,
  onClose,
  className = "",
  paged = true,
  docked = false,
  aside,
  beforeClose,
  onBack,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
  paged?: boolean;
  /** The main action sheet shares the board instead of trapping input. */
  docked?: boolean;
  /** Beside the title, for what is worth having in view throughout. */
  aside?: ReactNode;
  beforeClose?: () => Promise<boolean>;
  /** What 返回 and Escape do instead of closing: the step before this one. */
  onBack?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeAction = useRef(onClose);
  const checkingClose = useRef(false);
  const pressedBackdrop = useRef(false);
  closeAction.current = onClose;
  useLayoutEffect(() => {
    const dialog = ref.current;
    void gameAudio.play("open");
    const opener = document.activeElement;
    const parentDialog = opener?.closest("dialog");
    const position = parentDialog && {
      top: parentDialog.scrollTop,
      left: parentDialog.scrollLeft,
    };
    const outside = (e: PointerEvent) => {
      if (
        !(e.target instanceof Element) ||
        dialog?.contains(e.target) ||
        document.querySelector("dialog:modal")
      )
        return;
      if (
        e.target.closest(".table-area, .game-sidebar, .topbar, .room-toolbar")
      )
        closeAction.current();
    };
    const escape = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        document.querySelector("dialog:modal") ||
        (CSS.supports("selector(:popover-open)") &&
          document.querySelector(":popover-open"))
      )
        return;
      e.preventDefault();
      closeAction.current();
    };
    if (docked) {
      dialog?.show();
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("keydown", escape);
    } else dialog?.showModal();
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
      if (closeTimer.current) clearTimeout(closeTimer.current);
      const restoreFocus = !docked || dialog?.contains(document.activeElement);
      dialog?.close();
      if (restoreFocus && opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
      if (parentDialog?.isConnected && position)
        parentDialog.scrollTo(position);
    };
  }, [docked]);
  const stepBack = () => (onBack ? onBack() : void back());
  async function back() {
    if (closeTimer.current || checkingClose.current) return;
    if (beforeClose) {
      checkingClose.current = true;
      try {
        if (!(await beforeClose())) return;
      } finally {
        checkingClose.current = false;
      }
      if (!ref.current?.isConnected) return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      closeAction.current();
      return;
    }
    setClosing(true);
    closeTimer.current = setTimeout(() => closeAction.current(), 160);
  }
  return (
    <dialog
      ref={ref}
      className={`modal ${className || "dossier-window"}`}
      aria-labelledby={headingId}
      data-docked={docked || undefined}
      data-window-motion={closing ? "leave" : "enter"}
      onCancel={(event) => {
        event.preventDefault();
        stepBack();
      }}
      onPointerDown={(event) => {
        pressedBackdrop.current = onBackdrop(event);
        if (pressedBackdrop.current) event.preventDefault();
      }}
      onPointerCancel={() => {
        pressedBackdrop.current = false;
      }}
      onClick={(event) => {
        if (pressedBackdrop.current && onBackdrop(event)) {
          event.preventDefault();
          void back();
        }
        pressedBackdrop.current = false;
      }}
    >
      <div className="modal-heading">
        <button
          className="modal-back"
          onClick={stepBack}
          aria-label="返回上一级"
        >
          ← <span>返回</span>
        </button>
        <h2 id={headingId}>{title}</h2>
        {aside}
        <button className="icon-button" onClick={back} aria-label="关闭弹窗">
          ×
        </button>
      </div>
      {paged ? (
        <PhonePages label={title} pageKey={title}>
          {children}
        </PhonePages>
      ) : (
        children
      )}
    </dialog>
  );
}
