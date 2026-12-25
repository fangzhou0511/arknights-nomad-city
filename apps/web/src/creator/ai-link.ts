/**
 * The way to an AI of the player's own. On the player's computer the game
 * keeps a desk (`/api/ai`) where such an AI leaves cards and picks them up;
 * a draft that lies there too is kept in step with it.
 */
import { useEffect, useRef, useState } from "react";
import type {
  CardPack,
  Problem,
} from "../../../../packages/rules/src/mods/pack.ts";
import { shelf } from "../card-packs.ts";
import { comparePacks, summary } from "./changes.ts";
import { looseDraft } from "./draft-file.ts";
import { newId, type Draft } from "./model.ts";
import { withoutDrawn } from "./pictures.ts";
import { keepVersion, mark } from "./versions.ts";

/** What a draft remembers of its copy on the desk. */
export type AiLink = {
  id: string;
  /** The state on the desk this draft was last the same as. */
  rev: number;
  /** Names the contents it had then; another name means unsent changes. */
  mark: string;
  /** What the AI did, until the player has seen it. */
  news?: string;
};
export type DeskEntry = {
  id: string;
  rev: number;
  by: "ai" | "player";
  note: string;
  at: number;
  made: number;
  name: string;
  cards: string[];
};
type Kept = Omit<DeskEntry, "name" | "cards"> & { pack: CardPack };
/** The desk said no: `status` tells why. */
export class DeskError extends Error {
  status: number;
  problems: Problem[];
  constructor(status: number, message: string, problems: Problem[] = []) {
    super(message);
    this.status = status;
    this.problems = problems;
  }
}
const LOOK = 4000;

export const markOf = (pack: CardPack) => mark(JSON.stringify(pack));

async function call<T>(path: string, method = "GET", body?: unknown) {
  const response = await fetch(`/api/ai/cards${path}`, {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
    signal: AbortSignal.timeout(20_000),
  });
  const value = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new DeskError(
      response.status,
      value.error ?? "没有连上游戏",
      value.problems,
    );
  return value as T;
}
export const desk = {
  list: async () => (await call<{ cards: DeskEntry[] }>("")).cards,
  /** A state that cannot be opened at all is refused here, not later. */
  async get(id: string) {
    const kept = await call<Kept>(`/${id}?full`);
    return { ...kept, pack: withoutDrawn(looseDraft(kept.pack)) };
  },
  async put(link: Pick<AiLink, "id" | "rev">, pack: CardPack): Promise<AiLink> {
    const { rev } = await call<DeskEntry>(`/${link.id}`, "PUT", {
      rev: link.rev,
      player: true,
      pack,
    });
    return { id: link.id, rev, mark: markOf(pack) };
  },
  async add(pack: CardPack): Promise<AiLink> {
    const { id, rev } = await call<DeskEntry>("", "POST", {
      player: true,
      pack,
    });
    return { id, rev, mark: markOf(pack) };
  },
  drop: (id: string) => call(`/${id}`, "DELETE"),
  /** Waits until an AI wants to see cards; empty after a while without. */
  async wanted(signal: AbortSignal): Promise<string[]> {
    const response = await fetch("/api/ai/wanted", { signal });
    if (!response.ok) throw new DeskError(response.status, "没有连上游戏");
    return (await response.json()).wanted;
  },
  show: (id: string, what: { rev: number; faces: unknown[]; error?: string }) =>
    call(`/${id}/faces`, "PUT", what),
};

let known: Promise<boolean> | undefined;
/** Only the player's own computer has a desk; a guest's page finds none. */
export function deskThere() {
  known ??= fetch("/api/health", { signal: AbortSignal.timeout(5000) })
    .then(async (r) => (await r.json()).aiDesk === true)
    .catch(() => {
      // Perhaps the game was only starting. A plain "no" is not asked again.
      known = undefined;
      return false;
    });
  return known;
}

