/** The window that brings a card into the pack, whatever it starts from. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import { EXAMPLES } from "../../../../packages/rules/src/mods/examples.ts";
import { SCENARIO_EXAMPLES } from "../../../../packages/rules/src/mods/examples-scenario.ts";
import { originals } from "../../../../packages/rules/src/mods/originals.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { shelf } from "../card-packs.ts";
import { Modal } from "../components/Modal.tsx";
import { cardPackOf, library } from "../diy.ts";
import { assetUrl } from "../resource-media.ts";
import { withoutMarks } from "./block-edit.ts";
import { clipboard, clipCards, type CardClip } from "./clip.ts";
import { readBrought, type Brought } from "./draft-file.ts";
import {
  emptyPack,
  fromOfficial,
  kindName,
  kindsOn,
  newCard,
  type Draft,
  type Kind,
} from "./model.ts";
import { withFaces, withoutDrawn } from "./pictures.ts";
import { Cover } from "./Shelf.tsx";
import { MAP_EXAMPLES, templatesOf } from "./templates.ts";

type Source = "blank" | "template" | "example" | "official" | "other";
export function AddWindow({
  kind: first,
  pack,
  draft,
  brought,
  phone,
  onAdd,
  onProject,
  onGuide,
  onBring,
  onClose,
}: {
  kind: Kind;
  pack: CardPack;
  /** The open draft, left out where cards of other drafts are offered. */
  draft: string;
  /** Packs just opened from files. */
  brought: Brought[];
  phone: boolean;
  onBring: (clip: CardClip) => void;
  onAdd: (card: ModuleDef) => void;
  onProject?: () => void;
  onGuide?: () => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState(first);
  const [source, setSource] = useState<Source>(
    brought.length ? "other" : "blank",
  );
  const [query, setQuery] = useState("");
  const taken = new Set(pack.cards.map((c) => c.replaces));
  const match = (name: string) => name.includes(query.trim());
  return (
    <Modal
      title="加一张卡"
      className="dossier-window mk-window mk-add"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-add-body">
        <div className="mk-kinds" role="group" aria-label="做哪种卡">
          {kindsOn(phone).map((k) => (
            <button
              type="button"
              key={k.id}
              aria-pressed={k.id === kind && source !== "other"}
              onClick={() => {
                setKind(k.id);
                if (
                  source === "other" ||
                  (k.id === "scenario" &&
                    (source === "official" || source === "template"))
                )
                  setSource("blank");
              }}
            >
              <b>
                {k.name}
                {k.about && `（${k.about}）`}
              </b>
              <small>{k.hint}</small>
            </button>
          ))}
        </div>
        <div className="mk-seg" role="group" aria-label="从哪里开始">
          {(
            [
              ["blank", "从空白开始"],
              ...(kind === "scenario"
                ? []
                : [["template", "从官方卡改"] as const]),
              ["example", kind === "scenario" ? "从示例改" : "从同人卡示例改"],
              ...(kind === "scenario"
                ? []
                : [["official", "替换官方卡"] as const]),
              ["other", "从别的卡包拿"],
            ] as const
          ).map(([id, name]) => (
            <button
              type="button"
              key={id}
              aria-pressed={source === id}
              onClick={() => setSource(id)}
            >
              {name}
            </button>
          ))}
        </div>
        {source === "other" ? (
          <OtherPacks draft={draft} brought={brought} onBring={onBring} />
        ) : source === "blank" ? (
          <div className="mk-none">
            <p>
              {kind === "scenario"
                ? "一个剧本改的是整局：地图、规则数值、计分、新阶段、探索事件和授勋。先和官方规则一样，要改哪样就加哪样。"
                : "带一个能直接试玩的小效果，改掉它就行。没有图也可以，会按文字自动画一张。"}
            </p>
            <button
              type="button"
              className="mk-red"
              onClick={() => onAdd(newCard(pack, kind))}
            >
              新建{kindName(kind)}
            </button>
            {onGuide && (
              <button type="button" onClick={onGuide}>新手引导与可编辑示例</button>
            )}
            {onProject && (
              <button type="button" onClick={onProject}>
                从玩法向导开始 · 组合项目
              </button>
            )}
          </div>
        ) : (
          <>
            <p>
              {source === "template"
                ? "官方卡的效果全部用积木拼好了，和官方结算一样；牌面由模板画，改了文字牌面跟着变。这是一张新卡，官方那张还在。"
                : source === "example"
                  ? kind === "scenario"
                    ? "拿一个现成的改。官方地图可以直接用，也可以只动几处。"
                    : "效果已经拼好，适合照着学、改数值。"
                  : `用你的版本代替这张官方卡：官方那张不再出现，你的卡占它的位置${kind === "role" ? "，起始角色也可以换" : ""}。${kind === "entrepreneur" ? "蒂亚戈、艾格尼丝、保罗和马丁的效果已经用积木拼好，拓荒企业家要自己拼。" : "效果先沿用官方或换成一样的积木，可以只改数值、文字或图。"}`}
            </p>
            <input
              type="search"
              aria-label="搜索卡名"
              placeholder="搜索卡名"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <div className={`mk-cards k-${kind}`}>
              {source === "template"
                ? templatesOf(kind)
                    .filter((t) => match(t.name))
                    .map((t) => (
                      <button
                        type="button"
                        key={t.id}
                        onClick={() => onAdd(t.card)}
                      >
                        <img src={assetUrl(t.printed)} alt="" loading="lazy" />
                        {t.name}
                        <small>{t.shows}</small>
                      </button>
                    ))
                : source === "example"
                  ? [
                      ...MAP_EXAMPLES,
                      ...Object.values({ ...EXAMPLES, ...SCENARIO_EXAMPLES }),
                    ]
                      .filter((c) => c.kind === kind && match(c.name))
                      .map((c) => (
                        <button
                          type="button"
                          key={c.id}
                          onClick={() => onAdd(c)}
                        >
                          <Cover pack={pack} card={c} />
                          {c.name}
                          {c.scenario && (
                            <small>
                              {c.scenario.maps ? "" : "用官方地图。"}
                              {c.note}
                            </small>
                          )}
                        </button>
                      ))
                  : kind !== "scenario" &&
                    originals()
                      [kind].filter((o) => match(o.name))
                      .map((o) => (
                        <button
                          type="button"
                          key={o.id}
                          disabled={taken.has(o.id)}
                          onClick={() => onAdd(fromOfficial(pack, kind, o.id))}
                        >
                          <img src={assetUrl(o.image)} alt="" loading="lazy" />
                          {o.name}
                          {taken.has(o.id) && <small>已经替换</small>}
                        </button>
                      ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

type Offer = { key: string; name: string; pack: CardPack };
/** Cards of other drafts, of the workshop and of files, to pick from. */
function OtherPacks({
  draft,
  brought,
  onBring,
}: {
  draft: string;
  brought: Brought[];
  onBring: (clip: CardClip) => void;
}) {
  const [own, setOwn] = useState<Offer[]>([]);
  const [opened, setOpened] = useState(brought);
  const [key, setKey] = useState("");
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [status, setStatus] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let here = true;
    void (async () => {
      const found: (Offer & { at: number })[] = [];
      for (const id of await shelf.keys("drafts")) {
        const d = await shelf.get<Draft>("drafts", id);
        if (d?.pack.cards.length && id !== draft)
          found.push({
            key: id,
            name: `草稿 · ${d.pack.name}`,
            pack: d.pack,
            at: d.updated,
          });
      }
      if (here) setOwn(found.sort((a, b) => b.at - a.at));
    })().catch(() => {});
    return () => void (here = false);
  }, [draft]);
  const clip = clipboard.get();
  const shop = useMemo(
    () =>
      library().flatMap((p) => {
        const pack = cardPackOf(p);
        return pack
          ? [
              {
                key: `shop-${p.name}`,
                name: `工坊 · ${p.name}`,
                pack: withoutDrawn(pack),
              },
            ]
          : [];
      }),
    [],
  );
  const all: Offer[] = [
    ...opened.map(({ pack }, i) => ({
      key: `file-${i}`,
      name: `文件 · ${pack.name}`,
      pack,
    })),
    ...(clip?.kind === "cards"
      ? [
          {
            key: "clip",
            name: "刚才复制的",
            pack: { ...emptyPack("刚才复制的"), ...clip } as CardPack,
          },
        ]
      : []),
    ...own,
    ...shop,
  ];
  const from = all.find((v) => v.key === key) ?? all[0];
  /** With drawn faces, so that every card can be told from the next. */
  const [faces, setFaces] = useState<CardPack>();
  useEffect(() => {
    let here = true;
    setFaces(from?.pack);
    if (from)
      void withFaces(withoutMarks(from.pack), 0.35)
        .then((done) => here && setFaces(done))
        .catch(() => {});
    return () => void (here = false);
  }, [from?.pack]);
  const cards = from?.pack.cards ?? [];
  const chosen = cards.filter((c) => picked.includes(c.id));
  return (
    <>
      <div className="mk-bar">
        {all.length > 0 && (
          <select
            aria-label="从哪个卡包拿"
            value={from.key}
            onChange={(e) => {
              setKey(e.target.value);
              setPicked([]);
            }}
          >
            {all.map((v) => (
              <option key={v.key} value={v.key}>
                {v.name}（{v.pack.cards.length} 项）
              </option>
            ))}
          </select>
        )}
        <button type="button" onClick={() => file.current?.click()}>
          打开文件…
        </button>
        <input
          hidden
          multiple
          ref={file}
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void (async () => {
              const packs: Brought[] = [];
              const wrong: string[] = [];
              for (const f of files)
                try {
                  packs.push(...readBrought(await f.text()).packs);
                } catch (problem) {
                  wrong.push(
                    `${f.name}：${problem instanceof Error ? problem.message : "打不开"}`,
                  );
                }
              setStatus(wrong.join("；"));
              if (!packs.length) return;
              setOpened([...packs, ...opened]);
              setKey("file-0");
              setPicked([]);
            })();
          }}
        />
        {cards.length > 1 && (
          <button
            type="button"
            onClick={() =>
              setPicked(
                chosen.length === cards.length ? [] : cards.map((c) => c.id),
              )
            }
          >
            {chosen.length === cards.length ? "都不选" : "全选"}
          </button>
        )}
        <button
          type="button"
          className="mk-red"
          disabled={!chosen.length}
          onClick={() => onBring(clipCards(from.pack, chosen))}
        >
          加进来{chosen.length ? `（${chosen.length}）` : ""}
        </button>
      </div>
      {status && <p role="status">{status}</p>}
      {from ? (
        <div className="mk-cards mk-others">
          {cards.map((c: ModuleDef, i) => {
            const drawn = faces?.cards[i];
            const here = drawn?.id === c.id;
            return (
              <button
                type="button"
                key={c.id}
                aria-pressed={picked.includes(c.id)}
                onClick={() =>
                  setPicked(
                    picked.includes(c.id)
                      ? picked.filter((v) => v !== c.id)
                      : [...picked, c.id],
                  )
                }
              >
                <Cover
                  pack={here ? faces! : from.pack}
                  card={here ? drawn : c}
                />
                {c.name}
                <small>{kindName(c.kind)}</small>
              </button>
            );
          })}
        </div>
      ) : (
        <p>还没有别的草稿或卡包。点「打开文件」，从别人发来的卡包里拿。</p>
      )}
    </>
  );
}
