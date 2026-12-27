import { useMemo, useEffect, useRef, useState } from "react";
import { chooseBotCommand } from "../../../packages/rules/src/bot.ts";
import { projectView } from "../../../packages/rules/src/engine.ts";
import type { Command } from "../../../packages/rules/src/types.ts";
import type { RoomView } from "./network.ts";
import {
  applyPractice,
  COACH,
  createPractice,
  createVoyage,
  LEARNER,
  lessonComplete,
  PRACTICE_KEY,
  PRACTICE_LESSONS,
  practiceView,
  restorePractice,
  type PracticeSnapshot,
} from "./practice.ts";

function savedPractice(key = PRACTICE_KEY) {
  try {
    return restorePractice(localStorage.getItem(key));
  } catch {
    return null;
  }
}
export function usePractice(exit: () => void) {
  const [snapshot, setSnapshot] = useState(
    () => savedPractice() ?? createVoyage(),
  );
  const snapshotRef = useRef(snapshot);
  // Only the inactive table needs a second save. Preserve existing seven-lesson saves.
  const other = useRef<PracticeSnapshot | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const update = (next: PracticeSnapshot) => {
    snapshotRef.current = next;
    setSnapshot(next);
  };
  const complete = useMemo(() => lessonComplete(snapshot), [snapshot]);
  useEffect(() => {
    try {
      localStorage.setItem(PRACTICE_KEY, JSON.stringify(snapshot));
    } catch {
      setError("浏览器未能保存练习进度，请保持本页以继续练习。");
    }
  }, [snapshot]);
  useEffect(() => {
    if (complete || !projectView(snapshot.game, COACH).actions.length) return;
    const timer = setTimeout(() => {
      try {
        const current = snapshotRef.current;
        if (current !== snapshot) return;
        const command = chooseBotCommand(projectView(current.game, COACH));
        if (command && !lessonComplete(current))
          update(applyPractice(current, COACH, command));
      } catch (e) {
        setError(e instanceof Error ? e.message : "练习操作失败");
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [complete, snapshot]);
  const room = useMemo<RoomView>(
    () => ({
      id: "PRACTICE",
      hostId: LEARNER,
      me: LEARNER,
      revision: snapshot.game.revision,
      expansion: false,
      phase: snapshot.game.phase,
      round: snapshot.game.round,
      rulesVersion: snapshot.game.rulesVersion,
      seats: [
        { id: LEARNER, name: "你 · 拓荒学员", ready: true, connected: true },
        {
          id: COACH,
          name: "人机教练",
          bot: true,
          ready: true,
          connected: true,
        },
      ],
      game: practiceView(snapshot),
    }),
    [snapshot],
  );
  return {
    attempt,
    snapshot,
    complete,
    exit,
    switchMode: () => {
      const current = snapshotRef.current;
      const saved =
        other.current ??
        savedPractice(PRACTICE_KEY + (current.voyage ? ":drills" : ":voyage"));
      try {
        localStorage.setItem(
          PRACTICE_KEY + (current.voyage ? ":voyage" : ":drills"),
          JSON.stringify(current),
        );
      } catch {
        setError("浏览器未能保存练习进度，请保持本页以继续练习。");
        return;
      }
      other.current = current;
      setError("");
      setAttempt((n) => n + 1);
      update(
        saved && !!saved.voyage !== !!current.voyage
          ? saved
          : current.voyage
            ? createPractice()
            : createVoyage(),
      );
    },
    restart: () => {
      setAttempt((n) => n + 1);
      update(
        snapshot.voyage
          ? createVoyage()
          : createPractice(
              snapshot.lesson,
              snapshot.completed.filter((i) => i !== snapshot.lesson),
            ),
      );
      setError("");
    },
    next: () => {
      if (
        !snapshot.voyage &&
        complete &&
        snapshot.lesson + 1 < PRACTICE_LESSONS.length
      ) {
        update(createPractice(snapshot.lesson + 1, snapshot.completed));
        setError("");
      }
    },
    replay: (lesson: number) => {
      setAttempt((n) => n + 1);
      update(
        createPractice(
          lesson,
          snapshot.completed.filter((i) => i !== lesson),
        ),
      );
      setError("");
    },
    net: {
      room,
      status: "online" as const,
      busy: false,
      error,
      clearError: () => setError(""),
      // Practice tables are solo; nobody can ask to take a seat over.
      claims: [],
      chat: [],
      chatUntil: 0,
      sendChat: () => false,
      decideClaim: () => {},
      // Practice saves are local and have no server review.
      review: null,
      requestReview: () => {},
      closeReview: () => {},
      send: (type: string, extra: Record<string, unknown> = {}) => {
        try {
          if (type !== "command")
            throw new Error("练习桌使用本地场景，无需房间操作。");
          update(
            applyPractice(
              snapshotRef.current,
              LEARNER,
              extra.command as Command,
            ),
          );
          setError("");
        } catch (e) {
          setError(e instanceof Error ? e.message : "练习操作失败");
        }
      },
    },
  };
}
