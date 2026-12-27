import {
  lazy,
  Suspense,
  useDeferredValue,
  useEffect,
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
import { shelf, usePack } from "../card-packs.ts";
import { ErrorBoundary } from "../components/ErrorBoundary.tsx";
import { Modal } from "../components/Modal.tsx";
import { cardPackOf, planInstall, library } from "../diy.ts";
import { assetUrl } from "../resource-media.ts";
import { AddWindow } from "./AddWindow.tsx";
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
import { runTest, type SavedTest } from "./bench.ts";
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
  KINDS,
  kindsOn,
  newId,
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
import { Shelf, useDrop } from "./Shelf.tsx";
import { TableWindow } from "./TableWindow.tsx";
import { useDraftSave } from "./useDraftSave.ts";
import { advice as logicAdvice, sourcePath } from "./inspector.ts";
import { keepVersion } from "./versions.ts";
import { nameCompanies, nameGoods, nameParts, plain } from "./words.ts";
import "../workshop.css";
import "./creator.css";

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
  if (!open) return <Shelf phone={phone} onExit={onExit} onOpen={setOpen} />;
  return (
    <ErrorBoundary key={open.id} label="这份草稿" onClose={() => setOpen(null)}>
      <Desk
        draft={open}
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
const steps = new Map<string, { past: CardPack[]; future: CardPack[] }>();
const PLACES = "nomad:creator-places";
type Place = { id: string; card: number; tab: string };
function places(): Place[] {
  try {
    const all = JSON.parse(localStorage.getItem(PLACES) ?? "[]");
    return Array.isArray(all) ? all : [];
  } catch {
    return [];
  }
}
const TEN_MINUTES = 10 * 60 * 1000;
type Tab = "face" | "notes" | string;
function Desk({
  draft,
  phone,
  onClose,
  onLeave,
  onOpen,
  onTable,
}: {
  draft: Draft;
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
  const [past, setPast] = useState(steps.get(draft.id)?.past ?? []);
  const [future, setFuture] = useState(steps.get(draft.id)?.future ?? []);
  const [before] = useState(() => places().find((v) => v.id === draft.id));
  const [chosen, setChosen] = useState(
    before && draft.pack.cards[before.card] ? before.card : 0,
  );
  const indexRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (phone)
      indexRef.current
        ?.querySelector('[aria-pressed="true"]')
        ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [phone, chosen, pack.cards.length, pack.cards[chosen]?.name]);
  const [tab, setTab] = useState<Tab>(before?.tab ?? "face");
  /** A block to show, once its effect is open. */
  const [focus, setFocus] = useState<{ path: string }>();
  /** Which group of effects the tabs show, when there are too many. */
  const [part, setPart] = useState("");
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
  const [playing, setPlaying] = useState<{
    def: ModuleDef;
    hash: string;
    source: ModuleDef;
  }>();
  const [status, setStatus] = useState("");
  const [offer, setOffer] = useState<{ label: string; run: () => void }>();
  const [tool, setTool] = useState<
    "versions" | "find" | "table" | "keys" | null
  >(null);
  const [same, setSame] = useState<{
    old: CardPack;
    next: CardPack;
    plan: ReturnType<typeof planInstall>;
  }>();
  const [brought, setBrought] = useState<Brought[]>([]);
  const [asking, setAsking] = useState<Question | null>(null);
  const [menu, openMenu] = useMenu();
  const [dragged, setDragged] = useState<number | null>(null);
  const effect = useRef<EffectHandle | null>(null);
  const roomy = useRoomy();
  /** Something new in the status line, with a button if it can be undone. */
  const tell = (text: string, next?: { label: string; run: () => void }) => {
    setStatus(text);
    setOffer(next);
  };
  const lastEdit = useRef({ path: "", at: 0 });
  const def = pack.cards[chosen] as ModuleDef | undefined;
  const base = `cards.${chosen}`;

  useEffect(() => {
    steps.set(draft.id, { past, future });
    // Pictures make many steps heavy; only the last few drafts keep theirs.
    if (steps.size > 4) steps.delete(steps.keys().next().value!);
  }, [past, future]);
  useEffect(() => {
    const rest = places().filter((v) => v.id !== draft.id);
    try {
      localStorage.setItem(
        PLACES,
        JSON.stringify(
          [{ id: draft.id, card: chosen, tab }, ...rest].slice(0, 30),
        ),
      );
    } catch {
      // Only a convenience.
    }
  }, [chosen, tab]);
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
  const { saveStatus, store, leave } = useDraftSave(keep);
  const version = (name: string, auto = false, what = keep.current) =>
    what.pack.cards.length
      ? keepVersion(draft.id, name, what.pack, what.tests, auto)
      : Promise.resolve(false);

  function edit(wanted: CardPack, path: string, quiet = false) {
    const next = keepNames(pack, wanted);
    if (quiet) return setPack(next);
    const at = Date.now();
    if (pack.cards.length && at - lastKept.current > TEN_MINUTES) {
      // The state before this change, to come back to.
      void version(lastKept.current ? "自动记的" : "打开时的样子", true).catch(
        () => {},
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
    void version(`${why}之前`, true).catch(() => {});
    edit(next, why);
    lastEdit.current.path = "";
    tell(said, { label: "撤销", run: () => undoRef.current() });
  }
  const changeRef = useRef(change);
  changeRef.current = change;
  /** What the desk is known to hold; anything else is still to be sent. */
  const onDesk = useRef<CardPack | null>(null);
  const sending = useRef(false);
  const [clash, setClash] = useState<DeskEntry>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);
  /** Lays the draft as it is now where the AI finds it. */
  async function send(link = keep.current.ai) {
    const what = keep.current.pack;
    if (!link || sending.current || onDesk.current === what) return;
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
  }, [pack, ai]);
  /** Puts the AI's state in the place of this one. */
  async function takeOver(entry: DeskEntry) {
    const from = keep.current.pack;
    try {
      const kept = await desk.get(entry.id);
      // Something was changed here while it was on its way.
      // Or a window has opened over the state from before; the next look does.
      if (
        keep.current.pack !== from ||
        !mounted.current ||
        document.querySelector("dialog[open]")
      )
        return;
      onDesk.current = kept.pack;
      changeRef.current(kept.pack, "AI 改", "换成了 AI 改好的");
      setAi({
        id: kept.id,
        rev: kept.rev,
        mark: markOf(kept.pack),
        news: newsOf(kept, from, kept.pack),
      });
      setClash(undefined);
    } catch (e) {
      tell(e instanceof Error ? e.message : "没有拿到 AI 改的卡");
    }
  }
  /** Mine stays; the AI's goes among the versions, in case it is wanted. */
  async function keepMine(entry: DeskEntry) {
    try {
      const kept = await desk.get(entry.id);
      await keepVersion(draft.id, "AI 改的，没有用", kept.pack, tests, true);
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
  const there = useDesk(!phone, async (list) => {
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
    if (markOf(keep.current.pack) !== link.mark) setClash(entry);
    else await takeOver(entry);
  });
  /** Stays with the side when the open skill is not there in `next`. */
  const stay = (next: CardPack) => {
    const now = next.cards[chosen];
    if (!def?.expert || !now?.expert) return;
    const half = sideOfSkill(def, tab, nearby.current);
    const i = skillsOf(def, half).findIndex((v) => v.tab === tab);
    const here = skillsOf(now, half);
    if (i < 0 || here.some((v) => v.tab === tab)) return;
    setTab(here[Math.min(i, here.length - 1)]?.tab ?? "face");
  };
  const undo = () => {
    const back = past.at(-1);
    if (!back) return;
    setPast(past.slice(0, -1));
    setFuture([pack, ...future]);
    setPack(back);
    stay(back);
    lastEdit.current.path = "";
    if (chosen >= back.cards.length) choose(Math.max(0, back.cards.length - 1));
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
      else if (key === "f") setTool("find");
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
  const troubled = (i: number) =>
    real.some((p) => p.at === `cards.${i}` || p.at.startsWith(`cards.${i}.`));
  const editing: Editing | null = def
    ? {
        pack,
        def,
        base,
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
          return setFocus({ path });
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
    // Only this card: mistakes in the others can wait.
    const ready = await finished({ ...pack, cards: [def] });
    if (!ready) return;
    const hash = usePack(ready);
    setPlaying({ def: ready.cards[0], hash, source: def });
    onTable(true);
  }
  async function toWorkshop(approved?: typeof same) {
    const next = approved?.next ?? (await finished());
    if (!next) return;
    setSame(undefined);
    try {
      const plan = approved?.plan ?? planInstall([next]);
      const old = plan.updates[0]?.old;
      if (old && !approved) return setSame({ old, next, plan });
      await plan.commit();
      setReleased({ hash: packHash(next), at: Date.now() });
      void version("放进工坊").catch(() => {});
      const what = old ? summary(comparePacks(old, next)) : "";
      tell(
        old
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
        void version("导出卡包").catch(() => {});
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
    if (i <= chosen) choose(Math.max(0, chosen - 1));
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
  const nearby = useRef<SideOf | undefined>(undefined);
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
            memory={`${draft.id}/${playing.def.id}`}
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
  // A button for both sides stays with the one it was opened from.
  const side = sideOfSkill(def, tab, nearby.current);
  nearby.current = side;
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
  const pane =
    def && !face && !notes ? cardPane(def, tab, go, side, skill) : null;
  return (
    <main className={`mk mk-desk ${over ? "mk-over" : ""}`} {...dropping}>
      <header>
        <button type="button" aria-label="← 草稿" onClick={() => void leave(onClose)}>
          ← <span>草稿</span>
        </button>
        <button
          type="button"
          className="mk-name"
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
        <button type="button" onClick={() => void toWorkshop()}>
          放进工坊
        </button>
        <button
          type="button"
          className="mk-red"
          disabled={!def}
          title="试玩这一张（Ctrl+Enter）"
          onClick={play}
        >
          ▶ 试玩
        </button>
      </header>
      {saveStatus === "保存失败" ? (
        <div className="mk-strip" role="alert">
          <span>草稿没有存下来，改动还在这个页面。</span>
          <button type="button" onClick={() => void store()}>
            重试保存
          </button>
          <button type="button" onClick={exportDraft}>
            导出草稿
          </button>
        </div>
      ) : clash ? (
        <div className="mk-strip" role="alert">
          <span>
            {clash.by === "ai" ? "AI " : "另一个窗口"}和你都改了这份卡包
            {clash.note && `。它改的是：${clash.note}`}
          </span>
          <button type="button" onClick={() => void takeOver(clash)}>
            用它的
          </button>
          <button type="button" onClick={() => void keepMine(clash)}>
            留我的
          </button>
          <small>没用的那份会放进「版本」</small>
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
      <nav ref={indexRef} className="mk-tree" aria-label="卡包里的卡">
        <div className="mk-tree-tools">
          <button
            type="button"
            title="在卡包里找，也能全部替换（Ctrl+F）"
            onClick={() => setTool("find")}
          >
            查找
          </button>
          <button
            type="button"
            title="同一种卡排成表格，成批改数值和文字"
            onClick={() => setTool("table")}
          >
            表格
          </button>
          <button
            type="button"
            title="看以前的样子，或者回到那时候（Ctrl+S 记一个）"
            onClick={() => setTool("versions")}
          >
            版本
          </button>
          <button
            type="button"
            title="快捷操作（?）"
            aria-label="快捷操作"
            onClick={() => setTool("keys")}
          >
            ？
          </button>
        </div>
        {KINDS.map((kind) => {
          const cards = pack.cards.flatMap((c, i) =>
            c.kind === kind.id ? [[c, i] as const] : [],
          );
          const made = kindsOn(phone).includes(kind);
          if (!made && !cards.length) return null;
          return (
            <section key={kind.id}>
              <h3 title={kind.hint}>
                <span>
                  {kind.name}
                  {kind.about && <small>（{kind.about}）</small>}
                </span>
                {made && (
                  <button
                    type="button"
                    aria-label={`新增${kind.name}`}
                    onClick={() => setAdding(kind.id)}
                  >
                    ＋
                  </button>
                )}
              </h3>
              {cards.map(([c, i]) => (
                <span
                  key={c.id}
                  draggable
                  className={dragged === i ? "dragged" : ""}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", c.name);
                    setDragged(i);
                  }}
                  onDragOver={(e) => {
                    if (
                      dragged === null ||
                      pack.cards[dragged]?.kind !== c.kind
                    )
                      return;
                    e.preventDefault();
                  }}
                  onDrop={(e) => {
                    if (dragged === null) return;
                    e.preventDefault();
                    reorder(dragged, i);
                    setDragged(null);
                  }}
                  onDragEnd={() => setDragged(null)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openMenu(e, cardActions(i));
                  }}
                >
                  <button
                    type="button"
                    aria-pressed={i === chosen}
                    title={c.name}
                    onClick={() => choose(i)}
                  >
                    {troubled(i) && <i title="有要改的地方">!</i>}
                    {c.scenario ? (
                      <span title={c.note}>
                        {c.name}
                        {c.note && <small>{c.note}</small>}
                      </span>
                    ) : (
                      c.name
                    )}
                    {c.replaces && <small>替换</small>}
                  </button>
                  <button
                    type="button"
                    className="mk-dots"
                    aria-label={`${c.name}的更多操作`}
                    onClick={(e) => openMenu(e, cardActions(i))}
                  >
                    ⋯
                  </button>
                </span>
              ))}
            </section>
          );
        })}
      </nav>
      {def?.scenario && phone && editing ? (
        <EditingProvider value={editing}>
          <section className="mk-work mk-read" key={def.id}>
            <p>剧本和地图请在电脑上改。手机上可以试玩、放进工坊、开房间玩。</p>
            <ScenarioPreview def={def} images={pack.images} />
          </section>
        </EditingProvider>
      ) : def && editing ? (
        <EditingProvider value={editing}>
          <section className="mk-work" key={def.id}>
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
              {!round && card !== NOTES && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={face}
                  onClick={() => setTab(faceTab)}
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
                      onClick={() => setTab(openTab(def, here))}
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
                  onClick={() => setTab(NOTES)}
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
                  onClick={() => setTab("map")}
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
                    setTab(
                      written.find((s) => s.group === e.target.value)!.path,
                    );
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
                  onClick={() => setTab(s.path)}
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
                    setTab(e.target.value);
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
                  onClick={() => setTab(NOTES)}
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
              <div className={`mk-one ${pane && roomy ? "two" : ""}`}>
                {pane &&
                  (roomy ? (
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
                    pages={!roomy}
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
          </section>
          {dressing && (
            <FaceWindow start={dressing} onClose={() => setDressing(null)} />
          )}
        </EditingProvider>
      ) : (
        <section className="mk-work mk-none">
          <p>卡包还是空的。</p>
          <button
            type="button"
            className="mk-red"
            onClick={() => setAdding(true)}
          >
            ＋ 加第一张卡
          </button>
        </section>
      )}
      {adding && (
        <AddWindow
          kind={adding === true ? "role" : adding}
          pack={pack}
          draft={draft.id}
          brought={brought}
          phone={phone}
          onAdd={add}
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
      {telling && (
        <AiWindow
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
      {tool === "keys" && <KeysWindow onClose={() => setTool(null)} />}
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
              run: (name) =>
                void version(name)
                  .then((done) =>
                    tell(done ? `记下了「${name}」` : "和上一个版本一样"),
                  )
                  .catch(() => tell("版本没有记下来")),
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
  focus?: { path: string };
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
  focus?: { path: string };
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
        const ready = await finishDraft({ ...pack, cards: [def] });
        out[i] = runTest(ready.cards[0], usePack(ready), test);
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
