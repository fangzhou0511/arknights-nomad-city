import { Workshop } from "./Workshop.tsx";
import type { CSSProperties, ComponentProps } from "react";
import { ExpeditionPermit } from "./ExpeditionPermit.tsx";
import { useState } from "react";
import { DuskCover, InkIcon, District } from "./DuskCover.tsx";
import { Modal } from "./Modal.tsx";
import { useOwnGames } from "./MyGames.tsx";
import { GameLibrary } from "./GameLibrary.tsx";
import { useHomeScene } from "../useHomeScene.ts";
import { ENTRY_MOTION } from "../entry-motion.ts";
import { ExpeditionShortcuts } from "./ExpeditionShortcuts.tsx";
import { FoundersDisplay } from "./FoundersDisplay.tsx";
import { FrontierPostcard } from "./FrontierPostcard.tsx";
import { PhonePages } from "./PhonePages.tsx";

export function ExpeditionAtmosphere() {
  return (
    <div className="expedition-atmosphere" aria-hidden="true">
      <div className="expedition-landscape" />
      <div className="expedition-grain" />
      <div className="expedition-dust">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <i key={i} />
        ))}
      </div>
    </div>
  );
}

type Props = Omit<
  ComponentProps<typeof ExpeditionPermit>,
  "games" | "joinDock"
> & {
  onLookup: () => void;
  onSound: () => void;
  onRules: () => void;
  onDefaults: (ids: string[]) => void;
  onGuide: () => void;
  onPractice: () => void;
  paused?: boolean;
  initialLobby?: boolean;
};

/** Scene changes are presentation only. App owns room requests and form values. */
export function ExpeditionEntry({
  onDefaults,
  onGuide,
  onLookup,
  onSound,
  onRules,
  onPractice,
  paused,
  initialLobby,
  ...permit
}: Props) {
  const { scene, moving, arriving, hidden, start, change, motion, busy } =
    useHomeScene(permit.code, permit.loading, initialLobby);
  const games = useOwnGames();
  const [library, setLibrary] = useState(false);
  const [founders, setFounders] = useState(false);
  const [joinDock, setJoinDock] = useState<HTMLDivElement | null>(null);
  return (
    <main
      className={`departure-entry departure-stage dusk-entry home-scene-${scene} ${moving ? "is-changing" : ""} ${arriving ? "is-arriving" : ""}`}
      data-scene={scene}
      data-paused={paused || hidden || undefined}
      style={
        {
          "--home-switch-ms": `${ENTRY_MOTION.scene}ms`,
          "--home-arrive-ms": `${ENTRY_MOTION.reveal}ms`,
        } as CSSProperties
      }
    >
      <section
        className="home-scene home-hero"
        aria-labelledby="departure-title"
        inert={scene !== "hero" || busy}
        aria-hidden={scene !== "hero"}
        data-motion={motion("hero")}
      >
        <DuskCover
          active={
            scene === "hero" && !paused && !hidden && !library && !founders
          }
        />
        <h1 id="departure-title" className="cover-heading">
          明日方舟 游城拓荒
        </h1>
        <button
          className="dusk-district"
          aria-label="企业家档案"
          aria-haspopup="dialog"
          onClick={() => setFounders(true)}
        >
          <District />
          <span>
            哥伦比亚<small>企业家档案</small>
          </span>
        </button>
        <nav aria-label="启程" className="dusk-menu">
          <button
            ref={start}
            className="dusk-launch"
            aria-label="开始拓荒"
            onClick={() => change("lobby")}
          >
            开始拓荒 <InkIcon name="arrow" />
          </button>
          {permit.onResumeGame && (
            <button onClick={() => setLibrary(true)} aria-haspopup="dialog">
              <InkIcon name="archive" />
              我的对局<i>›</i>
            </button>
          )}
          <button
            className="shortcut-practice"
            aria-label="实操演习"
            onClick={onPractice}
          >
            <InkIcon name="practice" />
            实操练习<i>›</i>
          </button>
          <Workshop onSave={onDefaults} />
        </nav>
        <ExpeditionShortcuts {...{ onGuide, onLookup, onSound, onRules }} />
        {library && permit.onResumeGame && (
          <GameLibrary
            games={games}
            onOpen={permit.onResumeGame}
            onClose={() => setLibrary(false)}
          />
        )}
        {founders && (
          <Modal
            title="企业家档案"
            className="founders-window"
            paged={false}
            onClose={() => setFounders(false)}
          >
            <FoundersDisplay />
          </Modal>
        )}
      </section>
      <section
        className="home-scene home-lobby"
        aria-label={
          import.meta.env.MODE === "android" ? "本机大厅" : "联机大厅"
        }
        inert={scene !== "lobby" || busy}
        aria-hidden={scene !== "lobby"}
        data-motion={motion("lobby")}
      >
        <div className="lobby-story">
          <div className="district-title">
            <District />
            哥伦比亚拓荒区
          </div>
          <FrontierPostcard oripathy={permit.oripathy} />
          {!permit.code && <div ref={setJoinDock} className="join-dock" />}
          <button
            className="subtle-button lobby-return"
            disabled={permit.loading || busy}
            onClick={() => (permit.code ? permit.onHome() : change("hero"))}
          >
            ← 返回主视觉
          </button>
        </div>
        <div className="permit-folio">
          <span className="permit-folder-tab" aria-hidden="true">
            拓荒许可
          </span>
          <PhonePages
            className="permit-pages"
            label="拓荒许可"
            pageKey={permit.code || "create"}
          >
            <ExpeditionPermit {...permit} games={games} joinDock={joinDock} />
          </PhonePages>
        </div>
      </section>
      <div className="home-scene-index" aria-label="首页场景">
        <button
          aria-label="主视觉"
          aria-current={scene === "hero" ? "step" : undefined}
          disabled={busy || permit.loading}
          onClick={() => (permit.code ? permit.onHome() : change("hero"))}
        >
          01 <span>启程</span>
        </button>
        <i />
        <button
          aria-label="联机大厅"
          aria-current={scene === "lobby" ? "step" : undefined}
          disabled={busy || permit.loading}
          onClick={() => change("lobby")}
        >
          02 <span>集结</span>
        </button>
      </div>
      <div className="home-shutter" aria-hidden="true">
        <i />
        <i />
      </div>
    </main>
  );
}
