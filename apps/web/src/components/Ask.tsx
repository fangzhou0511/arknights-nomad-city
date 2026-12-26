import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { gameAudio } from "../audio.ts";
import "../ask.css";

type Question = {
  title: string;
  /** What happens then, where the question does not say it. */
  text?: string;
  /** The button that goes ahead, named for what it does. */
  yes: string;
  no?: string;
  extra?: { label: string; run: () => void };
};
type Asked = Question & { answer: (yes: boolean) => void };
let show: ((asked: Asked) => void) | undefined;

/**
 * Asks before something is lost, in the game's own window. Everything behind
 * it waits, so what the caller knew is still true when the answer comes.
 */
export const ask = (question: Question) =>
  new Promise<boolean>((answer) =>
    show ? show({ ...question, answer }) : answer(false),
  );

/** Where questions appear; once for the whole game. */
export function AskWindow() {
  const [line, setLine] = useState<Asked[]>([]);
  useEffect(() => {
    show = (asked) => setLine((all) => [...all, asked]);
    return () => void (show = undefined);
  }, []);
  const [asked] = line;
  if (!asked) return null;
  return (
    <Sheet
      key={asked.title}
      {...asked}
      answer={(yes) => {
        setLine((all) => all.filter((v) => v !== asked));
        asked.answer(yes);
      }}
    />
  );
}
function Sheet({ title, text, yes, no = "取消", extra, answer }: Asked) {
  const ref = useRef<HTMLDialogElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    void gameAudio.play("open");
    dialog.showModal();
    // Enter goes ahead and Escape does not, as in any such window.
    go.current?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="ask"
      role="alertdialog"
      aria-labelledby={id}
      aria-describedby={text ? `${id}-text` : undefined}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        answer(false);
      }}
    >
      <h2 id={id}>{title}</h2>
      {text && <p id={`${id}-text`}>{text}</p>}
      {extra && (
        <p>
          <button type="button" onClick={extra.run}>
            {extra.label}
          </button>
        </p>
      )}
      <div>
        <button type="button" onClick={() => answer(false)}>
          {no}
        </button>
        <button
          type="button"
          className="ask-yes"
          ref={go}
          onClick={() => answer(true)}
        >
          {yes}
        </button>
      </div>
    </dialog>
  );
}
