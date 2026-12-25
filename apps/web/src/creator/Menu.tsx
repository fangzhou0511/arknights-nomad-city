/** Small windows the creator opens over itself: a menu, and one question. */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Modal } from "../components/Modal.tsx";

export type MenuItem =
  | {
      label: string;
      /** The keys that do the same. */
      keys?: string;
      hint?: string;
      disabled?: boolean;
      danger?: boolean;
      run: () => void;
    }
  | false
  | undefined
  /** A line between two groups. */
  | null;
type Open = { x: number; y: number; items: MenuItem[] };
export type OpenMenu = (
  e: { currentTarget: Element; clientX: number; clientY: number; type: string },
  items: MenuItem[],
) => void;
/** The menu, and what opens it at a button or where the mouse is. */
export function useMenu() {
  const [open, setOpen] = useState<Open | null>(null);
  const show = useCallback<OpenMenu>((e, items) => {
    const box = e.currentTarget.getBoundingClientRect();
    const mouse = e.type === "contextmenu";
    setOpen({
      x: mouse ? e.clientX : box.left,
      y: mouse ? e.clientY : box.bottom + 3,
      items,
    });
  }, []);
  return [
    open && <Menu {...open} onClose={() => setOpen(null)} />,
    show,
  ] as const;
}
function Menu({ x, y, items, onClose }: Open & { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current!;
    const from = document.activeElement;
    const { width, height } = el.getBoundingClientRect();
    setAt({
      left: Math.max(4, Math.min(x, innerWidth - width - 6)),
      top: Math.max(4, Math.min(y, innerHeight - height - 6)),
    });
    el.querySelector<HTMLElement>("button:enabled")?.focus({
      preventScroll: true,
    });
    return () => {
      if (from instanceof HTMLElement && from.isConnected)
        from.focus({ preventScroll: true });
    };
  }, [x, y]);
  function keys(e: React.KeyboardEvent) {
    e.stopPropagation();
    if (e.key === "Escape" || e.key === "Tab") onClose();
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const all = [
        ...ref.current!.querySelectorAll<HTMLElement>("button:enabled"),
      ];
      const now = all.indexOf(document.activeElement as HTMLElement);
      const step = e.key === "ArrowDown" ? 1 : all.length - 1;
      all[(now + step) % all.length]?.focus();
    } else return;
    e.preventDefault();
  }
  return (
    <div
      className="mk-menu-back"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className="mk-menu"
        role="menu"
        ref={ref}
        style={at}
        onKeyDown={keys}
      >
        {items.map((item, i) =>
          item === null ? (
            <hr key={i} />
          ) : (
            item && (
              <button
                type="button"
                role="menuitem"
                key={i}
                disabled={item.disabled}
                className={item.danger ? "mk-del" : ""}
                onClick={() => {
                  onClose();
                  item.run();
                }}
              >
                <span>
                  {item.label}
                  {item.hint && <small>{item.hint}</small>}
                </span>
                {item.keys && <kbd>{item.keys}</kbd>}
              </button>
            )
          ),
        )}
      </div>
    </div>
  );
}

export type Question = {
  title: string;
  label: string;
  value: string;
  hint?: string;
  most?: number;
  done: string;
  run: (answer: string) => void;
};
/** Asks for a name, the one thing several places need. */
export function AskWindow({
  title,
  label,
  value,
  hint,
  most = 24,
  done,
  run,
  onClose,
}: Question & { onClose: () => void }) {
  const [text, setText] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => ref.current?.select(), []);
  return (
    <Modal
      title={title}
      className="dossier-window mk-window mk-setup"
      paged={false}
      onClose={onClose}
    >
      <form
        className="mk-setup-body"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          onClose();
          run(text.trim());
        }}
      >
        <label className="mk-field">
          <span className="mk-label">{label}</span>
          <input
            ref={ref}
            value={text}
            maxLength={most}
            onChange={(e) => setText(e.target.value)}
          />
          {hint && <small>{hint}</small>}
        </label>
        <button className="mk-red" disabled={!text.trim()}>
          {done}
        </button>
      </form>
    </Modal>
  );
}
