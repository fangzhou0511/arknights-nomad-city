import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { cardsOf, NOTES, sideOfTab, sideTab } from "./hand.ts";
import { at, slotsOf } from "./model.ts";
import { sideOfSkill, skillsOf } from "./skills.ts";
import type { SideOf } from "./dilemma.ts";
import { plain } from "./words.ts";
import { usePagePositions } from "./page-positions.ts";

const MODE = "nomad:creator-workspace-mode";
const modes = { simple: "简易", standard: "标准", pro: "专业" };
type Mode = keyof typeof modes;
const readMode = (): Mode => {
  try {
    const value = localStorage.getItem(MODE);
    if (value === "simple" || value === "pro") return value;
  } catch {
    /* Use the original desk when preferences are unavailable. */
  }
  return "standard";
};

type Page = {
  id: string;
  tab: string;
  side?: string;
  identity: string;
  pin?: boolean;
};
type Book = { open: Page[]; closed: Page[] };
const LIMIT = 16;
const RECENT = 8;
const keyOf = (p: Page) => JSON.stringify([p.id, p.tab, p.side, p.identity]);

// Child cards and actions carry their own IDs. On indexed skills without
// IDs invalidate the location when the list shrinks, rather than guessing.
export function pageIdentity(def: ModuleDef, tab: string) {
  if (
    tab === "face" &&
    (def.roles || def.facilities || def.patterns) &&
    !def.company &&
    !def.expert
  ) {
    return JSON.stringify([
      def.kind,
      (def.roles?.[0] ?? def.facilities?.[0] ?? def.patterns?.[0])?.id,
    ]);
  }
  const match =
    /^(?:card\.)?(roles|facilities|patterns|expert\.(?:actions|scores|swaps|on\.\w+))\.(\d+)(?:\.|$)/.exec(
      tab,
    );
  if (!match) return def.kind;
  const list = at(def, match[1]);
  const item = Array.isArray(list) ? list[Number(match[2])] : undefined;
  return JSON.stringify([def.kind, item?.id ?? list?.length ?? null]);
}

function readBook(key: string): Book {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "null");
    const seen = new Set<string>();
    const read = (list: unknown, max: number): Page[] =>
      Array.isArray(list)
        ? list.slice(0, max).filter((p) => {
            if (
              typeof p?.id !== "string" ||
              typeof p.tab !== "string" ||
              typeof p.identity !== "string" ||
              (p.side !== undefined && typeof p.side !== "string") ||
              (p.pin !== undefined && typeof p.pin !== "boolean")
            )
              return false;
            const k = keyOf(p);
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          })
        : [];
    return {
      open: read(stored?.open, LIMIT),
      closed: read(stored?.closed, RECENT),
    };
  } catch {
    return { open: [], closed: [] };
  }
}

function caption(def: ModuleDef, page: Page): string | undefined {
  const { tab } = page;
  if (page.identity !== pageIdentity(def, tab)) return;
  if (tab === "face") return def.scenario ? "内容" : "牌面";
  if (tab === NOTES) return "记录和段落";
  if (tab === "map" && def.scenario) return "地图";
  const index = /^(?:card\.)?(?:roles|facilities|patterns)\.(\d+)/.exec(tab);
  const prefix = index ? Number(index[1]) + 1 + " · " : "";
  if (tab.startsWith("card.")) {
    const owner = cardsOf(def).find((c) => "card." + c.id === tab);
    return owner ? prefix + (owner.label || owner.id) : undefined;
  }
  if (def.expert) {
    const side = page.side ? sideOfTab(def, page.side) : undefined;
    if (page.side && !side) return;
    const all = skillsOf(def, side);
    const i = all.findIndex((s) => s.tab === tab);
    if (i >= 0)
      return (
        (side ? side.round + side.half.toUpperCase() + " · " : "") +
        (i + 1) +
        " " +
        all[i].name
      );
    if (side || sideOfSkill(def, tab)) return;
  }
  const slot = slotsOf(def).find((s) => s.path === tab);
  if (!slot || (slot.optional && at(def, tab) === undefined)) return;
  return prefix + [slot.group, plain(slot.label)].filter(Boolean).join(" · ");
}

