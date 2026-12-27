import {
  lazy,
  Suspense,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { ask } from "../components/Ask.tsx";
import {
  scenarioNotes,
  type ModuleDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import {
  LIMITS,
  packHash,
  type CardPack,
  type Problem,
} from "../../../../packages/rules/src/mods/pack.ts";
import { packsOf } from "../../../../packages/rules/src/mods/register.ts";
import { ruleDifferences } from "../../../../packages/rules/src/scenario.ts";
import { gameAudio } from "../audio.ts";
import { shelf } from "../card-packs.ts";
import { ErrorBoundary } from "../components/ErrorBoundary.tsx";
import { Modal } from "../components/Modal.tsx";
import { cardPackOf, planInstall, library } from "../diy.ts";
import { assetUrl } from "../resource-media.ts";
import { AddWindow } from "./AddWindow.tsx";
import { AiReview } from "./AiReview.tsx";
import { AiWindow } from "./AiWindow.tsx";
import {
  desk,
  DeskError,
  markOf,
  newsOf,
  remember,
  useDesk,
  type AiLink,
  type DeskEntry,
} from "./ai-link.ts";
import { useFaceDesk } from "./desk-faces.ts";
import { runTest, type SavedTest, type TrialScope } from "./bench.ts";
import { prepareTrial, trialPack, trialSubject } from "./trial-scope.ts";
import { TrialCards } from "./TrialCards.tsx";
import { DependencyReport } from "./DependencyReport.tsx";
import { linkedCards } from "./dependencies.ts";
import { withoutMarks } from "./block-edit.ts";
import { EffectEditor, type EffectHandle } from "./Blocks.tsx";
import { comparePacks, summary } from "./changes.ts";
import {
  clipboard,
  clipCards,
  favourites,
  placeCards,
  placeSkill,
  type CardClip,
  type Clip,
} from "./clip.ts";
import {
  FindWindow,
  KeysWindow,
  PublishWindow,
  VersionWindow,
} from "./desk-windows.tsx";
import {
  checkDraft,
  draftFile,
  finishDraft,
  readBrought,
  type Brought,
} from "./draft-file.ts";
import { EditingProvider, Text, type Editing } from "./fields.tsx";
import { followWords, keepNames } from "./follow-words.ts";
import { Face, Notes } from "./Forms.tsx";
import { lastTry } from "./last-try.ts";
import { MapEditor, MapPicture } from "./MapEditor.tsx";
import { AskWindow, useMenu, type MenuItem, type Question } from "./Menu.tsx";
import {
  adopt,
  at,
  goodsIn,
  newId,
  newCard,
  packSize,
  placeWords,
  put,
  slotsOf,
  type Draft,
  type Kind,
} from "./model.ts";
import {
  LooseSkills,
  SkillHead,
  SentenceForm,
  SkillPages,
  SkillTabs,
} from "./Skills.tsx";
import { combos } from "./combos.ts";
import { usePins, useRolePins } from "./Pins.tsx";
import { PINS } from "./pins.ts";
import {
  openTab,
  pasteSkill,
  sideOfSkill,
  skillsOf,
  type Skill,
} from "./skills.ts";
import { sentenceOf } from "./sentence.ts";
import { AlsoHere, cardPane, Hand, useRoomy, type Go } from "./CardPane.tsx";
import {
  DILEMMA,
  dilemmaPath,
  ROUNDS,
  settleSide,
  sharedBlocks,
  sideName,
  sidePath,
  type SideOf,
} from "./dilemma.ts";
import { FaceList, FaceWindow } from "./FaceEditor.tsx";
import {
  cardAt,
  cardsOf,
  dilemmaCard,
  NOTES,
  sideOfTab,
  sideTab,
  tabAt,
} from "./hand.ts";
import { tightWords } from "./FaceEditor.tsx";
import {
  adviceFor,
  cardPictures,
  printSheets,
  type Advice,
} from "./pictures.ts";
import { saveFile } from "./save-file.ts";
import { StudioGuide, useStudioGuide, type GuideAction } from "./StudioGuide.tsx";
import { studioPulse, useStudioFeedback } from "./StudioFeedback.tsx";
import { SkillBookWindow } from "./SkillBookWindow.tsx";
import { Shelf, useDrop } from "./Shelf.tsx";
import { TableWindow } from "./TableWindow.tsx";
import { useDraftSave } from "./useDraftSave.ts";
import { advice as logicAdvice, sourcePath } from "./inspector.ts";
import { keepVersion } from "./versions.ts";
import { nameCompanies, nameGoods, nameParts, plain } from "./words.ts";
import "../workshop.css";
import "./creator.css";
import {
  ProjectTree,
  ProjectMedia,
  useProjectDesk,
  destinationFor,
  destinationTab,
  type Destination,
} from "./ProjectTree.tsx";
import "./project-tree.css";
import {
  WorkspaceMode,
  WorkspaceSteps,
  WorkspaceTabs,
  pageIdentity,
  useWorkspace,
  validLocation,
} from "./Workspace.tsx";
import "./workspace.css";

const ProjectWizard = lazy(() => import("./ProjectWizard.tsx"));
const ProjectIndex = lazy(() => import("./ProjectIndex.tsx"));
const AssetLibrary = lazy(() => import("./AssetLibrary.tsx").then(m=>({default:m.AssetLibrary})));
const ProjectGraph = lazy(() => import("./ProjectGraph.tsx").then(m=>({default:m.ProjectGraph})));
const CampaignEditor = lazy(() => import("./CampaignEditor.tsx").then(m=>({default:m.CampaignEditor})));
const Playbook = lazy(() => import("./Playbook.tsx").then(m=>({default:m.Playbook})));
const DesignStudio = lazy(() => import("./DesignStudio.tsx"));
const Bench = lazy(() => import("./Bench.tsx"));
const NO_CARDS = "cards";

/** The creator: a shelf of drafts, a desk for one pack, a table to try it. */
export default function Creator({
  phone,
  onExit,
  onTable,
}: {
  phone: boolean;
  onExit: () => void;
  onTable: (open: boolean) => void;
}) {
  const [open, setOpen] = useState<Draft | null>(null);
  const [startProject, setStartProject] = useState("");
  useEffect(() => {
    void clipboard.load().catch(() => {});
    void favourites.load().catch(() => {});
    void combos.load().catch(() => {});
    // Another tab may have copied something meanwhile.
    const back = () => {
      for (const kept of [clipboard, favourites, combos])
        void kept.load().catch(() => {});
    };
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, []);
  if (!open) return (
    <Shelf
      phone={phone}
      onExit={onExit}
      onOpen={(draft) => { setStartProject(""); setOpen(draft); }}
      onProject={(draft) => { setStartProject(draft.id); setOpen(draft); }}
    />
  );
  return (
    <ErrorBoundary key={open.id} label="这份草稿" onClose={() => setOpen(null)}>
      <Desk
        draft={open}
        startProject={open.id === startProject}
        phone={phone}
        onClose={() => setOpen(null)}
        onLeave={onExit}
        onOpen={setOpen}
        onTable={onTable}
      />
    </ErrorBoundary>
  );
}

/** Steps back outlast a look at the shelf, and so does the open place. */
const steps = new Map<
  string,
  { pack: CardPack; past: CardPack[]; future: CardPack[] }
>();
const PLACES = "nomad:creator-places";
type Place = {
  id: string;
  card: number;
  module?: string;
  tab: string;
  identity?: string;
  side?: string;
};
function places(): Place[] {
  try {
    const all = JSON.parse(localStorage.getItem(PLACES) ?? "[]");
    return Array.isArray(all) ? all : [];
  } catch {
    return [];
  }
}
const trialMemory = (draft: string, card: string, scope?: TrialScope) =>
  draft +
  "/" +
  card +
  (scope
    ? "/" + JSON.stringify([[...scope.cards].sort(), [...scope.outside].sort()])
    : "");
const RECOVERY_INTERVAL = 2 * 60 * 1000;
type Tab = "face" | "notes" | string;
function Desk({
  startProject,
  draft,
  phone,
  onClose,
  onLeave,
  onOpen,
  onTable,
}: {
  draft: Draft;
  startProject: boolean;
  phone: boolean;
  onClose: () => void;
  onLeave: () => void;
  onOpen: (draft: Draft) => void;
  onTable: (open: boolean) => void;
}) {
  const [pack, setPack] = useState(draft.pack);
  const [tests, setTests] = useState(draft.tests ?? []);
  const [released, setReleased] = useState(draft.released);
  const [ai, setAi] = useState(draft.ai);
  const [history] = useState(() => {
    const cached = steps.get(draft.id);
    return cached && JSON.stringify(cached.pack) === JSON.stringify(draft.pack)
      ? cached
      : undefined;
  });
  const [past, setPast] = useState(history?.past ?? []);
  const [future, setFuture] = useState(history?.future ?? []);
  const [before] = useState(() => places().find((v) => v?.id === draft.id));
  const [chosen, setChosen] = useState(() => {
    if (before?.module)
      return Math.max(
        0,
        draft.pack.cards.findIndex((v) => v.id === before.module),
      );
    return before && draft.pack.cards[before.card] ? before.card : 0;
  });
  const [tab, setTab] = useState<Tab>(() =>
    typeof before?.tab === "string" &&
    draft.pack.cards[chosen] &&
    (!before.module || draft.pack.cards[chosen].id === before.module) &&
    validLocation(
      draft.pack.cards[chosen],
      before.tab,
      before.identity,
      before.side,
    )
      ? before.tab
      : "face",
  );
  /** A block to show, once its effect is open. */
  const [focus, setFocus] = useState<{ path: string; field?: string }>();
  /** Which group of effects the tabs show, when there are too many. */
  const [part, setPart] = useState("");
  const [buildingProject, showProjectWizard] = useState(startProject);
  const [adding, setAdding] = useState<Kind | true | null>(
    draft.pack.cards.length ? null : true,
  );
  const [dressing, setDressing] = useState<{
    path: string;
    half?: "a" | "b";
  } | null>(null);
  const [checking, setChecking] = useState(false);
  /** The window that tells an AI what to change. */
  const [telling, setTelling] = useState(false);
  const [about, setAbout] = useState(false);
  const [choosingTrial, chooseTrial] = useState(false);
  const [playing, setPlaying] = useState<{
    scope?: TrialScope;
    def: ModuleDef;
    hash: string;
    source: ModuleDef;
  }>();
  const [status, setStatus] = useState("");
  const [offer, setOffer] = useState<{ label: string; run: () => void }>();
  const [tool, setTool] = useState<
    "versions" | "find" | "project" | "table" | "keys" | null
  >(null);
  const [same, setSame] = useState<{
    old: CardPack;
    next: CardPack;
    plan: ReturnType<typeof planInstall>;
    source: typeof snapshot;
  }>();
  const [brought, setBrought] = useState<Brought[]>([]);
  const [asking, setAsking] = useState<Question | null>(null);
  const [menu, openMenu] = useMenu();
  const project = useProjectDesk(draft.id);
  const [media, setMedia] = useState(false);
  const [libraryOpen, showLibrary] = useState(false);
  const [studioTool, openStudio] = useState<
    "assets" | "graph" | "playbook" | "campaign" | "design"
  >();
  const closeStudio = () => openStudio(undefined);
  const [anchor, point] = useState<{
    id: string;
    target: Destination;
    quest?: number;
    back?: string;
  }>();
  const work = useRef<HTMLElement>(null);
  const def = pack.cards[chosen] as ModuleDef | undefined;
  // A button for both sides stays with the one it was opened from.
  const [nearby, setNearby] = useState<SideOf | undefined>(() =>
    before?.side ? sideOfTab(def, before.side) : undefined,
  );
  const side = sideOfSkill(def, tab, nearby);
  useEffect(() => {
    if (nearby !== side) setNearby(side);
  }, [nearby, side]);
  const guide = useStudioGuide(draft.id);
  const workspace = useWorkspace(
    draft.id,
    pack,
    def,
    tab,
    side,
    work,
    !!playing,
    !!focus ||
      !!(
        anchor &&
        anchor.id === def?.id &&
        destinationTab(anchor.target) === tab
      ),
  );
  const identity = def && pageIdentity(def, tab);
  const currentSide = side && sideTab(side);
  function jump(target: Destination) {
    if (!def) return;
    const next = destinationTab(target);
    point({
      id: def.id,
      target,
      back:
        tab !== next ? tab : anchor?.id === def.id ? anchor.back : undefined,
    });
    setFocus(undefined);
    setTab(next);
    project.closeSmall();
  }
  useLayoutEffect(() => {
    if (
      !anchor ||
      anchor.id !== pack.cards[chosen]?.id ||
      destinationTab(anchor.target) !== tab
    )
      return;
    const node = work.current?.querySelector<HTMLElement>(
      '[data-project="' + anchor.target + '"]',
    );
    const detail =
      node instanceof HTMLDetailsElement
        ? node
        : node?.querySelector("details");
    if (!node || !detail) return;
    detail.open = true;
    const quest =
      anchor.quest === undefined
        ? null
        : detail.querySelector<HTMLDetailsElement>(
            '[data-quest-index="' + anchor.quest + '"]',
          );
    if (quest) quest.open = true;
    (quest ?? detail).querySelector("summary")?.focus({ preventScroll: true });
    (quest ?? node).scrollIntoView({ block: "start", inline: "nearest" });
  }, [anchor, tab, chosen]);
  useEffect(() => {
    if (!project.compact || !project.open) return;
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !document.querySelector("dialog[open],.mk-menu")
      )
        project.display(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [project.open, project.compact]);
  const effect = useRef<EffectHandle | null>(null);
  const roomy = useRoomy();
  /** Something new in the status line, with a button if it can be undone. */
  const tell = (text: string, next?: { label: string; run: () => void }) => {
    setStatus(text);
    setOffer(next);
  };
  const lastEdit = useRef({ path: "", at: 0 });
  const base = `cards.${chosen}`;

  useEffect(() => {
    steps.set(draft.id, { pack, past, future });
    // Pictures make many steps heavy; only the last few drafts keep theirs.
    if (steps.size > 4) steps.delete(steps.keys().next().value!);
  }, [pack, past, future]);
  useEffect(() => {
    const rest = places().filter((v) => v && v.id !== draft.id);
    try {
      localStorage.setItem(
        PLACES,
        JSON.stringify(
          [
            {
              id: draft.id,
              card: chosen,
              module: def?.id,
              tab,
              identity,
              side: currentSide,
            },
            ...rest,
          ].slice(0, 30),
        ),
      );
    } catch {
      // Only a convenience.
    }
  }, [chosen, tab, def?.id, identity, currentSide]);
  /** When the desk last kept a version by itself. */
  const lastKept = useRef(0);
  /** When the contents last changed; putting them out is no change. */
  const changedAt = useRef(draft.updated);
  const seen = useRef({ pack, tests });
  if (seen.current.pack !== pack || seen.current.tests !== tests) {
    seen.current = { pack, tests };
    changedAt.current = Date.now();
  }
  const snapshot = useMemo(
    () => ({
      id: draft.id,
      pack,
      tests,
      released,
      ai,
      updated: changedAt.current,
    }),
    [draft.id, pack, tests, released, ai],
  );
  const keep = useRef(snapshot);
  keep.current = snapshot;
  const {
    saveStatus: saveState,
    store,
    leave,
    conflict,
    saveCopy,
    savedAgo,
  } = useDraftSave(keep, draft, onOpen);
  const saveStatus = saveState === "已保存" ? savedAgo : saveState;
  useStudioFeedback(!playing);
  const blockedSave = useRef(false);
  blockedSave.current = !!conflict || saveStatus === "保存失败";
  const warnRecovery = () => tell("恢复点没有记下来，请先导出草稿");
  const version = (name: string, auto = false, what = keep.current) =>
    !blockedSave.current && what.pack.cards.length
      ? keepVersion(draft.id, name, what.pack, what.tests, auto)
      : Promise.resolve(false);

  function edit(wanted: CardPack, path: string, quiet = false) {
    const next = keepNames(pack, wanted);
    if (quiet) return setPack(next);
    project.record(pack, next);
    if (next.cards.length > pack.cards.length) studioPulse("add");
    const at = Date.now();
    if (pack.cards.length && at - lastKept.current > RECOVERY_INTERVAL) {
      // The state before this change, to come back to.
      void version(lastKept.current ? "自动记的" : "打开时的样子", true).catch(
        warnRecovery,
      );
      lastKept.current = at;
    }
    // Typing in one field is one step back, not one for every letter.
    const same =
      lastEdit.current.path === path &&
      at - lastEdit.current.at < 900 &&
      !!document.activeElement?.matches("input, textarea, [contenteditable]");
    lastEdit.current = { path, at };
    if (!same) setPast((all) => [...all.slice(-99), pack]);
    setFuture([]);
    setPack(next);
    tell("");
  }
  /** A big change: the state before it is kept, and it can be taken back. */
  function change(next: CardPack, why: string, said: string) {
    void version(`${why}之前`, true).catch(warnRecovery);
    edit(next, why);
    lastEdit.current.path = "";
    tell(said, { label: "撤销", run: () => undoRef.current() });
  }
  /** What the desk is known to hold; anything else is still to be sent. */
  const onDesk = useRef<CardPack | null>(null);
  const sending = useRef(false);
  const [clash, setClash] = useState<DeskEntry>();
  const [review, setReview] = useState<Awaited<ReturnType<typeof desk.get>>>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);
  /** Lays the draft as it is now where the AI finds it. */
  async function send(link = keep.current.ai) {
    const what = keep.current.pack;
    if (
      blockedSave.current ||
      !link ||
      sending.current ||
      onDesk.current === what
    )
      return;
    if (markOf(what) === link.mark) return void (onDesk.current = what);
    sending.current = true;
    try {
      const next = await desk.put(link, what);
      onDesk.current = what;
      if (mounted.current)
        setAi((now) =>
          now?.id === next.id ? { ...next, news: now.news } : now,
        );
      else await remember(draft.id, next);
    } catch (e) {
      // Taken off the desk. Anything else shows at the next look.
      if (e instanceof DeskError && e.status === 404) setAi(undefined);
    } finally {
      sending.current = false;
    }
  }
  useEffect(() => {
    if (!ai) return;
    const timer = setTimeout(() => void send(), 1500);
    return () => clearTimeout(timer);
  }, [pack, ai, conflict, saveState]);
  /** Review an incoming revision only when the author requests it. */
  async function takeOver(entry: DeskEntry) {
    if (blockedSave.current) return;
    const from = keep.current.pack;
    try {
      const kept = await desk.get(entry.id);
      // Something was changed here while it was on its way.
      if (blockedSave.current || keep.current.pack !== from || !mounted.current)
        return;
      if (markOf(kept.pack) === markOf(from)) {
        setAi({ id: kept.id, rev: kept.rev, mark: markOf(from) });
        setClash(undefined);
        return tell("内容相同，已同步版本");
      }
      setReview(kept);
    } catch (e) {
      tell(e instanceof Error ? e.message : "没有拿到 AI 改的卡");
    }
  }
  /** Mine stays; the AI's goes among the versions, in case it is wanted. */
  async function keepMine(entry: DeskEntry) {
    try {
      const kept = await desk.get(entry.id);
      if (kept.rev !== entry.rev) {
        setClash({ ...entry, rev: kept.rev, by: kept.by, note: kept.note });
        return tell("对方又更新了内容，请重新核对");
      }
      if (blockedSave.current || !mounted.current) return;
      await keepVersion(draft.id, "AI 改的，没有用", kept.pack, tests, true);
      if (blockedSave.current) return;
      onDesk.current = null;
      const link: AiLink = { id: kept.id, rev: kept.rev, mark: "" };
      setAi(link);
      setClash(undefined);
      await send(link);
    } catch (e) {
      tell(e instanceof Error ? e.message : "没有连上游戏");
    }
  }
  const openedAt = useRef(Date.now());
  useFaceDesk(!phone);
  const there = useDesk(!phone && !conflict, async (list) => {
    if (blockedSave.current) return;
    const fresh = list.find((e) => e.made > openedAt.current && e.by === "ai");
    if (fresh) {
      openedAt.current = fresh.made;
      tell(`AI 送来了「${fresh.name}」，在草稿列表里`);
    }
    const link = keep.current.ai;
    if (!link || sending.current) return;
    const entry = list.find((e) => e.id === link.id);
    if (!entry) return setAi(undefined);
    if (entry.rev === link.rev) return send();
    // Not under the player's hands: a window, a table or a field in use.
    if (
      playing ||
      document.querySelector("dialog[open]") ||
      Date.now() - lastEdit.current.at < 3000
    )
      return;
    setClash(entry);
  });
  /** Stays with the side when the open skill is not there in `next`. */
  const stay = (next: CardPack) => {
    if (!def) return choose(0);
    const index = next.cards.findIndex((c) => c.id === def.id);
    if (index < 0)
      return choose(Math.max(0, Math.min(chosen, next.cards.length - 1)));
    const now = next.cards[index];
    if (validLocation(now, tab, identity, currentSide)) {
      if (index !== chosen) choose(index, tab);
      return;
    }
    if (!def.expert || !now.expert || pageIdentity(now, tab) !== identity)
      return choose(index);
    const half = side;
    const i = skillsOf(def, half).findIndex((v) => v.tab === tab);
    const here = skillsOf(now, half);
    if (i < 0 || here.some((v) => v.tab === tab)) return choose(index);
    choose(index, here[Math.min(i, here.length - 1)]?.tab ?? "face");
  };
  const undo = () => {
    const back = past.at(-1);
    if (!back) return;
    setPast(past.slice(0, -1));
    setFuture([pack, ...future]);
    setPack(back);
    stay(back);
    lastEdit.current.path = "";
    setOffer(undefined);
  };
  const undoRef = useRef(undo);
  undoRef.current = undo;
  const redo = () => {
    const [next, ...rest] = future;
    if (!next) return;
    setFuture(rest);
    setPast([...past, pack]);
    setPack(next);
    stay(next);
  };
  useEffect(() => {
    if (playing) return;
    const keys = (e: KeyboardEvent) => {
      const windows = document.querySelectorAll("dialog[open], .mk-menu");
      const key = e.key.toLowerCase();
      // Beside a card one may still take a change back.
      const studio =
        windows.length === 1 &&
        windows[0].matches(".mk-studio") &&
        (e.ctrlKey || e.metaKey) &&
        ["z", "y"].includes(key);
      if (windows.length && !studio) return;
      const writing = (e.target as HTMLElement).matches?.(
        "input:not([type=range], [type=color], [type=checkbox]), textarea",
      );
      if (!(e.ctrlKey || e.metaKey)) {
        if (key !== "?" || writing) return;
        setTool("keys");
      } else if (key === "s") void keepNow();
      else if (key === "f" && e.shiftKey) {
        if (writing || (e.target as HTMLElement).closest?.("select, [contenteditable]")) return;
        project.closeSmall();
        setTool("project");
      } else if (key === "f") setTool("find");
      else if (key === "enter") void play();
      // A text field has an undo of its own.
      else if (writing) return;
      else if (key === "z" && !e.shiftKey) undo();
      else if (key === "y" || (key === "z" && e.shiftKey)) redo();
      else return;
      e.preventDefault();
    };
    const paste = (e: ClipboardEvent) => {
      if (
        document.querySelector("dialog[open]") ||
        (e.target as HTMLElement).matches?.(
          "input, textarea, [contenteditable]",
        )
      )
        return;
      const list = e.clipboardData?.files;
      if (list?.length) return void openFiles([...list]);
      const text = e.clipboardData?.getData("text/plain").trim() ?? "";
      e.preventDefault();
      if (!/^\{"format":"nomad-/.test(text)) return pasteClip(clipboard.get());
      try {
        const got = readBrought(text);
        if (got.clip) pasteClip(got.clip);
        else offerCards(got.packs);
      } catch (problem) {
        tell(problem instanceof Error ? problem.message : "贴不进来");
      }
    };
    window.addEventListener("keydown", keys);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("keydown", keys);
      window.removeEventListener("paste", paste);
    };
  });
  async function keepNow() {
    if (!(await store())) return;
    if (mounted.current) studioPulse("save");
    const done = await version("自己记的").catch(() => null);
    tell(
      done === null
        ? "版本没有记下来，浏览器的空间可能不够"
        : done
          ? "记下了这个版本，在「版本」里能找到"
          : "和上一个版本一样，不用再记",
    );
  }
  const offerCards = (packs: Brought[]) => {
    if (!packs.length) return;
    setBrought(packs);
    setAdding(true);
  };
  async function openFiles(files: File[]) {
    const packs: Brought[] = [];
    const wrong: string[] = [];
    for (const f of files)
      try {
        const got = readBrought(await f.text());
        packs.push(...got.packs);
        if (got.clip) pasteClip(got.clip);
      } catch (e) {
        wrong.push(`${f.name}：${e instanceof Error ? e.message : "打不开"}`);
      }
    if (wrong.length) tell(wrong.join("；"));
    offerCards(packs);
  }
  const [over, dropping] = useDrop((files) => void openFiles(files));
  function pasteClip(clip: Clip | null) {
    if (!clip) return tell("还没有复制过卡或积木");
    if (clip.kind === "skill") {
      if (!def?.expert)
        return tell("复制的是企业家的技能：先点开一张企业家牌或抉择牌");
      const placed = placeSkill(pack, def, clip);
      if (placed.problem) return tell(placed.problem);
      const next = pasteSkill(placed.def, side, placed.skill);
      change(
        put(placed.pack, base, followWords(def, next.def)),
        "粘贴技能",
        side ? `技能已贴到${sideName(side)}` : "技能已贴到企业家牌",
      );
      return setTab(next.tab);
    }
    if (clip.kind === "blocks")
      return effect.current
        ? effect.current.paste(clip)
        : tell("复制的是积木：先点开一处效果，再粘贴");
    bring(clip);
  }
  function bring(clip: CardClip) {
    try {
      const next = placeCards(pack, clip);
      const n = clip.cards.length;
      change(
        next,
        "加卡",
        n > 1 ? `加进来 ${n} 项` : `加进来「${clip.cards[0].name}」`,
      );
      choose(pack.cards.length);
    } catch (e) {
      tell(e instanceof Error ? e.message : "贴不进来");
    }
  }

  const settled = useDeferredValue(pack);
  const problems = useMemo<Problem[]>(() => checkDraft(settled), [settled]);
  const real = problems.filter((p) => p.at !== NO_CARDS);
  const affected = useMemo(() => new Set(problems.flatMap(p => {
    const match = /^cards\.(\d+)(?:\.|$)/.exec(p.at);
    return match ? [Number(match[1])] : [];
  })), [problems]);
  const troubled = (i: number) => affected.has(i);
  const editing: Editing | null = def
    ? {
        draftId: draft.id,
        pack,
        def,
        base,
        goTo,
        history: {
          undo: past.length ? () => undo() : undefined,
          redo: future.length ? () => redo() : undefined,
        },
        problems,
        phone,
        say: (text) => tell(text),
        set: (path, value, quiet) => {
          const next = put(pack, path ? `${base}.${path}` : base, value);
          // The words on the card keep up with what its skills do.
          const card = at(next, base) as ModuleDef;
          const said = followWords(def, card);
          edit(said === card ? next : put(next, base, said), path, quiet);
        },
        addPicture: (name, data) => {
          const plain = name.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
          // Names in front of which "auto-" stands are for drawn faces.
          let key = plain.replace(/^auto-/, "own-") || "picture";
          const all = { ...pack.images, ...pending.current };
          for (let n = 2; all[key] && all[key] !== data; n++)
            key = `${plain.replace(/^auto-/, "own-") || "picture"}-${n}`;
          pending.current = { ...pending.current, [key]: data };
          return key;
        },
        change,
        openFace: (path, half) => setDressing({ path, half }),
        addSound: (name, data) => {
          heard.current = { ...heard.current, [name]: data };
          return name;
        },
      }
    : null;
  // A new picture and the card that shows it go in as one change.
  const pending = useRef<Record<string, string>>({});
  const heard = useRef<Record<string, string>>({});
  nameGoods(Object.fromEntries(goodsIn(pack).map((v) => [v.id, v.name])));
  nameCompanies(pack.cards);
  nameParts(pack.cards[chosen]);
  if (editing) {
    const { set } = editing;
    editing.set = (path, value, quiet) => {
      const extra = pending.current;
      const sounds = heard.current;
      if (!Object.keys({ ...extra, ...sounds }).length)
        return set(path, value, quiet);
      pending.current = {};
      heard.current = {};
      edit(
        {
          ...put(pack, path ? `${base}.${path}` : base, value),
          images: { ...pack.images, ...extra },
          ...(Object.keys(sounds).length
            ? { sounds: { ...pack.sounds, ...sounds } }
            : {}),
        },
        path,
      );
    };
  }

  function choose(i: number, next: Tab = "face") {
    project.closeSmall();
    point(undefined);
    setChosen(i);
    setTab(next);
    setFocus(undefined);
  }
  function add(card: ModuleDef) {
    const next = adopt(pack, card);
    edit({ ...pack, cards: [...pack.cards, next] }, "add");
    choose(pack.cards.length);
    setAdding(null);
  }
  function goTo(path: string) {
    const found = /^cards\.(\d+)(?:\.(.*))?$/.exec(path);
    if (!found) return setAbout(true);
    setTool(null);
    const card = pack.cards[Number(found[1])];
    const rest = found[2] ?? "";
    const to = card ? tabAt(card, rest) : "face";
    choose(Number(found[1]), to);
    const target = card && destinationFor(card, rest);
    if (target && destinationTab(target) === to) {
      const quest = /^scenario\.quests\.(\d+)/.exec(rest);
      point({
        target,
        id: card.id,
        quest: quest ? Number(quest[1]) : undefined,
      });
    }
    const side = sideOfTab(card, to);
    const home = side ? sidePath(card, side) : to;
    if (!rest.startsWith(`${home}.`)) return;
    // The innermost block or option on the way there.
    const parts = rest.slice(home.length + 1).split(".");
    for (let n = parts.length; n > 0; n--) {
      const path = [home, ...parts.slice(0, n)].join(".");
      if (/^\d+$/.test(parts[n - 1]) && !/\.answers?\./.test(path)) {
        const v = at(card, path);
        if (
          v?.do ||
          (v && parts[n - 2] === "options" && !isTogether(card, path))
        )
          return setFocus({ path, field: rest });
      }
    }
  }
  /** The finished pack, or `null` with the reason shown. */
  async function finished(from = pack): Promise<CardPack | null> {
    if (!from.cards.length) {
      setStatus("卡包里还没有卡");
      return null;
    }
    const wrong = checkDraft(from);
    if (wrong.length) {
      setChecking(true);
      return null;
    }
    try {
      tell("正在画牌面…");
      const done = await finishDraft(from);
      tell("");
      return done;
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "卡包还不能用");
      return null;
    }
  }
  async function play() {
    if (!def) return;
    // Offer dependencies without making unrelated unfinished cards block a quick trial.
    if (linkedCards(pack, def.id).length > 1) return chooseTrial(true);
    const ready = await finished(trialPack(pack, def.id));
    if (!ready || keep.current.pack !== pack || !mounted.current) return;
    try {
      setPlaying({ ...prepareTrial(ready, def.id), source: def });
      onTable(true);
    } catch (e) {
      tell(e instanceof Error ? e.message : "无法试玩");
    }
  }
  async function playTogether(scope: TrialScope) {
    if (!def) return;
    const game = await trialSubject(pack, def.id, scope);
    if (
      game.notes.length &&
      !(await ask({
        title: "继续按这个组合试玩？",
        text: game.notes.join("。"),
        yes: "继续试玩",
      }))
    )
      return;
    if (!mounted.current || keep.current.pack !== pack)
      throw Error("草稿已更新，请重新选卡");
    chooseTrial(false);
    setPlaying({ ...game, source: def });
    onTable(true);
  }
  async function toWorkshop(approved?: typeof same) {
    const source = approved?.source ?? keep.current;
    const stale = () =>
      !mounted.current || blockedSave.current || keep.current !== source;
    if (stale() || !(await store()) || stale()) {
      setSame(undefined);
      return tell("请先保存草稿，存在冲突时请另存为副本");
    }
    const next = approved?.next ?? (await finished());
    if (!next) return;
    setSame(undefined);
    if (stale()) return tell("草稿已变化，请重新发布");
    try {
      const plan = approved?.plan ?? planInstall([next]);
      const old = plan.updates[0]?.old;
      if (old && !approved) return setSame({ old, next, plan, source });
      const installed = await plan.commit();
      void version("放进工坊", false, source).catch(warnRecovery);
      if (!mounted.current) return;
      studioPulse("publish");
      setReleased({ hash: packHash(next), at: source.updated });
      if (stale()) return tell("刚才的版本已放进工坊。之后的改动尚未发布");
      const what = old ? summary(comparePacks(old, next)) : "";
      tell(
        plan.paused.includes(next.name.trim())
          ? "已放进工坊，原剧本仍启用。要改用这份，请先在工坊停用原剧本"
          : !installed.enabled.includes(next.name.trim())
            ? "已放进工坊，当前未启用。请到工坊开启"
            : old
              ? `已放进工坊，换掉了旧的${what && `：${what}`}`
              : plan.existing.length
                ? "已放进工坊，内容和工坊里的一样"
                : "已放进工坊并启用，回首页创建房间就能用",
      );
    } catch (e) {
      tell(e instanceof Error ? e.message : "放不进工坊");
    }
  }
  const workshop = () => {
    const known = library().find(
      (p) => released && packsOf(p.cards)[0] === released.hash,
    );
    return known && cardPackOf(known);
  };
  async function pictures() {
    tell("正在画…");
    try {
      const files = await cardPictures(withoutMarks(pack), assetUrl);
      if (!Object.keys(files).length) return tell("没有能存成图的牌面");
      const { zipSync } = await import("fflate");
      tell(
        saveFile(
          `${pack.name}-卡图.zip`,
          // PNG files are packed already.
          zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>,
          "application/zip",
        ),
      );
    } catch {
      tell("有一张图画不出来，卡图没有存");
    }
  }
  async function sheets() {
    tell("正在排版…");
    try {
      const { pdf, pages } = await printSheets(withoutMarks(pack), assetUrl);
      if (!pages) return tell("没有能打印的牌面");
      tell(saveFile(`${pack.name}-A4拼版.pdf`, pdf, "application/pdf"));
    } catch {
      tell("有一张图画不出来，拼版没有存");
    }
  }
  const exportDraft = () =>
    tell(saveFile(`${pack.name}-草稿.json`, draftFile([{ pack, tests }])));
  const exports = (): MenuItem[] => [
    {
      label: "卡包",
      hint: "发给别人玩，要先改好全部问题",
      run: async () => {
        const ready = await finished();
        if (!ready) return;
        tell(saveFile(`${ready.name}.json`, JSON.stringify(ready)));
        void version("导出卡包").catch(warnRecovery);
      },
    },
    {
      label: "草稿",
      hint: "没改完也能存，带着测试和备注，换台设备接着改",
      run: exportDraft,
    },
    {
      label: "卡图",
      hint: "每张牌一个 PNG，打成一个压缩包",
      run: () => void pictures(),
    },
    {
      label: "A4 拼版",
      hint: "PDF，牌宽 6.3 厘米，带裁切线。打印时选「实际大小」",
      run: () => void sheets(),
    },
    {
      label: "表格",
      hint: "CSV，可以在 Excel 里批量改完再读回来",
      run: () => setTool("table"),
    },
  ];
  /** Another place in the list for one card. */
  function reorder(from: number, to: number) {
    if (from === to) return;
    const cards = [...pack.cards];
    const [card] = cards.splice(from, 1);
    cards.splice(to, 0, card);
    edit({ ...pack, cards }, "order");
    setChosen(cards.indexOf(pack.cards[chosen]));
  }
  function remove(i: number) {
    const { name } = pack.cards[i];
    change(
      { ...pack, cards: pack.cards.filter((_, n) => n !== i) },
      "删卡",
      `删了「${name}」`,
    );
    if (i === chosen) choose(Math.max(0, chosen - 1));
    else if (i < chosen) setChosen(chosen - 1);
  }
  const copyCard = (i: number) => {
    clipboard.put(clipCards(pack, [pack.cards[i]]));
    tell(`已复制「${pack.cards[i].name}」，可以贴到别的草稿里`);
  };
  const twice = (i: number) => {
    const card = pack.cards[i];
    add({
      ...structuredClone(card),
      name: `${card.name}2`.slice(0, 24),
      replaces: undefined,
    });
  };
  function cardActions(i: number): MenuItem[] {
    const card = pack.cards[i];
    const kin = pack.cards.flatMap((c, n) => (c.kind === card.kind ? [n] : []));
    const spot = kin.indexOf(i);
    const clip = clipboard.get();
    return [
      { label: "复制", hint: "可以贴到别的草稿里", run: () => copyCard(i) },
      clip?.kind === "cards" && {
        label: `粘贴「${clip.cards[0].name}」${clip.cards.length > 1 ? "等" : ""}`,
        run: () => pasteClip(clip),
      },
      !card.replaces && { label: "复制一份", run: () => twice(i) },
      null,
      {
        label: "上移",
        disabled: spot <= 0,
        run: () => reorder(i, kin[spot - 1]),
      },
      {
        label: "下移",
        disabled: spot >= kin.length - 1,
        run: () => reorder(i, kin[spot + 1]),
      },
      null,
      { label: "删除", danger: true, run: () => remove(i) },
    ];
  }
  if (playing)
    return (
      <ErrorBoundary label="试玩台">
        <Suspense
          fallback={<main className="connection-screen">正在摆局面…</main>}
        >
          <Bench
            {...playing}
            draftId={draft.id}
            onLocate={(path) => {
              const where = def === playing.source && sourcePath(def, path);
              setPlaying(undefined);
              onTable(false);
              if (where) goTo(base + "." + where);
              else tell("原积木已变化，请重新试玩");
            }}
            memory={trialMemory(draft.id, playing.def.id, playing.scope)}
            onTried={(what) => lastTry.set(draft.id, what)}
            onAi={
              phone
                ? undefined
                : () => {
                    setPlaying(undefined);
                    onTable(false);
                    setTelling(true);
                  }
            }
            phone={phone}
            onTest={(test) => setTests([...tests, test].slice(-40))}
            onExit={() => {
              setPlaying(undefined);
              onTable(false);
            }}
          />
        </Suspense>
      </ErrorBoundary>
    );
  // The tabs are those of one card; with a single card, all there are.
  const held = def ? cardsOf(def).length : 0;
  const card = def && held > 1 ? cardAt(def, tab) : undefined;
  // Without a side: what the entrepreneur always has, on its own card.
  const always = card === "expert";
  const skills = def && (side || always) ? skillsOf(def, side) : [];
  const skill = skills.find((v) => v.tab === tab);
  const slots = def
    ? slotsOf(def).filter((s) => !card || cardAt(def, s.path) === card)
    : [];
  const wrongAt = (path: string) =>
    real.some(
      (p) => p.at === `${base}.${path}` || p.at.startsWith(`${base}.${path}.`),
    );
  const round = ROUNDS.find((r) => card === dilemmaCard(r));
  const go: Go = (next, path) => {
    setTab(next);
    setFocus(path ? { path } : undefined);
  };
  const written = slots.filter((s) =>
    round
      ? // Its skills are pages beside the text of the side.
        false
      : always &&
          /^expert\.(on|actions|swaps|guest|convert|onMain|scoreChange)\./.test(
            s.path,
          ) &&
          s.path !== DILEMMA
        ? // Its skills have tabs too, unless all there is belongs to sides.
          s.path === tab && !skill
        : s.path === DILEMMA
          ? // What belongs to one side is shown with that side.
            tab === DILEMMA || sharedBlocks(def!).length > 0
          : !s.optional || at(def, s.path) !== undefined,
  );
  const more = slots.filter(
    (s) =>
      !(always && s.path.startsWith("expert.on.")) &&
      !s.path.startsWith("expert.swaps.") &&
      s.optional &&
      s.path !== DILEMMA &&
      at(def, s.path) === undefined,
  );
  const slot = slots.find((s) => s.path === tab);
  // A company with its own operatives has dozens: one card's at a time.
  const groups = [...new Set(written.map((s) => s.group))];
  const crowded = written.length > 7 && groups.length > 1;
  const group = slot?.group ?? (groups.includes(part) ? part : groups[0]);
  const shown = crowded ? written.filter((s) => s.group === group) : written;
  const owner =
    (def && card && cardsOf(def).find((c) => c.id === card)?.label) ??
    def?.name;
  const drawing = !!def?.scenario && /^map(\.|$)/.test(tab);
  const notes = tab === NOTES;
  const face =
    tab === "face" ||
    tab.startsWith("card.") ||
    (!slot && !skill && !drawing && !notes);
  const faceTab = card && card !== NOTES ? `card.${card}` : "face";
  function launchGuide(){
    setAdding(null);
    project.closeSmall();
    guide.begin();
  }
  function guideAction(action:GuideAction){
    project.closeSmall();
    switch(action) {
      case "add":return setAdding(true);
      case "sample":{
        if (pack.cards.length>=LIMITS.cards) return tell("卡包已满");
        const example=newCard(pack,"role");
        const role=example.roles![0];
        role.name=example.name="前线补给员";
        role.strategy=[
          {do:"gain",res:{cash:3}},
          {do:"if",if:"round == 1",then:[{do:"gain",res:{cash:1}}]},
        ];
        role.strategyText="获得 3 金券。第一回合再获得 1 金券。";
        add(example);
        tell("已添加前线补给员，点「引导 · 效果」继续");
        return;
      }
      case "face":return choose(chosen, round?"face":faceTab);
      case "effects":{
        if(def?.scenario)return jump("actions");
        const first=skill?.tab??slot?.path??skills[0]?.tab??written[0]?.path;
        if(first)return choose(chosen,first);
        return jump("commands");
      }
      case "panel":
      case "variables":return jump(action);
      case "theme":return openStudio("design");
      case "graph":return openStudio("graph");
      case "wizard":return showProjectWizard(true);
      case "check":return setChecking(true);
      case "play":return void play();
      case "versions":return setTool("versions");
      case "backup":return exportDraft();
      case "search":return setTool("project");
    }
  }
  const pane =
    def && !face && !notes ? cardPane(def, tab, go, side, skill) : null;
  return (
    <main
      className={`mk mk-desk project-desk ${over ? "mk-over" : ""}`}
      data-workspace={workspace.mode}
      data-directory={
        project.open ? (project.compact ? "drawer" : "pinned") : "closed"
      }
      data-preview={project.preview ? "visible" : "folded"}
      {...dropping}
    >
      <header>
        <button
          type="button"
          aria-label={project.open && project.compact ? "返回编辑" : "返回草稿"}
          onClick={() =>
            project.open && project.compact
              ? project.display(false)
              : void leave(onClose)
          }
        >
          ← <span>草稿</span>
        </button>
        <button
          type="button"
          className="project-toggle"
          aria-expanded={project.open}
          onClick={() => project.display(!project.open)}
        >
          {project.open && project.compact ? "返回编辑" : "☰ 目录"}
        </button>
        <button
          type="button"
          className="mk-name"
          data-saved={saveState === "已保存" ? "" : undefined}
          onClick={() => setAbout(true)}
          title="改卡包的名字和说明"
        >
          <b>{pack.name}</b>
          <small>{saveStatus} ✎</small>
        </button>
        <span role="status">
          {status}
          {offer && (
            <button type="button" onClick={offer.run}>
              {offer.label}
            </button>
          )}
        </span>
        <button
          type="button"
          aria-label="撤销"
          title="撤销（Ctrl+Z）"
          disabled={!past.length}
          onClick={undo}
        >
          ↶
        </button>
        <button
          type="button"
          aria-label="重做"
          title="重做（Ctrl+Y）"
          disabled={!future.length}
          onClick={redo}
        >
          ↷
        </button>
        {!phone && (
          <button
            type="button"
            disabled={!!conflict}
            className="project-optional"
            title="把要改的地方说给自己的 AI"
            onClick={() => setTelling(true)}
          >
            让 AI 改
          </button>
        )}
        <button
          type="button"
          className={real.length ? "mk-wrong" : ""}
          onClick={() => setChecking(true)}
        >
          检查{real.length ? ` ${real.length}` : " ✓"}
        </button>
        <button
          type="button"
          aria-haspopup="menu"
          onClick={(e) => openMenu(e, exports())}
        >
          导出 ▾
        </button>
        <button
          type="button"
          className="project-optional"
          data-sound="none"
          onClick={() => void toWorkshop()}
        >
          放进工坊
        </button>
        <button
          type="button"
          className="mk-red"
          disabled={!def}
          title="试玩这一张，遇到关联时先选卡（Ctrl+Enter）"
          onClick={play}
        >
          ▶ 试玩
        </button>
        <button
          type="button"
          disabled={!def}
          className="project-extra"
          aria-label="联动试玩"
          title="整包、关联卡或手选模组"
          onClick={() => chooseTrial(true)}
        >
          联动
        </button>
      </header>
      {choosingTrial && def && (
        <TrialCards
          pack={pack}
          main={def.id}
          onPlay={playTogether}
          onClose={() => chooseTrial(false)}
        />
      )}
      {conflict || saveStatus === "保存失败" ? (
        <div className="mk-strip" role="alert">
          <span>{conflict || "草稿没有存下来，改动还在这个页面。"}</span>
          {conflict ? (
            <button type="button" onClick={() => void saveCopy()}>
              另存为副本
            </button>
          ) : (
            <button type="button" onClick={() => void store()}>
              重试保存
            </button>
          )}
          <button type="button" onClick={exportDraft}>
            导出草稿
          </button>
        </div>
      ) : clash ? (
        <div className="mk-strip" role="alert">
          <span>
            {clash.by === "ai" ? "AI " : "另一个窗口"}发来了新版，确认后才会应用
            {clash.note && `。它改的是：${clash.note}`}
          </span>
          <button type="button" onClick={() => void takeOver(clash)}>
            对比并选择
          </button>
          <button type="button" onClick={() => void keepMine(clash)}>
            留我的
          </button>
          <small>留我的会先把对方的版本存入历史</small>
        </div>
      ) : ai?.news ? (
        <div className="mk-strip" role="status">
          <span>{ai.news}</span>
          <button type="button" onClick={() => setTool("versions")}>
            看以前的样子
          </button>
          <button
            type="button"
            onClick={() => setAi({ ...ai, news: undefined })}
          >
            知道了
          </button>
        </div>
      ) : null}
      <ProjectTree
        desk={project}
        mode={<WorkspaceMode desk={workspace} close={project.closeSmall} />}
        pack={pack}
        chosen={chosen}
        phone={phone}
        openMenu={openMenu}
        actions={cardActions}
        troubled={troubled}
        pick={choose}
        reorder={reorder}
        add={setAdding}
        jump={jump}
        book={() => showLibrary(true)}
        studio={openStudio}
        ai={!phone && !conflict ? () => setTelling(true) : undefined}
        about={() => setAbout(true)}
        media={() => setMedia(true)}
        check={() => setChecking(true)}
        trial={() => chooseTrial(true)}
        publish={() => void toWorkshop()}
        tools={
          <div className="mk-tree-tools">
            <button type="button" style={{gridColumn:"1 / -1"}} onClick={launchGuide}>
              {guide.active?"继续引导 · "+guide.step:guide.hidden?"重新开始引导":"新手引导"}
            </button>
            <button
              type="button"
              style={{ gridColumn: "1 / -1" }}
              title="项目检索、重命名和版本字段对照（Ctrl+Shift+F）"
              onClick={() => { project.closeSmall(); setTool("project"); }}
            >
              全局检索
            </button>
            <button
              type="button"
              title="在卡包里找，也能全部替换（Ctrl+F）"
              onClick={() => {
                project.closeSmall();
                setTool("find");
              }}
            >
              查找
            </button>
            <button
              type="button"
              title="同一种卡排成表格，成批改数值和文字"
              onClick={() => {
                project.closeSmall();
                setTool("table");
              }}
            >
              表格
            </button>
            <button
              type="button"
              title="看以前的样子，或者回到那时候（Ctrl+S 记一个）"
              onClick={() => {
                project.closeSmall();
                setTool("versions");
              }}
            >
              版本
            </button>
            <button
              type="button"
              title={phone ? "手机操作说明" : "快捷操作（?）"}
              aria-label={phone ? "手机操作说明" : "快捷操作"}
              onClick={() => {
                project.closeSmall();
                setTool("keys");
              }}
            >
              ？
            </button>
          </div>
        }
      />
      {media && <ProjectMedia pack={pack} close={() => setMedia(false)} />}
      {def && editing ? (
        <EditingProvider value={editing}>
          <section ref={work} className="mk-work" key={def.id}>
            {workspace.mode === "simple" && (
              <WorkspaceSteps
                scenario={!!def.scenario}
                stage={
                  checking
                    ? 3
                    : choosingTrial
                      ? 4
                      : face && anchor?.target !== "actions"
                        ? 1
                        : 2
                }
                open={[
                  () => {
                    project.view("卡牌");
                    project.display(true);
                  },
                  () => choose(chosen, round ? "face" : faceTab),
                  () => {
                    if (def.scenario) return jump("actions");
                    const first =
                      skill?.tab ??
                      slot?.path ??
                      skills[0]?.tab ??
                      written[0]?.path;
                    if (first) return choose(chosen, first);
                    const addEffect =
                      work.current?.querySelector<HTMLSelectElement>(
                        '.mk-tabs select[aria-label="加一个技能"],.mk-tabs select[aria-label="加一个时机"]',
                      );
                    if (!addEffect) return jump("commands");
                    addEffect.focus();
                    addEffect.scrollIntoView({
                      block: "nearest",
                      inline: "nearest",
                    });
                    tell("在「＋」菜单中选一个技能或触发时机，再添加效果积木");
                  },
                  () => setChecking(true),
                  () => void play(),
                ]}
              />
            )}
            {workspace.mode === "pro" && (
              <WorkspaceTabs
                desk={workspace}
                visit={(id, path, atSide) => {
                  const i = pack.cards.findIndex((c) => c.id === id);
                  if (i < 0) return;
                  setNearby(
                    atSide ? sideOfTab(pack.cards[i], atSide) : undefined,
                  );
                  choose(i, path);
                }}
              />
            )}

            {card && (
              <Hand
                card={card}
                onPick={(id) => {
                  const next = ROUNDS.find((r) => id === dilemmaCard(r));
                  go(
                    id === NOTES
                      ? NOTES
                      : next
                        ? openTab(def, { round: next, half: side?.half ?? "a" })
                        : `card.${id}`,
                  );
                }}
                troubled={(id) =>
                  real.some(
                    (p) =>
                      p.at.startsWith(`${base}.`) &&
                      cardAt(def, tabAt(def, p.at.slice(base.length + 1))) ===
                        id,
                  )
                }
              />
            )}
            <div className="mk-tabs" role="tablist">
              {guide.active&&<button type="button" className="mk-guide-step" onClick={launchGuide}>引导 · {guide.step}</button>}
              {(face || (pane && roomy)) && (
                <button
                  type="button"
                  className="project-preview"
                  aria-pressed={project.preview}
                  onClick={() => project.showPreview(!project.preview)}
                >
                  {project.preview ? "收起" : "展开"}
                  {face ? "预览" : "侧栏"}
                </button>
              )}
              {anchor?.id === def.id &&
                anchor.back &&
                destinationTab(anchor.target) === tab && (
                  <button
                    type="button"
                    className="project-back"
                    onClick={() => {
                      go(anchor.back!);
                      point(undefined);
                    }}
                  >
                    ← 返回原页
                  </button>
                )}
              {!round && card !== NOTES && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={face}
                  onClick={() => go(faceTab)}
                >
                  {def.scenario ? "内容" : "牌面"}
                </button>
              )}
              {round &&
                (["a", "b"] as const).map((half) => {
                  const here = { round, half };
                  return (
                    <button
                      type="button"
                      role="tab"
                      key={half}
                      aria-selected={side?.half === half}
                      className={
                        skillsOf(def, here).some(
                          (v) =>
                            v.type !== "now" &&
                            wrongAt(v.tab.replace(/\.(do|then)$/, "")),
                        ) ||
                        wrongAt(sidePath(def, here)) ||
                        wrongAt(`${dilemmaPath(round)}.${half}`)
                          ? "bad"
                          : ""
                      }
                      data-sound="none"
                      onClick={() => {
                        if (side?.half !== half) studioPulse("flip");
                        setNearby(here);
                        go(openTab(def, here));
                      }}
                    >
                      {half.toUpperCase()} 面
                    </button>
                  );
                })}
              {card === NOTES && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={notes}
                  onClick={() => go(NOTES)}
                >
                  记录和段落
                </button>
              )}
              {def.scenario && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawing}
                  className={
                    real.some((p) => p.at.startsWith(`${base}.scenario.maps`))
                      ? "bad"
                      : ""
                  }
                  onClick={() => go("map")}
                >
                  地图
                </button>
              )}
              {crowded && (
                <select
                  className="mk-group"
                  aria-label="看哪一部分的效果"
                  value={group}
                  onChange={(e) => {
                    setPart(e.target.value);
                    go(written.find((s) => s.group === e.target.value)!.path);
                  }}
                >
                  {groups.map((g) => (
                    <option key={g} value={g}>
                      {g || "其他"}
                      {real.some((p) =>
                        written.some(
                          (s) =>
                            s.group === g &&
                            p.at.startsWith(`${base}.${s.path}`),
                        ),
                      )
                        ? " !"
                        : ""}
                    </option>
                  ))}
                </select>
              )}
              {always && <SkillTabs tab={tab} go={go} />}
              {shown.map((s) => (
                <button
                  type="button"
                  role="tab"
                  key={s.path}
                  aria-selected={slot === s}
                  className={
                    real.some((p) => p.at.startsWith(`${base}.${s.path}`))
                      ? "bad"
                      : ""
                  }
                  onClick={() => go(s.path)}
                >
                  {!crowded &&
                    s.group &&
                    // With one card's tabs only, its name would say nothing.
                    !(card && /^(roles|facilities|patterns)\./.test(card)) &&
                    ![owner, s.label].includes(s.group) && (
                      <small>{s.group}</small>
                    )}
                  {s.path === DILEMMA ? "几面共用的抉择效果" : plain(s.label)}
                </button>
              ))}
              {more.length > 0 && (
                <select
                  aria-label="加一个时机"
                  value=""
                  onChange={(e) => {
                    editing.set(e.target.value, []);
                    go(e.target.value);
                  }}
                >
                  <option value="" disabled hidden>
                    ＋ 时机
                  </option>
                  {more.map((s) => (
                    <option key={s.path} value={s.path}>
                      {s.group ? `${s.group} · ` : ""}
                      {s.label}
                    </option>
                  ))}
                </select>
              )}
              {!card && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={notes}
                  onClick={() => go(NOTES)}
                >
                  记录和段落
                </button>
              )}
            </div>
            {drawing ? (
              <MapEditor key={tab} focus={tab.slice(4)} />
            ) : face ? (
              <div className="mk-face">
                <div className="mk-forms">
                  <Face key={card} go={go} card={card} />
                  <div className="mk-end">
                    <button
                      type="button"
                      onClick={() => twice(chosen)}
                      hidden={!!def.replaces}
                    >
                      复制这一项
                    </button>
                    <button
                      type="button"
                      className="mk-del"
                      onClick={() => remove(chosen)}
                    >
                      删除这一项
                    </button>
                  </div>
                </div>
                {def.scenario ? (
                  <ScenarioPreview def={def} images={pack.images} />
                ) : (
                  <aside className="mk-preview" aria-label="牌面预览">
                    <FaceList path={card} />
                  </aside>
                )}
              </div>
            ) : notes ? (
              <div className="mk-forms">
                <Notes go={go} onLocate={(path) => goTo(base + "." + path)} />
              </div>
            ) : (
              <div
                className={`mk-one ${pane && roomy && project.preview ? "two" : ""}`}
              >
                {pane &&
                  (roomy && project.preview ? (
                    <aside
                      className="mk-pane"
                      aria-label="这张牌"
                      key={`pane-${side ? sideTab(side) : tab}`}
                    >
                      {pane.body}
                    </aside>
                  ) : (
                    <details
                      className="mk-pane"
                      key={`pane-${side ? sideTab(side) : tab}`}
                    >
                      <summary>{pane.title}</summary>
                      <div>{pane.body}</div>
                    </details>
                  ))}
                {skill ? (
                  <SkillEffect
                    key={tab}
                    side={side}
                    skill={skill}
                    pages={!roomy || !project.preview}
                    def={def}
                    go={go}
                    focus={focus}
                    handle={effect}
                  />
                ) : slot ? (
                  <SlotEditor
                    key={slot.path}
                    slot={slot}
                    def={def}
                    edit={editing}
                    focus={focus}
                    handle={effect}
                    beside={!!pane}
                    go={go}
                  />
                ) : null}
              </div>
            )}
            <nav className="mk-mobile-tools" aria-label="移动端常用操作">
              <button type="button" onClick={()=>setAdding(true)}>＋ 卡牌</button>
              <button type="button" onClick={()=>setTool("project")}>检索</button>
              <button type="button" onClick={()=>guideAction(face?"effects":"face")}>{face?"效果":def.scenario?"内容":"牌面"}</button>
              <button type="button" onClick={()=>setChecking(true)}>检查{real.length?" "+real.length:""}</button>
              <button type="button" onClick={launchGuide}>{guide.active?"引导 · "+guide.step:"引导"}</button>
            </nav>
          </section>
          {studioTool && (
            <ErrorBoundary
              key={studioTool}
              label="项目工具"
              onClose={closeStudio}
            >
              <Suspense fallback={<p role="status">正在加载项目工具…</p>}>
              {studioTool === "design" ? (
                <Suspense fallback={<p role="status">正在打开素材与主题…</p>}>
                  <DesignStudio close={closeStudio} />
                </Suspense>
              ) : studioTool === "campaign" ? (
                <Modal
                  title="战役章节"
                  paged={false}
                  className="dossier-window mk-window"
                  onClose={closeStudio}
                >
                  <CampaignEditor />
                </Modal>
              ) : studioTool === "assets" ? (
                <AssetLibrary close={closeStudio} />
              ) : studioTool === "graph" ? (
                <ProjectGraph close={closeStudio} />
              ) : (
                <Playbook
                  close={closeStudio}
                  select={choose}
                  onProject={() => { closeStudio(); showProjectWizard(true); }}
                />
              )}
              </Suspense>
            </ErrorBoundary>
          )}
          {libraryOpen && (
            <ErrorBoundary
              label="公共技能库"
              onClose={() => showLibrary(false)}
            >
              <SkillBookWindow
                path=""
                picked={[]}
                close={() => showLibrary(false)}
              />
            </ErrorBoundary>
          )}
          {dressing && (
            <FaceWindow start={dressing} onClose={() => setDressing(null)} />
          )}
        </EditingProvider>
      ) : (
        <section className="mk-work mk-none">
          <p>
            {workspace.mode === "simple"
              ? "第一步，选一种卡牌开始制作。"
              : "卡包还是空的。"}
          </p>
          <button
            type="button"
            className="mk-red"
            onClick={() => setAdding(true)}
          >
            ＋ 加第一张卡
          </button>
          <div className="mk-guide-links">
            <button type="button" onClick={()=>showProjectWizard(true)}>从玩法向导开始</button>
            <button type="button" onClick={launchGuide}>新手引导与示例</button>
            <small>制作单张卡可从空白模板开始。制作整套规则可直接生成一个项目。</small>
          </div>
        </section>
      )}
      {guide.open&&<StudioGuide desk={guide} def={def} mode={workspace.mode} full={pack.cards.length>=LIMITS.cards} issues={real.length} run={guideAction}/>}
      {buildingProject && (
        <ErrorBoundary label="玩法生成向导" onClose={() => showProjectWizard(false)}>
          <Suspense fallback={<p role="status">正在打开玩法生成向导…</p>}>
            <ProjectWizard
              pack={pack}
              index={!adding && def?.scenario ? chosen : pack.cards.length}
              cancel={() => showProjectWizard(false)}
              apply={(next, i, page) => {
                if (blockedSave.current) return tell("请先处理草稿保存问题");
                change(next, "生成玩法项目", "已写入组合项目，可以整批撤销");
                choose(i, page);
                setAdding(null);
                setBrought([]);
                showProjectWizard(false);
              }}
            />
          </Suspense>
        </ErrorBoundary>
      )}
      {adding && !buildingProject && (
        <AddWindow
          kind={adding === true ? "role" : adding}
          pack={pack}
          draft={draft.id}
          brought={brought}
          phone={phone}
          onAdd={add}
          onGuide={!pack.cards.length&&!guide.hidden?launchGuide:undefined}
          onProject={() => showProjectWizard(true)}
          onBring={(clip) => {
            setAdding(null);
            setBrought([]);
            bring(clip);
          }}
          onClose={() => {
            setAdding(null);
            setBrought([]);
          }}
        />
      )}
      {review && !conflict && (
        <AiReview
          pack={pack}
          answer={review.pack}
          cardId={def?.id}
          selected={effect.current?.picked ?? []}
          onClose={() => setReview(undefined)}
          onPack={(next) => {
            if (blockedSave.current) return tell("请先处理草稿保存问题");
            const applied = markOf(next) === markOf(review.pack);
            onDesk.current = applied ? next : null;
            change(next, "核对新版", "已应用选中的改动");
            setAi({
              id: review.id,
              rev: review.rev,
              mark: markOf(review.pack),
              news: applied
                ? newsOf(review, pack, next)
                : "已按选择合并，未选的内容保留本地版本",
            });
            setReview(undefined);
            setClash(undefined);
          }}
        />
      )}
      {telling && !conflict && (
        <AiWindow
          draftId={draft.id}
          selected={effect.current?.picked ?? []}
          cardId={def?.id}
          tests={tests}
          onTest={(test) => setTests([...tests, test].slice(-40))}
          there={there}
          pack={pack}
          tried={lastTry.get(draft.id)}
          onLink={async () => {
            if (ai) {
              await send();
              return ai.id;
            }
            const link = await desk.add(pack);
            onDesk.current = pack;
            setAi(link);
            return link.id;
          }}
          onPack={(next) => {
            setTelling(false);
            change(
              next,
              "AI 改",
              `换成了 AI 改好的：${summary(comparePacks(pack, next)) || "没有变化"}`,
            );
          }}
          onClose={() => setTelling(false)}
        />
      )}
      {checking && (
        <CheckWindow
          pack={pack}
          problems={real}
          tests={tests}
          onTests={setTests}
          onGo={(path) => {
            setChecking(false);
            goTo(path);
          }}
          onClose={() => setChecking(false)}
        />
      )}
      {tool === "keys" && (
        <KeysWindow phone={phone} onClose={() => setTool(null)} />
      )}
      {tool === "project" && (
        <Suspense fallback={<p role="status">正在打开项目索引…</p>}>
          <ProjectIndex
            pack={pack}
            draft={draft.id}
            close={() => setTool(null)}
            apply={change}
            go={(path) => {
              if (path.startsWith("design.")) openStudio("design");
              else if (/^(images|sounds)\./.test(path)) setMedia(true);
              else if (path.startsWith("skillBook.")) showLibrary(true);
              else if (path.startsWith("campaign.")) openStudio("campaign");
              else goTo(path);
            }}
          />
        </Suspense>
      )}
      {tool === "find" && (
        <FindWindow
          pack={pack}
          onGo={goTo}
          onReplace={(next, count) =>
            change(next, "全部替换", `替换了 ${count} 处`)
          }
          onClose={() => setTool(null)}
        />
      )}
      {tool === "table" && (
        <TableWindow
          pack={pack}
          first={def?.kind ?? "role"}
          onChange={edit}
          onUndo={past.length ? undo : undefined}
          onGo={(i) => {
            setTool(null);
            choose(i);
          }}
          onClose={() => {
            setTool(null);
            if (chosen >= pack.cards.length)
              choose(Math.max(0, pack.cards.length - 1));
          }}
        />
      )}
      {tool === "versions" && (
        <VersionWindow
          draft={draft.id}
          pack={pack}
          workshop={workshop()}
          onKeep={() => {
            setTool(null);
            setAsking({
              title: "记一个版本",
              label: "给它起个名字",
              value: "自己记的",
              hint: "以后能一眼认出来，例如「平衡前」。",
              done: "记下来",
              run: (name) => {
                void store()
                  .then(async (saved) => {
                    if (!saved) return tell("请先处理草稿保存问题，再记版本");
                    const done = await version(name);
                    tell(done ? `记下了「${name}」` : "和上一个版本一样");
                  })
                  .catch(() => tell("版本没有记下来"));
              },
            });
          }}
          onBack={(v) => {
            setTool(null);
            change(v.pack, "回到旧版本", `回到了「${v.name}」`);
            choose(0);
          }}
          onTake={(from, id) => {
            const card = from.cards.find((c) => c.id === id)!;
            const clip = clipCards(from, [card]);
            setTool(null);
            try {
              const i = pack.cards.findIndex((c) => c.id === id);
              // Without the newer one its name is free for the older.
              const rest = {
                ...pack,
                cards: pack.cards.filter((_, n) => n !== i),
              };
              const next = placeCards(rest, clip);
              const cards = [...next.cards];
              if (i >= 0) cards.splice(i, 0, cards.pop()!);
              change(
                { ...next, cards },
                "拿回旧的卡",
                `「${card.name}」回到了旧的样子`,
              );
              choose(i >= 0 ? i : cards.length - 1);
            } catch (e) {
              tell(e instanceof Error ? e.message : "拿不回来");
            }
          }}
          onOpen={(v) => {
            const copy: Draft = {
              id: newId(),
              pack: { ...v.pack, name: `${v.pack.name.slice(0, 28)} 旧版` },
              tests: v.tests,
              updated: Date.now(),
            };
            shelf
              .put("drafts", copy.id, copy)
              .then(() => leave(() => onOpen(copy)))
              .catch(() => tell("另一份草稿没有存下来"));
          }}
          onClose={() => setTool(null)}
        />
      )}
      {same && (
        <PublishWindow
          old={same.old}
          next={same.next}
          onSwap={() => void toWorkshop(same)}
          onRename={() => {
            setSame(undefined);
            setAbout(true);
          }}
          onClose={() => setSame(undefined)}
        />
      )}
      {menu}
      {asking && <AskWindow {...asking} onClose={() => setAsking(null)} />}
      {about && (
        <Modal
          title="卡包信息"
          className="dossier-window mk-window mk-setup"
          paged={false}
          onClose={() => setAbout(false)}
        >
          <div className="mk-setup-body">
            {(
              [
                ["name", "名字", 32, false],
                ["author", "作者", 32, false],
                ["note", "说明", 600, true],
              ] as const
            ).map(([key, label, max, long]) => (
              <div key={key} className="mk-field">
                <span className="mk-label">{label}</span>
                <Text
                  long={long}
                  max={max}
                  label={label}
                  value={pack[key]}
                  onChange={(v) =>
                    edit(
                      put(pack, key, v || (key === "name" ? "" : undefined)),
                      key,
                    )
                  }
                />
              </div>
            ))}
            <p>
              {pack.cards.length} / {LIMITS.cards} 项，图片和音效{" "}
              {(packSize(pack) / 1024 / 1024).toFixed(1)} /{" "}
              {LIMITS.bytes / 1024 / 1024} MB
            </p>
            {!phone && (
              <SoundList
                pack={pack}
                onChange={(next) => edit(next, "sounds")}
              />
            )}
            <button
              type="button"
              className="mk-link"
              onClick={() => void leave(onLeave)}
            >
              离开创作台，回到首页
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
/** The answers of 同时选择 are settings of their block, not places. */
const isTogether = (card: ModuleDef, path: string) =>
  at(card, path.replace(/\.options\.\d+$/, ""))?.do === "together";
/** The blocks of one skill of a side, as if it had an effect of its own. */
function SkillEffect({
  side,
  skill,
  pages,
  def,
  go,
  focus,
  handle,
}: {
  go: Go;
  skill: Skill;
  /** Shows the skills here, where no column is beside the blocks. */
  pages: boolean;
  side?: SideOf;
  def: ModuleDef;
  focus?: { path: string; field?: string };
  handle: MutableRefObject<EffectHandle | null>;
}) {
  const now = skill.type === "now";
  const path = now ? sidePath(def, side!) : skill.tab;
  const { pin, pays, actor, add, more, place } = usePins(skill, side, go);
  // Who does what: a sentence above the blocks that say what comes of it.
  const said = !!sentenceOf(skill.type);
  const head = <SkillHead side={side} skill={skill} go={go} />;
  return (
    <div className="mk-slot">
      {pages && side && <SkillPages side={side} tab={skill.tab} go={go} />}
      {now && <AlsoHere side={side!} go={go} />}
      {now && <LooseSkills side={side!} go={go} />}
      {said && (
        <div className="mk-swap">
          <div className="mk-starts">
            <span>{head}</span>
          </div>
          <SentenceForm skill={skill} side={side} go={go} />
        </div>
      )}
      <EffectEditor
        path={pays ? `${path.replace(/\.do$/, "")}.after` : path}
        starts={
          !said
            ? head
            : pays
              ? "付造价的时候："
              : !pin
                ? "就依次做这些："
                : pin.inside
                  ? "到时候："
                  : "这条规则一直管用："
        }
        doer={
          pays
            ? { lead: "建好以后", actor }
            : said && !pin && /\.then$/.test(path)
              ? { lead: "然后", actor }
              : undefined
        }
        pays={pays}
        pin={pin}
        offers={PINS}
        onSkill={place}
        onPin={add}
        more={more}
        focus={focus}
        handle={handle}
        settle={now ? (next) => settleSide(next, side!, path) : undefined}
      />
    </div>
  );
}
function SlotEditor({
  slot,
  def,
  edit,
  focus,
  handle,
  beside,
  go,
}: {
  go: Go;
  /** The text of the card is beside it already. */
  beside: boolean;
  focus?: { path: string; field?: string };
  handle: MutableRefObject<EffectHandle | null>;
  slot: ReturnType<typeof slotsOf>[number];
  def: ModuleDef;
  edit: Editing;
}) {
  const value = at(def, slot.path);
  const { offers, add, also } = useRolePins(slot.path);
  const shared = slot.path === DILEMMA;
  const hint = shared
    ? "只属于一面的效果，在那张抉择牌里写。这里能看到全部，用 round 和 side 区分。"
    : slot.hint;
  if (value === "original")
    return (
      <div className="mk-none">
        <p>「{slot.label}」和被替换的官方卡完全一样。</p>
        <button
          type="button"
          className="mk-red"
          onClick={() => edit.set(slot.path, [])}
        >
          改成自己拼
        </button>
      </div>
    );
  return (
    <div className="mk-slot">
      {(hint || slot.original || slot.optional) && (
        <div className="mk-slot-note">
          <span>{hint}</span>
          {slot.original && (
            <button
              type="button"
              className="mk-link"
              onClick={async () => {
                if (
                  !value?.length ||
                  (await ask({
                    title: "换回官方效果？",
                    text: "拼好的积木会清掉，可以撤销。",
                    yes: "换回官方",
                  }))
                )
                  edit.set(slot.path, "original");
              }}
            >
              沿用官方效果
            </button>
          )}
          {slot.optional && !shared && (
            <button
              type="button"
              className="mk-link"
              onClick={async () => {
                if (
                  !value?.length ||
                  (await ask({
                    title: `删除「${slot.label}」的全部积木？`,
                    yes: "删除",
                  }))
                )
                  edit.set(slot.path, undefined);
              }}
            >
              不要这个时机
            </button>
          )}
        </div>
      )}
      <EffectEditor
        path={slot.path}
        card={beside && !shared ? undefined : cardText(def, slot.path)}
        starts={<Moment slot={slot} def={def} edit={edit} go={go} />}
        also={also}
        offers={offers}
        onPin={add}
        focus={focus}
        handle={handle}
      />
    </div>
  );
}
/** Effects that may change places: `company.effects.2`, `…lasting.on.built`. */
const family = (path: string) =>
  /^company\.|^roles\.\d+\.lasting|^pieces\.[^.]+\.on/.exec(path)?.[0];
/** When the blocks below are done; another moment takes them along. */
function Moment({
  slot,
  def,
  edit,
  go,
}: {
  slot: ReturnType<typeof slotsOf>[number];
  def: ModuleDef;
  edit: Editing;
  go: Go;
}) {
  const kin = family(slot.path);
  if (!kin) return slot.label;
  return (
    <label className="mk-skill-type">
      什么时候做
      <select
        aria-label="什么时候做"
        value={slot.path}
        onChange={(e) => {
          const blocks = at(def, slot.path);
          const left = put(def, slot.path, undefined);
          edit.set("", put(left, e.target.value, blocks));
          go(e.target.value);
        }}
      >
        {slotsOf(def)
          .filter((s) => family(s.path) === kin)
          .map((s) => {
            const taken = s.path !== slot.path && at(def, s.path) !== undefined;
            return (
              <option key={s.path} value={s.path} disabled={taken}>
                {s.label}
                {taken && "（已经有一页）"}
              </option>
            );
          })}
      </select>
    </label>
  );
}
/** What the card itself says about an effect. */
function cardText(def: ModuleDef, path: string): string | undefined {
  const [part, i, key] = path.split(".");
  if (part === "roles") {
    const r = def.roles![Number(i)];
    return key === "strategy"
      ? r.strategyText
      : key === "tactic"
        ? r.tacticText
        : `计谋：${r.tacticText}`;
  }
  if (part === "facilities") return def.facilities![Number(i)].text;
  if (part === "patterns") return def.patterns![Number(i)].description;
  if (part === "company") return def.company!.text;
  if (part === "scenario") {
    const e = def.scenario!;
    const n = Number(key);
    if (i === "phases") return e.phases![n].text;
    if (i === "moments") return e.moments![n].text;
    if (i === "actions") return e.actions![n].text;
    if (i === "awards") return e.awards!.cards[Number(path.split(".")[3])].text;
  }
  if (path === "expert.on.dilemma")
    return def
      .expert!.dilemmas.map(
        (d, n) => `第 ${n * 2 + 1} 回合\nA：${d.a}\nB：${d.b}`,
      )
      .join("\n\n");
  return undefined;
}
/** Every sound of the pack; blocks pick from them by name. */
function SoundList({
  pack,
  onChange,
}: {
  pack: CardPack;
  onChange: (next: CardPack) => void;
}) {
  const sounds = Object.entries(pack.sounds ?? {});
  if (!sounds.length)
    return <p>音效：还没有。拼效果时加一块「播放音效」，就能选声音文件。</p>;
  const text = JSON.stringify(pack.cards);
  return (
    <div className="mk-field">
      <span className="mk-label">
        音效 {sounds.length} / {LIMITS.sounds}
      </span>
      <ul className="mk-sounds">
        {sounds.map(([name, data]) => {
          const used = text.split(`"name":"${name}"`).length - 1;
          return (
            <li key={name}>
              <button
                type="button"
                className="mk-fx"
                data-sound="none"
                aria-label={`试听${name}`}
                onClick={() => void gameAudio.playData(data, true)}
              >
                ▶
              </button>
              <b>{name}</b>
              <small>
                {Math.round((data.length * 0.75) / 1024)} KB ·{" "}
                {used ? `${used} 处在用` : "没有用到"}
              </small>
              <button
                type="button"
                className="mk-x"
                aria-label={`删除音效${name}`}
                onClick={async () => {
                  if (
                    used &&
                    !(await ask({
                      title: `删除音效「${name}」？`,
                      text: `还有 ${used} 处在用它。`,
                      yes: "删除",
                    }))
                  )
                    return;
                  const left = Object.fromEntries(
                    sounds.filter(([v]) => v !== name),
                  );
                  const { sounds: _, ...rest } = pack;
                  onChange(
                    Object.keys(left).length ? { ...rest, sounds: left } : rest,
                  );
                }}
              >
                ×
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
/** What everybody at the table gets to read about the scenario. */
function ScenarioPreview({
  def,
  images,
}: {
  def: ModuleDef;
  images: Record<string, string>;
}) {
  const { rules, events, awards, maps } = def.scenario!;
  const lines = [
    ...ruleDifferences(rules).map((v) => [v.label, v.to]),
    ...scenarioNotes(def.scenario!).map((v) => [
      v.name === v.title ? v.title : `${v.title} · ${v.name}`,
      v.text,
    ]),
    ...(events?.cards ?? []).map((v) => [`探索事件 · ${v.name}`, ""]),
    ...(awards?.cards ?? []).map((v) => [`授勋 · ${v.name}`, v.text]),
  ];
  return (
    <aside className="mk-preview mk-script" aria-label="玩家看到的说明">
      <h3>玩家看到的说明</h3>
      <p>{def.note}</p>
      {maps?.map((m, i) => (
        <MapPicture key={i} map={m} images={images} />
      ))}
      {lines.map(([name, text], i) => (
        <p key={i}>
          <b>{name}</b>
          {text}
        </p>
      ))}
      {!lines.length && <p>和官方规则一样。左边加一样，这里就多一行。</p>}
      <FaceList />
    </aside>
  );
}
function CheckWindow({
  pack,
  problems,
  tests,
  onTests,
  onGo,
  onClose,
}: {
  pack: CardPack;
  problems: Problem[];
  tests: SavedTest[];
  onTests: (tests: SavedTest[]) => void;
  onGo: (path: string) => void;
  onClose: () => void;
}) {
  const [results, setResults] = useState<Record<number, string[]>>({});
  const [busy, setBusy] = useState(false);
  const [advice, setAdvice] = useState<Advice[]>([]);
  useEffect(() => {
    let here = true;
    void adviceFor(pack)
      .then(
        (list) =>
          here &&
          setAdvice([
            ...logicAdvice(pack.cards).map((p) => ({
              ...p,
              name: placeWords(pack, p.at),
            })),
            ...list,
          ]),
      )
      .catch(() => {});
    return () => void (here = false);
  }, [pack]);
  async function runAll() {
    setBusy(true);
    setResults({});
    const out: Record<number, string[]> = {};
    for (let i = 0; i < tests.length; i++) {
      await new Promise((done) => setTimeout(done));
      const test = tests[i];
      const def = pack.cards.find((c) => c.id === test.card);
      try {
        if (!def) throw new Error("这张卡已经删掉了");
        const ready = await trialSubject(pack, def.id, test.setup.scope);
        out[i] = runTest(ready.def, ready.hash, test);
      } catch (e) {
        out[i] = [e instanceof Error ? e.message : "跑不了"];
      }
      setResults({ ...out });
    }
    setBusy(false);
  }
  return (
    <Modal
      title="检查卡包"
      className="dossier-window mk-window mk-check"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-setup-body">
        <DependencyReport pack={pack} onGo={onGo} />
        {problems.length ? (
          <>
            <p>
              有 {problems.length} 处要改，点一条直接过去。改好才能试玩和导出。
            </p>
            <ul>
              {problems.slice(0, 60).map((p, i) => (
                <li key={i}>
                  <button type="button" onClick={() => onGo(p.at)}>
                    <b>{placeWords(pack, p.at)}</b>
                    <span>{p.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>写法没有问题。效果对不对，请用试玩看一遍。</p>
        )}
        {advice.length > 0 && (
          <>
            <h4>建议看一下</h4>
            <ul>
              {advice.slice(0, 40).map((v, i) => (
                <li key={i}>
                  <button type="button" onClick={() => onGo(v.at)}>
                    <b>{v.name}</b>
                    <span>
                      {v.tight
                        ? tightWords(v.tight)
                        : (v.text ?? "这个图形放不进城市，没人能宣告")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <h4>存下的测试</h4>
        {tests.length ? (
          <>
            <button
              type="button"
              className="mk-red"
              disabled={busy || problems.length > 0}
              onClick={() => void runAll()}
            >
              {busy ? "正在重走…" : `全部重走一遍（${tests.length} 个）`}
            </button>
            <ul>
              {tests.map((t, i) => (
                <li key={i} className="mk-test">
                  <span>
                    {results[i] === undefined
                      ? "○"
                      : results[i].length
                        ? "✗"
                        : "✓"}{" "}
                    {t.name}
                  </span>
                  <button
                    type="button"
                    className="mk-x"
                    aria-label={`删除测试${t.name}`}
                    onClick={() => {
                      onTests(tests.filter((_, n) => n !== i));
                      setResults({});
                    }}
                  >
                    ×
                  </button>
                  {results[i]?.map((line, n) => (
                    <small key={n}>{line}</small>
                  ))}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>
            在试玩台走几步后点「把这几步存成测试」。以后改了卡，可以在这里重走一遍，看结果有没有变。
          </p>
        )}
      </div>
    </Modal>
  );
}
