import { useLayoutEffect } from "react";
import GameRoom from "./GameRoom.tsx";
import { PracticeGuide } from "./components/PracticeGuide.tsx";
import { usePractice } from "./usePractice.ts";

export default function PracticeTable({
  phone,
  onExit,
  onLesson,
}: {
  phone: boolean;
  onExit: () => void;
  onLesson: (lesson: number) => void;
}) {
  const practice = usePractice(onExit);
  const lesson = practice.snapshot.lesson;
  useLayoutEffect(() => onLesson(lesson), [onLesson, lesson]);
  return (
    <GameRoom
      key={lesson + "-" + practice.attempt}
      net={practice.net}
      training={<PracticeGuide practice={practice} />}
      phone={phone}
      onBack={onExit}
    />
  );
}
