/** The window that adds blocks, laid out the way its author likes it. */
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type DragEvent,
} from "react";
import { ask } from "../components/Ask.tsx";
import { Modal } from "../components/Modal.tsx";
import {
  BLOCKS,
  type Block,
} from "../../../../packages/rules/src/mods/blocks.ts";
import {
  clipBlocks,
  favourites,
  type BlockClip,
  type SkillClip,
} from "./clip.ts";
import {
  comboOf,
  combos,
  inOrder,
  moved,
  reordered,
  zones,
  type Combo,
  type Zone,
} from "./combos.ts";
import { useEditing } from "./fields.tsx";
import { AskWindow, useMenu, type MenuItem, type Question } from "./Menu.tsx";
import { DESK_BLOCKS, forRoles, newBlock, ofRole } from "./model.ts";
import type { PinId, PinKind } from "./pins.ts";
import { ComboFieldsWindow } from "./ComboFieldsWindow.tsx";
import { comboFields } from "./combo-fields.ts";
import { MechanismWindow } from "./MechanismWindow.tsx";
import {
  mechanisms,
  recommendations,
  defaults,
  validPreset,
  type Preset,
} from "./mechanisms.ts";
import { sayBlock } from "./words.ts";

import {
  blockKeywords,
  paletteLayout,
  recentBlocks,
  rememberBlocks,
  searchable,
} from "./palette-tools.ts";
import {
  blockSuggestions,
  withoutPick,
  type PickedBlock,
} from "./block-suggestions.ts";
import "./block-tools.css";
import "./block-suggestions.css";

const LAYERS = ["", "", "进阶", "高级"];
export const GROUPS = [
  "资源",
  "影响力",
  "企业",
  "城市",
  "行动",
  "角色牌",
  "流程",
  "记录",
  "特殊影响力",
  "图纸",
  "规则",
];

/** What is being carried, and what it may be dropped on. */
type Held = { id: string; group?: string };

