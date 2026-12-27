import { useCallback, useEffect, useRef, useState } from "react";
import { prepareTaskForce } from "./resource-media.ts";
import { gameAudio } from "./audio.ts";
import { readCredential } from "./network.ts";
import { roomCode } from "./transport.ts";
import {
  decodeArtwork,
  ENTRY_EMBLEM,
  entryArtwork,
  type ArtworkStatus,
} from "./entry-loading.ts";
import { ENTRY_MOTION, motionDuration } from "./entry-motion.ts";
import {
  FULLSCREEN_PROMPT_KEY,
  shouldOfferFullscreen,
} from "./components/FullscreenWelcome.tsx";

type Phase =
  "intro" | "pack" | "loading" | "settling" | "choice" | "revealing" | "ready";

export function useEntryBoot() {
  const [route] = useState(() => {
    const code = roomCode();
    const restoring = !!code && !!readCredential(code);
    return {
      invited: !!code,
      restoring,
      offerFullscreen: !restoring && shouldOfferFullscreen(),
    };
  });
  const { offerFullscreen } = route;
  const [assets, setAssets] = useState<string[]>([]);
  const [status, setStatus] = useState<Record<string, ArtworkStatus>>({});
  const stage = useRef<HTMLDivElement>(null);
  const emblem = useRef<HTMLImageElement>(null);
  const loaded = useRef(new Set<string>());
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>("intro");
  const packReady = assets.length > 0;
  const acceptPack = useCallback(() => {
    // Resolve optional files only once the installed pack has supplied its URLs.
    const files = entryArtwork(route.invited, route.restoring);
    setStatus(Object.fromEntries(files.map((src) => [src, "pending"])));
    setAssets(files);
  }, [route]);
  const failures = Object.values(status).filter((s) => s === "failed").length;
  const complete = Object.values(status).filter((s) => s === "loaded").length;
  const pending =
    !packReady || Object.values(status).some((s) => s === "pending");
  const revealDuration = motionDuration(
    route.restoring ? ENTRY_MOTION.reduced : ENTRY_MOTION.reveal,
  );

  useEffect(() => {
    if (packReady) gameAudio.preload();
  }, [packReady]);
  useEffect(() => {
    const timer = setTimeout(
      () => setPhase("pack"),
      offerFullscreen ? motionDuration(ENTRY_MOTION.intro) : 0,
    );
    return () => clearTimeout(timer);
  }, [offerFullscreen]);
  useEffect(() => {
    if (phase === "pack" && packReady) setPhase("loading");
  }, [phase, packReady]);
  useEffect(() => {
    if (!packReady) return;
    const controller = new AbortController();
    // Optional expansion artwork must not block the base game.
    void prepareTaskForce(controller.signal).catch((err) => {
      if (!controller.signal.aborted)
        console.warn("特勤小组牌面校订加载失败", err);
    });
    for (const src of assets) {
      if (loaded.current.has(src)) continue;
      // Decode the same element that stays on screen through the whole intro.
      const image =
        src === ENTRY_EMBLEM ? (emblem.current ?? undefined) : undefined;
      void decodeArtwork(src, controller.signal, image).then((ok) => {
        if (controller.signal.aborted) return;
        if (ok) loaded.current.add(src);
        setStatus((value) => ({ ...value, [src]: ok ? "loaded" : "failed" }));
      });
    }
    return () => controller.abort();
  }, [assets, attempt, packReady]);
  useEffect(() => {
    // Animation and resource readiness are separate gates; progress stays factual.
    if (phase === "loading" && !pending) setPhase("settling");
  }, [phase, pending]);
  useEffect(() => {
    if (phase !== "settling") return;
    if (!offerFullscreen && !failures) {
      setPhase("revealing");
      return;
    }
    // Cached images can finish in the very first frame. Wait for the actual
    // fill transition and stamp before letting the dialog take focus.
    let cancelled = false;
    const animations = stage.current?.getAnimations?.({ subtree: true }) ?? [];
    const finishing = animations.filter(
      (a) =>
        a.playState === "running" &&
        Number.isFinite(a.effect?.getComputedTiming().endTime),
    );
    let timer: ReturnType<typeof setTimeout>;
    const minimum = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, motionDuration(ENTRY_MOTION.settle));
    });
    void Promise.allSettled([
      minimum,
      ...finishing.map((a) => a.finished),
    ]).then(() => {
      if (!cancelled) setPhase("choice");
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [phase, failures, offerFullscreen]);
  useEffect(() => {
    if (phase !== "revealing") return;
    try {
      sessionStorage.setItem(FULLSCREEN_PROMPT_KEY, "1");
    } catch {
      /* This visit can continue. */
    }
    const timer = setTimeout(() => setPhase("ready"), revealDuration);
    return () => clearTimeout(timer);
  }, [phase, revealDuration]);

  function retry() {
    setStatus((value) =>
      Object.fromEntries(
        Object.entries(value).map(([src, state]) => [
          src,
          state === "failed" ? "pending" : state,
        ]),
      ),
    );
    setPhase("loading");
    setAttempt((value) => value + 1);
  }
  return {
    phase,
    emblem,
    emblemStatus: status[ENTRY_EMBLEM],
    packReady,
    acceptPack,
    failures,
    complete,
    pending,
    offerFullscreen,
    revealDuration,
    total: assets.length,
    progress: packReady ? Math.round((complete / assets.length) * 100) : 0,
    stage,
    fullIntro: offerFullscreen && phase === "intro",
    retry,
    reveal: () => setPhase("revealing"),
  };
}
