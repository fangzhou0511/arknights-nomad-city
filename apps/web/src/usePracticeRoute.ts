import { useEffect, useRef, useState } from "react";
import { PRACTICE_KEY, PRACTICE_LESSONS } from "./practice-meta.ts";

function initialLesson() {
  try {
    const saved = JSON.parse(localStorage.getItem(PRACTICE_KEY) ?? "null");
    const lesson = saved?.lesson;
    if (saved?.voyage) return -1;
    if (Number.isInteger(lesson) && PRACTICE_LESSONS[lesson])
      return Number(lesson);
  } catch {
    // The full practice loader validates and restores the snapshot on entry.
  }
  return -1;
}

export function usePracticeRoute() {
  const [lesson, setLesson] = useState(initialLesson);
  const [active, setActive] = useState(() => location.hash === "#practice");
  const activeRef = useRef(active);
  useEffect(() => {
    const followHash = () => {
      activeRef.current = location.hash === "#practice";
      setActive(activeRef.current);
    };
    window.addEventListener("hashchange", followHash);
    window.addEventListener("popstate", followHash);
    return () => {
      window.removeEventListener("hashchange", followHash);
      window.removeEventListener("popstate", followHash);
    };
  }, []);
  return {
    active,
    lesson,
    setLesson,
    start: () => {
      if (activeRef.current) return;
      activeRef.current = true;
      setActive(true);
      history.pushState(
        {},
        "",
        `${location.pathname}${location.search}#practice`,
      );
    },
    exit: () => {
      if (!activeRef.current) return;
      activeRef.current = false;
      setActive(false);
      history.replaceState({}, "", `${location.pathname}${location.search}`);
    },
  };
}