export function validLocation(
  def: ModuleDef,
  tab: string,
  identity?: string,
  near?: string,
) {
  const path = def.scenario && tab.startsWith("map.") ? "map" : tab;
  const side = sideOfSkill(def, path, near ? sideOfTab(def, near) : undefined);
  return !!caption(def, {
    id: def.id,
    tab: path,
    identity: identity ?? pageIdentity(def, path),
    side: side && sideTab(side),
  });
}

export function useWorkspace(
  draft: string,
  pack: CardPack,
  def: ModuleDef | undefined,
  tab: string,
  side: SideOf | undefined,
  work: RefObject<HTMLElement | null>,
  playing: boolean,
  locating: boolean,
) {
  const storage = "nomad:creator-workspace:" + draft;
  const [mode, change] = useState(readMode);
  const [failed, fail] = useState(false);
  const [stored, save] = useState(() => readBook(storage));
  const switchMode = (next: Mode) => {
    change(next);
    try {
      localStorage.setItem(MODE, next);
      fail(false);
    } catch {
      fail(true);
    }
  };
  const book = useMemo(() => {
    const titles = new Map<string, string>();
    if (mode !== "pro" && !stored.open.length && !stored.closed.length)
      return { ...stored, titles, active: "" };
    const pages = new Map(pack.cards.map((c, i) => [c.id, { c, i }] as const));
    function valid(p: Page) {
      const found = pages.get(p.id);
      if (!found) return false;
      const name = caption(found.c, p);
      if (!name) return false;
      titles.set(
        keyOf(p),
        found.i + 1 + " " + (found.c.name || found.c.id) + " · " + name,
      );
      return true;
    }
    const open = stored.open.filter(valid);
    const closed = stored.closed.filter(valid);
    let active = "";
    if (def && mode === "pro") {
      // The main face may be reached from the tree or its own card tab.
      const path =
        tab === "card." + cardsOf(def)[0]?.id
          ? "face"
          : def.scenario && tab.startsWith("map.")
            ? "map"
            : tab;
      const now: Page = {
        id: def.id,
        tab: path,
        identity: pageIdentity(def, path),
        side: side && sideTab(side),
      };
      active = keyOf(now);
      if (!open.some((p) => keyOf(p) === active) && valid(now)) {
        const was = closed.findIndex((p) => keyOf(p) === active);
        if (was >= 0) closed.splice(was, 1);
        open.push(now);
        if (open.length > LIMIT) {
          const first = open.findIndex((p) => !p.pin);
          closed.unshift(
            ...open.splice(first < 0 || first === LIMIT ? 0 : first, 1),
          );
          closed.length = Math.min(RECENT, closed.length);
        }
      }
    }
    return { open, closed, titles, active: titles.has(active) ? active : "" };
  }, [pack.cards, stored, def, tab, side, mode]);

  useEffect(() => {
    const { open, closed } = book;
    const next = { open, closed };
    if (JSON.stringify(stored) === JSON.stringify(next)) return;
    save(next);
  }, [book, stored]);
  const last = useRef(stored);
  useEffect(() => {
    if (last.current === stored) return;
    try {
      localStorage.setItem(storage, JSON.stringify(stored));
      last.current = stored;
    } catch {
      fail(true);
    }
  }, [storage, stored]);
  usePagePositions(
    storage,
    work,
    playing ? "" : book.active,
    locating,
    book.open.concat(book.closed).map(keyOf),
    fail,
  );
  return { mode, switchMode, failed, book, save };
}
type Workspace = ReturnType<typeof useWorkspace>;

export function WorkspaceSteps({
  scenario,
  stage,
  open,
}: {
  scenario: boolean;
  stage: number;
  open: (() => void)[];
}) {
  const steps = scenario
    ? ["选项目", "写内容", "设行动", "检查", "试玩"]
    : ["选卡", "做牌面", "编效果", "检查", "试玩"];
  return (
    <nav className="workspace-steps" aria-label="简易制作步骤">
      {steps.map((step, i) => (
        <button
          type="button"
          key={step}
          aria-current={stage === i ? "step" : undefined}
          onClick={open[i]}
        >
          <small>{i + 1}</small>
          {step}
        </button>
      ))}
      <span>
        {stage === 1
          ? scenario
            ? "先写剧本介绍和开局设置"
            : "先填卡名、说明，再选配图"
          : stage === 2
            ? "选好触发时机，添加效果积木"
            : "按提示修正后再试玩"}
      </span>
    </nav>
  );
}