export function Palette({
  path,
  index,
  offers,
  clip,
  more: begin,
  onPin,
  onPick,
  onClip,
  onSkill,
  onGather,
  onClose,
}: {
  /** The list the block goes into. */
  path: string;
  index: number;
  offers: PinKind[];
  clip: BlockClip | null;
  /** Whether what was put away is open at once. */
  more?: boolean;
  onPin: (id: PinId) => void;
  onPick: (blocks: Block[]) => void;
  onClip: (clip: BlockClip) => void;
  /** Only where a whole skill can be added. */
  onSkill?: (clip: SkillClip) => void;
  /** Lets the author point at blocks to keep; without it there are none. */
  onGather?: () => void;
  onClose: () => void;
}) {
  const { def, phone, pack } = useEditing();
  const own = useSyncExternalStore(favourites.watch, favourites.get);
  const rawLayout = useSyncExternalStore(combos.watch, combos.get);
  const layout = useMemo(() => paletteLayout(rawLayout), [rawLayout]);
  const [edited, setEdited] = useState<BlockClip | null>(null);
  const [recipe, setRecipe] = useState<Preset | null>(null);
  const suggested = recommendations(def, path);
  const useBlocks = (clip: BlockClip) =>
    validPreset(clip.mechanism) ? setRecipe(clip.mechanism) : onClip(clip);
  const [recent] = useState(recentBlocks);
  const [queue, order] = useState<PickedBlock[] | null>(null);
  const [notice, setNotice] = useState("");
  const [savedOnly, setSavedOnly] = useState(false);
  const { picks, fits } = useMemo(
    () => blockSuggestions(def, path, index, queue ?? []),
    [def, path, index, queue],
  );
  const addBlocks = (items: PickedBlock[]) => {
    if (!items.length) return;
    rememberBlocks(items.map((item) => item.block.do));
    onPick(items.map((item) => item.block));
  };
  const choose = (item: PickedBlock) => {
    setNotice("");
    if (queue) order([...queue, item]);
    else addBlocks([item]);
  };
  const chooseBlock = (id: string) => choose({ block: newBlock(id) });
  const removePick = (i: number) => {
    if (!queue) return;
    const next = withoutPick(queue, i);
    order(next);
    setNotice(
      next.length < queue.length - 1 ? "引用这块结果的推荐也已移除。" : "",
    );
  };
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [open, setOpen] = useState(false);
  // Only once this window stands, or it would cover the other one.
  useEffect(() => setOpen(!!begin), [begin]);
  const [naming, setNaming] = useState<Question | null>(null);
  const keepQueue = () => {
    if (!queue?.length) return;
    setNaming({
      title: "收藏当前组合",
      label: "组合名称",
      value: queue
        .map(({ block }) => BLOCKS[block.do].label)
        .join("、")
        .slice(0, 24),
      hint: "保留当前参数。换卡使用时请核对实体模板、牌堆和外部引用。",
      done: "收藏",
      run: (name) =>
        void combos
          .keep(
            name,
            clipBlocks(
              pack,
              def,
              queue.map((item) => item.block),
            ),
          )
          .then((fresh) =>
            setNotice(
              fresh ? "已存到「我的收藏」。" : "已有同名同内容的组合。",
            ),
          )
          .catch(() => setNotice("未能保存到本机，请检查可用存储空间。")),
    });
  };
  const [held, setHeld] = useState<Held | null>(null);
  const [over, setOver] = useState("");
  const [menu, openMenu] = useMenu();
  const wanted = query.trim().toLowerCase();
  const match = (text: string) =>
    !wanted || text.toLowerCase().includes(wanted);

  const suggestions = wanted
    ? (Object.keys(mechanisms) as Preset["id"][]).filter((id) =>
        match(searchable(mechanisms[id])),
      )
    : suggested.ids;
  const role = ofRole(path);
  const here = { role, expert: !!onSkill, offers };
  const placed = zones(layout, own);
  const shown = (zone: Zone) =>
    placed[zone].flatMap((id) => comboOf(id, own, here) ?? []);
  const lists = { main: shown("main"), more: shown("more") };
  const elsewhere = placed.more.filter(
    (id) => id.startsWith("own.") && !comboOf(id, own, here),
  ).length;

  const put = (id: string, zone: Zone, onto?: string) =>
    void combos.set(moved(layout, own, id, zone, onto));
  const use = (v: Combo) => {
    if (v.pin) onPin(v.pin.id);
    else if (v.blocks) onPick(v.blocks);
    else if (v.own!.clip.kind === "skill") onSkill!(v.own!.clip);
    else useBlocks(v.own!.clip);
  };
  /** Everything needed to carry a card and to drop another one on it. */
  const carried = (v: Held, drop: (id: string) => void) => {
    const fits = held && held.group === v.group && held.id !== v.id;
    return {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        setHeld(v);
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/x-nomad-combo", v.id);
      },
      onDragEnd: () => {
        setHeld(null);
        setOver("");
      },
      onDragOver: (e: DragEvent) => {
        if (!fits) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(v.id);
      },
      onDrop: (e: DragEvent) => {
        if (!fits) return;
        e.preventDefault();
        e.stopPropagation();
        drop(held.id);
        setHeld(null);
        setOver("");
      },
    };
  };
  /** The free part of a zone, or the button that leads to it. */
  const landing = (zone: Zone, key: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!held || held.group) return;
      e.preventDefault();
      // The button stands within the other zone.
      e.stopPropagation();
      setOver(key);
    },
    onDrop: (e: DragEvent) => {
      if (!held || held.group) return;
      e.preventDefault();
      e.stopPropagation();
      put(held.id, zone);
      setHeld(null);
      setOver("");
    },
  });
  const look = (id: string, ids: string[]) => {
    if (held?.id === id) return "held";
    if (over !== id) return "";
    const from = held ? ids.indexOf(held.id) : -1;
    return from >= 0 && from < ids.indexOf(id) ? "over after" : "over";
  };

  const menuOf = (v: Combo, zone: Zone): MenuItem[] => {
    const ids = lists[zone].map((x) => x.id);
    const i = ids.indexOf(v.id);
    const mine = v.own;
    const ownBlocks = mine?.clip.kind === "blocks" ? mine.clip : null;
    return [
      zone === "main"
        ? {
            label: "放进「更多组合」",
            hint: "暂时用不到的收起来",
            run: () => put(v.id, "more"),
          }
        : {
            label: "拿到「常用组合」",
            hint: "一打开就能看见",
            run: () => put(v.id, "main"),
          },
      {
        label: "往前移",
        disabled: i <= 0,
        run: () => put(v.id, zone, ids[i - 1]),
      },
      {
        label: "往后移",
        disabled: i >= ids.length - 1,
        run: () => put(v.id, zone, ids[i + 1]),
      },
      ...(mine
        ? [
            null,
            ...(ownBlocks &&
            !validPreset(ownBlocks.mechanism) &&
            comboFields(ownBlocks).length
              ? [{ label: "调整组合参数…", run: () => setEdited(ownBlocks) }]
              : []),
            {
              label: "改名…",
              run: () =>
                setNaming({
                  title: "给组合改名",
                  label: "名字",
                  value: mine.name,
                  done: "改名",
                  run: (name) =>
                    void favourites.set(
                      own.map((x) => (x === mine ? { ...x, name } : x)),
                    ),
                }),
            },
            {
              label: "删除",
              danger: true,
              run: async () => {
                if (
                  await ask({
                    title: `删除组合「${mine.name}」？`,
                    yes: "删除",
                  })
                )
                  void favourites.set(
                    favourites.get().filter((x) => x.id !== mine.id),
                  );
              },
            },
          ]
        : []),
    ];
  };
  const card = (v: Combo, zone: Zone) => (
    <span
      key={v.id}
      className={`mk-combo ${v.own ? "own" : ""} ${look(
        v.id,
        lists[zone].map((x) => x.id),
      )}`}
      data-combo={v.id}
      {...carried({ id: v.id }, (id) => put(id, zone, v.id))}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(e, menuOf(v, zone));
      }}
    >
      <button type="button" title="拖动可以换位置" onClick={() => use(v)}>
        <b>{v.label}</b>
        <small>{v.hint}</small>
      </button>
      <button
        type="button"
        className="mk-dots"
        aria-label={`组合${v.label}的更多操作`}
        onClick={(e) => openMenu(e, menuOf(v, zone))}
      >
        ⋯
      </button>
    </span>
  );
  const found = (v: Combo) =>
    (!savedOnly || !!v.own) &&
    (!wanted || match(searchable(v.label) + " " + v.hint));

  // Only an entrepreneur has blueprints.
  const groups = GROUPS.filter(
    (g) => (g !== "图纸" || def.expert) && (g !== "规则" || offers.length > 0),
  );
  const all = Object.entries(BLOCKS).filter(
    ([id]) =>
      fits(id) &&
      (!phone || !DESK_BLOCKS.includes(id)) &&
      // Without a card to stay on the table they would only stop the game.
      (role || !forRoles(id)),
  );
  const allowed = new Set(
    all.filter(([, b]) => groups.includes(b.group)).map(([id]) => id),
  );
  const quick = recent.filter((id) => allowed.has(id));
  const recommended = picks
    .filter(({ block }) => allowed.has(block.do))
    .filter(({ block }) => !group || group === BLOCKS[block.do].group)
    .filter(
      ({ block, reason }) =>
        !wanted ||
        match(blockKeywords(block.do)) ||
        match(searchable(reason ?? "")),
    )
    .slice(0, 4);
  const section = (g: string) => {
    const items = inOrder(
      [
        ...all
          .filter(([, b]) => b.group === g)
          .sort((a, b) => a[1].layer - b[1].layer)
          .map(([id, b]) => ({
            id,
            label: b.label,
            said: b.label + b.say + g + " " + blockKeywords(id),
            badge: LAYERS[b.layer],
            hint: "",
            add: () => chooseBlock(id),
          })),
        ...offers
          .filter((v) => !queue && v.group === g)
          .map((v) => ({
            id: v.id as string,
            label: v.label,
            said: searchable(v.label) + v.hint + g,
            badge: "",
            hint: v.hint,
            add: () => onPin(v.id),
          })),
      ],
      (v) => v.id,
      layout.blocks[g],
    );
    const ids = items.map((v) => v.id);
    const arrange = (id: string, onto: string) => {
      // What only shows elsewhere keeps its place among the others.
      const known = [
        ...(layout.blocks[g] ?? []),
        ...ids.filter((v) => !layout.blocks[g]?.includes(v)),
      ];
      void combos.set({
        ...layout,
        blocks: { ...layout.blocks, [g]: reordered(known, id, onto) },
      });
    };
    // Those that stand right above need not be there twice.
    const above = new Set(
      group || wanted ? [] : lists.main.map((v) => v.pin?.id as string),
    );
    const fit = items.filter((v) => match(v.said) && !above.has(v.id));
    return (
      fit.length > 0 && (
        <section key={g} className={`g-${GROUPS.indexOf(g)}`}>
          <h4>{g}</h4>
          {fit.map((v) => (
            <button
              type="button"
              key={v.id}
              data-block={v.id}
              className={look(v.id, ids)}
              {...carried({ id: v.id, group: g }, (id) => arrange(id, v.id))}
              onContextMenu={(e) => {
                e.preventDefault();
                const i = ids.indexOf(v.id);
                openMenu(e, [
                  {
                    label: "往前移",
                    disabled: i <= 0,
                    run: () => arrange(v.id, ids[i - 1]),
                  },
                  {
                    label: "往后移",
                    disabled: i >= ids.length - 1,
                    run: () => arrange(v.id, ids[i + 1]),
                  },
                ]);
              }}
              onClick={v.add}
            >
              <b>{v.label}</b>
              {v.badge && <em>{v.badge}</em>}
              {v.hint && <small>{v.hint}</small>}
            </button>
          ))}
        </section>
      )
    );
  };
  const ready = lists.main.filter(found);
  const away = lists.more.filter(found);
  const sections = savedOnly
    ? []
    : groups.filter((g) => !group || g === group).map(section);
  const showCombos = !queue && !group;
  const paste = !savedOnly && !!clip?.blocks.length && match("粘贴");
  const components = !savedOnly && allowed.has("invoke") && (!group || group === "流程")
    ? Object.entries(def.components ?? {}).filter(([name, c]) =>
        !path.startsWith("parts." + name + ".") && path !== "parts." + name &&
        (!wanted || match(searchable(name + " " + c.summary + " 组件"))))
    : [];
  const hasResults =
    components.length > 0 ||
    sections.some(Boolean) ||
    (!savedOnly && recommended.length > 0) ||
    (showCombos &&
      (ready.length ||
        away.length ||
        paste ||
        (!savedOnly && suggestions.length)));

  return (
    <Modal
      title="加积木"
      className="dossier-window mk-window mk-palette"
      paged={false}
      onClose={onClose}
      // Opened together, both windows hear the same Escape.
      onBack={
        recipe ? () => setRecipe(null) : open ? () => setOpen(false) : undefined
      }
    >
      <div className="mk-pick">
        <div className="mk-pick-top">
          <div className="mk-order-tools">
            <input
              type="search"
              aria-label="搜索积木"
              placeholder="搜名称、别名或首字母，如扣费、cjst"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <button
              type="button"
              aria-pressed={!!queue}
              onClick={() => {
                if (queue?.length) return;
                setGroup("");
                setSavedOnly(false);
                setNotice("");
                order(queue ? null : []);
              }}
              disabled={!!queue?.length}
            >
              {queue ? "退出连加" : "连续添加"}
            </button>
            {queue && (
              <>
                <button
                  type="button"
                  disabled={!queue.length}
                  onClick={() => removePick(queue.length - 1)}
                >
                  撤回
                </button>
                <button
                  type="button"
                  className="mk-red"
                  disabled={!queue.length}
                  onClick={() => addBlocks(queue)}
                >
                  插入 {queue.length} 块
                </button>
              </>
            )}
          </div>
          {queue && (
            <div className="mk-order-path" aria-live="polite">
              {queue.length ? (
                queue.map(({ block, reason }, i) => (
                  <button
                    type="button"
                    key={i}
                    title={reason}
                    aria-label={
                      "移除第" + (i + 1) + "块" + BLOCKS[block.do].label
                    }
                    onClick={() => removePick(i)}
                  >
                    {i + 1}. {BLOCKS[block.do].label} ×
                  </button>
                ))
              ) : (
                <small>
                  依次点选普通积木，点上方「插入」一起放进来。关闭窗口会取消。
                </small>
              )}
            </div>
          )}
          <div role="group" aria-label="积木类别">
            {queue ? (
              <button
                type="button"
                disabled={!queue.length}
                onClick={keepQueue}
              >
                收藏组合
              </button>
            ) : (
              <button
                type="button"
                aria-pressed={savedOnly}
                onClick={() => {
                  setGroup("");
                  setSavedOnly(!savedOnly);
                }}
              >
                我的收藏
              </button>
            )}
            {[
              "",
              ...groups.filter(
                (g) => !queue || all.some(([, b]) => b.group === g),
              ),
            ].map((g) => (
              <button
                type="button"
                key={g}
                aria-pressed={!savedOnly && group === g}
                onClick={() => {
                  setSavedOnly(false);
                  setGroup(g);
                }}
              >
                {g || "全部"}
              </button>
            ))}
          </div>
        </div>
        <div className="mk-pick-list">
          {notice && (
            <p className="mk-pick-feedback" role="status">
              {notice}
            </p>
          )}
          {!savedOnly && recommended.length > 0 && (
            <section className="mk-next-blocks" aria-label="此处推荐">
              <h4>
                此处推荐 <small>点选会带入已知参数</small>
              </h4>
              {recommended.map(({ block, reason, source }) => (
                <button
                  type="button"
                  key={JSON.stringify(block)}
                  onClick={() => choose({ block, reason, source })}
                >
                  <b>{BLOCKS[block.do].label}</b>
                  <small>{reason}</small>
                </button>
              ))}
            </section>
          )}
          {components.length > 0 && (
            <section className="mk-next-blocks" aria-label="本卡组件">
              <h4>本卡组件 <small>插入后请核对参数</small></h4>
              {components.map(([name, c]) => {
                const required = (c.args ?? []).filter((a) => a.initial === undefined);
                const args = required.map((a) => a.name + ": " +
                  ({ int: "0", bool: "false", text: "''", player: "me", site: "me.city",
                    entity: "entity", data: "[]" })[a.type]).join(", ");
                return (
                  <button key={name} type="button" onClick={() =>
                    choose({ block: { do: "invoke", name,
                      ...(args ? { args: "{" + args + "}" } : {}),
                      ...(c.output ? { as: "result" } : {}) } })}>
                    <b>{name} · 第 {c.version} 版</b>
                    <small>{c.summary} · {c.args?.length ?? 0} 个参数</small>
                  </button>
                );
              })}
            </section>
          )}
          {!hasResults && (wanted || savedOnly || group) && (
            <div className="mk-pick-feedback" role="status">
              {savedOnly && !wanted
                ? "这里还没有可用的收藏。连续添加积木时可以收藏组合。"
                : "当前位置没有匹配项。"}
              <button
                type="button"
                onClick={() => {
                  setSavedOnly(false);
                  setGroup("");
                  setQuery("");
                }}
              >
                查看全部积木
              </button>
            </div>
          )}
          {!savedOnly && !group && !wanted && quick.length > 0 && (
            <div
              className="mk-recent-blocks"
              role="group"
              aria-label="最近用的积木"
            >
              <small>最近</small>
              {quick.map((id) => (
                <button
                  type="button"
                  key={id}
                  aria-label={"再加" + BLOCKS[id].label}
                  onClick={() => chooseBlock(id)}
                >
                  {BLOCKS[id].label}
                </button>
              ))}
            </div>
          )}
          {showCombos && !savedOnly && !!suggestions.length && (
            <div className="mk-suggest">
              <button
                type="button"
                className="mk-red"
                onClick={() => setRecipe(defaults("trade"))}
              >
                机制模板
              </button>
              {!wanted && <small>{suggested.label}推荐</small>}
              {suggestions.map((id) => (
                <button
                  type="button"
                  key={id}
                  onClick={() => setRecipe(defaults(id))}
                >
                  {mechanisms[id]}
                </button>
              ))}
            </div>
          )}
          {showCombos &&
            ((!savedOnly && !wanted) || paste || ready.length > 0) && (
              <section className="mk-combos" {...landing("main", "main")}>
                <h4>常用组合</h4>
                {paste && clip && (
                  <button type="button" onClick={() => useBlocks(clip)}>
                    <b>
                      粘贴复制的
                      {clip.blocks.length > 1
                        ? ` ${clip.blocks.length} 块`
                        : "积木"}
                    </b>
                    <small>{sayBlock(clip.blocks[0])}</small>
                  </button>
                )}
                {ready.map((v) => card(v, "main"))}
                {!savedOnly && !wanted && (
                  <button
                    type="button"
                    className={`mk-more-combos ${over === "button" ? "over" : ""}`}
                    onClick={() => setOpen(true)}
                    {...landing("more", "button")}
                  >
                    <b>更多组合 ›</b>
                    <small>
                      {held && !held.group
                        ? "拖到这里收起来"
                        : `收着 ${lists.more.length} 个，也能存自己搭的`}
                    </small>
                  </button>
                )}
              </section>
            )}
          {showCombos && (savedOnly || wanted) && away.length > 0 && (
            <section className="mk-combos">
              <h4>更多组合</h4>
              {away.map((v) => card(v, "more"))}
            </section>
          )}
          {sections}
        </div>
      </div>
      {open && (
        <Modal
          title="更多组合"
          className="dossier-window mk-window mk-palette mk-away"
          paged={false}
          onClose={() => setOpen(false)}
        >
          <div className="mk-pick">
            <div className="mk-away-top">
              <button
                type="button"
                className="mk-red"
                disabled={!onGather}
                onClick={onGather}
              >
                ＋ 把搭好的积木存进来
              </button>
              <small>
                {onGather
                  ? "回到积木堆，点选要存的几块，起个名字就行。"
                  : "这个技能里还没有积木，搭好以后再来存。"}
              </small>
              <button
                type="button"
                className="mk-link"
                onClick={async () => {
                  if (
                    await ask({
                      title: "所有组合和积木都回到原来的位置？",
                      text: "自己存的组合不会删掉，会放在常用组合里。",
                      yes: "恢复",
                    })
                  )
                    void combos.reset();
                }}
              >
                恢复原来的位置
              </button>
            </div>
            <div className="mk-pick-list">
              <section
                className={`mk-combos ${over === "more" ? "over" : ""}`}
                aria-label="更多组合"
                {...landing("more", "more")}
              >
                <h4>更多组合</h4>
                {lists.more.map((v) => card(v, "more"))}
                {!lists.more.length && <p>都拿出去了。</p>}
                {elsewhere > 0 && (
                  <p>
                    另有 {elsewhere}{" "}
                    个自己存的，只能用在别的牌上，在那边打开才看得到。
                  </p>
                )}
              </section>
              <section
                className={`mk-combos ${over === "main" ? "over" : ""}`}
                aria-label="常用组合"
                {...landing("main", "main")}
              >
                <h4>
                  常用组合 <small>两边可以互相拖，位置会一直记着</small>
                </h4>
                {lists.main.map((v) => card(v, "main"))}
              </section>
            </div>
          </div>
          {menu}
          {naming && <AskWindow {...naming} onClose={() => setNaming(null)} />}
        </Modal>
      )}
      {edited && (
        <ComboFieldsWindow
          path={path}
          initial={edited}
          onInsert={onClip}
          onClose={() => setEdited(null)}
        />
      )}
      {recipe && (
        <MechanismWindow
          path={path}
          initial={recipe}
          cut={
            offers.some((v) => v.id === "cut") ? () => onPin("cut") : undefined
          }
          onInsert={onClip}
          onClose={() => setRecipe(null)}
        />
      )}
      {!open && menu}
      {!open && naming && (
        <AskWindow {...naming} onClose={() => setNaming(null)} />
      )}
    </Modal>
  );
}
