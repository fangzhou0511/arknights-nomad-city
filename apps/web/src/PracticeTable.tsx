import { useLayoutEffect } from "react";
import { voyageGuide } from "./voyage-guide.ts";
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
  const lesson = practice.snapshot.voyage ? -1 : practice.snapshot.lesson;
  const tip = practice.snapshot.voyage
    ? voyageGuide(practice.net.room.game!)
    : undefined;
  useLayoutEffect(() => onLesson(lesson), [onLesson, lesson]);
  return (
    <GameRoom
      key={lesson + "-" + practice.attempt}
      net={practice.net}
      training={<PracticeGuide practice={practice} tip={tip} />}
      trainingHint={tip?.why}
      phone={phone}
      onBack={onExit}
    />
  );
}