/** Looks at the desk now and then, for as long as somebody could see it. */
export function useDesk(on: boolean, look: (list: DeskEntry[]) => unknown) {
  const [there, setThere] = useState(false);
  const run = useRef(look);
  run.current = look;
  useEffect(() => {
    if (!on) return;
    let here = true;
    let busy = false;
    let timer: ReturnType<typeof setTimeout>;
    const again = async () => {
      if (busy) return;
      busy = true;
      if (!document.hidden && (await deskThere())) {
        if (!here) return;
        setThere(true);
        try {
          const list = await desk.list();
          if (here) await run.current(list);
        } catch {
          // The game may be starting again; the next look will tell.
        }
      }
      busy = false;
      if (here) timer = setTimeout(again, LOOK);
    };
    const back = () => {
      if (document.hidden) return;
      clearTimeout(timer);
      void again();
    };
    void again();
    window.addEventListener("focus", back);
    return () => {
      here = false;
      clearTimeout(timer);
      window.removeEventListener("focus", back);
    };
  }, [on]);
  return there;
}

/** In a few words what somebody changed, as they said it or as it looks. */
export function newsOf(
  kept: Pick<Kept, "by" | "note">,
  old: CardPack | null,
  next: CardPack,
) {
  const who = kept.by === "ai" ? "AI " : "另一个窗口";
  const what = old ? summary(comparePacks(old, next)) : "";
  return `${who}${old ? "改了" : "送来的"}${
    kept.note || what ? `：${[kept.note, what].filter(Boolean).join("。")}` : ""
  }`;
}

/** One at a time, or a card would come in twice. */
let line: Promise<unknown> = Promise.resolve();
/**
 * Brings the drafts on the shelf in step with the desk: new cards become
 * drafts, changed ones are taken over with the state before kept, and what
 * the player changed is sent. Answers how many drafts are different now, and
 * whether something is left that is worth another try.
 */
export function takeIn(list: DeskEntry[]) {
  const next = line.then(() => bringIn(list));
  line = next.catch(() => {});
  return next;
}
async function bringIn(list: DeskEntry[]) {
  const drafts: Draft[] = [];
  for (const id of await shelf.keys("drafts")) {
    const draft = await shelf.get<Draft>("drafts", id);
    if (draft?.pack) drafts.push(draft);
  }
  let count = 0;
  let again = false;
  for (const entry of list) {
    const mine = drafts.filter((d) => d.ai?.id === entry.id);
    try {
      if (!mine.length) {
        const kept = await desk.get(entry.id);
        const draft: Draft = {
          id: newId(),
          pack: kept.pack,
          updated: kept.at,
          ai: {
            id: kept.id,
            rev: kept.rev,
            mark: markOf(kept.pack),
            news: newsOf(kept, null, kept.pack),
          },
        };
        await shelf.put("drafts", draft.id, draft);
        count++;
      }
      for (const draft of mine) {
        const link = draft.ai!;
        const changed = markOf(draft.pack) !== link.mark;
        if (link.rev === entry.rev) {
          if (!changed) continue;
          const ai = await desk.put(link, draft.pack);
          await shelf.put("drafts", draft.id, { ...draft, ai });
          count++;
          // Changed on both sides: the player decides once it is open.
        } else if (!changed) {
          const kept = await desk.get(entry.id);
          await keepVersion(
            draft.id,
            "AI 改之前",
            draft.pack,
            draft.tests ?? [],
            true,
          );
          await shelf.put("drafts", draft.id, {
            ...draft,
            pack: kept.pack,
            updated: kept.at,
            ai: {
              id: kept.id,
              rev: kept.rev,
              mark: markOf(kept.pack),
              news: newsOf(kept, draft.pack, kept.pack),
            },
          } satisfies Draft);
          count++;
        }
      }
    } catch (error) {
      // The game may be starting again: worth another look.
      again ||= (error as Error).name !== "Error";
      // One that cannot be read must not hold up the others.
      console.warn(`AI 送来的 ${entry.id} 没有收下`, error);
    }
  }
  return { count, again };
}

/** Notes what the desk answered in a draft that is no longer open. */
export async function remember(draft: string, link: AiLink) {
  const kept = await shelf.get<Draft>("drafts", draft);
  if (kept?.ai?.id === link.id)
    await shelf.put("drafts", draft, { ...kept, ai: link });
}
/** The game's address as an AI on this computer reaches it. */
export const here = () => location.origin.replace("//localhost", "//127.0.0.1");