export function WorkspaceMode({
  desk,
  close,
}: {
  desk: Workspace;
  close: () => void;
}) {
  const hints = {
    simple: "跟着步骤制作第一张卡",
    standard: "目录、编辑与预览",
    pro: "多页切换，记住每页的位置",
  };
  return (
    <>
      <div className="workspace-modes" role="group" aria-label="创作台模式">
        {(Object.keys(modes) as Mode[]).map((m) => (
          <button
            key={m}
            type="button"
            title={hints[m]}
            aria-pressed={desk.mode === m}
            onClick={() => {
              desk.switchMode(m);
              close();
            }}
          >
            {modes[m]}
          </button>
        ))}
      </div>
      {desk.failed && <small role="alert">工作区偏好未能保存在本机</small>}
    </>
  );
}

export function WorkspaceTabs({
  desk,
  visit,
}: {
  desk: Workspace;
  visit: (id: string, tab: string, side?: string) => void;
}) {
  const { open, closed, titles, active } = desk.book;
  const bar = useRef<HTMLDivElement>(null);
  const go = (p: Page) => visit(p.id, p.tab, p.side);
  const pinned = open.filter((p) => p.pin).length;
  useLayoutEffect(() => {
    const strip = bar.current,
      selected = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !selected) return;
    const a = strip.getBoundingClientRect(),
      b = selected.parentElement!.getBoundingClientRect();
    if (b.left < a.left) strip.scrollLeft += b.left - a.left;
    else if (b.right > a.right) strip.scrollLeft += b.right - a.right;
  }, [active, pinned, open.length]);
  function close(p: Page) {
    const rest = open.filter((v) => v !== p);
    if (!rest.length || p.pin) return;
    if (keyOf(p) === active)
      go(rest[Math.min(open.indexOf(p), rest.length - 1)]);
    desk.save({ open: rest, closed: [p, ...closed].slice(0, RECENT) });
  }
  if (!open.length && !closed.length) return null;
  return (
    <nav className="workspace-rail" aria-label="已打开的编辑页">
      <div className="workspace-pages" ref={bar}>
        {[...open]
          .sort((a, b) => Number(!!b.pin) - Number(!!a.pin))
          .map((p) => {
            const key = keyOf(p),
              label = titles.get(key)!;
            const full = !p.pin && pinned >= LIMIT - 1;
            return (
              <div
                key={key}
                className="workspace-page"
                data-active={key === active}
              >
                <button
                  type="button"
                  aria-pressed={!!p.pin}
                  title={
                    full
                      ? "保留一个切换位置"
                      : p.pin
                        ? "取消固定"
                        : "固定到前面"
                  }
                  disabled={full}
                  aria-label={(p.pin ? "取消固定" : "固定") + label}
                  onClick={() =>
                    desk.save({
                      open: open.map((v) =>
                        v === p ? { ...p, pin: !p.pin } : v,
                      ),
                      closed,
                    })
                  }
                >
                  {p.pin ? "★" : "☆"}
                </button>
                <button
                  type="button"
                  aria-current={key === active ? "page" : undefined}
                  title={label + " · " + p.id + " / " + p.tab}
                  onClick={() => go(p)}
                >
                  {label}
                </button>
                {!p.pin && (
                  <button
                    type="button"
                    disabled={open.length === 1}
                    aria-label={"关闭" + label}
                    title={open.length === 1 ? "至少保留一页" : "关闭此页"}
                    onClick={() => close(p)}
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
      </div>
      {closed.length > 0 && (
        <select
          className="workspace-reopen"
          value=""
          aria-label="重新打开已关闭的编辑页"
          title="重新打开已关闭的编辑页"
          onChange={(event) => {
            const p = closed[Number(event.target.value)];
            if (p) go(p);
          }}
        >
          <option value="" disabled hidden>
            ↶ 重开
          </option>
          {closed.map((p, i) => (
            <option key={keyOf(p)} value={i}>
              {titles.get(keyOf(p))}
            </option>
          ))}
        </select>
      )}
    </nav>
  );
}
